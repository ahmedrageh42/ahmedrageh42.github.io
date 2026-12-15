// Edge Function: ask
// Answers an Arabic question about the caller's own center, from a compact data summary (public.ai_context).
// Uses the center's own Claude API key, stored write-only in public.app_secrets.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(token);
  if (!who?.user) return json({ error: "غير مسجل الدخول" }, 401);
  const { data: me } = await admin.from("profiles").select("center_id,role,perms,active").eq("id", who.user.id).single();
  if (!me?.active) return json({ error: "الحساب غير مفعل" }, 403);
  const { data: c } = await admin.from("centers").select("status").eq("id", me.center_id).single();
  if (c?.status !== "active") return json({ error: "المركز غير مفعل" }, 403);
  if (!(me.role === "manager" || (me.perms?.reports && me.perms?.prices_view))) return json({ error: "هذه الميزة للمدير ومن له صلاحية التقارير" }, 403);

  const { question } = await req.json().catch(() => ({}));
  const q = String(question ?? "").trim().slice(0, 600);
  if (q.length < 3) return json({ error: "اكتب سؤالك" }, 400);

  const { data: key } = await admin.from("app_secrets").select("value").eq("name", `anthropic_key:${me.center_id}`).maybeSingle();
  if (!key?.value) return json({ error: "أضف مفتاح Claude API من الإعدادات أولاً" }, 400);
  const { data: ctx, error: ce } = await admin.rpc("ai_context", { p_center: me.center_id });
  if (ce) return json({ error: ce.message }, 500);

  const system = `أنت مساعد مالي وتشغيلي لمركز صيانة وغسيل سيارات في مصر. أجب بالعربية الفصحى البسيطة، بإيجاز ووضوح، وابدأ بالرقم أو النتيجة.
اعتمد فقط على البيانات التالية (JSON) للمركز. المبالغ بالجنيه المصري. إذا لم تكفِ البيانات للإجابة قل ذلك صراحةً ولا تخمّن أرقاماً.
يمكنك اقتراح خطوة عملية واحدة في النهاية إذا كانت مفيدة. لا تستخدم جداول Markdown كبيرة.
البيانات:
${JSON.stringify(ctx)}`;

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key.value, "anthropic-version": "2026-10-21", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 1200, system, messages: [{ role: "user", content: q }] }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = out?.error?.message ?? `HTTP ${r.status}`;
    return json({ error: r.status === 401 ? "مفتاح Claude API غير صحيح" : `تعذر الرد: ${msg}` }, 502);
  }
  const text = (out.content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("\n").trim();
  return json({ answer: text || "لم يصل رد" });
});
