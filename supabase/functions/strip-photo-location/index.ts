import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Removes the GPS location from stored photos. App v1.0.0 uploads some photos with it; later versions don't.
// Run it from the Supabase dashboard (Test) until v1.0.0 is gone. Each run needs a fresh pass (see 00014):
//   { "pass": "..." }                 counts photos that still hold a location
//   { "pass": "...", "apply": true }  blanks it, and checks each file afterwards
// Only the location's own bytes change, so the picture, its rotation and the file size stay the same.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TYPE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

/** Blanks every GPS block in a JPEG or HEIC, in place. Returns how many bytes changed. */
function stripLocation(file: Uint8Array): number {
  const before = file.slice();
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  for (let i = 0; i + 14 < file.length; i++) {
    // "Exif\0\0", then a TIFF header in either byte order.
    if (file[i] !== 0x45 || file[i + 1] !== 0x78 || file[i + 2] !== 0x69 || file[i + 3] !== 0x66 || file[i + 4] || file[i + 5]) continue;
    const tiff = i + 6;
    const little = file[tiff] === 0x49 && file[tiff + 1] === 0x49;
    if (!little && !(file[tiff] === 0x4d && file[tiff + 1] === 0x4d)) continue;
    if (view.getUint16(tiff + 2, little) !== 42) continue;
    const ifd = tiff + view.getUint32(tiff + 4, little);
    if (ifd + 2 > file.length) continue;
    for (let e = ifd + 2, n = view.getUint16(ifd, little); n > 0 && e + 12 <= file.length; n--, e += 12) {
      if (view.getUint16(e, little) !== 0x8825) continue;
      const gps = tiff + view.getUint32(e + 8, little);
      if (gps + 2 > file.length) continue;
      const count = view.getUint16(gps, little);
      const end = gps + 2 + count * 12;
      if (count > 64 || end > file.length) continue;
      for (let g = gps + 2; g < end; g += 12) {
        const size = (TYPE_BYTES[view.getUint16(g + 2, little)] ?? 0) * view.getUint32(g + 4, little);
        const at = tiff + view.getUint32(g + 8, little);
        if (size > 4 && size <= 1024 && at + size <= file.length) file.fill(0, at, at + size);
      }
      file.fill(0, gps, end);
    }
  }
  // Some editors also write it as text (XMP): exif:GPSLatitude="..." or <exif:GPSLatitude>...</...>
  const text = new TextDecoder("latin1").decode(file);
  for (const m of text.matchAll(/exif:GPS\w+(="|>)([^"<]{1,200})["<]/g)) {
    const at = m.index! + m[0].length - 1 - m[2].length;
    file.fill(0x20, at, at + m[2].length);
  }
  let changed = 0;
  for (let i = 0; i < file.length; i++) if (file[i] !== before[i]) changed++;
  return changed;
}

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  const body = await req.json().catch(() => null);
  if (typeof body?.pass !== "string" || !UUID.test(body.pass)) return reply(401, { error: "Needs a pass" });
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  // Deleting it is what makes it work only once.
  const { data: used, error: passError } = await admin.from("maintenance_passes").delete().eq("id", body.pass).select("created_at");
  if (passError || !used?.length || Date.now() - Date.parse(used[0].created_at) > 10 * 60_000) return reply(401, { error: "Needs a pass" });
  const apply = body.apply === true;
  const bucket = admin.storage.from("project-photos");
  const result = { checked: 0, with_location: 0, cleaned: 0, failed: 0 };

  const list = async (folder: string) => {
    const all: { name: string; id: string | null }[] = [];
    while (true) {
      const { data, error } = await bucket.list(folder, { limit: 100, offset: all.length });
      if (error) throw error;
      all.push(...data);
      if (data.length < 100) return all;
    }
  };
  const read = async (path: string) => {
    const { data, error } = await bucket.download(path);
    if (error) throw error;
    return new Uint8Array(await data.arrayBuffer());
  };

  try {
    for (const folder of await list("")) {
      if (folder.id) continue;
      for (const { name, id } of await list(folder.name)) {
        if (!id) continue;
        const path = `${folder.name}/${name}`;
        try {
          const file = await read(path);
          result.checked++;
          if (stripLocation(file) === 0) continue;
          result.with_location++;
          if (!apply) continue;
          const { error } = await bucket.update(path, file, { contentType: "image/jpeg" });
          if (error) throw error;
          const saved = await read(path);
          if (saved.length !== file.length || saved.some((b, i) => b !== file[i])) throw new Error("Saved file differs");
          result.cleaned++;
        } catch (err) {
          result.failed++;
          console.error("strip-photo-location:", err);
        }
      }
    }
    return reply(200, result);
  } catch (err) {
    console.error("strip-photo-location:", err);
    return reply(500, { ...result, error: "Stopped early" });
  }
});
