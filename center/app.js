// =====================================================================
// مركز الخدمة — Service Center App (Phase 1)
// Vanilla JS + Supabase. RTL Arabic, dark mode, roles & permissions.
// =====================================================================
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const CFG = window.APP_CONFIG || {};
const sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "sc_auth" },
});
const EMAIL_DOMAIN = "users.service-center.app";
const PAGE = 40;

// ---------------------------------------------------------------- constants
const DEFAULT_SETTINGS = {
  appName: "مركز الخدمة",
  phone: "",
  address: "",
  currency: "ج.م",
  receiptNote: "شكراً لزيارتكم",
  sections: { maint: "الصيانة", wash: "الغسيل والعناية" },
  labels: { phase: "المرحلة", building: "العمارة", floor: "الدور", apartment: "الشقة" },
  payMethods: [
    { id: "cash", label: "كاش" },
    { id: "vodafone_cash", label: "فودافون كاش" },
    { id: "instapay", label: "إنستاباي" },
    { id: "bank", label: "تحويل بنكي" },
  ],
};

const STATUS = {
  new: "جديد",
  in_progress: "قيد التنفيذ",
  pending_approval: "بانتظار الاعتماد",
  approved: "معتمد",
  rejected: "مرفوض",
  delivered: "تم التسليم",
  cancelled: "ملغي",
};
const OPEN_STATUSES = ["new", "in_progress", "pending_approval", "rejected"];
const LOCKED = ["approved", "delivered", "cancelled"];
const KINDS = { service: "خدمة", part: "قطعة غيار", labor: "مصنعية", other: "أخرى" };

const PERMS = [
  ["customers_view", "عرض العملاء والسيارات"],
  ["customers_edit", "إضافة وتعديل العملاء والسيارات"],
  ["jobs_create", "إنشاء أوامر شغل"],
  ["jobs_edit", "تعديل أوامر الشغل (بنود، فني، ملاحظات)"],
  ["jobs_approve", "اعتماد / رفض / إلغاء أوامر الشغل"],
  ["prices_view", "رؤية الأسعار والإجماليات"],
  ["payments", "التحصيل والمدفوعات"],
  ["reports", "التقارير"],
  ["delete", "حذف السجلات (تذهب للسلة)"],
  ["photos_delete", "حذف الصور"],
  ["settings", "الإعدادات والخدمات والفنيين"],
  ["users", "المستخدمين والصلاحيات"],
  ["trash", "السلة (استعادة وحذف نهائي)"],
  ["audit", "سجل التعديلات"],
];
const ROLES = {
  manager: { label: "مدير", perms: PERMS.map((p) => p[0]) },
  supervisor: { label: "مشرف", perms: ["customers_view", "customers_edit", "jobs_create", "jobs_edit", "jobs_approve", "prices_view", "payments", "reports", "delete", "photos_delete"] },
  reception: { label: "استقبال", perms: ["customers_view", "customers_edit", "jobs_create", "jobs_edit", "prices_view", "payments"] },
  technician: { label: "فني", perms: ["customers_view", "jobs_edit"] },
  cashier: { label: "كاشير", perms: ["customers_view", "prices_view", "payments", "reports"] },
  wash: { label: "مشرف غسيل", perms: ["customers_view", "customers_edit", "jobs_create", "jobs_edit", "prices_view", "payments"] },
};
const TABLES = {
  customers: "العملاء", cars: "السيارات", job_orders: "أوامر الشغل", job_items: "بنود أوامر الشغل",
  job_photos: "الصور", payments: "المدفوعات", services: "الخدمات", technicians: "الفنيين",
  profiles: "المستخدمين", centers: "الإعدادات",
};
const ACTIONS = { INSERT: "إضافة", UPDATE: "تعديل", DELETE: "حذف نهائي", DELETE_SOFT: "حذف (للسلة)", RESTORE: "استعادة", STATUS: "تغيير الحالة" };
const FIELD_LABELS = {
  name: "الاسم", phone: "الهاتف", phone2: "هاتف 2", phase: "المرحلة", building: "العمارة", floor: "الدور",
  apartment: "الشقة", address_text: "العنوان", notes: "ملاحظات", plate: "اللوحة", make: "الماركة", model: "الموديل",
  year: "السنة", color: "اللون", vin: "الشاسيه", odometer: "العداد", status: "الحالة", section: "القسم",
  description: "البيان", qty: "الكمية", unit_price: "السعر", unit_cost: "التكلفة", discount: "الخصم",
  amount: "المبلغ", method: "طريقة الدفع", complaint: "الشكوى", technician_name: "الفني", technician_id: "الفني",
  price: "السعر", active: "مفعل", role: "الدور", perms: "الصلاحيات", full_name: "الاسم", loyalty_card: "كارت الولاء",
  review_note: "سبب الرفض/ملاحظة", deleted_at: "تاريخ الحذف", car_id: "السيارة", customer_id: "العميل", settings: "الإعدادات",
};

// ---------------------------------------------------------------- icons
const I = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  jobs: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.5 3.3-5.5 6.5-5.5s5.9 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  back: '<path d="m9 6 6 6-6 6"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  chat: '<path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.2A8.5 8.5 0 1 1 21 12z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/>',
  car: '<path d="M5 16v3M19 16v3M3 16h18v-4l-2-5H5l-2 5z"/><circle cx="7.5" cy="13" r="1"/><circle cx="16.5" cy="13" r="1"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z"/><path d="M14.5 6.5 17 4l3 3-2.5 2.5"/>',
};
const icon = (n, extra = "") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${I[n]}</svg>`;

// ---------------------------------------------------------------- state
const S = {
  me: null, center: null, settings: { ...DEFAULT_SETTINGS }, techs: [], services: [], people: {},
  acts: {}, jobsFilter: { status: "open", section: "all", q: "" }, lastSection: localStorage.getItem("sc_section") || "maint",
};

// ---------------------------------------------------------------- utils
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (n) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const money = (n) => `${num(n)} ${esc(S.settings.currency)}`;
const can = (p) => S.me && (S.me.role === "manager" || S.me.perms?.[p] === true);
const sec = (s) => esc(S.settings.sections?.[s] || s);
const lbl = (k) => esc(S.settings.labels?.[k] || DEFAULT_SETTINGS.labels[k]);
const person = (id) => esc(S.people[id] || "—");
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const normAr = (t) => String(t || "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ـ/g, "").replace(/[\s\-_/.]+/g, "").toLowerCase();
const safeQ = (q) => String(q || "").replace(/[,()*%\\:"]/g, " ").trim();
const payLabel = (id) => esc(S.settings.payMethods.find((m) => m.id === id)?.label || id);
const fmtDate = (d, time = true) => {
  if (!d) return "";
  const x = new Date(d);
  const o = { day: "numeric", month: "short" };
  if (x.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
  let s = x.toLocaleDateString("ar-EG-u-nu-latn", o);
  if (time) s += " " + x.toLocaleTimeString("ar-EG-u-nu-latn", { hour: "numeric", minute: "2-digit" });
  return s;
};
const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const statusBadge = (s) => `<span class="badge st-${s}">${STATUS[s] || s}</span>`;
const secBadge = (s) => `<span class="badge sec-${s}">${sec(s)}</span>`;
const addrLine = (c) => [
  c.phase && `${lbl("phase")} ${esc(c.phase)}`, c.building && `${lbl("building")} ${esc(c.building)}`,
  c.floor && `${lbl("floor")} ${esc(c.floor)}`, c.apartment && `${lbl("apartment")} ${esc(c.apartment)}`,
  c.address_text && esc(c.address_text),
].filter(Boolean).join(" · ");
const carLine = (c) => [c.plate && `<b>${esc(c.plate)}</b>`, esc([c.make, c.model].filter(Boolean).join(" ")), c.year && esc(c.year), c.color && esc(c.color)].filter(Boolean).join(" · ");
const waPhone = (p) => {
  let d = String(p || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("01") && d.length === 11) d = "2" + d;
  else if (d.startsWith("1") && d.length === 10) d = "20" + d;
  return d;
};

function toast(msg, err = false) {
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : "");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), err ? 4200 : 2400);
}
function errMsg(e) {
  const m = e?.message || String(e);
  if (/row-level security|permission denied/i.test(m)) return "ليس لديك صلاحية لهذا الإجراء";
  if (/foreign key/i.test(m)) return "لا يمكن الحذف لوجود بيانات مرتبطة (مثل أوامر شغل)";
  if (/Failed to fetch|NetworkError/i.test(m)) return "لا يوجد اتصال بالإنترنت";
  if (/Invalid login/i.test(m)) return "اسم المستخدم أو كلمة المرور غير صحيحة";
  return m;
}
const fail = (e) => { console.error(e); toast(errMsg(e), true); };
async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}
async function fetchAll(build, max = 20000) {
  const out = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

// ---------------------------------------------------------------- modal
let modalActs = null;
function modal({ title, body, submit = "حفظ", danger = false, onSubmit, acts = {}, wide = false, noForm = false }) {
  closeModal();
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.id = "modal";
  ov.innerHTML = `<div class="sheet" ${wide ? 'style="max-width:760px"' : ""}>
    <div class="sheet-h"><h2>${title}</h2><button class="icon-btn" data-act="close">${icon("x")}</button></div>
    ${noForm ? body : `<form novalidate>${body}
      ${onSubmit ? `<button class="btn ${danger ? "danger" : "primary"} block" type="submit">${submit}</button>` : ""}</form>`}
  </div>`;
  modalActs = { close: closeModal, ...acts };
  ov.addEventListener("click", (e) => { if (e.target === ov) closeModal(); });
  document.body.appendChild(ov);
  const form = $("form", ov);
  if (form && onSubmit) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $('button[type="submit"]', form);
      btn.disabled = true;
      try { await onSubmit(new FormData(form), form); } catch (er) { fail(er); } finally { btn.disabled = false; }
    });
  }
  const first = $("input:not([type=hidden]):not([type=checkbox]),textarea", ov);
  if (first && matchMedia("(min-width:700px)").matches) first.focus();
  return ov;
}
function closeModal() { $("#modal")?.remove(); modalActs = null; }
// stacked on top of any open sheet, so it never closes the form behind it
function confirmBox(text, { ok = "تأكيد", danger = true } = {}) {
  return new Promise((res) => {
    const ov = document.createElement("div");
    ov.className = "overlay";
    ov.style.zIndex = 70;
    ov.innerHTML = `<div class="sheet" style="max-width:420px"><p style="margin:4px 0 16px;font-size:16px">${text}</p>
      <div class="btns"><button class="btn ${danger ? "danger" : "primary"}" style="flex:1" data-c="1">${ok}</button>
      <button class="btn" style="flex:1" data-c="0">رجوع</button></div></div>`;
    ov.addEventListener("click", (e) => {
      const b = e.target.closest("[data-c]");
      if (!b && e.target !== ov) return;
      e.stopPropagation();
      ov.remove();
      res(b?.dataset.c === "1");
    });
    document.body.appendChild(ov);
  });
}
const field = (name, label, val = "", { type = "text", req = false, ph = "", attrs = "" } = {}) =>
  `<div class="field"><label>${label}${req ? " *" : ""}</label>${
    type === "textarea"
      ? `<textarea class="input" name="${name}" placeholder="${esc(ph)}" ${attrs}>${esc(val)}</textarea>`
      : `<input class="input" name="${name}" type="${type}" value="${esc(val)}" placeholder="${esc(ph)}" ${req ? "required" : ""} ${type === "number" ? 'inputmode="decimal" step="any"' : ""} ${attrs}>`
  }</div>`;
const selectField = (name, label, opts, val = "", attrs = "") =>
  `<div class="field"><label>${label}</label><select class="input" name="${name}" ${attrs}>${opts
    .map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val ?? "") ? "selected" : ""}>${esc(l)}</option>`)
    .join("")}</select></div>`;
const fdObj = (fd) => {
  const o = {};
  for (const [k, v] of fd.entries()) o[k] = typeof v === "string" ? v.trim() : v;
  return o;
};
const nul = (v) => (v === "" || v === undefined ? null : v);
const numOrNull = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));

// global click dispatcher
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const inModal = el.closest("#modal");
  const fn = inModal ? modalActs?.[el.dataset.act] : S.acts[el.dataset.act];
  if (fn) { e.preventDefault(); Promise.resolve(fn(el, e)).catch(fail); }
});

// =====================================================================
// Boot & auth
// =====================================================================
const app = $("#app");

async function boot() {
  if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.startsWith("__")) {
    app.innerHTML = `<div class="login"><div class="box card"><h3>التطبيق لم يُربط بقاعدة البيانات بعد</h3><p class="muted">أضف رابط ومفتاح Supabase في ملف config.js</p></div></div>`;
    return;
  }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  try {
    await loadContext(session.user.id);
  } catch (e) {
    fail(e);
    return showLogin(errMsg(e));
  }
  renderShell();
  route();
}

async function loadContext(uid) {
  const me = await q(sb.from("profiles").select("*").eq("id", uid).maybeSingle());
  if (!me || !me.active) {
    await sb.auth.signOut();
    throw new Error("الحساب غير مفعل. تواصل مع المدير.");
  }
  S.me = me;
  S.center = await q(sb.from("centers").select("*").single());
  applySettings();
  const [techs, services, people] = await Promise.all([
    q(sb.from("technicians").select("*").is("deleted_at", null).order("name")),
    q(sb.from("services").select("*").is("deleted_at", null).order("sort").order("name")),
    q(sb.from("profiles").select("id,full_name")),
  ]);
  S.techs = techs; S.services = services;
  S.people = Object.fromEntries(people.map((p) => [p.id, p.full_name]));
}
function applySettings() {
  const st = S.center?.settings || {};
  S.settings = {
    ...DEFAULT_SETTINGS, ...st,
    labels: { ...DEFAULT_SETTINGS.labels, ...(st.labels || {}) },
    sections: { ...DEFAULT_SETTINGS.sections, ...(st.sections || {}) },
    payMethods: st.payMethods?.length ? st.payMethods : DEFAULT_SETTINGS.payMethods,
  };
  document.title = S.settings.appName;
}

