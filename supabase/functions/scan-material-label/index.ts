import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const DAILY_SCAN_LIMIT = 50;
const MAX_BASE64_LENGTH = 7_000_000; // ~5 MB image; the app sends well under 1 MB
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

const EMPTY_RESULT = {
  brand: null,
  name: null,
  color_name: null,
  color_code: null,
  material_type: null,
  fiber_content: null,
  yarn_weight: null,
  needle_size_mm: null,
  needle_size_us: null,
};

const MATERIAL_TYPES = ["yarn", "thread/floss", "needle", "fabric", "other"];
const YARN_WEIGHTS = [
  "Lace (0)", "Fingering (1)", "Sport (2)", "DK (3)", "Worsted (4)", "Aran (5)", "Bulky (6)", "Super Bulky (7)", "Jumbo (8)",
];

/** Text, whatever the model sent: a number becomes text, a list is joined, anything else is dropped. */
function toText(v: unknown): string | null {
  if (Array.isArray(v)) return v.map(toText).filter(Boolean).join(", ").slice(0, 200) || null;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return typeof v === "string" ? v.trim().slice(0, 200) || null : null;
}

/**
 * The model's answer with every field as text or null (needle_size_mm: number or null).
 * App v1.0.0 can't save anything else. Mirrors normalizeScan in src/lib/materialUtils.ts.
 */
function normalize(r: Record<string, unknown>) {
  const rawType = toText(r.material_type)?.toLowerCase();
  const type = rawType === "hook" ? "needle" : rawType === "resin" ? "other" : MATERIAL_TYPES.find((t) => t === rawType) ?? null;
  const weight = toText(r.yarn_weight)?.toLowerCase();
  const size = toText(r.needle_size_mm)?.match(/^(\d{1,3}(?:[.,]\d+)?)\s*(?:mm)?$/i);
  // The size suggested on a yarn label isn't a fact about the yarn.
  const sized = type === null || type === "needle";
  return {
    brand: toText(r.brand),
    name: type === null || type === "yarn" ? toText(r.name) : null,
    color_name: toText(r.color_name),
    color_code: toText(r.color_code),
    material_type: type,
    fiber_content: toText(r.fiber_content),
    yarn_weight: YARN_WEIGHTS.find((w) => w.toLowerCase() === weight || w.toLowerCase().replace(/ \(\d\)$/, "") === weight) ?? null,
    needle_size_mm: sized && size ? Number(size[1].replace(",", ".")) : null,
    needle_size_us: sized ? toText(r.needle_size_us) : null,
  };
}

const ALLOWED_ORIGINS = ["https://getcraftfolio.com", "https://www.getcraftfolio.com"];

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  };
}

Deno.serve(async (req: Request) => {
  const cors = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }

  try {
    // Verify JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify(EMPTY_RESULT), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify(EMPTY_RESULT), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const { image_base64, mime_type } = await req.json();
    if (
      typeof image_base64 !== "string" || image_base64.length === 0 ||
      image_base64.length > MAX_BASE64_LENGTH || !ALLOWED_MIME_TYPES.includes(mime_type)
    ) {
      return new Response(JSON.stringify(EMPTY_RESULT), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    // Scanning is a Pro feature with a daily cap. Both are enforced here, not just in the app.
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: profile } = await admin.from("users").select("is_paid").eq("id", user.id).maybeSingle();
    const { data: withinLimit, error: limitError } = profile?.is_paid === true
      ? await admin.rpc("consume_scan", { p_user_id: user.id, p_daily_limit: DAILY_SCAN_LIMIT })
      : { data: false, error: null };
    if (limitError) console.error("consume_scan failed:", limitError.message);
    if (!withinLimit) {
      return new Response(JSON.stringify(EMPTY_RESULT), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 1024,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: mime_type,
                  data: image_base64,
                },
              },
              {
                type: "text",
                text: `You are analyzing a photo of a craft material label (yarn, thread, fabric, etc). Extract the following information if visible:

- brand: The manufacturer or brand name
- name: The yarn's product name or line, without the brand (e.g. "Rios" on a Malabrigo label, "220 Superwash" on a Cascade label). Not the color, fiber or weight category. Only include if this is yarn.
- color_name: The color name or colorway
- color_code: The manufacturer's color code or number (e.g. DMC #321, color number)
- material_type: One of "yarn", "thread/floss", "needle", "fabric", or "other"
- fiber_content: The fiber composition (e.g. "100% merino wool", "80% acrylic 20% wool")
- yarn_weight: The yarn weight category. Must be one of: "Lace (0)", "Fingering (1)", "Sport (2)", "DK (3)", "Worsted (4)", "Aran (5)", "Bulky (6)", "Super Bulky (7)", "Jumbo (8)". Only include if this is yarn.
- needle_size_mm: Recommended needle/hook size in millimeters (number only)
- needle_size_us: Recommended needle/hook size in US sizing (e.g. "US 7")

DO NOT extract: price, barcode numbers, care/washing symbols, retailer information, promotional text, recycling fees, or any unrelated numbers.

Return ONLY a JSON object with these fields. Use null for any field you cannot confidently identify. Do not include any text outside the JSON object.`,
              },
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      console.error("Anthropic API error:", response.status, errBody);
      return new Response(JSON.stringify(EMPTY_RESULT), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const data = await response.json();
    const text = data?.content?.[0]?.text ?? "";
    // Omit response body from logs in production

    // Extract JSON from response (handle markdown code blocks)
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return new Response(JSON.stringify(EMPTY_RESULT), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const parsed = JSON.parse(jsonMatch[0]);

    const result = normalize(parsed);

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch {
    return new Response(JSON.stringify(EMPTY_RESULT), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
