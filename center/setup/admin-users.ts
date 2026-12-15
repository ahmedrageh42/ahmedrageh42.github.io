// Edge Function: admin-users
// Creates / manages app users with the service role, so the browser never
// needs a secret key. Every action except "bootstrap" requires the caller to
// hold the "users" permission (or be a manager) in their own center.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const EMAIL_DOMAIN = "users.service-center.app";
const ROLES = ["manager", "supervisor", "reception", "technician", "cashier", "wash"];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (msg: string, status = 400) => json({ error: msg }, status);

const cleanUsername = (u: unknown) => String(u ?? "").trim().toLowerCase();
const validUsername = (u: string) => /^[a-z0-9._]{3,30}$/.test(u);
const validPassword = (p: unknown) => typeof p === "string" && p.length >= 6;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Method not allowed", 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail("طلب غير صالح"); }
  const action = String(body.action ?? "");

  // ---------------------------------------------------------------- first run
  if (action === "bootstrap_status") {
    const { count } = await admin.from("centers").select("id", { count: "exact", head: true });
    return json({ needsSetup: (count ?? 0) === 0 });
  }
  if (action === "bootstrap") {
    const { count } = await admin.from("centers").select("id", { count: "exact", head: true });
    if ((count ?? 0) > 0) return fail("تم إعداد النظام من قبل", 403);
    const username = cleanUsername(body.username);
    if (!validUsername(username)) return fail("اسم المستخدم: حروف إنجليزية وأرقام فقط (3 أحرف على الأقل)");
    if (!validPassword(body.password)) return fail("كلمة المرور 6 أحرف على الأقل");
    const centerName = String(body.center_name ?? "").trim() || "مركز الخدمة";
    const fullName = String(body.full_name ?? "").trim() || "المدير";

    const { data: u, error: ue } = await admin.auth.admin.createUser({
      email: `${username}@${EMAIL_DOMAIN}`, password: String(body.password), email_confirm: true,
    });
    if (ue) return fail(ue.message);
    const { data: c, error: ce } = await admin.from("centers").insert({
      name: centerName, settings: { appName: centerName },
    }).select().single();
    if (ce) { await admin.auth.admin.deleteUser(u.user.id); return fail(ce.message); }
    const { error: pe } = await admin.from("profiles").insert({
      id: u.user.id, center_id: c.id, username, full_name: fullName, role: "manager", perms: {},
    });
    if (pe) { await admin.auth.admin.deleteUser(u.user.id); await admin.from("centers").delete().eq("id", c.id); return fail(pe.message); }
    return json({ ok: true });
  }

  // ---------------------------------------------------------------- a new center asks to subscribe (activated later by the platform owner)
  if (action === "register") {
    const username = cleanUsername(body.username);
    if (!validUsername(username)) return fail("اسم المستخدم: حروف إنجليزية وأرقام فقط (3 أحرف على الأقل)");
    if (!validPassword(body.password)) return fail("كلمة المرور 6 أحرف على الأقل");
    const centerName = String(body.center_name ?? "").trim().slice(0, 80);
    const ownerName = String(body.owner_name ?? "").trim().slice(0, 80);
    const ownerPhone = String(body.owner_phone ?? "").replace(/\D/g, "").slice(0, 15);
    if (centerName.length < 2 || ownerName.length < 2 || ownerPhone.length < 8) return fail("اكتب اسم المركز واسمك ورقم الموبايل");
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count: recent } = await admin.from("centers").select("id", { count: "exact", head: true }).eq("status", "pending").gte("created_at", since);
    if ((recent ?? 0) >= 5) return fail("طلبات كثيرة الآن، حاول بعد ساعة", 429);
    const { data: exists } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
    if (exists) return fail("اسم المستخدم مستخدم من قبل، اختر اسماً آخر");
    const { data: u, error: ue } = await admin.auth.admin.createUser({ email: `${username}@${EMAIL_DOMAIN}`, password: String(body.password), email_confirm: true });
    if (ue) return fail(ue.message);
    const { data: c, error: ce } = await admin.from("centers").insert({
      name: centerName, status: "pending", owner_name: ownerName, owner_phone: ownerPhone, settings: { appName: centerName, phone: ownerPhone },
    }).select().single();
    if (ce) { await admin.auth.admin.deleteUser(u.user.id); return fail(ce.message); }
    const { error: pe } = await admin.from("profiles").insert({ id: u.user.id, center_id: c.id, username, full_name: ownerName, role: "manager", perms: {} });
    if (pe) { await admin.auth.admin.deleteUser(u.user.id); await admin.from("centers").delete().eq("id", c.id); return fail(pe.message); }
    return json({ ok: true });
  }

  // ---------------------------------------------------------------- caller check
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who, error: we } = await admin.auth.getUser(token);
  if (we || !who?.user) return fail("غير مسجل الدخول", 401);
  const { data: me } = await admin.from("profiles").select("*").eq("id", who.user.id).single();
  if (!me || !me.active) return fail("الحساب غير مفعل", 403);
  const { data: myCenter } = await admin.from("centers").select("status").eq("id", me.center_id).single();
  if (myCenter?.status !== "active") return fail("المركز غير مفعل بعد", 403);
  const canManage = me.role === "manager" || me.perms?.users === true;
  if (!canManage) return fail("ليس لديك صلاحية إدارة المستخدمين", 403);

  const target = async (id: unknown) => {
    const { data } = await admin.from("profiles").select("*").eq("id", String(id ?? "")).eq("center_id", me.center_id).single();
    return data;
  };

  if (action === "create") {
    const username = cleanUsername(body.username);
    if (!validUsername(username)) return fail("اسم المستخدم: حروف إنجليزية وأرقام فقط (3 أحرف على الأقل)");
    if (!validPassword(body.password)) return fail("كلمة المرور 6 أحرف على الأقل");
    const role = ROLES.includes(String(body.role)) ? String(body.role) : "reception";
    if (role === "manager" && me.role !== "manager") return fail("فقط المدير يضيف مديراً", 403);
    const { data: exists } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
    if (exists) return fail("اسم المستخدم مستخدم من قبل");
    const { data: u, error: ue } = await admin.auth.admin.createUser({
      email: `${username}@${EMAIL_DOMAIN}`, password: String(body.password), email_confirm: true,
    });
    if (ue) return fail(ue.message);
    const { error: pe } = await admin.from("profiles").insert({
      id: u.user.id, center_id: me.center_id, username,
      full_name: String(body.full_name ?? username).trim() || username,
      role, perms: typeof body.perms === "object" && body.perms ? body.perms : {},
    });
    if (pe) { await admin.auth.admin.deleteUser(u.user.id); return fail(pe.message); }
    return json({ ok: true, id: u.user.id });
  }

  if (action === "set_password") {
    const t = await target(body.user_id);
    if (!t) return fail("المستخدم غير موجود", 404);
    if (t.role === "manager" && me.role !== "manager") return fail("لا يمكن تعديل حساب المدير", 403);
    if (!validPassword(body.password)) return fail("كلمة المرور 6 أحرف على الأقل");
    const { error } = await admin.auth.admin.updateUserById(t.id, { password: String(body.password) });
    if (error) return fail(error.message);
    return json({ ok: true });
  }

  if (action === "set_active") {
    const t = await target(body.user_id);
    if (!t) return fail("المستخدم غير موجود", 404);
    if (t.id === me.id) return fail("لا يمكنك إيقاف حسابك");
    if (t.role === "manager" && me.role !== "manager") return fail("لا يمكن تعديل حساب المدير", 403);
    const active = body.active === true;
    await admin.auth.admin.updateUserById(t.id, { ban_duration: active ? "none" : "876000h" });
    const { error } = await admin.from("profiles").update({ active }).eq("id", t.id);
    if (error) return fail(error.message);
    return json({ ok: true });
  }

  if (action === "update") {
    const t = await target(body.user_id);
    if (!t) return fail("المستخدم غير موجود", 404);
    if ((t.role === "manager" || body.role === "manager") && me.role !== "manager") return fail("فقط المدير يعدل صلاحيات المدير", 403);
    if (t.id === me.id && body.role && body.role !== me.role) return fail("لا يمكنك تغيير دورك بنفسك");
    const patch: Record<string, unknown> = {};
    if (body.full_name) patch.full_name = String(body.full_name).trim();
    if (body.role && ROLES.includes(String(body.role))) patch.role = String(body.role);
    if (body.perms && typeof body.perms === "object") patch.perms = body.perms;
    const { error } = await admin.from("profiles").update(patch).eq("id", t.id);
    if (error) return fail(error.message);
    return json({ ok: true });
  }

  return fail("إجراء غير معروف");
});