async function showLogin(msg = "") {
  S.me = null;
  const last = localStorage.getItem("sc_user") || "";
  app.innerHTML = `<div class="login"><div class="box">
    <div class="logo">${icon("wrench")}</div>
    <h2 style="text-align:center;margin:0 0 4px">${esc(localStorage.getItem("sc_appname") || "مركز الخدمة")}</h2>
    <p class="muted" style="text-align:center;margin:0 0 18px">تسجيل الدخول</p>
    <form class="card" id="loginForm">
      ${field("username", "اسم المستخدم", last, { req: true, attrs: 'autocapitalize="none" autocomplete="username" dir="ltr"' })}
      ${field("password", "كلمة المرور", "", { type: "password", req: true, attrs: 'autocomplete="current-password" dir="ltr"' })}
      ${msg ? `<p style="color:var(--bad);margin:0 0 10px">${esc(msg)}</p>` : ""}
      <button class="btn primary block" type="submit">دخول</button>
    </form>
    <div id="setupLink" style="text-align:center"></div>
  </div></div>`;
  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = fdObj(new FormData(e.target));
    const btn = $("button[type=submit]", e.target);
    btn.disabled = true;
    try {
      const username = f.username.toLowerCase();
      const { data, error } = await sb.auth.signInWithPassword({ email: `${username}@${EMAIL_DOMAIN}`, password: f.password });
      if (error) throw error;
      localStorage.setItem("sc_user", username);
      await loadContext(data.user.id);
      localStorage.setItem("sc_appname", S.settings.appName);
      if (!location.hash || location.hash === "#/") location.hash = "#/home";
      renderShell(); route();
    } catch (er) { fail(er); } finally { btn.disabled = false; }
  });
  try {
    const { data } = await sb.functions.invoke("admin-users", { body: { action: "bootstrap_status" } });
    if (data?.needsSetup) {
      $("#setupLink").innerHTML = `<button class="btn ghost" id="setupBtn">أول تشغيل؟ أنشئ حساب المدير</button>`;
      $("#setupBtn").onclick = showSetup;
    }
  } catch { /* ignore */ }
}

function showSetup() {
  modal({
    title: "إعداد النظام لأول مرة",
    body: `${field("center_name", "اسم المركز", "مركز الخدمة", { req: true })}
      ${field("full_name", "اسمك", "", { req: true })}
      ${field("username", "اسم المستخدم (حروف إنجليزية وأرقام)", "admin", { req: true, attrs: 'dir="ltr" autocapitalize="none"' })}
      ${field("password", "كلمة المرور (6 أحرف على الأقل)", "", { type: "password", req: true, attrs: 'dir="ltr"' })}`,
    submit: "إنشاء",
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const { data, error } = await sb.functions.invoke("admin-users", { body: { action: "bootstrap", ...f } });
      if (error || data?.error) throw new Error(data?.error || (await fnError(error)));
      closeModal();
      toast("تم الإعداد — سجّل الدخول الآن");
      localStorage.setItem("sc_user", f.username.toLowerCase());
      localStorage.setItem("sc_appname", f.center_name);
      showLogin();
    },
  });
}
async function fnError(error) {
  try { const b = await error.context.json(); return b.error || error.message; } catch { return error?.message || "خطأ"; }
}
async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) throw new Error(await fnError(error));
  if (data?.error) throw new Error(data.error);
  return data;
}

sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT" && S.me) showLogin(); });

// =====================================================================
// Shell & router
// =====================================================================
function renderShell() {
  const tabs = [
    ["home", "الرئيسية", "home"],
    ["jobs", "أوامر الشغل", "jobs"],
    can("customers_view") && ["customers", "العملاء", "users"],
    can("reports") && ["reports", "التقارير", "chart"],
    ["more", "المزيد", "more"],
  ].filter(Boolean);
  app.innerHTML = `
    <header class="topbar"><button class="back hidden" id="backBtn" aria-label="رجوع">${icon("back", 'width="22" height="22"')}</button>
      <h1 id="title"></h1><div id="topAction"></div></header>
    <main id="main"></main>
    <button class="fab hidden" id="fab">${icon("plus", 'width="20" height="20"')} أمر شغل</button>
    <nav class="nav">${tabs.map(([r, l, i]) => `<a href="#/${r}" data-tab="${r}">${icon(i)}<span>${l}</span>${r === "jobs" ? '<b class="badge-dot hidden" id="pendDot"></b>' : ""}</a>`).join("")}</nav>`;
  $("#backBtn").onclick = () => (history.length > 1 ? history.back() : (location.hash = "#/home"));
  $("#fab").onclick = () => (location.hash = "#/new");
  refreshPendingDot();
}
async function refreshPendingDot() {
  if (!can("jobs_approve")) return;
  try {
    const { count } = await sb.from("job_orders").select("id", { count: "exact", head: true }).eq("status", "pending_approval").is("deleted_at", null);
    const d = $("#pendDot");
    if (d) { d.textContent = count; d.classList.toggle("hidden", !count); }
  } catch { /* ignore */ }
}

function page(title, { back = false, action = "", fab = false } = {}) {
  $("#title").textContent = title;
  $("#backBtn").classList.toggle("hidden", !back);
  $("#topAction").innerHTML = action;
  $("#fab").classList.toggle("hidden", !(fab && can("jobs_create")));
  S.acts = {};
  window.scrollTo(0, 0);
  const m = $("#main");
  m.innerHTML = '<div class="loader"></div>';
  return m;
}

