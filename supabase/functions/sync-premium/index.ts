import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Sets users.is_paid after confirming the purchase with RevenueCat. Called two ways:
//   - by the app, with the user's session, right after a purchase or restore;
//   - by RevenueCat's webhook, which also covers app versions that never call this.
// The request body is never trusted: it only says which account to look up. That is why this runs
// with verify_jwt off. It can only ever upgrade an account that RevenueCat says has paid.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const REVENUECAT_API_KEY = Deno.env.get("REVENUECAT_API_KEY") ?? "";
const ENTITLEMENT_ID = "premium";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Throws when RevenueCat can't answer, so a webhook delivery gets retried. */
async function hasEntitlement(userId: string): Promise<boolean> {
  if (!REVENUECAT_API_KEY) throw new Error("REVENUECAT_API_KEY is not set");
  const res = await fetch(
    `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
    { headers: { Authorization: `Bearer ${REVENUECAT_API_KEY}` } },
  );
  if (!res.ok) throw new Error(`RevenueCat lookup failed: ${res.status}`);
  const entitlement = (await res.json())?.subscriber?.entitlements?.[ENTITLEMENT_ID];
  if (!entitlement) return false;
  // Lifetime purchases have no expiry date.
  return entitlement.expires_date === null || new Date(entitlement.expires_date) > new Date();
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  try {
    let candidates: unknown[] = [];
    const token = req.headers.get("Authorization")?.replace(/^Bearer /i, "");
    const user = token ? (await admin.auth.getUser(token)).data.user : null;
    if (user) {
      candidates = [user.id];
    } else {
      const event = (await req.json().catch(() => null))?.event;
      candidates = [event?.app_user_id, ...(event?.transferred_to ?? [])];
    }
    const ids = candidates
      .filter((id): id is string => typeof id === "string" && UUID.test(id))
      .slice(0, 5);
    if (ids.length === 0) return reply(200, { is_paid: false });

    // Only look up real accounts that aren't already marked paid.
    const { data: rows, error } = await admin.from("users").select("id, is_paid").in("id", ids);
    if (error) throw error;

    let isPaid = false;
    for (const row of rows ?? []) {
      if (!row.is_paid) {
        if (!(await hasEntitlement(row.id))) continue;
        const { error: updateError } = await admin
          .from("users").update({ is_paid: true }).eq("id", row.id);
        if (updateError) throw updateError;
      }
      isPaid = true;
    }
    return reply(200, user ? { is_paid: isPaid } : { ok: true });
  } catch (err) {
    console.error("sync-premium error:", err);
    return reply(500, { error: "Could not verify purchase" });
  }
});
