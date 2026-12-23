import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const REVENUECAT_API_KEY = Deno.env.get("REVENUECAT_API_KEY") ?? "";

const ENTITLEMENT_ID = "premium";
const DAILY_SCAN_LIMIT = 50;
const MAX_BASE64_LENGTH = 7_000_000; // ~5 MB image; the app sends well under 1 MB
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Asks RevenueCat directly, so a client can't claim a purchase it didn't make. */
async function hasEntitlement(userId: string): Promise<boolean> {
  if (!REVENUECAT_API_KEY) {
    console.error("REVENUECAT_API_KEY is not set; cannot verify purchases");
    return false;
  }
  const res = await fetch(
    `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
    { headers: { Authorization: `Bearer ${REVENUECAT_API_KEY}` } },
  );
  if (!res.ok) {
    console.error("RevenueCat lookup failed:", res.status);
    return false;
  }
  const entitlement = (await res.json())?.subscriber?.entitlements?.[ENTITLEMENT_ID];
  if (!entitlement) return false;
  // Lifetime purchases have no expiry date.
  return entitlement.expires_date === null || new Date(entitlement.expires_date) > new Date();
}

const EMPTY_RESULT = {
  brand: null,
  color_name: null,
  color_code: null,
  material_type: null,
  fiber_content: null,
  yarn_weight: null,
  needle_size_mm: null,
  needle_size_us: null,
};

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
    let isPaid = profile?.is_paid === true;
    if (!isPaid && await hasEntitlement(user.id)) {
      isPaid = true;
      await admin.from("users").update({ is_paid: true }).eq("id", user.id);
    }
    const { data: withinLimit, error: limitError } = isPaid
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

    const result = {
      brand: parsed.brand ?? null,
      color_name: parsed.color_name ?? null,
      color_code: parsed.color_code ?? null,
      material_type: parsed.material_type ?? null,
      fiber_content: parsed.fiber_content ?? null,
      yarn_weight: parsed.yarn_weight ?? null,
      needle_size_mm: parsed.needle_size_mm ?? null,
      needle_size_us: parsed.needle_size_us ?? null,
    };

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