const ROUTES = [
  [/^home$/, viewHome], [/^jobs$/, viewJobs], [/^job\/([\w-]+)$/, viewJob], [/^new$/, viewNewJob],
  [/^customers$/, viewCustomers], [/^customer\/([\w-]+)$/, viewCustomer], [/^reports$/, viewReports],
  [/^more$/, viewMore], [/^settings$/, viewSettings], [/^services$/, viewServices], [/^techs$/, viewTechs],
  [/^users$/, viewUsers], [/^trash$/, viewTrash], [/^audit$/, viewAudit],
];
function parseHash() {
  const h = location.hash.replace(/^#\/?/, "");
  const [path, qs] = h.split("?");
  return { path: path || "home", params: Object.fromEntries(new URLSearchParams(qs || "")) };
}
async function route() {
  if (!S.me) return;
  closeModal();
  const { path, params } = parseHash();
  $$(".nav a").forEach((a) => a.classList.toggle("on", path.startsWith(a.dataset.tab) || (a.dataset.tab === "jobs" && path.startsWith("job")) || (a.dataset.tab === "customers" && path.startsWith("customer"))));
  for (const [re, fn] of ROUTES) {
    const m = path.match(re);
    if (m) {
      try { await fn(m[1], params); } catch (e) { fail(e); $("#main").innerHTML = `<div class="empty">${esc(errMsg(e))}</div>`; }
      return;
    }
  }
  location.hash = "#/home";
}
window.addEventListener("hashchange", route);

// =====================================================================
// Search (customers by name / phone / plate)
// =====================================================================
async function searchCustomers(text, limit = 25) {
  const raw = safeQ(text);
  if (!raw) return [];
  const n = normAr(raw);
  const digits = raw.replace(/\D/g, "");
  const ors = [`name_norm.ilike.*${n}*`];
  if (digits.length >= 3) ors.push(`phone.ilike.*${digits}*`, `phone2.ilike.*${digits}*`);
  const [byCust, byCar] = await Promise.all([
    q(sb.from("customers").select("id").is("deleted_at", null).or(ors.join(",")).limit(limit)),
    q(sb.from("cars").select("customer_id").is("deleted_at", null).ilike("plate_norm", `%${n}%`).limit(limit)),
  ]);
  const ids = [...new Set([...byCust.map((c) => c.id), ...byCar.map((c) => c.customer_id)])].slice(0, limit);
  if (!ids.length) return [];
  return q(sb.from("customers").select("*, cars(id,plate,make,model,year,color,deleted_at)").in("id", ids).order("name"));
}
const customerRow = (c, act = "openCustomer") => {
  const cars = (c.cars || []).filter((x) => !x.deleted_at);
  return `<div class="row" data-act="${act}" data-id="${c.id}">
    <div class="main"><div class="t">${esc(c.name)}</div>
      <div class="s"><span dir="ltr">${esc(c.phone || "")}</span>${c.phone && addrLine(c) ? " · " : ""}${addrLine(c)}</div>
      ${cars.length ? `<div class="s">${icon("car", 'width="14" height="14" style="vertical-align:-2px"')} ${cars.map((x) => esc(x.plate || [x.make, x.model].filter(Boolean).join(" ") || "سيارة")).join(" ، ")}</div>` : ""}
    </div></div>`;
};

// =====================================================================
// Home
// =====================================================================
async function viewHome() {
  const m = page(S.settings.appName, { fab: true });
  const today = startOfDay().toISOString();
  const showMoney = can("prices_view");
  const [todayJobs, open, pend, paidToday] = await Promise.all([
    q(sb.from("job_orders").select("id,section", { count: "exact" }).is("deleted_at", null).gte("created_at", today)),
    q(sb.from("jobs_v").select("*").is("deleted_at", null).in("status", ["new", "in_progress", "pending_approval"]).order("created_at", { ascending: false }).limit(30)),
    can("jobs_approve") ? sb.from("job_orders").select("id", { count: "exact", head: true }).eq("status", "pending_approval").is("deleted_at", null).then((r) => r.count || 0) : 0,
    can("payments") ? q(sb.from("payments").select("amount").is("deleted_at", null).gte("created_at", today)) : [],
  ]);
  const maintToday = todayJobs.filter((j) => j.section === "maint").length;
  const collected = paidToday.reduce((s, p) => s + Number(p.amount), 0);
  m.innerHTML = `
    <div class="search">${icon("search")}<input class="input" id="homeSearch" placeholder="ابحث بالاسم أو رقم التليفون أو رقم اللوحة" autocomplete="off"></div>
    <div id="homeResults"></div>
    <div class="stats">
      <div class="stat brand" data-act="go" data-to="#/jobs"><div class="l">أوامر اليوم</div><div class="v num">${todayJobs.length}</div><div class="small muted">${sec("maint")} ${maintToday} · ${sec("wash")} ${todayJobs.length - maintToday}</div></div>
      <div class="stat" data-act="go" data-to="#/jobs"><div class="l">جارية الآن</div><div class="v num">${open.length}</div></div>
      ${can("jobs_approve") ? `<div class="stat warn" data-act="pend"><div class="l">بانتظار اعتمادك</div><div class="v num">${pend}</div></div>` : ""}
      ${can("payments") ? `<div class="stat ok"><div class="l">تم تحصيله اليوم</div><div class="v num">${num(collected)}</div><div class="small muted">${esc(S.settings.currency)}</div></div>` : ""}
    </div>
    <div class="card-title"><h3>الأوامر الجارية</h3><a href="#/jobs" class="small">عرض الكل</a></div>
    <div class="list">${open.length ? open.map((j) => jobRow(j, showMoney)).join("") : '<div class="empty">لا توجد أوامر جارية</div>'}</div>`;
  S.acts.go = (el) => (location.hash = el.dataset.to);
  S.acts.pend = () => { S.jobsFilter.status = "pending_approval"; location.hash = "#/jobs"; };
  S.acts.openJob = (el) => (location.hash = `#/job/${el.dataset.id}`);
  S.acts.openCustomer = (el) => (location.hash = `#/customer/${el.dataset.id}`);
  const inp = $("#homeSearch");
  inp.addEventListener("input", debounce(async () => {
    const box = $("#homeResults");
    if (!inp.value.trim()) return (box.innerHTML = "");
    try {
      const res = await searchCustomers(inp.value);
      box.innerHTML = `<div class="list" style="margin-bottom:14px">${res.length ? res.map((c) => customerRow(c)).join("") : '<div class="empty">لا توجد نتائج</div>'}</div>`;
    } catch (e) { fail(e); }
  }));
  refreshPendingDot();
}

const jobRow = (j, showMoney = can("prices_view")) => `
  <div class="row" data-act="openJob" data-id="${j.id}">
    <div class="main">
      <div class="t"><span class="num">#${j.number}</span> · ${esc(j.plate || j.customer_name)}</div>
      <div class="s">${esc(j.customer_name)}${j.make ? " · " + esc([j.make, j.model].filter(Boolean).join(" ")) : ""}${j.tech ? " · " + esc(j.tech) : ""}</div>
      <div class="s">${fmtDate(j.created_at)}</div>
    </div>
    <div class="end">${statusBadge(j.status)}<div style="margin-top:5px">${secBadge(j.section)}</div>
      ${showMoney ? `<div class="small num" style="margin-top:4px;font-weight:700">${money(j.total)}</div>${Number(j.balance) > 0.009 && !["cancelled", "rejected"].includes(j.status) ? `<div class="small num" style="color:var(--bad)">متبقي ${num(j.balance)}</div>` : ""}` : ""}
    </div>
  </div>`;

// =====================================================================
// Jobs list
// =====================================================================
async function viewJobs(_, params) {
  const m = page("أوامر الشغل", { fab: true });
  const F = S.jobsFilter;
  if (params.status) F.status = params.status;
  const chips = [["open", "الجارية"], ["all", "الكل"], ["pending_approval", "بانتظار الاعتماد"], ["approved", "معتمد"], ["rejected", "مرفوض"], ["delivered", "تم التسليم"], ["unpaid", "عليها متبقي"], ["cancelled", "ملغي"]];
  m.innerHTML = `
    <div class="search">${icon("search")}<input class="input" id="jq" value="${esc(F.q)}" placeholder="رقم الأمر أو اللوحة أو اسم العميل" autocomplete="off"></div>
    <div class="seg" style="margin-bottom:10px">${[["all", "الكل"], ["maint", sec("maint")], ["wash", sec("wash")]].map(([v, l]) => `<button data-act="sec" data-v="${v}" class="${F.section === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="chips">${chips.map(([v, l]) => `<button class="chip ${F.status === v ? "on" : ""}" data-act="st" data-v="${v}">${l}</button>`).join("")}</div>
    <div class="list" id="jobList"></div>
    <div style="text-align:center;margin-top:12px"><button class="btn hidden" id="moreBtn" data-act="more">تحميل المزيد</button></div>`;
  let offset = 0;
  const load = async (reset = true) => {
    if (reset) { offset = 0; $("#jobList").innerHTML = '<div class="loader"></div>'; }
    let qy = sb.from("jobs_v").select("*").is("deleted_at", null).order("created_at", { ascending: false }).range(offset, offset + PAGE - 1);
    if (F.section !== "all") qy = qy.eq("section", F.section);
    if (F.status === "open") qy = qy.in("status", OPEN_STATUSES);
    else if (F.status === "unpaid") qy = qy.gt("balance", 0.009).not("status", "in", "(cancelled,rejected)");
    else if (F.status !== "all") qy = qy.eq("status", F.status);
    const t = safeQ(F.q);
    if (t) {
      if (/^\d+$/.test(t) && t.length <= 7) qy = qy.or(`number.eq.${t},customer_phone.ilike.*${t}*`);
      else qy = qy.or(`customer_name.ilike.*${t}*,plate.ilike.*${t}*`);
    }
    const rows = await q(qy);
    const list = $("#jobList");
    if (reset) list.innerHTML = "";
    list.insertAdjacentHTML("beforeend", rows.map((j) => jobRow(j)).join(""));
    if (reset && !rows.length) list.innerHTML = '<div class="empty">لا توجد أوامر</div>';
    offset += rows.length;
    $("#moreBtn").classList.toggle("hidden", rows.length < PAGE);
  };
  S.acts.sec = (el) => { F.section = el.dataset.v; $$("[data-act=sec]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.st = (el) => { F.status = el.dataset.v; $$("[data-act=st]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.more = () => load(false);
  S.acts.openJob = (el) => (location.hash = `#/job/${el.dataset.id}`);
  $("#jq").addEventListener("input", debounce((e) => { F.q = e.target.value; load(); }, 350));
  await load();
}

// =====================================================================
// Customers
// =====================================================================
async function viewCustomers() {
  if (!can("customers_view")) throw new Error("ليس لديك صلاحية عرض العملاء");
  const m = page("العملاء", {
    fab: true,
    action: can("customers_edit") ? `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} عميل</button>` : "",
  });
  m.innerHTML = `<div class="search">${icon("search")}<input class="input" id="cq" placeholder="الاسم أو التليفون أو رقم اللوحة" autocomplete="off"></div>
    <div class="chips" id="phaseChips"></div>
    <div class="list" id="cl"></div>
    <div style="text-align:center;margin-top:12px"><button class="btn hidden" id="moreBtn" data-act="more">تحميل المزيد</button></div>`;
  let offset = 0, phase = "";
  const load = async (reset = true) => {
    const t = $("#cq").value;
    const list = $("#cl");
    if (t.trim()) {
      const rows = await searchCustomers(t, 60);
      list.innerHTML = rows.length ? rows.map((c) => customerRow(c)).join("") : '<div class="empty">لا توجد نتائج</div>';
      $("#moreBtn").classList.add("hidden");
      return;
    }
    if (reset) { offset = 0; list.innerHTML = '<div class="loader"></div>'; }
    let qy = sb.from("customers").select("*, cars(id,plate,make,model,deleted_at)").is("deleted_at", null).order("created_at", { ascending: false }).range(offset, offset + PAGE - 1);
    if (phase) qy = qy.eq("phase", phase);
    const rows = await q(qy);
    if (reset) list.innerHTML = rows.length ? "" : '<div class="empty">لا يوجد عملاء بعد</div>';
    list.insertAdjacentHTML("beforeend", rows.map((c) => customerRow(c)).join(""));
    offset += rows.length;
    $("#moreBtn").classList.toggle("hidden", rows.length < PAGE);
  };
  // phase filter chips (distinct phases)
  q(sb.from("customers").select("phase").is("deleted_at", null).not("phase", "is", null).limit(2000)).then((r) => {
    const ph = [...new Set(r.map((x) => x.phase).filter(Boolean))].sort();
    if (ph.length) $("#phaseChips").innerHTML = [["", "الكل"], ...ph.map((p) => [p, `${S.settings.labels.phase} ${p}`])].map(([v, l]) => `<button class="chip ${v === phase ? "on" : ""}" data-act="phase" data-v="${esc(v)}">${esc(l)}</button>`).join("");
  }).catch(() => {});
  S.acts.phase = (el) => { phase = el.dataset.v; $$("[data-act=phase]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.more = () => load(false);
  S.acts.openCustomer = (el) => (location.hash = `#/customer/${el.dataset.id}`);
  S.acts.add = () => customerModal(null, (c) => (location.hash = `#/customer/${c.id}`));
  $("#cq").addEventListener("input", debounce(() => load().catch(fail), 350));
  await load();
}

function customerModal(c, onSaved) {
  const isNew = !c;
  c = c || {};
  modal({
    title: isNew ? "عميل جديد" : "تعديل بيانات العميل",
    body: `${field("name", "اسم العميل", c.name, { req: true })}
      <div class="grid2">${field("phone", "رقم التليفون", c.phone, { type: "tel", attrs: 'dir="ltr" inputmode="tel"' })}${field("phone2", "رقم آخر", c.phone2, { type: "tel", attrs: 'dir="ltr" inputmode="tel"' })}</div>
      <div class="grid4">${field("phase", lbl("phase"), c.phase)}${field("building", lbl("building"), c.building)}${field("floor", lbl("floor"), c.floor)}${field("apartment", lbl("apartment"), c.apartment)}</div>
      ${field("address_text", "العنوان / وصف المكان (كتابة حرة)", c.address_text, { type: "textarea", ph: "مثال: كمبوند ... بجوار ... — لو مفيش أرقام محددة" })}
      <div class="grid2">${field("loyalty_card", "رقم كارت الولاء (اختياري)", c.loyalty_card)}</div>
      ${field("notes", "ملاحظات", c.notes, { type: "textarea" })}
      ${isNew ? `<div class="divider"></div><h3 style="margin:0 0 10px;font-size:15px">سيارة العميل (اختياري)</h3>
        <div class="grid2">${field("car_plate", "رقم اللوحة", "")}${field("car_make", "الماركة", "")}${field("car_model", "الموديل", "")}${field("car_color", "اللون", "")}</div>` : ""}`,
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      if (!f.name) throw new Error("اكتب اسم العميل");
      const rec = {
        name: f.name, phone: nul(f.phone), phone2: nul(f.phone2), phase: nul(f.phase), building: nul(f.building),
        floor: nul(f.floor), apartment: nul(f.apartment), address_text: nul(f.address_text), loyalty_card: nul(f.loyalty_card), notes: nul(f.notes),
      };
      if (isNew && rec.phone) {
        const dup = await q(sb.from("customers").select("id,name").is("deleted_at", null).or(`phone.eq.${safeQ(rec.phone)},phone2.eq.${safeQ(rec.phone)}`).limit(1));
        if (dup.length && !(await confirmBox(`الرقم مسجل باسم «${esc(dup[0].name)}». إضافة عميل جديد بنفس الرقم؟`, { ok: "إضافة", danger: false }))) return;
      }
      let saved;
      if (isNew) {
        saved = await q(sb.from("customers").insert(rec).select().single());
        if (f.car_plate || f.car_make || f.car_model) {
          const car = await q(sb.from("cars").insert({ customer_id: saved.id, plate: nul(f.car_plate), make: nul(f.car_make), model: nul(f.car_model), color: nul(f.car_color) }).select().single());
          saved.cars = [car];
        } else saved.cars = [];
      } else saved = await q(sb.from("customers").update(rec).eq("id", c.id).select().single());
      closeModal();
      toast("تم الحفظ");
      onSaved?.(saved);
    },
  });
}

function carModal(car, customerId, onSaved) {
  const isNew = !car?.id;
  car = car || {};
  modal({
    title: isNew ? "سيارة جديدة" : "تعديل السيارة",
    body: `<div class="grid2">${field("plate", "رقم اللوحة", car.plate, { ph: "مثال: ص ب ر 1234" })}${field("make", "الماركة", car.make)}
      ${field("model", "الموديل", car.model)}${field("year", "سنة الصنع", car.year, { type: "number" })}
      ${field("color", "اللون", car.color)}${field("odometer", "العداد (كم)", car.odometer, { type: "number" })}</div>
      ${field("vin", "رقم الشاسيه", car.vin, { attrs: 'dir="ltr"' })}${field("notes", "ملاحظات", car.notes, { type: "textarea" })}`,
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const rec = { plate: nul(f.plate), make: nul(f.make), model: nul(f.model), year: numOrNull(f.year), color: nul(f.color), odometer: numOrNull(f.odometer), vin: nul(f.vin), notes: nul(f.notes) };
      if (!rec.plate && !rec.make && !rec.model) throw new Error("اكتب رقم اللوحة أو الماركة");
      if (rec.plate) {
        let dq = sb.from("cars").select("id, customers(name)").is("deleted_at", null).eq("plate_norm", normAr(rec.plate)).limit(1);
        if (!isNew) dq = dq.neq("id", car.id);
        const dup = await q(dq);
        if (dup.length && !(await confirmBox(`اللوحة مسجلة من قبل للعميل «${esc(dup[0].customers?.name || "")}». متابعة؟`, { ok: "متابعة", danger: false }))) return;
      }
      const saved = isNew
        ? await q(sb.from("cars").insert({ ...rec, customer_id: customerId }).select().single())
        : await q(sb.from("cars").update(rec).eq("id", car.id).select().single());
      closeModal(); toast("تم الحفظ"); onSaved?.(saved);
    },
  });
}

async function viewCustomer(id) {
  const m = page("العميل", { back: true, fab: false });
  const [c, cars, jobs] = await Promise.all([
    q(sb.from("customers").select("*").eq("id", id).single()),
    q(sb.from("cars").select("*").eq("customer_id", id).is("deleted_at", null).order("created_at")),
    q(sb.from("jobs_v").select("*").eq("customer_id", id).is("deleted_at", null).order("created_at", { ascending: false }).limit(200)),
  ]);
  const showMoney = can("prices_view");
  const valid = jobs.filter((j) => !["cancelled", "rejected"].includes(j.status));
  const spent = valid.reduce((s, j) => s + Number(j.total), 0);
  const due = valid.reduce((s, j) => s + Math.max(0, Number(j.balance)), 0);
  const wa = waPhone(c.phone);
  m.innerHTML = `
    ${c.deleted_at ? '<div class="card" style="background:var(--bad-soft);color:var(--bad)">هذا العميل في السلة</div>' : ""}
    <div class="card">
      <div class="card-title"><h3 style="font-size:18px">${esc(c.name)}</h3>
        ${can("customers_edit") ? `<button class="icon-btn" data-act="edit">${icon("edit")}</button>` : ""}</div>
      ${c.phone ? `<div class="btns" style="margin-bottom:10px"><a class="btn sm" href="tel:${esc(c.phone)}">${icon("phone", 'width="16" height="16"')} <span dir="ltr">${esc(c.phone)}</span></a>
        ${wa ? `<a class="btn sm" target="_blank" href="https://wa.me/${wa}">${icon("chat", 'width="16" height="16"')} واتساب</a>` : ""}
        ${c.phone2 ? `<a class="btn sm" href="tel:${esc(c.phone2)}" dir="ltr">${esc(c.phone2)}</a>` : ""}</div>` : ""}
      ${addrLine(c) ? `<div class="small">${addrLine(c)}</div>` : ""}
      ${c.loyalty_card ? `<div class="small muted">كارت الولاء: ${esc(c.loyalty_card)}</div>` : ""}
      ${c.notes ? `<div class="small muted" style="margin-top:6px">${esc(c.notes)}</div>` : ""}
    </div>
    ${showMoney ? `<div class="stats">
      <div class="stat"><div class="l">عدد الزيارات</div><div class="v num">${valid.length}</div></div>
      <div class="stat brand"><div class="l">إجمالي التعامل</div><div class="v num">${num(spent)}</div></div>
      <div class="stat ${due > 0 ? "bad" : "ok"}"><div class="l">المتبقي عليه</div><div class="v num">${num(due)}</div></div>
      <div class="stat"><div class="l">آخر زيارة</div><div class="v" style="font-size:15px">${jobs[0] ? fmtDate(jobs[0].created_at, false) : "—"}</div></div>
    </div>` : ""}
    <div class="card">
      <div class="card-title"><h3>السيارات (${cars.length})</h3>${can("customers_edit") ? `<button class="btn sm" data-act="addCar">${icon("plus", 'width="15" height="15"')} سيارة</button>` : ""}</div>
      <div class="list">${cars.length ? cars.map((x) => `<div class="row" data-act="car" data-id="${x.id}" style="box-shadow:none">
        ${icon("car", 'width="22" height="22" style="color:var(--muted)"')}<div class="main"><div class="t">${carLine(x) || "سيارة"}</div>
        <div class="s">${x.odometer ? `العداد ${num(x.odometer)} كم · ` : ""}${jobs.filter((j) => j.car_id === x.id).length} زيارة</div></div>
        ${can("jobs_create") ? `<button class="btn sm primary" data-act="newJobCar" data-id="${x.id}">أمر شغل</button>` : ""}</div>`).join("") : '<div class="muted small">لا توجد سيارات</div>'}</div>
    </div>
    <div class="card-title"><h3>سجل أوامر الشغل</h3>${can("jobs_create") ? `<button class="btn sm primary" data-act="newJob">${icon("plus", 'width="15" height="15"')} أمر شغل</button>` : ""}</div>
    <div class="list">${jobs.length ? jobs.map((j) => jobRow(j, showMoney)).join("") : '<div class="empty">لا توجد أوامر</div>'}</div>
    ${can("delete") && !c.deleted_at ? `<div style="margin-top:22px;text-align:center"><button class="btn danger sm" data-act="del">${icon("trash", 'width="15" height="15"')} حذف العميل</button></div>` : ""}`;
  S.acts.edit = () => customerModal(c, () => viewCustomer(id));
  S.acts.addCar = () => carModal(null, id, () => viewCustomer(id));
  S.acts.car = (el, e) => {
    if (e.target.closest("[data-act=newJobCar]")) return;
    const car = cars.find((x) => x.id === el.dataset.id);
    carActions(car, () => viewCustomer(id), jobs.filter((j) => j.car_id === car.id));
  };
  S.acts.newJobCar = (el) => (location.hash = `#/new?customer=${id}&car=${el.dataset.id}`);
  S.acts.newJob = () => (location.hash = `#/new?customer=${id}`);
  S.acts.openJob = (el) => (location.hash = `#/job/${el.dataset.id}`);
  S.acts.del = async () => {
    if (!(await confirmBox(`حذف العميل «${esc(c.name)}»؟ سيذهب للسلة ويمكن للمدير استعادته.`, { ok: "حذف" }))) return;
    await q(sb.from("customers").update({ deleted_at: new Date().toISOString() }).eq("id", id));
    toast("تم النقل للسلة"); location.hash = "#/customers";
  };
}

function carActions(car, refresh, carJobs) {
  const showMoney = can("prices_view");
  const total = carJobs.filter((j) => !["cancelled", "rejected"].includes(j.status)).reduce((s, j) => s + Number(j.total), 0);
  modal({
    title: carLine(car) || "سيارة", noForm: true, wide: true,
    body: `<dl class="kv">${car.vin ? `<dt>الشاسيه</dt><dd dir="ltr">${esc(car.vin)}</dd>` : ""}${car.odometer ? `<dt>العداد</dt><dd>${num(car.odometer)} كم</dd>` : ""}
        <dt>الزيارات</dt><dd>${carJobs.length}</dd>${showMoney ? `<dt>إجمالي التعامل</dt><dd>${money(total)}</dd>` : ""}</dl>
      ${car.notes ? `<p class="small muted">${esc(car.notes)}</p>` : ""}
      <div class="btns" style="margin:12px 0">${can("customers_edit") ? `<button class="btn sm" data-act="editCar">${icon("edit", 'width="15" height="15"')} تعديل</button>` : ""}
        ${can("delete") ? `<button class="btn sm danger" data-act="delCar">${icon("trash", 'width="15" height="15"')} حذف</button>` : ""}</div>
      <h3 style="font-size:15px">سجل الصيانة والغسيل</h3>
      <div class="list">${carJobs.length ? carJobs.map((j) => jobRow(j, showMoney)).join("") : '<div class="muted small">لا يوجد</div>'}</div>`,
    acts: {
      editCar: () => carModal(car, car.customer_id, refresh),
      delCar: async () => {
        if (!(await confirmBox("حذف السيارة؟ ستذهب للسلة.", { ok: "حذف" }))) return;
        await q(sb.from("cars").update({ deleted_at: new Date().toISOString() }).eq("id", car.id));
        closeModal(); toast("تم الحذف"); refresh();
      },
      openJob: (el) => { closeModal(); location.hash = `#/job/${el.dataset.id}`; },
    },
  });
}

// =====================================================================
// New job order
// =====================================================================
async function viewNewJob(_, params) {
  if (!can("jobs_create")) throw new Error("ليس لديك صلاحية إنشاء أوامر شغل");
  const m = page("أمر شغل جديد", { back: true });
  const st = { section: S.lastSection, customer: null, carId: params.car || null, picks: new Set() };
  if (params.customer) {
    st.customer = await q(sb.from("customers").select("*, cars(*)").eq("id", params.customer).single());
  }
  const render = () => {
    const cars = (st.customer?.cars || []).filter((x) => !x.deleted_at);
    if (st.customer && !st.carId && cars.length === 1) st.carId = cars[0].id;
    const techs = S.techs.filter((t) => t.active && (!t.section || t.section === st.section));
    const svcs = S.services.filter((s) => s.active && s.section === st.section);
    m.innerHTML = `
      <div class="card"><h3>القسم</h3><div class="seg">${["maint", "wash"].map((s) => `<button data-act="sec" data-v="${s}" class="${st.section === s ? "on" : ""}">${sec(s)}</button>`).join("")}</div></div>
      <div class="card"><div class="card-title"><h3>العميل</h3>${st.customer ? `<button class="btn sm ghost" data-act="clearCust">تغيير</button>` : ""}</div>
        ${st.customer ? `<div class="t" style="font-weight:700">${esc(st.customer.name)}</div><div class="small muted"><span dir="ltr">${esc(st.customer.phone || "")}</span> ${addrLine(st.customer)}</div>
          <div class="divider"></div><h3>السيارة</h3>
          <div class="list">${cars.map((x) => `<label class="check"><input type="radio" name="car" value="${x.id}" ${st.carId === x.id ? "checked" : ""}> ${carLine(x) || "سيارة"}</label>`).join("") || '<div class="muted small">لا توجد سيارات مسجلة</div>'}</div>
          ${can("customers_edit") ? `<button class="btn sm" style="margin-top:8px" data-act="addCar">${icon("plus", 'width="15" height="15"')} سيارة جديدة</button>` : ""}`
        : `<div class="search">${icon("search")}<input class="input" id="custQ" placeholder="ابحث بالاسم أو التليفون أو اللوحة" autocomplete="off"></div>
          <div class="list" id="custRes"></div>
          ${can("customers_edit") ? `<button class="btn block" style="margin-top:10px" data-act="newCust">${icon("plus", 'width="16" height="16"')} عميل جديد</button>` : ""}`}
      </div>
      ${st.customer ? `<form class="card" id="jobForm">
        <h3>التفاصيل</h3>
        <div class="grid2">${field("odometer", "العداد (كم)", "", { type: "number" })}
          ${selectField("technician_id", "الفني (اختياري)", [["", "— بدون —"], ...techs.map((t) => [t.id, t.name])])}</div>
        ${field("technician_name", "أو اكتب اسم الفني", "", { ph: "لو الفني غير موجود في القائمة" })}
        ${field("complaint", st.section === "maint" ? "شكوى العميل / المطلوب" : "المطلوب", "", { type: "textarea" })}
        ${svcs.length ? `<h3 style="margin-top:6px">اختيار سريع للخدمات</h3><div class="chips" style="flex-wrap:wrap">${svcs.map((s) => `<button type="button" class="chip ${st.picks.has(s.id) ? "on" : ""}" data-act="pick" data-id="${s.id}">${esc(s.name)}${s.price != null && can("prices_view") ? ` · ${num(s.price)}` : ""}</button>`).join("")}</div>` : ""}
        <button class="btn primary block" type="submit" style="margin-top:8px">إنشاء أمر الشغل</button>
      </form>` : ""}`;
    $$("input[name=car]", m).forEach((r) => r.addEventListener("change", () => (st.carId = r.value)));
    const inp = $("#custQ");
    if (inp) {
      inp.focus();
      inp.addEventListener("input", debounce(async () => {
        const box = $("#custRes");
        if (!inp.value.trim()) return (box.innerHTML = "");
        const res = await searchCustomers(inp.value).catch((e) => (fail(e), []));
        box.innerHTML = res.length ? res.map((c) => customerRow(c, "selCust")).join("") : '<div class="muted small" style="padding:8px">لا توجد نتائج — أضف عميلاً جديداً</div>';
        S._res = res;
      }));
    }
    const form = $("#jobForm");
    if (form) form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("button[type=submit]", form); btn.disabled = true;
      try {
        const f = fdObj(new FormData(form));
        const job = await q(sb.from("job_orders").insert({
          section: st.section, customer_id: st.customer.id, car_id: st.carId, odometer: numOrNull(f.odometer),
          technician_id: nul(f.technician_id), technician_name: nul(f.technician_name), complaint: nul(f.complaint),
        }).select().single());
        const items = S.services.filter((s) => st.picks.has(s.id)).map((s) => ({ job_id: job.id, kind: "service", service_id: s.id, description: s.name, qty: 1, unit_price: s.price || 0 }));
        if (items.length) await q(sb.from("job_items").insert(items));
        if (job.odometer && st.carId) sb.from("cars").update({ odometer: job.odometer }).eq("id", st.carId).then(() => {});
        localStorage.setItem("sc_section", st.section); S.lastSection = st.section;
        toast(`تم إنشاء أمر الشغل #${job.number}`);
        location.replace(`#/job/${job.id}`);
      } catch (er) { fail(er); btn.disabled = false; }
    });
  };
  S.acts.sec = (el) => { st.section = el.dataset.v; st.picks.clear(); render(); };
  S.acts.selCust = async (el) => { st.customer = await q(sb.from("customers").select("*, cars(*)").eq("id", el.dataset.id).single()); st.carId = null; render(); };
  S.acts.clearCust = () => { st.customer = null; st.carId = null; render(); };
  S.acts.pick = (el) => { const id = el.dataset.id; st.picks.has(id) ? st.picks.delete(id) : st.picks.add(id); el.classList.toggle("on"); };
  S.acts.newCust = () => customerModal(null, (c) => { st.customer = c; st.carId = c.cars?.[0]?.id || null; render(); });
  S.acts.addCar = () => carModal(null, st.customer.id, async (car) => { st.customer.cars = [...(st.customer.cars || []), car]; st.carId = car.id; render(); });
  render();
}

