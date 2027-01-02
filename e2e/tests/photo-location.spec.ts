import { test, expect, control, sql } from '../fixtures';

/** The start of a photo file: sideways rotation plus a GPS latitude, in either byte order, and the same again as text. */
function photo(little: boolean) {
  const t = Buffer.alloc(80);
  const u16 = (v: number, at: number) => (little ? t.writeUInt16LE(v, at) : t.writeUInt16BE(v, at));
  const u32 = (v: number, at: number) => (little ? t.writeUInt32LE(v, at) : t.writeUInt32BE(v, at));
  const entry = (at: number, tag: number, type: number, count: number) => { u16(tag, at); u16(type, at + 2); u32(count, at + 4); };
  t.write(little ? 'II' : 'MM', 0, 'latin1'); u16(42, 2); u32(8, 4);
  u16(2, 8);
  entry(10, 0x0112, 3, 1); u16(6, 18); // rotation
  entry(22, 0x8825, 4, 1); u32(38, 30); // where the GPS block is
  u16(1, 38); entry(40, 2, 5, 3); u32(56, 48); // latitude: three fractions
  [40, 1, 10, 1, 1234, 100].forEach((v, i) => u32(v, 56 + i * 4));
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 88]), Buffer.from('Exif\0\0', 'latin1'), t,
    Buffer.from('<x exif:GPSLatitude="40,10.2N" tiff:Make="Apple"/><exif:GPSLongitude>105,6.1W</exif:GPSLongitude>'),
    Buffer.from('picture data stays'),
  ]);
}

test('the location remover blanks GPS and nothing else, and only for the owner of the backend', async ({ page }) => {
  const a = await control<any>(page, 'user', { projects: 1 });
  const token = (await (await page.request.post('/auth/v1/token?grant_type=password', { data: { email: a.email, password: a.password } })).json()).access_token;
  const originals = { 'intel.jpg': photo(true), 'motorola.jpg': photo(false) };
  for (const [name, data] of Object.entries(originals)) {
    expect((await page.request.post(`/storage/v1/object/project-photos/${a.id}/${name}`, { data, headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg' } })).status()).toBe(200);
  }
  const call = (pass: unknown, apply = false) => page.request.post('/functions/v1/strip-photo-location', { data: { pass, apply }, headers: { authorization: `Bearer ${token}` } });
  const makePass = async (age = '0 min') => (await sql(page, `insert into maintenance_passes (created_at) values (now() - interval '${age}') returning id`))[0].id;
  const run = async (apply = false) => (await call(await makePass(), apply)).json();
  const read = async (name: string) => Buffer.from(await (await page.request.get(`/storage/v1/object/public/project-photos/${a.id}/${name}`)).body());

  const used = await makePass();
  expect((await call(used)).status()).toBe(200);
  for (const bad of [undefined, 'x', a.id, used, await makePass('11 min')]) expect((await call(bad, true)).status()).toBe(401);
  const rest = await page.request.get('/rest/v1/maintenance_passes?select=id', { headers: { authorization: `Bearer ${token}` } });
  expect(rest.status()).toBe(403);
  expect(await run()).toMatchObject({ with_location: 2, cleaned: 0, failed: 0 });
  expect(await read('intel.jpg')).toEqual(originals['intel.jpg']); // counting changes nothing

  expect(await run(true)).toMatchObject({ with_location: 2, cleaned: 2, failed: 0 });
  for (const [name, before] of Object.entries(originals)) {
    const after = await read(name);
    expect(after.length).toBe(before.length);
    expect(after.subarray(0, 12 + 38)).toEqual(before.subarray(0, 12 + 38)); // rotation is untouched
    expect(after.subarray(12 + 38, 12 + 80).every((b) => b === 0)).toBe(true);
    const text = after.toString('latin1');
    expect(text).not.toMatch(/40,10|105,6/);
    expect(text).toContain('tiff:Make="Apple"');
    expect(text).toContain('picture data stays');
  }
  expect(await run(true)).toMatchObject({ with_location: 0, cleaned: 0, failed: 0 });
});
