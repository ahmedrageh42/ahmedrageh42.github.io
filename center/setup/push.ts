// Edge Function: push
// Called by the database (pg_net) for every new notification row.
// Sends a Web Push message to every subscribed device of the users who may see it.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("no", { status: 405 });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // keys live in public.app_secrets (no access for anon/authenticated; the service role reads them)
  const { data: sec } = await admin.from("app_secrets").select("name,value");
  const S = Object.fromEntries((sec ?? []).map((r) => [r.name, r.value]));
  if (!S.push_secret || req.headers.get("x-push-secret") !== S.push_secret) return new Response("forbidden", { status: 401 });
  const { id } = await req.json().catch(() => ({}));
  if (!id) return new Response("bad", { status: 400 });
  const { data: n } = await admin.from("notifications").select("*").eq("id", id).single();
  if (!n) return new Response("missing", { status: 404 });

  // who may see it
  let userIds: string[] = [];
  if (!n.center_id) {
    const { data } = await admin.from("platform_admins").select("user_id");
    userIds = (data ?? []).map((r) => r.user_id);
  } else {
    const { data } = await admin.from("profiles").select("id,role,perms,active").eq("center_id", n.center_id).eq("active", true);
    userIds = (data ?? []).filter((p) => !n.perm || p.role === "manager" || p.perms?.[n.perm] === true).map((p) => p.id);
  }
  if (!userIds.length) return Response.json({ sent: 0 });
  const { data: subs } = await admin.from("push_subs").select("*").in("user_id", userIds);
  if (!subs?.length) return Response.json({ sent: 0 });

  webpush.setVapidDetails("mailto:ahmedrageh42@gmail.com", S.vapid_public, S.vapid_private);
  const payload = JSON.stringify({ title: n.title, body: n.body ?? "", url: n.url ?? "", tag: n.kind });
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subs").delete().eq("id", s.id);
      else console.error("push failed", code, (e as Error).message);
    }
  }));
  return Response.json({ sent });
});