// =====================================================================
// Job order details
// =====================================================================
async function viewJob(id) {
  const m = page("أمر شغل", { back: true });
  const [j, items, photos, pays] = await Promise.all([
    q(sb.from("jobs_v").select("*").eq("id", id).single()),
    q(sb.from("job_items").select("*").eq("job_id", id).order("created_at")),
    q(sb.from("job_photos").select("*").eq("job_id", id).is("deleted_at", null).order("created_at")),
    can("payments") ? q(sb.from("payments").select("*").eq("job_id", id).is("deleted_at", null).order("created_at")) : Promise.resolve([]),
  ]);
  $("#title").textContent = `أمر شغل #${j.number}`;
  const showMoney = can("prices_view");
  const approver = can("jobs_approve");
  const locked = LOCKED.includes(j.status) && !approver;
  const canItems = can("jobs_edit") && !locked && !j.deleted_at;
  const canInfo = can("jobs_edit") && !locked && !j.deleted_at;

  // workflow buttons
  const wf = [];
  const s = j.status;
  if (!j.deleted_at) {
    if (s === "new" && can("jobs_edit")) wf.push(["in_progress", "بدء التنفيذ", "primary"]);
    if (["new", "in_progress"].includes(s) && can("jobs_edit") && !approver) wf.push(["pending_approval", "طلب اعتماد", "warn"]);
    if (["new", "in_progress", "pending_approval"].includes(s) && approver) { wf.push(["approved", "اعتماد", "ok"]); wf.push(["rejected", "رفض", "danger"]); }
    if (s === "pending_approval" && approver) wf.push(["in_progress", "إرجاع للتنفيذ", ""]);
    if (s === "rejected" && can("jobs_edit")) wf.push(["in_progress", "إعادة للتنفيذ", "primary"]);
    if (s === "approved" && can("jobs_edit")) wf.push(["delivered", "تسليم السيارة", "primary"]);
    if (["approved", "delivered", "cancelled"].includes(s) && approver) wf.push(["in_progress", "فتح للتعديل", ""]);
    if (!["delivered", "cancelled"].includes(s) && approver) wf.push(["cancelled", "إلغاء الأمر", "danger"]);
  }

  // photo urls
  let urls = {};
  if (photos.length) {
    const { data } = await sb.storage.from("photos").createSignedUrls(photos.map((p) => p.path), 3600);
    (data || []).forEach((d) => { if (d.signedUrl) urls[d.path] = d.signedUrl; });
  }
  const phTile = (p) => `<div class="ph" data-act="photo" data-id="${p.id}"><img loading="lazy" src="${esc(urls[p.path] || "")}" alt=""><span class="tag">${p.stage === "before" ? "قبل" : p.stage === "after" ? "بعد" : "أخرى"}</span></div>`;
  const wa = waPhone(j.customer_phone);

  m.innerHTML = `
    ${j.deleted_at ? '<div class="card" style="background:var(--bad-soft);color:var(--bad)">هذا الأمر في السلة</div>' : ""}
    <div class="card">
      <div class="card-title"><div style="display:flex;gap:6px;flex-wrap:wrap">${statusBadge(j.status)} ${secBadge(j.section)}</div>
        ${canInfo ? `<button class="icon-btn" data-act="editInfo">${icon("edit")}</button>` : ""}</div>
      <div style="font-weight:700;font-size:17px"><a href="#/customer/${j.customer_id}">${esc(j.customer_name)}</a></div>
      <div class="small">${j.plate || j.make ? icon("car", 'width="15" height="15" style="vertical-align:-3px"') + " " + carLine(j) : '<span class="muted">بدون سيارة محددة</span>'}</div>
      <div class="small muted">${[j.phase && `${lbl("phase")} ${esc(j.phase)}`, j.building && `${lbl("building")} ${esc(j.building)}`, j.floor && `${lbl("floor")} ${esc(j.floor)}`, j.apartment && `${lbl("apartment")} ${esc(j.apartment)}`].filter(Boolean).join(" · ")}</div>
      <div class="divider"></div>
      <dl class="kv">
        <dt>التاريخ</dt><dd>${fmtDate(j.created_at)}</dd>
        <dt>أنشأه</dt><dd>${person(j.created_by)}</dd>
        ${j.odometer ? `<dt>العداد</dt><dd class="num">${num(j.odometer)} كم</dd>` : ""}
        <dt>الفني</dt><dd>${esc(j.tech || "—")}</dd>
        ${j.reviewed_by ? `<dt>${j.status === "rejected" ? "رفضه" : "راجعه"}</dt><dd>${person(j.reviewed_by)} · ${fmtDate(j.reviewed_at)}</dd>` : ""}
        ${j.delivered_at ? `<dt>التسليم</dt><dd>${fmtDate(j.delivered_at)}</dd>` : ""}
      </dl>
      ${j.complaint ? `<div class="divider"></div><div class="small muted">المطلوب / الشكوى</div><div>${esc(j.complaint)}</div>` : ""}
      ${j.notes ? `<div class="small muted" style="margin-top:8px">ملاحظات</div><div>${esc(j.notes)}</div>` : ""}
      ${j.review_note ? `<div class="card" style="margin:10px 0 0;background:${j.status === "rejected" ? "var(--bad-soft)" : "var(--warn-soft)"};box-shadow:none;border:0"><b>ملاحظة المراجعة:</b> ${esc(j.review_note)}</div>` : ""}
      ${wf.length ? `<div class="btns" style="margin-top:14px">${wf.map(([v, l, c]) => `<button class="btn ${c}" data-act="status" data-v="${v}">${l}</button>`).join("")}</div>` : ""}
      ${locked ? '<p class="small muted" style="margin:10px 0 0">🔒 الأمر معتمد — التعديل يحتاج مدير أو مشرف</p>' : ""}
    </div>

    <div class="card">
      <div class="card-title"><h3>الخدمات وقطع الغيار</h3>${canItems ? `<button class="btn sm primary" data-act="addItem">${icon("plus", 'width="15" height="15"')} إضافة</button>` : ""}</div>
      ${items.length ? `<table class="items"><thead><tr><th>البيان</th><th>الكمية</th>${showMoney ? "<th>السعر</th><th style='text-align:end'>الإجمالي</th>" : ""}</tr></thead><tbody>
        ${items.map((it) => `<tr ${canItems ? `data-act="editItem" data-id="${it.id}" style="cursor:pointer"` : ""}>
          <td><div style="font-weight:600">${esc(it.description)}</div><div class="small muted">${KINDS[it.kind]}</div></td>
          <td class="num">${num(it.qty)}</td>${showMoney ? `<td class="num">${num(it.unit_price)}</td><td class="n num">${num(it.qty * it.unit_price)}</td>` : ""}</tr>`).join("")}
      </tbody></table>` : '<div class="muted small">لم تتم إضافة بنود بعد</div>'}
      ${showMoney ? `<div class="totals">
        <span class="muted">المجموع</span><span class="num">${money(j.subtotal)}</span>
        <span class="muted">الخصم ${canInfo ? `<button class="btn ghost sm" style="padding:0 6px" data-act="discount">تعديل</button>` : ""}</span><span class="num">${money(j.discount)}</span>
        <span class="g">الإجمالي</span><span class="g num">${money(j.total)}</span>
        <span class="muted">المدفوع</span><span class="num" style="color:var(--ok)">${money(j.paid)}</span>
        <span class="muted">المتبقي</span><span class="num" style="color:${Number(j.balance) > 0.009 ? "var(--bad)" : "var(--ok)"};font-weight:700">${money(j.balance)}</span>
        ${approver && Number(j.cost) > 0 ? `<span class="muted small">تكلفة القطع · الربح التقديري</span><span class="num small">${num(j.cost)} · ${num(j.total - j.cost)}</span>` : ""}
      </div>` : ""}
    </div>

    ${can("payments") ? `<div class="card">
      <div class="card-title"><h3>التحصيل</h3>${!j.deleted_at && j.status !== "cancelled" ? `<button class="btn sm ok" data-act="pay">${icon("plus", 'width="15" height="15"')} تحصيل</button>` : ""}</div>
      ${pays.length ? `<div class="list">${pays.map((p) => `<div class="row" style="box-shadow:none" data-act="payRow" data-id="${p.id}"><div class="main">
        <div class="t num">${money(p.amount)} · ${payLabel(p.method)}</div><div class="s">${fmtDate(p.created_at)} · ${person(p.created_by)}${p.notes ? " · " + esc(p.notes) : ""}</div></div></div>`).join("")}</div>` : '<div class="muted small">لا توجد مدفوعات</div>'}
    </div>` : ""}

    <div class="card">
      <div class="card-title"><h3>الصور (${photos.length})</h3></div>
      <div class="photos">
        ${photos.map(phTile).join("")}
        ${!j.deleted_at ? `<label class="ph add">${icon("camera", 'width="26" height="26"')}صور قبل<input type="file" accept="image/*" multiple hidden data-stage="before"></label>
        <label class="ph add">${icon("camera", 'width="26" height="26"')}صور بعد<input type="file" accept="image/*" multiple hidden data-stage="after"></label>` : ""}
      </div>
      <div id="upState" class="small muted" style="margin-top:8px"></div>
    </div>

    <div class="btns" style="justify-content:center">
      ${wa ? `<button class="btn" data-act="wa">${icon("chat", 'width="17" height="17"')} إرسال للعميل</button>` : ""}
      <button class="btn" data-act="print">${icon("print", 'width="17" height="17"')} طباعة</button>
      ${can("audit") ? `<button class="btn" data-act="history">${icon("history", 'width="17" height="17"')} سجل التعديلات</button>` : ""}
      ${can("delete") && !j.deleted_at ? `<button class="btn danger" data-act="del">${icon("trash", 'width="17" height="17"')} حذف</button>` : ""}
    </div>`;

  const reload = () => viewJob(id);

  // ------ actions
  S.acts.status = async (el) => {
    const to = el.dataset.v;
    let note = null;
    if (to === "rejected" || to === "cancelled") {
      return modal({
        title: to === "rejected" ? "رفض أمر الشغل" : "إلغاء أمر الشغل",
        body: field("note", to === "rejected" ? "سبب الرفض / المطلوب تعديله" : "سبب الإلغاء", "", { type: "textarea", req: true }),
        submit: to === "rejected" ? "رفض" : "إلغاء الأمر", danger: true,
        onSubmit: async (fd) => {
          note = fdObj(fd).note;
          if (!note) throw new Error("اكتب السبب");
          await q(sb.from("job_orders").update({ status: to, review_note: note }).eq("id", id));
          closeModal(); toast("تم"); refreshPendingDot(); reload();
        },
      });
    }
    if (to === "delivered" && showMoney && Number(j.balance) > 0.009 &&
        !(await confirmBox(`متبقي على العميل ${money(j.balance)}. تسليم السيارة على أي حال؟`, { ok: "تسليم", danger: false }))) return;
    const patch = { status: to };
    if (to === "approved" || to === "in_progress") patch.review_note = null;
    await q(sb.from("job_orders").update(patch).eq("id", id));
    toast(STATUS[to]); refreshPendingDot(); reload();
  };

  S.acts.editInfo = async () => {
    const cars = await q(sb.from("cars").select("*").eq("customer_id", j.customer_id).is("deleted_at", null));
    const techs = S.techs.filter((t) => t.active || t.id === j.technician_id);
    modal({
      title: "تعديل بيانات الأمر",
      body: `${selectField("section", "القسم", [["maint", S.settings.sections.maint], ["wash", S.settings.sections.wash]], j.section)}
        ${selectField("car_id", "السيارة", [["", "— بدون —"], ...cars.map((c) => [c.id, [c.plate, c.make, c.model].filter(Boolean).join(" ") || "سيارة"])], j.car_id)}
        <div class="grid2">${field("odometer", "العداد", j.odometer, { type: "number" })}
          ${selectField("technician_id", "الفني", [["", "— بدون —"], ...techs.map((t) => [t.id, t.name])], j.technician_id)}</div>
        ${field("technician_name", "أو اكتب اسم الفني", j.technician_name)}
        ${field("complaint", "المطلوب / الشكوى", j.complaint, { type: "textarea" })}
        ${field("notes", "ملاحظات داخلية", j.notes, { type: "textarea" })}`,
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        await q(sb.from("job_orders").update({
          section: f.section, car_id: nul(f.car_id), odometer: numOrNull(f.odometer), technician_id: nul(f.technician_id),
          technician_name: nul(f.technician_name), complaint: nul(f.complaint), notes: nul(f.notes),
        }).eq("id", id));
        closeModal(); toast("تم الحفظ"); reload();
      },
    });
  };

  S.acts.discount = () => modal({
    title: "الخصم", body: field("discount", `قيمة الخصم (${esc(S.settings.currency)})`, j.discount, { type: "number" }),
    onSubmit: async (fd) => {
      const d = Number(fdObj(fd).discount || 0);
      if (d < 0 || d > Number(j.subtotal)) throw new Error("الخصم غير صحيح");
      await q(sb.from("job_orders").update({ discount: d }).eq("id", id));
      closeModal(); reload();
    },
  });

  const itemModal = (it) => {
    const isNew = !it;
    it = it || { kind: j.section === "wash" ? "service" : "service", qty: 1 };
    const svcs = S.services.filter((x) => x.active && x.section === j.section);
    modal({
      title: isNew ? "إضافة بند" : "تعديل بند",
      body: `<div class="seg" style="margin-bottom:12px">${Object.entries(KINDS).map(([k, l]) => `<button type="button" data-act="kind" data-v="${k}" class="${it.kind === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <input type="hidden" name="kind" value="${it.kind}">
        ${svcs.length ? selectField("service_id", "من قائمة الخدمات", [["", "— كتابة يدوية —"], ...svcs.map((x) => [x.id, x.name + (x.price != null && showMoney ? ` (${num(x.price)})` : "")])], it.service_id || "", 'id="svcSel"') : ""}
        ${field("description", "البيان", it.description, { req: true, attrs: 'id="descIn"' })}
        <div class="grid2">${field("qty", "الكمية", it.qty, { type: "number" })}
          ${showMoney ? field("unit_price", "سعر الوحدة", it.unit_price ?? "", { type: "number", attrs: 'id="priceIn"' }) : ""}</div>
        ${showMoney && approver ? field("unit_cost", "تكلفة الوحدة (للقطع — اختياري)", it.unit_cost ?? "", { type: "number" }) : ""}
        ${!isNew ? `<button type="button" class="btn danger block" style="margin-bottom:10px" data-act="delItem">${icon("trash", 'width="16" height="16"')} حذف البند</button>` : ""}`,
      acts: {
        kind: (el) => { $$("#modal [data-act=kind]").forEach((b) => b.classList.toggle("on", b === el)); $('#modal [name=kind]').value = el.dataset.v; },
        delItem: async () => { await q(sb.from("job_items").delete().eq("id", it.id)); closeModal(); reload(); },
      },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        if (!f.description) throw new Error("اكتب البيان");
        const rec = { kind: f.kind, service_id: nul(f.service_id), description: f.description, qty: Number(f.qty || 1) };
        if (showMoney) rec.unit_price = Number(f.unit_price || 0);
        if ("unit_cost" in f) rec.unit_cost = numOrNull(f.unit_cost);
        if (isNew) await q(sb.from("job_items").insert({ ...rec, job_id: id, unit_price: rec.unit_price ?? 0 }));
        else await q(sb.from("job_items").update(rec).eq("id", it.id));
        closeModal(); reload();
      },
    });
    const sel = $("#svcSel");
    if (sel) sel.addEventListener("change", () => {
      const sv = S.services.find((x) => x.id === sel.value);
      if (!sv) return;
      $("#descIn").value = sv.name;
      if ($("#priceIn") && sv.price != null) $("#priceIn").value = sv.price;
    });
  };
  S.acts.addItem = () => itemModal(null);
  S.acts.editItem = (el) => itemModal(items.find((x) => x.id === el.dataset.id));

  S.acts.pay = () => modal({
    title: "تحصيل مبلغ",
    body: `${field("amount", `المبلغ (${esc(S.settings.currency)})`, Number(j.balance) > 0 ? Number(j.balance).toFixed(2).replace(/\.00$/, "") : "", { type: "number", req: true })}
      ${selectField("method", "طريقة الدفع", S.settings.payMethods.map((x) => [x.id, x.label]), "cash")}
      ${field("notes", "ملاحظات (رقم التحويل، اسم المحوِّل...)", "", { type: "textarea" })}`,
    submit: "تسجيل التحصيل",
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const amount = Number(f.amount);
      if (!amount) throw new Error("اكتب المبلغ");
      await q(sb.from("payments").insert({ job_id: id, customer_id: j.customer_id, amount, method: f.method, notes: nul(f.notes) }));
      closeModal(); toast("تم تسجيل التحصيل"); reload();
    },
  });
  S.acts.payRow = async (el) => {
    if (!can("delete")) return;
    const p = pays.find((x) => x.id === el.dataset.id);
    if (await confirmBox(`حذف تحصيل ${money(p.amount)}؟`, { ok: "حذف" })) {
      await q(sb.from("payments").update({ deleted_at: new Date().toISOString() }).eq("id", p.id));
      reload();
    }
  };

  // photos
  $$("input[type=file][data-stage]", m).forEach((inp) => inp.addEventListener("change", async () => {
    const files = [...inp.files];
    if (!files.length) return;
    const stEl = $("#upState");
    let done = 0;
    for (const file of files) {
      stEl.textContent = `جاري رفع الصور ${done + 1} من ${files.length}...`;
      try {
        const blob = await compressImage(file);
        const path = `${j.center_id}/${id}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("photos").upload(path, blob, { contentType: "image/jpeg" });
        if (error) throw error;
        await q(sb.from("job_photos").insert({ job_id: id, path, stage: inp.dataset.stage }));
        done++;
      } catch (e) { fail(e); }
    }
    toast(`تم رفع ${done} صورة`);
    reload();
  }));
  S.acts.photo = (el) => {
    const idx = photos.findIndex((p) => p.id === el.dataset.id);
    lightbox(photos, urls, idx, reload);
  };

  S.acts.wa = () => {
    const lines = [
      `مرحباً ${j.customer_name}`,
      `أمر الشغل رقم ${j.number}${j.plate ? ` — سيارة ${j.plate}` : ""}`,
      `الحالة: ${STATUS[j.status]}`,
    ];
    if (showMoney) {
      if (items.length) lines.push("", ...items.map((it) => `• ${it.description}${it.qty != 1 ? ` × ${num(it.qty)}` : ""}: ${num(it.qty * it.unit_price)}`));
      lines.push("", `الإجمالي: ${num(j.total)} ${S.settings.currency}`);
      if (Number(j.paid)) lines.push(`المدفوع: ${num(j.paid)}`);
      if (Number(j.balance) > 0.009) lines.push(`المتبقي: ${num(j.balance)}`);
    }
    lines.push("", S.settings.appName + (S.settings.phone ? ` — ${S.settings.phone}` : ""));
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(lines.join("\n"))}`, "_blank");
  };
  S.acts.print = () => printJob(j, items, pays);
  S.acts.history = () => showRowHistory(id);
  S.acts.del = async () => {
    if (!(await confirmBox(`حذف أمر الشغل #${j.number}؟ سيذهب للسلة.`, { ok: "حذف" }))) return;
    await q(sb.from("job_orders").update({ deleted_at: new Date().toISOString() }).eq("id", id));
    toast("تم النقل للسلة"); history.back();
  };
}

