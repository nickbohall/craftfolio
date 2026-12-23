import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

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
    // Verify JWT using the user's token
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing authorization" }),
        { status: 401, headers: { ...cors, "Content-Type": "application/json" } }
      );
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        { status: 401, headers: { ...cors, "Content-Type": "application/json" } }
      );
    }

    const userId = user.id;

    // Use service role client for admin operations
    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Delete stored photos first: once the account is gone nothing points at them.
    // Files live in a flat folder per user: project-photos/<userId>/<file>.
    const bucket = adminClient.storage.from("project-photos");
    while (true) {
      const { data: files, error: listError } = await bucket.list(userId, { limit: 100 });
      if (listError) throw listError;
      if (!files || files.length === 0) break;
      const { data: removed, error: removeError } = await bucket.remove(
        files.map((f: { name: string }) => `${userId}/${f.name}`),
      );
      if (removeError) throw removeError;
      if (!removed || removed.length === 0) throw new Error("Could not remove stored photos");
    }

    // Delete in dependency order: join tables first, then parents

    // 1. Get all project IDs for this user
    const { data: projects } = await adminClient
      .from("projects")
      .select("id")
      .eq("user_id", userId);

    const projectIds = (projects ?? []).map((p: { id: string }) => p.id);

    if (projectIds.length > 0) {
      // 2. Delete project_photos for user's projects
      await adminClient
        .from("project_photos")
        .delete()
        .in("project_id", projectIds);

      // 3. Delete project_materials for user's projects
      await adminClient
        .from("project_materials")
        .delete()
        .in("project_id", projectIds);
    }

    // 4. Delete projects
    await adminClient
      .from("projects")
      .delete()
      .eq("user_id", userId);

    // 5. Delete materials
    await adminClient
      .from("materials")
      .delete()
      .eq("user_id", userId);

    // 6. Delete user row
    await adminClient
      .from("users")
      .delete()
      .eq("id", userId);

    // 7. Delete auth user via admin API
    const { error: deleteAuthError } = await adminClient.auth.admin.deleteUser(userId);
    if (deleteAuthError) {
      throw deleteAuthError;
    }

    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { ...cors, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("delete-account error:", err);
    return new Response(
      JSON.stringify({ success: false, error: "Internal error" }),
      { status: 500, headers: { ...cors, "Content-Type": "application/json" } }
    );
  }
});