async function compressImage(file, max = 1600, quality = 0.78) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch {
    src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); });
  }
  const w = src.width, h = src.height;
  const r = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * r); c.height = Math.round(h * r);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", quality));
}

function lightbox(photos, urls, idx, onChange) {
  const lb = document.createElement("div");
  lb.className = "lightbox";
  const draw = () => {
    const p = photos[idx];
    lb.innerHTML = `<div class="bar"><span>${idx + 1} / ${photos.length} · ${p.stage === "before" ? "قبل" : p.stage === "after" ? "بعد" : ""} · ${fmtDate(p.created_at)} · ${person(p.created_by)}</span>
      <span>${can("photos_delete") ? `<button class="btn sm danger" data-lb="del">حذف</button> ` : ""}<button class="btn sm" data-lb="close">إغلاق</button></span></div>
      <img src="${esc(urls[p.path] || "")}" data-lb="next">`;
  };
  lb.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-lb]")?.dataset.lb;
    if (a === "close") lb.remove();
    if (a === "next") { idx = (idx + 1) % photos.length; draw(); }
    if (a === "del") {
      try {
        await q(sb.from("job_photos").update({ deleted_at: new Date().toISOString() }).eq("id", photos[idx].id));
        lb.remove(); toast("تم حذف الصورة"); onChange();
      } catch (er) { fail(er); }
    }
  });
  draw();
  document.body.appendChild(lb);
}

function printJob(j, items, pays) {
  const showMoney = can("prices_view");
  $("#print").innerHTML = `
    <h2 style="margin:0">${esc(S.settings.appName)}</h2>
    <div>${esc(S.settings.address || "")} ${esc(S.settings.phone || "")}</div><hr>
    <h3 style="margin:6px 0">أمر شغل رقم ${j.number} — ${sec(j.section)}</h3>
    <div>التاريخ: ${fmtDate(j.created_at)} · الحالة: ${STATUS[j.status]}</div>
    <div>العميل: ${esc(j.customer_name)} ${esc(j.customer_phone || "")}</div>
    <div>السيارة: ${carLine(j).replace(/<\/?b>/g, "")} ${j.odometer ? `· العداد ${num(j.odometer)}` : ""}</div>
    ${j.complaint ? `<div>المطلوب: ${esc(j.complaint)}</div>` : ""}
    <table style="margin-top:10px"><tr><th>البيان</th><th>الكمية</th>${showMoney ? "<th>السعر</th><th>الإجمالي</th>" : ""}</tr>
      ${items.map((it) => `<tr><td>${esc(it.description)}</td><td>${num(it.qty)}</td>${showMoney ? `<td>${num(it.unit_price)}</td><td>${num(it.qty * it.unit_price)}</td>` : ""}</tr>`).join("")}
    </table>
    ${showMoney ? `<p>المجموع: ${money(j.subtotal)} · الخصم: ${money(j.discount)}<br><b>الإجمالي: ${money(j.total)}</b> · المدفوع: ${money(j.paid)} · المتبقي: ${money(j.balance)}</p>` : ""}
    <p style="margin-top:24px">${esc(S.settings.receiptNote || "")}</p>`;
  window.print();
}

async function showRowHistory(rowId) {
  const rows = await q(sb.from("audit_log").select("*").or(`row_id.eq.${rowId},new_data->>job_id.eq.${rowId},old_data->>job_id.eq.${rowId}`).order("at", { ascending: false }).limit(200));
  modal({ title: "سجل التعديلات", noForm: true, wide: true, body: auditList(rows), acts: { audit: (el) => auditDetail(rows.find((r) => String(r.id) === el.dataset.id)) } });
}

// =====================================================================
// Reports
// =====================================================================
async function viewReports(_, params) {
  if (!can("reports")) throw new Error("ليس لديك صلاحية التقارير");
  const m = page("التقارير");
  const R = S.rep || (S.rep = { range: "month", from: ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), to: ymd(new Date()), section: "all", group: "service" });
  const ranges = [["today", "اليوم"], ["yesterday", "أمس"], ["week", "آخر 7 أيام"], ["month", "هذا الشهر"], ["lastmonth", "الشهر الماضي"], ["year", "هذه السنة"], ["custom", "مخصص"]];
  const groups = [
    ["service", "الخدمة / البند"], ["kind", "نوع البند"], ["tech", "الفني"], ["section", "القسم"], ["status", "الحالة"],
    ["customer", "العميل"], ["car", "السيارة"], ["phase", S.settings.labels.phase], ["building", `${S.settings.labels.phase} + ${S.settings.labels.building}`],
    ["method", "طريقة الدفع"], ["day", "اليوم"], ["month", "الشهر"], ["user", "المستخدم (المُنشئ)"],
  ];
  const setRange = (r) => {
    const now = new Date(); const d = startOfDay(now);
    R.range = r;
    if (r === "today") { R.from = ymd(d); R.to = ymd(d); }
    if (r === "yesterday") { const y = new Date(d); y.setDate(y.getDate() - 1); R.from = R.to = ymd(y); }
    if (r === "week") { const w = new Date(d); w.setDate(w.getDate() - 6); R.from = ymd(w); R.to = ymd(d); }
    if (r === "month") { R.from = ymd(new Date(now.getFullYear(), now.getMonth(), 1)); R.to = ymd(d); }
    if (r === "lastmonth") { R.from = ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)); R.to = ymd(new Date(now.getFullYear(), now.getMonth(), 0)); }
    if (r === "year") { R.from = ymd(new Date(now.getFullYear(), 0, 1)); R.to = ymd(d); }
  };
  m.innerHTML = `
    <div class="chips">${ranges.map(([v, l]) => `<button class="chip ${R.range === v ? "on" : ""}" data-act="range" data-v="${v}">${l}</button>`).join("")}</div>
    <div class="grid2" id="customRange">${field("from", "من", R.from, { type: "date" })}${field("to", "إلى", R.to, { type: "date" })}</div>
    <div class="seg" style="margin-bottom:12px">${[["all", "الكل"], ["maint", sec("maint")], ["wash", sec("wash")]].map(([v, l]) => `<button data-act="rsec" data-v="${v}" class="${R.section === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <div id="repBody"><div class="loader"></div></div>`;
  $$("#customRange input").forEach((inp) => inp.addEventListener("change", () => { R[inp.name] = inp.value; R.range = "custom"; $$("[data-act=range]").forEach((b) => b.classList.toggle("on", b.dataset.v === "custom")); load(); }));

  let data = null;
  const load = async () => {
    $("#repBody").innerHTML = '<div class="loader"></div>';
    const from = new Date(R.from + "T00:00:00").toISOString();
    const toD = new Date(R.to + "T00:00:00"); toD.setDate(toD.getDate() + 1);
    const to = toD.toISOString();
    const secF = (qy) => (R.section === "all" ? qy : qy.eq("section", R.section));
    const [jobs, items, pays] = await Promise.all([
      fetchAll(() => secF(sb.from("jobs_v").select("*").is("deleted_at", null).gte("created_at", from).lt("created_at", to)).order("created_at")),
      fetchAll(() => secF(sb.from("items_v").select("*").is("job_deleted", null).gte("job_date", from).lt("job_date", to)).order("job_date")),
      can("payments") ? fetchAll(() => sb.from("payments").select("*, job_orders(section,number)").is("deleted_at", null).gte("created_at", from).lt("created_at", to).order("created_at")) : [],
    ]);
    data = { jobs, items: items.filter((i) => !["cancelled", "rejected"].includes(i.status)), pays: R.section === "all" ? pays : pays.filter((p) => p.job_orders?.section === R.section) };
    draw();
  };
  const draw = () => {
    const { jobs, items, pays } = data;
    const valid = jobs.filter((j) => !["cancelled", "rejected"].includes(j.status));
    const revenue = valid.reduce((s, j) => s + Number(j.total), 0);
    const cost = valid.reduce((s, j) => s + Number(j.cost), 0);
    const collected = pays.reduce((s, p) => s + Number(p.amount), 0);
    const due = valid.reduce((s, j) => s + Math.max(0, Number(j.balance)), 0);
    const showMoney = can("prices_view");
    // grouping
    const g = new Map();
    const add = (key, label, cnt, amt, link) => {
      const k = key ?? "—";
      const o = g.get(k) || { label: label || "—", count: 0, amount: 0, link };
      o.count += cnt; o.amount += amt; g.set(k, o);
    };
    const G = R.group;
    if (G === "service") items.forEach((i) => add(i.service_id || normAr(i.description), i.description, Number(i.qty), i.qty * i.unit_price));
    else if (G === "kind") items.forEach((i) => add(i.kind, KINDS[i.kind], 1, i.qty * i.unit_price));
    else if (G === "method") pays.forEach((p) => add(p.method, S.settings.payMethods.find((x) => x.id === p.method)?.label || p.method, 1, Number(p.amount)));
    else {
      const src = G === "status" ? jobs : valid;
      src.forEach((j) => {
        const t = Number(j.total);
        if (G === "tech") add(j.tech || "", j.tech || "بدون فني", 1, t);
        if (G === "section") add(j.section, S.settings.sections[j.section], 1, t);
        if (G === "status") add(j.status, STATUS[j.status], 1, t);
        if (G === "customer") add(j.customer_id, j.customer_name, 1, t, `#/customer/${j.customer_id}`);
        if (G === "car") add(j.car_id || "", j.plate || [j.make, j.model].filter(Boolean).join(" ") || "بدون سيارة", 1, t);
        if (G === "phase") add(j.phase || "", j.phase ? `${S.settings.labels.phase} ${j.phase}` : "غير محدد", 1, t);
        if (G === "building") add(`${j.phase}|${j.building}`, j.phase || j.building ? `${j.phase || "-"} / ${S.settings.labels.building} ${j.building || "-"}` : "غير محدد", 1, t);
        if (G === "day") add(ymd(j.created_at), fmtDate(j.created_at, false), 1, t);
        if (G === "month") { const k = ymd(j.created_at).slice(0, 7); add(k, k, 1, t); }
        if (G === "user") add(j.created_by, S.people[j.created_by] || "—", 1, t);
      });
    }
    let rows = [...g.values()];
    if (G === "day" || G === "month") rows.sort((a, b) => 0); else rows.sort((a, b) => b.amount - a.amount || b.count - a.count);
    const maxA = Math.max(1, ...rows.map((r) => (showMoney ? r.amount : r.count)));
    S._repRows = rows;
    const cntLabel = G === "service" ? "الكمية" : G === "method" ? "عدد العمليات" : G === "kind" ? "عدد البنود" : "عدد الأوامر";
    $("#repBody").innerHTML = `
      <div class="stats">
        <div class="stat brand"><div class="l">عدد الأوامر</div><div class="v num">${valid.length}</div><div class="small muted">${jobs.length - valid.length ? `+${jobs.length - valid.length} ملغي/مرفوض` : ""}</div></div>
        ${showMoney ? `<div class="stat"><div class="l">الإيرادات</div><div class="v num">${num(revenue)}</div></div>` : ""}
        ${can("payments") ? `<div class="stat ok"><div class="l">المحصّل في الفترة</div><div class="v num">${num(collected)}</div></div>` : ""}
        ${showMoney ? `<div class="stat ${due > 0 ? "bad" : ""}"><div class="l">المتبقي على أوامر الفترة</div><div class="v num">${num(due)}</div></div>` : ""}
        ${showMoney && can("jobs_approve") && cost > 0 ? `<div class="stat"><div class="l">تكلفة القطع</div><div class="v num">${num(cost)}</div></div>
          <div class="stat ok"><div class="l">الربح التقديري</div><div class="v num">${num(revenue - cost)}</div></div>` : ""}
      </div>
      <div class="card">
        ${selectField("group", "تجميع حسب", groups, G, 'id="grpSel"')}
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>البند</th><th style="text-align:end">${cntLabel}</th>${showMoney ? '<th style="text-align:end">المبلغ</th>' : ""}</tr></thead><tbody>
          ${rows.length ? rows.map((r, i) => `<tr class="${r.link ? "click" : ""}" data-act="repRow" data-i="${i}">
            <td class="bar-cell"><i style="width:${Math.round(((showMoney ? r.amount : r.count) / maxA) * 100)}%"></i><span>${esc(r.label)}</span></td>
            <td class="n">${num(r.count)}</td>${showMoney ? `<td class="n">${num(r.amount)}</td>` : ""}</tr>`).join("") : `<tr><td colspan="3" class="muted">لا توجد بيانات في هذه الفترة</td></tr>`}
        </tbody>${rows.length ? `<tfoot><tr><th>الإجمالي</th><th style="text-align:end">${num(rows.reduce((s, r) => s + r.count, 0))}</th>${showMoney ? `<th style="text-align:end">${num(rows.reduce((s, r) => s + r.amount, 0))}</th>` : ""}</tr></tfoot>` : ""}</table></div>
        <div class="btns" style="margin-top:12px">
          <button class="btn sm" data-act="csvGroup">تصدير الجدول (Excel)</button>
          <button class="btn sm" data-act="csvJobs">تصدير أوامر الشغل</button>
          <button class="btn sm" data-act="csvItems">تصدير البنود</button>
          ${can("payments") ? `<button class="btn sm" data-act="csvPays">تصدير المدفوعات</button>` : ""}
        </div>
      </div>`;
    $("#grpSel").addEventListener("change", (e) => { R.group = e.target.value; draw(); });
  };
  S.acts.range = (el) => { setRange(el.dataset.v); $$("[data-act=range]").forEach((b) => b.classList.toggle("on", b === el)); $("#customRange [name=from]").value = R.from; $("#customRange [name=to]").value = R.to; load(); };
  S.acts.rsec = (el) => { R.section = el.dataset.v; $$("[data-act=rsec]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.repRow = (el) => { const r = S._repRows[el.dataset.i]; if (r?.link) location.hash = r.link; };
  const fname = (n) => `${n}_${R.from}_${R.to}.csv`;
  S.acts.csvGroup = () => downloadCSV(fname("report"), [["البند", "العدد", "المبلغ"], ...S._repRows.map((r) => [r.label, r.count, r.amount])]);
  S.acts.csvJobs = () => downloadCSV(fname("job_orders"), [
    ["رقم", "التاريخ", "القسم", "الحالة", "العميل", "التليفون", S.settings.labels.phase, S.settings.labels.building, S.settings.labels.floor, S.settings.labels.apartment, "اللوحة", "السيارة", "الفني", "المجموع", "الخصم", "الإجمالي", "المدفوع", "المتبقي", "أنشأه"],
    ...data.jobs.map((j) => [j.number, fmtDate(j.created_at), S.settings.sections[j.section], STATUS[j.status], j.customer_name, j.customer_phone, j.phase, j.building, j.floor, j.apartment, j.plate, [j.make, j.model].filter(Boolean).join(" "), j.tech, j.subtotal, j.discount, j.total, j.paid, j.balance, S.people[j.created_by] || ""]),
  ]);
  S.acts.csvItems = () => downloadCSV(fname("items"), [
    ["رقم الأمر", "التاريخ", "القسم", "العميل", "اللوحة", "النوع", "البيان", "الكمية", "السعر", "الإجمالي", "التكلفة", "الفني"],
    ...data.items.map((i) => [i.number, fmtDate(i.job_date), S.settings.sections[i.section], i.customer_name, i.plate, KINDS[i.kind], i.description, i.qty, i.unit_price, i.qty * i.unit_price, i.unit_cost, i.tech]),
  ]);
  S.acts.csvPays = () => downloadCSV(fname("payments"), [
    ["التاريخ", "رقم الأمر", "المبلغ", "طريقة الدفع", "ملاحظات", "المستخدم"],
    ...data.pays.map((p) => [fmtDate(p.created_at), p.job_orders?.number, p.amount, S.settings.payMethods.find((x) => x.id === p.method)?.label || p.method, p.notes, S.people[p.created_by] || ""]),
  ]);
  await load();
}

function downloadCSV(name, rows) {
  const csv = "﻿" + rows.map((r) => r.map((v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// =====================================================================
// More / settings
// =====================================================================
async function viewMore() {
  const m = page("المزيد");
  const theme = localStorage.getItem("sc_theme") || "auto";
  const links = [
    can("settings") && ["#/settings", "الإعدادات العامة", "اسم التطبيق، طرق الدفع، أسماء الحقول"],
    can("settings") && ["#/services", "الخدمات والأسعار", "قائمة خدمات الصيانة والغسيل"],
    can("settings") && ["#/techs", "الفنيين", "أسماء الفنيين لكل قسم"],
    can("users") && ["#/users", "المستخدمين والصلاحيات", "إضافة مستخدمين وتحديد صلاحياتهم"],
    can("trash") && ["#/trash", "السلة", "استعادة أو حذف نهائي"],
    can("audit") && ["#/audit", "سجل التعديلات", "من عدّل ماذا ومتى"],
  ].filter(Boolean);
  m.innerHTML = `
    <div class="card"><div style="font-weight:700">${esc(S.me.full_name)}</div><div class="small muted"><span dir="ltr">${esc(S.me.username)}</span> · ${ROLES[S.me.role]?.label || S.me.role}</div></div>
    <div class="list" style="margin-bottom:12px">${links.map(([h, t, s]) => `<a class="row" href="${h}"><div class="main"><div class="t">${t}</div><div class="s">${s}</div></div><span class="muted">‹</span></a>`).join("")}</div>
    <div class="card"><h3>المظهر</h3><div class="seg">${[["auto", "تلقائي"], ["light", "فاتح"], ["dark", "داكن"]].map(([v, l]) => `<button data-act="theme" data-v="${v}" class="${theme === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
    <div class="btns"><button class="btn" data-act="pwd">تغيير كلمة المرور</button><button class="btn danger" data-act="logout">تسجيل الخروج</button></div>
    <p class="small muted" style="text-align:center;margin-top:24px">${esc(S.settings.appName)} · الإصدار 1.0</p>`;
  S.acts.theme = (el) => {
    const v = el.dataset.v;
    localStorage.setItem("sc_theme", v);
    document.documentElement.dataset.theme = v === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : v;
    $$("[data-act=theme]").forEach((b) => b.classList.toggle("on", b === el));
  };
  S.acts.pwd = () => modal({
    title: "تغيير كلمة المرور",
    body: field("p1", "كلمة المرور الجديدة", "", { type: "password", req: true, attrs: 'dir="ltr"' }) + field("p2", "تأكيد كلمة المرور", "", { type: "password", req: true, attrs: 'dir="ltr"' }),
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      if (f.p1.length < 6) throw new Error("6 أحرف على الأقل");
      if (f.p1 !== f.p2) throw new Error("كلمتا المرور غير متطابقتين");
      const { error } = await sb.auth.updateUser({ password: f.p1 });
      if (error) throw error;
      closeModal(); toast("تم تغيير كلمة المرور");
    },
  });
  S.acts.logout = async () => { await sb.auth.signOut(); S.me = null; showLogin(); };
}

async function viewSettings() {
  if (!can("settings")) throw new Error("ليس لديك صلاحية");
  const m = page("الإعدادات العامة", { back: true });
  const st = JSON.parse(JSON.stringify(S.settings));
  const render = () => {
    m.innerHTML = `<form id="sf">
      <div class="card"><h3>بيانات المركز</h3>
        ${field("appName", "اسم التطبيق / المركز", st.appName, { req: true })}
        <div class="grid2">${field("phone", "تليفون المركز", st.phone, { attrs: 'dir="ltr"' })}${field("currency", "العملة", st.currency)}</div>
        ${field("address", "العنوان", st.address)}
        ${field("receiptNote", "ملاحظة أسفل الفاتورة", st.receiptNote)}
      </div>
      <div class="card"><h3>أسماء الأقسام</h3>
        <div class="grid2">${field("sec_maint", "قسم 1", st.sections.maint)}${field("sec_wash", "قسم 2", st.sections.wash)}</div></div>
      <div class="card"><h3>أسماء حقول العنوان</h3>
        <div class="grid4">${["phase", "building", "floor", "apartment"].map((k) => field(`lbl_${k}`, DEFAULT_SETTINGS.labels[k], st.labels[k])).join("")}</div>
        <p class="small muted" style="margin:0">مثلاً: «المرحلة» يمكن تغييرها إلى «الكمبوند» أو «الحي».</p></div>
      <div class="card"><div class="card-title"><h3>طرق الدفع</h3><button type="button" class="btn sm" data-act="addPm">${icon("plus", 'width="15" height="15"')} إضافة</button></div>
        ${st.payMethods.map((p, i) => `<div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input class="input" name="pm_${i}" value="${esc(p.label)}"><button type="button" class="icon-btn" data-act="delPm" data-i="${i}">${icon("trash")}</button></div>`).join("")}
      </div>
      <button class="btn primary block" type="submit">حفظ الإعدادات</button></form>`;
    $("#sf").addEventListener("submit", async (e) => {
      e.preventDefault();
      collect();
      if (!st.appName) return toast("اكتب اسم التطبيق", true);
      try {
        const settings = { ...st };
        const c = await q(sb.from("centers").update({ settings, name: st.appName }).eq("id", S.center.id).select().single());
        S.center = c; applySettings();
        localStorage.setItem("sc_appname", S.settings.appName);
        toast("تم الحفظ");
      } catch (er) { fail(er); }
    });
  };
  const collect = () => {
    const f = fdObj(new FormData($("#sf")));
    Object.assign(st, { appName: f.appName, phone: f.phone, currency: f.currency || "ج.م", address: f.address, receiptNote: f.receiptNote });
    st.sections = { maint: f.sec_maint || DEFAULT_SETTINGS.sections.maint, wash: f.sec_wash || DEFAULT_SETTINGS.sections.wash };
    st.labels = Object.fromEntries(["phase", "building", "floor", "apartment"].map((k) => [k, f[`lbl_${k}`] || DEFAULT_SETTINGS.labels[k]]));
    st.payMethods = st.payMethods.map((p, i) => ({ ...p, label: f[`pm_${i}`] || p.label }));
  };
  S.acts.addPm = () => { collect(); st.payMethods.push({ id: "pm_" + Date.now().toString(36), label: "طريقة جديدة" }); render(); };
  S.acts.delPm = (el) => { collect(); if (st.payMethods.length > 1) st.payMethods.splice(Number(el.dataset.i), 1); render(); };
  render();
}

async function viewServices() {
  if (!can("settings")) throw new Error("ليس لديك صلاحية");
  const m = page("الخدمات والأسعار", { back: true, action: `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} خدمة</button>` });
  S.svcSec = S.svcSec || "maint";
  const render = () => {
    const list = S.services.filter((s) => s.section === S.svcSec);
    m.innerHTML = `<div class="seg" style="margin-bottom:12px">${["maint", "wash"].map((s) => `<button data-act="sec" data-v="${s}" class="${S.svcSec === s ? "on" : ""}">${sec(s)}</button>`).join("")}</div>
      <p class="small muted">اترك السعر فارغاً لو السعر يختلف كل مرة ويُكتب يدوياً.</p>
      <div class="list">${list.length ? list.map((s) => `<div class="row" data-act="edit" data-id="${s.id}"><div class="main"><div class="t">${esc(s.name)}</div>
        <div class="s">${s.price != null ? money(s.price) : "سعر يدوي"}${s.active ? "" : " · موقوفة"}</div></div></div>`).join("") : '<div class="empty">أضف خدمات القسم</div>'}</div>`;
  };
  const reloadList = async () => { S.services = await q(sb.from("services").select("*").is("deleted_at", null).order("sort").order("name")); render(); };
  const svcModal = (s) => {
    const isNew = !s;
    s = s || { section: S.svcSec, active: true, sort: 0 };
    modal({
      title: isNew ? "خدمة جديدة" : "تعديل خدمة",
      body: `${field("name", "اسم الخدمة", s.name, { req: true })}
        ${selectField("section", "القسم", [["maint", S.settings.sections.maint], ["wash", S.settings.sections.wash]], s.section)}
        <div class="grid2">${field("price", "السعر (اختياري)", s.price ?? "", { type: "number" })}${field("sort", "الترتيب", s.sort, { type: "number" })}</div>
        <label class="check"><input type="checkbox" name="active" ${s.active ? "checked" : ""}> الخدمة مفعلة</label>
        ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin:10px 0" data-act="del">حذف الخدمة</button>` : ""}<div style="height:10px"></div>`,
      acts: { del: async () => { await q(sb.from("services").update({ deleted_at: new Date().toISOString() }).eq("id", s.id)); closeModal(); reloadList(); } },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        if (!f.name) throw new Error("اكتب اسم الخدمة");
        const rec = { name: f.name, section: f.section, price: numOrNull(f.price), sort: Number(f.sort || 0), active: fd.get("active") === "on" };
        if (isNew) await q(sb.from("services").insert(rec)); else await q(sb.from("services").update(rec).eq("id", s.id));
        closeModal(); toast("تم الحفظ"); reloadList();
      },
    });
  };
  S.acts.sec = (el) => { S.svcSec = el.dataset.v; render(); };
  S.acts.add = () => svcModal(null);
  S.acts.edit = (el) => svcModal(S.services.find((x) => x.id === el.dataset.id));
  render();
}

async function viewTechs() {
  if (!can("settings")) throw new Error("ليس لديك صلاحية");
  const m = page("الفنيين", { back: true, action: `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} فني</button>` });
  const render = () => {
    m.innerHTML = `<div class="list">${S.techs.length ? S.techs.map((t) => `<div class="row" data-act="edit" data-id="${t.id}"><div class="main"><div class="t">${esc(t.name)}</div>
      <div class="s">${t.section ? sec(t.section) : "كل الأقسام"}${t.phone ? " · " + esc(t.phone) : ""}${t.active ? "" : " · موقوف"}</div></div></div>`).join("") : '<div class="empty">أضف الفنيين</div>'}</div>`;
  };
  const reloadList = async () => { S.techs = await q(sb.from("technicians").select("*").is("deleted_at", null).order("name")); render(); };
  const tModal = (t) => {
    const isNew = !t;
    t = t || { active: true };
    modal({
      title: isNew ? "فني جديد" : "تعديل فني",
      body: `${field("name", "الاسم", t.name, { req: true })}
        ${selectField("section", "القسم", [["", "كل الأقسام"], ["maint", S.settings.sections.maint], ["wash", S.settings.sections.wash]], t.section || "")}
        ${field("phone", "التليفون", t.phone, { attrs: 'dir="ltr"' })}
        <label class="check"><input type="checkbox" name="active" ${t.active ? "checked" : ""}> مفعل</label>
        ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin:10px 0" data-act="del">حذف</button>` : ""}<div style="height:10px"></div>`,
      acts: { del: async () => { await q(sb.from("technicians").update({ deleted_at: new Date().toISOString() }).eq("id", t.id)); closeModal(); reloadList(); } },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        if (!f.name) throw new Error("اكتب الاسم");
        const rec = { name: f.name, section: nul(f.section), phone: nul(f.phone), active: fd.get("active") === "on" };
        if (isNew) await q(sb.from("technicians").insert(rec)); else await q(sb.from("technicians").update(rec).eq("id", t.id));
        closeModal(); toast("تم الحفظ"); reloadList();
      },
    });
  };
  S.acts.add = () => tModal(null);
  S.acts.edit = (el) => tModal(S.techs.find((x) => x.id === el.dataset.id));
  render();
}

// =====================================================================
// Users & permissions
// =====================================================================
async function viewUsers() {
  if (!can("users")) throw new Error("ليس لديك صلاحية");
  const m = page("المستخدمين والصلاحيات", { back: true, action: `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} مستخدم</button>` });
  const users = await q(sb.from("profiles").select("*").order("created_at"));
  m.innerHTML = `<div class="list">${users.map((u) => `<div class="row" data-act="edit" data-id="${u.id}"><div class="main">
      <div class="t">${esc(u.full_name)} ${u.id === S.me.id ? '<span class="small muted">(أنت)</span>' : ""}</div>
      <div class="s"><span dir="ltr">${esc(u.username)}</span> · ${ROLES[u.role]?.label || u.role}</div></div>
      <div class="end">${u.active ? '<span class="badge st-approved">مفعل</span>' : '<span class="badge st-rejected">موقوف</span>'}</div></div>`).join("")}</div>
    <p class="small muted" style="margin-top:14px">المستخدم يدخل باسم المستخدم وكلمة المرور فقط. المدير له كل الصلاحيات دائماً.</p>`;
  const permsBox = (perms, role) => `<div id="permBox" class="${role === "manager" ? "hidden" : ""}"><h3 style="font-size:15px;margin:6px 0">الصلاحيات</h3>
    ${PERMS.map(([k, l]) => `<label class="check"><input type="checkbox" name="perm_${k}" ${perms.includes(k) ? "checked" : ""}> ${l}</label>`).join("")}</div>`;
  const roleOpts = Object.entries(ROLES).filter(([k]) => k !== "manager" || S.me.role === "manager").map(([k, v]) => [k, v.label]);
  const readPerms = (fd) => Object.fromEntries(PERMS.map(([k]) => [k, fd.get(`perm_${k}`) === "on"]));
  const wireRole = () => {
    const sel = $("#modal [name=role]");
    sel?.addEventListener("change", () => {
      const tpl = ROLES[sel.value].perms;
      $$("#permBox input").forEach((cb) => (cb.checked = tpl.includes(cb.name.slice(5))));
      $("#permBox").classList.toggle("hidden", sel.value === "manager");
    });
  };
  S.acts.add = () => {
    modal({
      title: "مستخدم جديد",
      body: `${field("full_name", "الاسم", "", { req: true })}
        <div class="grid2">${field("username", "اسم المستخدم (إنجليزي)", "", { req: true, attrs: 'dir="ltr" autocapitalize="none"' })}${field("password", "كلمة المرور", "", { req: true, attrs: 'dir="ltr"' })}</div>
        ${selectField("role", "الدور", roleOpts, "reception")}${permsBox(ROLES.reception.perms, "reception")}<div style="height:10px"></div>`,
      submit: "إضافة المستخدم",
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        await callAdmin({ action: "create", full_name: f.full_name, username: f.username.toLowerCase(), password: f.password, role: f.role, perms: readPerms(fd) });
        closeModal(); toast("تمت إضافة المستخدم");
        const people = await q(sb.from("profiles").select("id,full_name"));
        S.people = Object.fromEntries(people.map((p) => [p.id, p.full_name]));
        viewUsers();
      },
    });
    wireRole();
  };
  S.acts.edit = (el) => {
    const u = users.find((x) => x.id === el.dataset.id);
    const cur = Object.entries(u.perms || {}).filter(([, v]) => v).map(([k]) => k);
    const lockedMgr = u.role === "manager" && S.me.role !== "manager";
    modal({
      title: esc(u.full_name),
      body: `${lockedMgr ? '<p class="muted">لا يمكن تعديل حساب المدير</p>' : `
        ${field("full_name", "الاسم", u.full_name, { req: true })}
        ${u.id === S.me.id ? `<input type="hidden" name="role" value="${u.role}"><p class="small muted">الدور: ${ROLES[u.role].label}</p>` : selectField("role", "الدور", roleOpts, u.role)}
        ${permsBox(cur, u.role)}
        <div class="btns" style="margin:12px 0"><button type="button" class="btn sm" data-act="pw">تغيير كلمة المرور</button>
          ${u.id !== S.me.id ? `<button type="button" class="btn sm ${u.active ? "danger" : "ok"}" data-act="toggle">${u.active ? "إيقاف الحساب" : "تفعيل الحساب"}</button>` : ""}</div>`}`,
      acts: {
        pw: () => modal({
          title: `كلمة مرور جديدة — ${esc(u.full_name)}`, body: field("password", "كلمة المرور الجديدة", "", { req: true, attrs: 'dir="ltr"' }),
          onSubmit: async (fd) => { await callAdmin({ action: "set_password", user_id: u.id, password: fdObj(fd).password }); closeModal(); toast("تم تغيير كلمة المرور"); },
        }),
        toggle: async () => { await callAdmin({ action: "set_active", user_id: u.id, active: !u.active }); closeModal(); toast("تم"); viewUsers(); },
      },
      onSubmit: lockedMgr ? null : async (fd) => {
        const f = fdObj(fd);
        await callAdmin({ action: "update", user_id: u.id, full_name: f.full_name, role: f.role, perms: readPerms(fd) });
        closeModal(); toast("تم الحفظ");
        if (u.id === S.me.id) await loadContext(S.me.id);
        viewUsers();
      },
    });
    wireRole();
  };
}

// =====================================================================
// Trash
// =====================================================================
async function viewTrash() {
  if (!can("trash")) throw new Error("ليس لديك صلاحية");
  const m = page("السلة", { back: true });
  const tabs = [["job_orders", "أوامر الشغل"], ["customers", "العملاء"], ["cars", "السيارات"], ["job_photos", "الصور"], ["payments", "المدفوعات"], ["services", "الخدمات"], ["technicians", "الفنيين"]];
  S.trashTab = S.trashTab || "job_orders";
  const sel = {
    job_orders: "id,number,deleted_at,deleted_by,customers(name)", customers: "id,name,phone,deleted_at,deleted_by",
    cars: "id,plate,make,model,deleted_at,deleted_by", job_photos: "id,path,job_id,deleted_at,deleted_by",
    payments: "id,amount,method,deleted_at,deleted_by", services: "id,name,deleted_at,deleted_by", technicians: "id,name,deleted_at,deleted_by",
  };
  const title = (t, r) => ({
    job_orders: `أمر شغل #${r.number} — ${esc(r.customers?.name || "")}`, customers: `${esc(r.name)} ${esc(r.phone || "")}`,
    cars: esc([r.plate, r.make, r.model].filter(Boolean).join(" ") || "سيارة"), job_photos: "صورة", payments: `${money(r.amount)} — ${payLabel(r.method)}`,
    services: esc(r.name), technicians: esc(r.name),
  }[t]);
  const load = async () => {
    const t = S.trashTab;
    m.innerHTML = `<div class="chips">${tabs.map(([v, l]) => `<button class="chip ${t === v ? "on" : ""}" data-act="tab" data-v="${v}">${l}</button>`).join("")}</div><div class="list" id="tl"><div class="loader"></div></div>`;
    const rows = await q(sb.from(t).select(sel[t]).not("deleted_at", "is", null).order("deleted_at", { ascending: false }).limit(200));
    let urls = {};
    if (t === "job_photos" && rows.length) {
      const { data } = await sb.storage.from("photos").createSignedUrls(rows.map((r) => r.path), 3600);
      (data || []).forEach((d) => (urls[d.path] = d.signedUrl));
    }
    $("#tl").innerHTML = rows.length ? rows.map((r) => `<div class="row" style="cursor:default">
      ${t === "job_photos" ? `<img src="${esc(urls[r.path] || "")}" style="width:54px;height:54px;object-fit:cover;border-radius:8px">` : ""}
      <div class="main"><div class="t">${title(t, r)}</div><div class="s">حذفه ${person(r.deleted_by)} · ${fmtDate(r.deleted_at)}</div></div>
      <div class="btns"><button class="btn sm ok" data-act="restore" data-id="${r.id}">استعادة</button><button class="btn sm danger" data-act="purge" data-id="${r.id}">حذف نهائي</button></div></div>`).join("") : '<div class="empty">السلة فارغة</div>';
    S._trash = rows;
  };
  S.acts.tab = (el) => { S.trashTab = el.dataset.v; load(); };
  S.acts.restore = async (el) => { await q(sb.from(S.trashTab).update({ deleted_at: null }).eq("id", el.dataset.id)); toast("تمت الاستعادة"); load(); };
  S.acts.purge = async (el) => {
    if (!(await confirmBox("حذف نهائي؟ لا يمكن التراجع عن هذا.", { ok: "حذف نهائي" }))) return;
    const t = S.trashTab, id = el.dataset.id;
    const paths = t === "job_photos" ? [S._trash.find((r) => r.id === id).path]
      : t === "job_orders" ? (await q(sb.from("job_photos").select("path").eq("job_id", id))).map((p) => p.path) : [];
    await q(sb.from(t).delete().eq("id", id));
    if (paths.length) await sb.storage.from("photos").remove(paths);
    if (t === "services") S.services = S.services.filter((x) => x.id !== id);
    toast("تم الحذف نهائياً"); load();
  };
  await load();
}

// =====================================================================
// Audit log
// =====================================================================
const auditList = (rows) => rows.length ? `<div class="list">${rows.map((r) => {
  const d = r.new_data || r.old_data || {};
  const what = d.number ? `#${d.number}` : esc(d.name || d.description || d.plate || d.full_name || (d.amount ? num(d.amount) : ""));
  return `<div class="row" data-act="audit" data-id="${r.id}" style="box-shadow:none"><div class="main">
    <div class="t">${ACTIONS[r.action] || r.action} · ${TABLES[r.table_name] || r.table_name} ${what}</div>
    <div class="s">${person(r.user_id)} · ${fmtDate(r.at)}${r.action === "STATUS" ? ` · ${STATUS[r.old_data?.status] || ""} ← ${STATUS[r.new_data?.status] || ""}` : ""}</div></div></div>`;
}).join("")}</div>` : '<div class="empty">لا يوجد سجل</div>';

function fmtVal(k, v) {
  if (v === null || v === undefined || v === "") return "—";
  if (k === "status") return STATUS[v] || v;
  if (k === "section") return S.settings.sections[v] || v;
  if (k === "method") return S.settings.payMethods.find((x) => x.id === v)?.label || v;
  if (k === "kind") return KINDS[v] || v;
  if (/_at$/.test(k)) return fmtDate(v);
  if (/_by$/.test(k)) return S.people[v] || v;
  if (k === "technician_id") return S.techs.find((t) => t.id === v)?.name || v;
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}
function auditDetail(r) {
  const skip = new Set(["id", "center_id", "updated_at", "created_at", "name_norm", "plate_norm", "job_seq"]);
  const o = r.old_data || {}, n = r.new_data || {};
  const keys = [...new Set([...Object.keys(o), ...Object.keys(n)])].filter((k) => !skip.has(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]));
  modal({
    title: `${ACTIONS[r.action] || r.action} · ${TABLES[r.table_name] || r.table_name}`, noForm: true,
    body: `<p class="small muted">${person(r.user_id)} · ${fmtDate(r.at)}</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>الحقل</th>${r.old_data ? "<th>قبل</th>" : ""}${r.new_data ? "<th>بعد</th>" : ""}</tr></thead><tbody>
      ${keys.map((k) => `<tr><td>${esc(FIELD_LABELS[k] || k)}</td>${r.old_data ? `<td style="white-space:normal">${esc(fmtVal(k, o[k]))}</td>` : ""}${r.new_data ? `<td style="white-space:normal">${esc(fmtVal(k, n[k]))}</td>` : ""}</tr>`).join("") || '<tr><td colspan="3" class="muted">لا تغييرات ظاهرة</td></tr>'}
      </tbody></table></div>`,
  });
}

async function viewAudit() {
  if (!can("audit")) throw new Error("ليس لديك صلاحية");
  const m = page("سجل التعديلات", { back: true });
  let table = "", offset = 0, rows = [];
  const tabs = [["", "الكل"], ...Object.entries(TABLES).filter(([k]) => k !== "centers")];
  const load = async (reset = true) => {
    if (reset) { offset = 0; rows = []; }
    let qy = sb.from("audit_log").select("*").order("at", { ascending: false }).range(offset, offset + 49);
    if (table) qy = qy.eq("table_name", table);
    const r = await q(qy);
    rows.push(...r); offset += r.length;
    $("#al").innerHTML = auditList(rows);
    $("#moreBtn").classList.toggle("hidden", r.length < 50);
  };
  m.innerHTML = `<div class="chips">${tabs.map(([v, l]) => `<button class="chip ${v === table ? "on" : ""}" data-act="tab" data-v="${v}">${l}</button>`).join("")}</div>
    <div id="al"><div class="loader"></div></div>
    <div style="text-align:center;margin-top:12px"><button class="btn hidden" id="moreBtn" data-act="more">تحميل المزيد</button></div>`;
  S.acts.tab = (el) => { table = el.dataset.v; $$("[data-act=tab]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.more = () => load(false);
  S.acts.audit = (el) => auditDetail(rows.find((r) => String(r.id) === el.dataset.id));
  await load();
}

// ---------------------------------------------------------------- start
boot();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
