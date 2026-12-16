// =====================================================================
// مركز الخدمة — Service Center App (Phase 1)
// Vanilla JS + Supabase. RTL Arabic, dark mode, roles & permissions.
// =====================================================================
// supabase-js is self-hosted (supabase.js, loaded before this file) so no CDN or other service worker can break it
const { createClient } = window.supabase;

const CFG = window.APP_CONFIG || {};
// ---------------------------------------------------------------- offline layer
// Reads of the data API are cached; writes made without internet are queued on the device
// (with client-made ids so related rows still match) and sent in order when the connection returns.
const OQ_KEY = "sc_offline_queue", OQ_FAILED = "sc_offline_failed";
const oqGet = () => { try { return JSON.parse(localStorage.getItem(OQ_KEY) || "[]"); } catch { return []; } };
const oqSet = (a) => { localStorage.setItem(OQ_KEY, JSON.stringify(a)); try { updateOfflineBar(); } catch { /* not ready */ } };
const hdrObj = (h) => { const o = {}; if (!h) return o; if (h instanceof Headers) h.forEach((v, k) => (o[k.toLowerCase()] = v)); else Object.entries(h).forEach(([k, v]) => (o[k.toLowerCase()] = v)); return o; };
async function offlineFetch(input, init = {}) {
  const url = typeof input === "string" ? input : input.url;
  const method = (init.method || (typeof input === "object" && input.method) || "GET").toUpperCase();
  const isRest = url.startsWith(`${CFG.SUPABASE_URL}/rest/v1/`) && !url.includes("/rest/v1/rpc/");
  if (!isRest) return fetch(input, init);
  if (method === "GET") {
    try {
      const r = await fetch(input, init);
      if (r.ok && "caches" in window) caches.open("sc-data").then((c) => c.put(url, r.clone())).catch(() => {});
      return r;
    } catch (e) {
      const hit = "caches" in window ? await caches.open("sc-data").then((c) => c.match(url)).catch(() => null) : null;
      if (hit) return hit;
      throw e;
    }
  }
  if (method === "HEAD" || navigator.onLine) {
    try { return await fetch(input, init); } catch (e) { if (method === "HEAD") throw e; }
  }
  return queueWrite(url, method, init);
}
function queueWrite(url, method, init) {
  const h = hdrObj(init.headers);
  let body = init.body ? JSON.parse(init.body) : null;
  if (method === "POST" && body && !(h.prefer || "").includes("resolution=")) {
    const addId = (o) => (o && typeof o === "object" && !o.id ? { ...o, id: crypto.randomUUID() } : o);
    body = Array.isArray(body) ? body.map(addId) : addId(body);
  }
  oqSet([...oqGet(), { url, method, headers: { prefer: h.prefer || "", accept: h.accept || "application/json", "content-type": "application/json" }, body: body ? JSON.stringify(body) : null, at: Date.now() }]);
  setTimeout(() => toast("لا يوجد إنترنت — تم الحفظ على الجهاز وسيُرفع تلقائياً"), 50);
  let rows = [];
  if (method === "POST") rows = Array.isArray(body) ? body : [body];
  if (method === "PATCH") { const m = url.match(/[?&]id=eq\.([0-9a-f-]{36})/); rows = [{ ...(body || {}), ...(m ? { id: m[1] } : {}) }]; }
  const wantRows = (h.prefer || "").includes("return=representation");
  if (!wantRows) return new Response(null, { status: 204 });
  const single = (h.accept || "").includes("vnd.pgrst.object");
  return new Response(JSON.stringify(single ? rows[0] || {} : rows), { status: method === "POST" ? 201 : 200, headers: { "Content-Type": "application/json" } });
}
let flushing = false;
async function flushQueue() {
  if (flushing || !navigator.onLine || !oqGet().length) return;
  flushing = true;
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return;
    while (oqGet().length) {
      const [it, ...rest] = oqGet();
      let r;
      try {
        r = await fetch(it.url, { method: it.method, headers: { ...it.headers, apikey: CFG.SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` }, body: it.body });
      } catch { break; }  // still offline
      if (r.ok || r.status === 409) { oqSet(rest); continue; }
      const err = await r.text().catch(() => "");
      const failed = JSON.parse(localStorage.getItem(OQ_FAILED) || "[]");
      failed.push({ ...it, status: r.status, err: err.slice(0, 300) });
      localStorage.setItem(OQ_FAILED, JSON.stringify(failed.slice(-50)));
      oqSet(rest);
      toast("عملية محفوظة لم تُقبل من النظام: " + (JSON.parse(err || "{}").message || r.status), true);
    }
    if (!oqGet().length) toast("تم رفع كل العمليات المحفوظة ✓");
  } finally { flushing = false; updateOfflineBar(); }
}
window.addEventListener("online", () => { updateOfflineBar(); flushQueue(); });
window.addEventListener("offline", updateOfflineBar);
setInterval(flushQueue, 30000);

const sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "sc_auth" },
  global: { fetch: offlineFetch },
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
  sections: { maint: "الصيانة", wash: "الغسيل والعناية", carpet: "غسيل السجاد" },
  carpetEnabled: false,
  loyalty: { enabled: false, every: 10, sections: ["wash"] },
  booking: { enabled: false, sections: ["wash"], slots: ["9 - 12 ص", "12 - 3 م", "3 - 6 م", "6 - 9 م"], note: "" },
  queue: { bays: 2, minutes: 30, sections: ["wash"] },
  reviewLink: "",
  maint: { intervalKm: 5000, intervalMonths: 6 },
  targets: { revenue: 0, jobs: 0, washes: 0, subscriptions: 0 },
  inactiveDays: 30,
  topupPackages: [{ pay: 1000, get: 1150 }, { pay: 2000, get: 2400 }],
  templates: {
    ready: "مرحباً {name}\nسيارتك {plate} جاهزة للاستلام من {center}.\nالإجمالي: {total}",
    review: "شكراً لزيارتك {center} يا {name}\nرأيك يهمنا جداً، قيّم تجربتك في دقيقة من هنا:\n{link}",
    service: "مرحباً {name}\nموعد الصيانة الدورية لسيارتك {plate} ({date}{km}) قرّب.\nاحجز موعدك في {center}: {booking}",
    offer: "مرحباً {name}، وحشتنا في {center}!\n{offer}\n{booking}",
    expiry: "مرحباً {name}، اشتراك الغسيل لسيارتك {plate} ينتهي يوم {date}. للتجديد ردّ على هذه الرسالة.",
    confirm: "مرحباً {name}، تم تأكيد حجزك في {center} يوم {date} {slot}. في انتظارك.",
  },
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
  ["subscriptions", "الاشتراكات والباقات"],
  ["wallet", "شحن رصيد العملاء"],
  ["bookings", "الحجوزات"],
  ["offers", "العروض"],
  ["stock", "المخزن"],
  ["expenses", "المصاريف والمرتبات واليوميات"],
  ["suppliers", "الموردين وفواتير الشراء"],
  ["audit", "سجل التعديلات"],
];
const ROLES = {
  manager: { label: "مدير", perms: PERMS.map((p) => p[0]) },
  supervisor: { label: "مشرف", perms: ["customers_view", "customers_edit", "jobs_create", "jobs_edit", "jobs_approve", "prices_view", "payments", "reports", "delete", "photos_delete", "subscriptions", "wallet", "bookings", "offers", "stock", "expenses", "suppliers"] },
  reception: { label: "استقبال", perms: ["customers_view", "customers_edit", "jobs_create", "jobs_edit", "prices_view", "payments", "subscriptions", "wallet", "bookings"] },
  technician: { label: "فني / عامل", perms: ["customers_view", "jobs_edit"] },
  cashier: { label: "كاشير", perms: ["customers_view", "prices_view", "payments", "reports", "wallet", "expenses"] },
  wash: { label: "مشرف غسيل", perms: ["customers_view", "customers_edit", "jobs_create", "jobs_edit", "prices_view", "payments", "subscriptions", "wallet", "bookings"] },
};
const TABLES = {
  customers: "العملاء", cars: "السيارات", job_orders: "أوامر الشغل", job_items: "بنود أوامر الشغل",
  job_photos: "الصور", payments: "المدفوعات", services: "الخدمات", technicians: "الفنيين",
  profiles: "المستخدمين", centers: "الإعدادات", subscriptions: "الاشتراكات", sub_visits: "غسلات الاشتراك", plans: "الباقات",
  wallet_tx: "الرصيد", offers: "العروض", suppliers: "الموردين", supplier_tx: "حركات الموردين", trips: "المشاوير", expenses: "المصروفات", expense_categories: "أصناف المصروفات", bookings: "الحجوزات", stock_items: "المخزن", service_recipes: "مستهلكات الخدمات", shifts: "الورديات",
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
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z"/><path d="M14.5 6.5 17 4l3 3-2.5 2.5"/>',
};
const icon = (n, extra = "") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${I[n]}</svg>`;

// ---------------------------------------------------------------- state
const S = { routeSeq: 0,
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
const secList = () => ["maint", "wash", ...(S.settings.carpetEnabled ? ["carpet"] : [])];
const lbl = (k) => esc(S.settings.labels?.[k] || DEFAULT_SETTINGS.labels[k]);
const person = (id) => esc(S.people[id] || "—");
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const normAr = (t) => String(t || "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ـ/g, "").replace(/[\s\-_/.]+/g, "").toLowerCase();
const safeQ = (q) => String(q || "").replace(/[,()*%\\:"]/g, " ").trim();
const payLabel = (id) => (id === "wallet" ? "من الرصيد" : esc(S.settings.payMethods.find((m) => m.id === id)?.label || id));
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
const carLine = (c) => [c.plate && `<b>${esc(c.plate)}</b>`, esc([c.make, c.model].filter(Boolean).join(" ")), c.year && esc(c.year), c.color && esc(c.color), (c.size || c.car_size) && (c.size || c.car_size) !== "sedan" && { suv: "SUV", van: "فان" }[c.size || c.car_size]].filter(Boolean).join(" · ");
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
// Programming slips such as "null is not an object" mean nothing to staff; they go to the console only.
const isGlitch = (e) => e instanceof TypeError && /null|undefined|not an object|Cannot (read|set) properties/i.test(e.message || "");
const fail = (e) => { console.error(e); if (isGlitch(e)) return; toast(errMsg(e), true); };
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
  updateOfflineBar(); flushQueue();
}

async function loadContext(uid) {
  const me = await q(sb.from("profiles").select("*").eq("id", uid).maybeSingle());
  if (!me || !me.active) {
    await sb.auth.signOut();
    throw new Error("الحساب غير مفعل. تواصل مع المدير.");
  }
  S.me = me;
  S.center = await q(sb.from("centers").select("*").eq("id", me.center_id).single());
  if (S.center.status !== "active") {
    await sb.auth.signOut();
    throw new Error(S.center.status === "pending" ? "حساب المركز قيد المراجعة. سنتواصل معك على رقمك للتفعيل." : "حساب المركز موقوف. تواصل معنا لتجديد الاشتراك.");
  }
  S.isPlatform = await sb.rpc("is_platform_admin").then((r) => r.data === true).catch(() => false);
  applySettings();
  const [techs, services, people, plans] = await Promise.all([
    q(sb.from("technicians").select("*").is("deleted_at", null).order("name")),
    q(sb.from("services").select("*").is("deleted_at", null).order("sort").order("name")),
    q(sb.from("profiles").select("id,full_name")),
    q(sb.from("plans").select("*").is("deleted_at", null).order("price")),
  ]);
  S.techs = techs; S.services = services; S.plans = plans;
  S.people = Object.fromEntries(people.map((p) => [p.id, p.full_name]));
}
function applySettings() {
  const st = S.center?.settings || {};
  S.settings = {
    ...DEFAULT_SETTINGS, ...st,
    labels: { ...DEFAULT_SETTINGS.labels, ...(st.labels || {}) },
    sections: { ...DEFAULT_SETTINGS.sections, ...(st.sections || {}) },
    loyalty: { ...DEFAULT_SETTINGS.loyalty, ...(st.loyalty || {}) },
    booking: { ...DEFAULT_SETTINGS.booking, ...(st.booking || {}) },
    queue: { ...DEFAULT_SETTINGS.queue, ...(st.queue || {}) },
    templates: { ...DEFAULT_SETTINGS.templates, ...(st.templates || {}) },
    maint: { ...DEFAULT_SETTINGS.maint, ...(st.maint || {}) },
    targets: { ...DEFAULT_SETTINGS.targets, ...(st.targets || {}) },
    topupPackages: Array.isArray(st.topupPackages) ? st.topupPackages : DEFAULT_SETTINGS.topupPackages,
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
      renderShell(); route(); flushQueue();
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
      <h1 id="title"></h1><div id="topAction"></div>
      <a href="#/notifs" class="icon-btn" style="position:relative" aria-label="الإشعارات">${icon("bell")}<b id="bellDot" class="hidden" style="position:absolute;top:0;inset-inline-start:0;min-width:16px;height:16px;padding:0 4px;border-radius:9px;background:var(--bad);color:#fff;font-size:10px;line-height:16px;text-align:center"></b></a></header>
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
  // a fresh container per page: a page the user already left keeps writing into its own detached
  // container instead of the new page, so late results from a slow page never mix with the current one
  const old = $("#main");
  const m = old.cloneNode(false);
  m.innerHTML = '<div class="loader"></div>';
  old.replaceWith(m);
  return m;
}

const ROUTES = [
  [/^home$/, viewHome], [/^jobs$/, viewJobs], [/^job\/([\w-]+)$/, viewJob], [/^new$/, viewNewJob],
  [/^customers$/, viewCustomers], [/^customer\/([\w-]+)$/, viewCustomer], [/^reports$/, viewReports],
  [/^more$/, viewMore], [/^settings$/, viewSettings], [/^services$/, viewServices], [/^techs$/, viewTechs],
  [/^users$/, viewUsers], [/^trash$/, viewTrash], [/^audit$/, viewAudit],
  [/^subs$/, viewSubs], [/^sub\/([\w-]+)$/, viewSub], [/^bookings$/, viewBookings], [/^queue$/, viewQueue],
  [/^offers$/, viewOffers], [/^expenses$/, viewExpenses], [/^notifs$/, viewNotifs], [/^reminders$/, viewReminders], [/^backups$/, viewBackups],
  [/^owner$/, viewOwner], [/^ask$/, viewAsk], [/^suppliers$/, viewSuppliers], [/^trips$/, viewTrips], [/^platform$/, viewPlatform], [/^shift$/, viewShift], [/^stock$/, viewStock], [/^carpets$/, viewCarpets],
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
  refreshBell();
  const seq = ++S.routeSeq;
  for (const [re, fn] of ROUTES) {
    const m = path.match(re);
    if (m) {
      try { await fn(m[1], params); } catch (e) {
        if (seq !== S.routeSeq) return; // user moved to another page while this one was loading: ignore
        fail(e); $("#main").innerHTML = `<div class="empty">${esc(isGlitch(e) ? "تعذر فتح الصفحة، اسحب للتحديث أو افتحها مرة أخرى" : errMsg(e))}</div>`;
      }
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
  const wd = new Date().getDay(), td = ymd(new Date());
  const [todayJobs, open, pend, paidToday, subsToday, visitsToday, newBk] = await Promise.all([
    q(sb.from("job_orders").select("id,section", { count: "exact" }).is("deleted_at", null).gte("created_at", today)),
    q(sb.from("jobs_v").select("*").is("deleted_at", null).in("status", ["new", "in_progress", "pending_approval"]).order("created_at", { ascending: false }).limit(30)),
    can("jobs_approve") ? sb.from("job_orders").select("id", { count: "exact", head: true }).eq("status", "pending_approval").is("deleted_at", null).then((r) => r.count || 0) : 0,
    can("payments") ? q(sb.from("payments").select("amount,method").is("deleted_at", null).gte("created_at", today)) : [],
    q(sb.from("subscriptions").select("id").is("deleted_at", null).eq("status", "active").lte("starts_on", td).gte("ends_on", td).contains("days", [wd])).catch(() => []),
    q(sb.from("sub_visits").select("subscription_id").eq("visit_date", td)).catch(() => []),
    can("bookings") || can("jobs_create") ? sb.from("bookings").select("id", { count: "exact", head: true }).eq("status", "new").is("deleted_at", null).then((r) => r.count || 0) : 0,
  ]);
  const maintToday = todayJobs.filter((j) => j.section === "maint").length;
  const collected = paidToday.filter((p) => p.method !== "wallet").reduce((s, p) => s + Number(p.amount), 0);
  const subsLeft = subsToday.length - new Set(visitsToday.map((v) => v.subscription_id)).size;
  let cp = null;
  if (S.settings.carpetEnabled) {
    const cj = await q(sb.from("job_orders").select("id").eq("section", "carpet").is("deleted_at", null).not("status", "in", "(cancelled,rejected)").order("created_at", { ascending: false }).limit(400)).catch(() => []);
    const ci = cj.length ? await q(sb.from("job_items").select("item_status").in("job_id", cj.map((x) => x.id))).catch(() => []) : [];
    const k = (x) => x.item_status || "received";
    cp = { washing: ci.filter((x) => ["received", "washing", "drying"].includes(k(x))).length, ready: ci.filter((x) => k(x) === "ready").length, inside: ci.filter((x) => k(x) !== "delivered").length };
  }
  const [tripsToday, dueCars, tgtHtml] = await Promise.all([
    sb.from("trips").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("status", "pending").eq("trip_date", td).then((r) => r.count || 0, () => 0),
    can("customers_view") ? sb.from("cars").select("id", { count: "exact", head: true }).is("deleted_at", null).is("last_reminded_at", null).lte("next_service_date", ymd(Date.now() + 7 * 864e5)).gte("next_service_date", ymd(Date.now() - 90 * 864e5)).then((r) => r.count || 0, () => 0) : 0,
    targetsCard().catch(() => ""),
  ]);
  const shortcuts = [
    ["#/subs", "جدول الاشتراكات", subsToday.length ? `${Math.max(0, subsLeft)} متبقي من ${subsToday.length}` : ""],
    (can("bookings") || can("jobs_create")) && ["#/bookings", "الحجوزات", newBk ? `${newBk} جديد` : ""],
    ["#/queue", "شاشة الطابور", ""],
    ["#/trips", "المشاوير", tripsToday ? `${tripsToday} اليوم` : ""],
    can("customers_view") && ["#/reminders", "تذكير الصيانة", dueCars ? `${dueCars} مستحقة` : ""],
    can("payments") && ["#/shift", "الوردية", ""],
    can("expenses") && ["#/expenses?tab=daily", "اليوميات", ""],
    can("expenses") && ["#/expenses", "المصروفات", ""],
    S.me.role === "manager" && ["#/ask", "اسأل التطبيق 🤖", ""],
  ].filter(Boolean);
  m.innerHTML = `
    <div class="search">${icon("search")}<input class="input" id="homeSearch" placeholder="ابحث بالاسم أو رقم التليفون أو رقم اللوحة" autocomplete="off"></div>
    <div id="homeResults"></div>
    <div class="stats">
      <div class="stat brand" data-act="go" data-to="#/jobs"><div class="l">أوامر اليوم</div><div class="v num">${todayJobs.length}</div><div class="small muted">${secList().map((x) => `${sec(x)} ${todayJobs.filter((j) => j.section === x).length}`).join(" · ")}</div></div>
      <div class="stat" data-act="go" data-to="#/jobs"><div class="l">جارية الآن</div><div class="v num">${open.length}</div></div>
      ${can("jobs_approve") ? `<div class="stat warn" data-act="pend"><div class="l">بانتظار اعتمادك</div><div class="v num">${pend}</div></div>` : ""}
      ${cp ? `<div class="stat" data-act="go" data-to="#/carpets"><div class="l">${sec("carpet")}</div><div class="v num">${cp.inside} <span class="small muted">في المكان</span></div><div class="small">${cp.washing} في الشغل · <b style="color:#7c3aed">${cp.ready} جاهزة</b></div></div>` : ""}
      ${can("payments") ? `<div class="stat ok"><div class="l">تم تحصيله اليوم</div><div class="v num">${num(collected)}</div><div class="small muted">${esc(S.settings.currency)}</div></div>` : ""}
    </div>
    <div class="chips" style="flex-wrap:wrap">${shortcuts.map(([h, l, b]) => `<a class="chip" href="${h}" style="color:var(--text)">${l}${b ? ` <b style="color:var(--bad)">· ${b}</b>` : ""}</a>`).join("")}</div>
    ${tgtHtml}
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
    <div class="seg" style="margin-bottom:10px">${[["all", "الكل"], ...secList().map((x) => [x, sec(x)])].map(([v, l]) => `<button data-act="sec" data-v="${v}" class="${F.section === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="chips">${chips.map(([v, l]) => `<button class="chip ${F.status === v ? "on" : ""}" data-act="st" data-v="${v}">${l}</button>`).join("")}</div>
    <div class="list" id="jobList"></div>
    <div style="text-align:center;margin-top:12px"><button class="btn hidden" id="moreBtn" data-act="more">تحميل المزيد</button></div>`;
  let offset = 0;
  const load = async (reset = true) => {
    if (reset) { offset = 0; $("#jobList", m).innerHTML = '<div class="loader"></div>'; }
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
    const list = $("#jobList", m);
    if (reset) list.innerHTML = "";
    list.insertAdjacentHTML("beforeend", rows.map((j) => jobRow(j)).join(""));
    if (reset && !rows.length) list.innerHTML = '<div class="empty">لا توجد أوامر</div>';
    offset += rows.length;
    $("#moreBtn", m).classList.toggle("hidden", rows.length < PAGE);
  };
  S.acts.sec = (el) => { F.section = el.dataset.v; $$("[data-act=sec]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.st = (el) => { F.status = el.dataset.v; $$("[data-act=st]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.more = () => load(false);
  S.acts.openJob = (el) => (location.hash = `#/job/${el.dataset.id}`);
  $("#jq", m).addEventListener("input", debounce((e) => { F.q = e.target.value; load(); }, 350));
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
    const t = $("#cq", m).value;
    const list = $("#cl", m);
    if (t.trim()) {
      const rows = await searchCustomers(t, 60);
      list.innerHTML = rows.length ? rows.map((c) => customerRow(c)).join("") : '<div class="empty">لا توجد نتائج</div>';
      $("#moreBtn", m).classList.add("hidden");
      return;
    }
    if (reset) { offset = 0; list.innerHTML = '<div class="loader"></div>'; }
    let qy = sb.from("customers").select("*, cars(id,plate,make,model,deleted_at)").is("deleted_at", null).order("created_at", { ascending: false }).range(offset, offset + PAGE - 1);
    if (phase) qy = qy.eq("phase", phase);
    const rows = await q(qy);
    if (reset) list.innerHTML = rows.length ? "" : '<div class="empty">لا يوجد عملاء بعد</div>';
    list.insertAdjacentHTML("beforeend", rows.map((c) => customerRow(c)).join(""));
    offset += rows.length;
    $("#moreBtn", m).classList.toggle("hidden", rows.length < PAGE);
  };
  // phase filter chips (distinct phases)
  q(sb.from("customers").select("phase").is("deleted_at", null).not("phase", "is", null).limit(2000)).then((r) => {
    const ph = [...new Set(r.map((x) => x.phase).filter(Boolean))].sort();
    if (ph.length) $("#phaseChips", m).innerHTML = [["", "الكل"], ...ph.map((p) => [p, `${S.settings.labels.phase} ${p}`])].map(([v, l]) => `<button class="chip ${v === phase ? "on" : ""}" data-act="phase" data-v="${esc(v)}">${esc(l)}</button>`).join("");
  }).catch(() => {});
  S.acts.phase = (el) => { phase = el.dataset.v; $$("[data-act=phase]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.more = () => load(false);
  S.acts.openCustomer = (el) => (location.hash = `#/customer/${el.dataset.id}`);
  S.acts.add = () => customerModal(null, (c) => (location.hash = `#/customer/${c.id}`));
  $("#cq", m).addEventListener("input", debounce(() => load().catch(fail), 350));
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
      ${field("location_url", "لينك اللوكيشن على جوجل ماب (اختياري)", c.location_url, { attrs: 'dir="ltr"' })}
      <div class="grid2">${selectField("account_type", "نوع الحساب", [["individual", "فرد"], ["company", "شركة / حساب شهري"]], c.account_type || "individual")}${field("contact_person", "المسؤول (للشركات)", c.contact_person)}
        ${field("loyalty_card", "رقم كارت الولاء (اختياري)", c.loyalty_card)}</div>
      ${field("notes", "ملاحظات", c.notes, { type: "textarea" })}
      ${isNew ? `<div class="divider"></div><h3 style="margin:0 0 10px;font-size:15px">سيارة العميل (اختياري)</h3>
        <div class="grid2">${field("car_plate", "رقم اللوحة", "")}${field("car_make", "الماركة", "")}${field("car_model", "الموديل", "")}${field("car_color", "اللون", "")}</div>
        <div class="seg" id="szSeg" style="margin-bottom:12px">${Object.entries(SIZES).map(([k, l]) => `<button type="button" data-act="sz" data-v="${k}" class="${k === "sedan" ? "on" : ""}">${l}</button>`).join("")}</div><input type="hidden" name="car_size" value="sedan">` : ""}`,
    acts: { sz: (el) => { $$("#szSeg button").forEach((b) => b.classList.toggle("on", b === el)); $("#modal [name=car_size]").value = el.dataset.v; } },
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      if (!f.name) throw new Error("اكتب اسم العميل");
      const rec = {
        name: f.name, phone: nul(f.phone), phone2: nul(f.phone2), phase: nul(f.phase), building: nul(f.building),
        floor: nul(f.floor), apartment: nul(f.apartment), address_text: nul(f.address_text), loyalty_card: nul(f.loyalty_card), notes: nul(f.notes),
        account_type: f.account_type || "individual", contact_person: nul(f.contact_person), location_url: nul(f.location_url),
      };
      if (isNew && rec.phone) {
        const dup = await q(sb.from("customers").select("id,name").is("deleted_at", null).or(`phone.eq.${safeQ(rec.phone)},phone2.eq.${safeQ(rec.phone)}`).limit(1));
        if (dup.length && !(await confirmBox(`الرقم مسجل باسم «${esc(dup[0].name)}». إضافة عميل جديد بنفس الرقم؟`, { ok: "إضافة", danger: false }))) return;
      }
      let saved;
      if (isNew) {
        saved = await q(sb.from("customers").insert(rec).select().single());
        if (f.car_plate || f.car_make || f.car_model) {
          const car = await q(sb.from("cars").insert({ customer_id: saved.id, plate: nul(f.car_plate), make: nul(f.car_make), model: nul(f.car_model), color: nul(f.car_color), size: f.car_size || "sedan" }).select().single());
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
    body: `${selectField("size", "حجم السيارة (يحدد سعر الغسيل)", Object.entries(SIZES), car.size || "sedan")}
      <div class="grid2">${field("plate", "رقم اللوحة", car.plate, { ph: "مثال: ص ب ر 1234" })}${field("make", "الماركة", car.make)}
      ${field("model", "الموديل", car.model)}${field("year", "سنة الصنع", car.year, { type: "number" })}
      ${field("color", "اللون", car.color)}${field("odometer", "العداد (كم)", car.odometer, { type: "number" })}</div>
      ${field("vin", "رقم الشاسيه", car.vin, { attrs: 'dir="ltr"' })}
      <div class="grid2">${field("next_service_date", "موعد الصيانة القادمة", car.next_service_date || "", { type: "date" })}${field("next_service_km", "عند عداد (كم)", car.next_service_km ?? "", { type: "number" })}</div>
      ${field("service_interval_km", "كل كم كيلو صيانة لهذه السيارة (فارغ = الافتراضي)", car.service_interval_km ?? "", { type: "number" })}
      ${field("notes", "ملاحظات", car.notes, { type: "textarea" })}`,
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const rec = { size: f.size || "sedan", plate: nul(f.plate), make: nul(f.make), model: nul(f.model), year: numOrNull(f.year), color: nul(f.color), odometer: numOrNull(f.odometer), vin: nul(f.vin), notes: nul(f.notes),
        next_service_date: nul(f.next_service_date), next_service_km: numOrNull(f.next_service_km), service_interval_km: numOrNull(f.service_interval_km) };
      if (rec.next_service_date !== (car.next_service_date || null)) rec.last_reminded_at = null;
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
  const [c, cars, jobs, subs, wbal, loy] = await Promise.all([
    q(sb.from("customers").select("*").eq("id", id).single()),
    q(sb.from("cars").select("*").eq("customer_id", id).is("deleted_at", null).order("created_at")),
    q(sb.from("jobs_v").select("*").eq("customer_id", id).is("deleted_at", null).order("created_at", { ascending: false }).limit(200)),
    q(sb.from("subs_v").select("*").eq("customer_id", id).is("deleted_at", null).order("ends_on", { ascending: false })).catch(() => []),
    walletBalance(id).catch(() => 0),
    loyaltyInfo(id).catch(() => null),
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
      ${c.account_type === "company" ? `<div style="margin-top:6px"><span class="badge st-new">شركة / حساب شهري</span>${c.contact_person ? ` <span class="small muted">المسؤول: ${esc(c.contact_person)}</span>` : ""}</div>` : ""}
      ${c.loyalty_card ? `<div class="small muted">كارت الولاء: ${esc(c.loyalty_card)}</div>` : ""}
      ${c.notes ? `<div class="small muted" style="margin-top:6px">${esc(c.notes)}</div>` : ""}
      <div class="btns" style="margin-top:10px">
        ${c.account_type === "company" && showMoney ? `<button class="btn sm" data-act="statement">كشف حساب شهري</button>` : ""}
        ${can("subscriptions") ? `<button class="btn sm" data-act="newSub">+ اشتراك غسيل</button>` : ""}
        ${can("wallet") && can("payments") ? `<button class="btn sm" data-act="topup">شحن رصيد</button>` : ""}</div>
    </div>
    ${wbal || loy ? `<div class="stats">
      ${wbal || can("wallet") ? `<div class="stat ok" data-act="wHist"><div class="l">الرصيد المدفوع مقدماً</div><div class="v num">${num(wbal)}</div><div class="small muted">اضغط لعرض الحركة</div></div>` : ""}
      ${loy ? `<div class="stat brand"><div class="l">كارت الولاء</div><div class="v num">${Math.min(loy.stamps, loy.every - 1)} / ${loy.every - 1}</div><div class="small muted">${loy.eligible ? "🎁 الزيارة القادمة مجانية" : `باقي ${loy.every - 1 - loy.stamps} زيارة للمجانية`}</div></div>` : ""}
    </div>` : ""}
    ${subs.length ? `<div class="card"><h3>الاشتراكات</h3><div class="list">${subs.map(subRow).join("")}</div></div>` : ""}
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
  S.acts.statement = () => companyStatement(c);
  S.acts.newSub = () => subModal(null, { ...c, cars }, (sv) => (location.hash = `#/sub/${sv.id}`));
  S.acts.topup = () => topupModal(c, () => viewCustomer(id));
  S.acts.wHist = () => walletHistory(c);
  S.acts.openSub = (el) => (location.hash = `#/sub/${el.dataset.id}`);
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
  const st = { section: S.lastSection, customer: null, carId: params.car || null, picks: new Set(), carpets: [] };
  const carpetSvcs = () => S.services.filter((s) => s.active && s.section === "carpet");
  const curSize = () => (st.customer?.cars || []).find((c) => c.id === st.carId)?.size || "sedan";
  const defPrice = () => S.settings.carpetPrice || carpetSvcs()[0]?.price || "";
  const newCarpet = () => ({ length: "", width: "", price: defPrice(), service_id: carpetSvcs()[0]?.id || "", file: null });
  // keep typed values when the form is redrawn (add/remove a carpet)
  const syncCarpets = () => $$("[data-cp]", m).forEach((el) => { const i = Number(el.dataset.i); if (st.carpets[i]) st.carpets[i][el.dataset.cp] = el.value; });
  const carpetCard = () => {
    const showMoney = can("prices_view");
    const svcs = carpetSvcs();
    return `<div class="card-title" style="margin-top:4px"><h3>السجاد (${st.carpets.length})</h3><button type="button" class="btn sm primary" data-act="addCarpet">${icon("plus", 'width="15" height="15"')} سجادة</button></div>
      ${st.carpets.map((c, i) => `<div class="card" style="box-shadow:none;background:var(--bg)">
        <div class="card-title"><b>سجادة ${i + 1}</b>${st.carpets.length > 1 ? `<button type="button" class="icon-btn" data-act="delCarpet" data-i="${i}">${icon("trash")}</button>` : ""}</div>
        ${svcs.length > 1 ? `<div class="field"><label>النوع</label><select class="input" data-cp="service_id" data-i="${i}">${svcs.map((x) => `<option value="${x.id}" ${x.id === c.service_id ? "selected" : ""}>${esc(x.name)}${x.price != null && showMoney ? ` (${num(x.price)}/م²)` : ""}</option>`).join("")}</select></div>` : ""}
        <div class="grid2">
          <div class="field"><label>الطول (م)</label><input class="input" type="number" step="any" inputmode="decimal" data-cp="length" data-i="${i}" value="${esc(c.length)}"></div>
          <div class="field"><label>العرض (م)</label><input class="input" type="number" step="any" inputmode="decimal" data-cp="width" data-i="${i}" value="${esc(c.width)}"></div>
          ${showMoney ? `<div class="field"><label>سعر المتر</label><input class="input" type="number" step="any" inputmode="decimal" data-cp="price" data-i="${i}" value="${esc(c.price)}"></div>` : ""}
          <div class="field"><label>صورة السجادة</label><label class="btn ${c.file ? "ok" : ""}" style="justify-content:center">${icon("camera", 'width="17" height="17"')} ${c.file ? "تم اختيار صورة ✓" : "إضافة صورة"}<input type="file" accept="image/*" hidden data-cpfile="${i}"></label></div>
        </div>
        <div class="small" id="cpSum${i}"></div>
      </div>`).join("")}
      <div id="cpTotal" style="font-weight:800;margin-bottom:8px"></div>`;
  };
  const updateCarpetTotals = () => {
    const showMoney = can("prices_view");
    let area = 0, total = 0;
    st.carpets.forEach((c, i) => {
      const a = Number(c.length) * Number(c.width) || 0, t = a * (Number(c.price) || 0);
      area += a; total += t;
      const el = $(`#cpSum${i}`);
      if (el) el.textContent = a ? `المساحة ${num(+a.toFixed(2))} م²${showMoney ? ` · ${num(+t.toFixed(2))} ${S.settings.currency}` : ""}` : "";
    });
    const tt = $("#cpTotal");
    if (tt) tt.textContent = area ? `الإجمالي: ${num(+area.toFixed(2))} م²${showMoney ? ` · ${num(+total.toFixed(2))} ${S.settings.currency}` : ""}` : "";
  };
  if (params.customer) {
    st.customer = await q(sb.from("customers").select("*, cars(*)").eq("id", params.customer).single());
  }
  const render = () => {
    const cars = (st.customer?.cars || []).filter((x) => !x.deleted_at);
    if (st.customer && !st.carId && cars.length === 1) st.carId = cars[0].id;
    const techs = S.techs.filter((t) => t.active && (!t.section || t.section === st.section));
    const svcs = S.services.filter((s) => s.active && s.section === st.section);
    m.innerHTML = `
      <div class="card"><h3>القسم</h3><div class="seg">${secList().map((s) => `<button data-act="sec" data-v="${s}" class="${st.section === s ? "on" : ""}">${sec(s)}</button>`).join("")}</div></div>
      <div class="card"><div class="card-title"><h3>العميل</h3>${st.customer ? `<button class="btn sm ghost" data-act="clearCust">تغيير</button>` : ""}</div>
        ${st.customer ? `<div class="t" style="font-weight:700">${esc(st.customer.name)}</div><div class="small muted"><span dir="ltr">${esc(st.customer.phone || "")}</span> ${addrLine(st.customer)}</div>
          ${st.section === "carpet" ? "" : `<div class="divider"></div><h3>السيارة</h3>
          <div class="list">${cars.map((x) => `<label class="check"><input type="radio" name="car" value="${x.id}" ${st.carId === x.id ? "checked" : ""}> ${carLine(x) || "سيارة"}</label>`).join("") || '<div class="muted small">لا توجد سيارات مسجلة</div>'}</div>
          ${can("customers_edit") ? `<button class="btn sm" style="margin-top:8px" data-act="addCar">${icon("plus", 'width="15" height="15"')} سيارة جديدة</button>` : ""}`}`
        : `<div class="search">${icon("search")}<input class="input" id="custQ" placeholder="ابحث بالاسم أو التليفون أو اللوحة" autocomplete="off"></div>
          <div class="list" id="custRes"></div>
          ${can("customers_edit") ? `<button class="btn block" style="margin-top:10px" data-act="newCust">${icon("plus", 'width="16" height="16"')} عميل جديد</button>` : ""}`}
      </div>
      ${st.customer ? `<form class="card" id="jobForm">
        ${st.section === "carpet" ? carpetCard() : ""}
        <h3>التفاصيل</h3>
        <div class="grid2">${st.section === "carpet" ? "" : field("odometer", "العداد (كم)", "", { type: "number" })}
          ${selectField("technician_id", "الفني (اختياري)", [["", "— بدون —"], ...techs.map((t) => [t.id, t.name])])}</div>
        ${field("technician_name", "أو اكتب اسم الفني", "", { ph: "لو الفني غير موجود في القائمة" })}
        ${field("complaint", st.section === "maint" ? "شكوى العميل / المطلوب" : "المطلوب", "", { type: "textarea" })}
        ${st.section === "carpet" ? field("pickup_address", "عنوان الاستلام / التوصيل (اختياري)", [st.customer.address_text, addrLine(st.customer).replace(/<[^>]+>/g, "")].filter(Boolean)[0] || "") : ""}
        ${svcs.length && st.section !== "carpet" ? `<h3 style="margin-top:6px">اختيار سريع للخدمات</h3><div class="chips" style="flex-wrap:wrap">${svcs.map((s) => `<button type="button" class="chip ${st.picks.has(s.id) ? "on" : ""}" data-act="pick" data-id="${s.id}">${esc(s.name)}${s.price != null && can("prices_view") ? ` · ${num(svcPrice(s, curSize()))}` : ""}</button>`).join("")}</div>` : ""}
        <button class="btn primary block" type="submit" style="margin-top:8px">إنشاء أمر الشغل</button>
      </form>` : ""}`;
    $$("input[name=car]", m).forEach((r) => r.addEventListener("change", () => {
      st.carId = r.value;
      if (can("prices_view")) $$("#jobForm [data-act=pick]").forEach((b) => { const sv = S.services.find((x) => x.id === b.dataset.id); if (sv?.price != null) b.textContent = `${sv.name} · ${num(svcPrice(sv, curSize()))}`; });
    }));
    $$("[data-cp]", m).forEach((el) => el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => {
      const c = st.carpets[Number(el.dataset.i)];
      c[el.dataset.cp] = el.value;
      if (el.dataset.cp === "service_id") {
        const sv = carpetSvcs().find((x) => x.id === el.value);
        if (sv?.price != null) { c.price = sv.price; const pi = $(`[data-cp=price][data-i="${el.dataset.i}"]`, m); if (pi) pi.value = sv.price; }
      }
      updateCarpetTotals();
    }));
    $$("[data-cpfile]", m).forEach((el) => el.addEventListener("change", () => {
      const i = Number(el.dataset.cpfile);
      st.carpets[i].file = el.files[0] || null;
      syncCarpets(); render();
    }));
    updateCarpetTotals();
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
        const isCarpet = st.section === "carpet";
        if (isCarpet) {
          syncCarpets();
          if (!st.carpets.some((c) => Number(c.length) > 0 && Number(c.width) > 0)) throw new Error("اكتب طول وعرض سجادة واحدة على الأقل");
        }
        const job = await q(sb.from("job_orders").insert({
          section: st.section, customer_id: st.customer.id, car_id: isCarpet ? null : st.carId, odometer: isCarpet ? null : numOrNull(f.odometer),
          technician_id: nul(f.technician_id), technician_name: nul(f.technician_name), complaint: nul(f.complaint), pickup_address: nul(f.pickup_address),
        }).select().single());
        const items = S.services.filter((s) => st.picks.has(s.id)).map((s) => ({ job_id: job.id, kind: "service", service_id: s.id, description: s.name, qty: 1, unit_price: svcPrice(s, curSize()), ...(st.section === "carpet" ? { item_status: "received" } : {}) }));
        if (isCarpet) {
          let n = 0;
          for (const c of st.carpets) {
            const L = Number(c.length), W = Number(c.width);
            if (!(L > 0 && W > 0)) continue;
            n++;
            const sv = carpetSvcs().find((x) => x.id === c.service_id);
            items.push({ job_id: job.id, kind: "service", service_id: sv?.id || null, description: `سجادة ${n}${sv && carpetSvcs().length > 1 ? " — " + sv.name : ""}`,
              length: L, width: W, qty: +(L * W).toFixed(2), unit_price: Number(c.price) || 0, item_status: "received" });
            if (c.file) {
              try {
                const blob = await compressImage(c.file);
                const path = `${S.center.id}/${job.id}/${crypto.randomUUID()}.jpg`;
                const { error } = await sb.storage.from("photos").upload(path, blob, { contentType: "image/jpeg" });
                if (error) throw error;
                await q(sb.from("job_photos").insert({ job_id: job.id, path, stage: "before", caption: `سجادة ${n}` }));
              } catch (pe) { fail(pe); }
            }
          }
        }
        if (items.length) await q(sb.from("job_items").insert(items));
        if (job.odometer && st.carId) sb.from("cars").update({ odometer: job.odometer }).eq("id", st.carId).then(() => {});
        localStorage.setItem("sc_section", st.section); S.lastSection = st.section;
        toast(`تم إنشاء أمر الشغل #${job.number}`);
        location.replace(`#/job/${job.id}`);
      } catch (er) { fail(er); btn.disabled = false; }
    });
  };
  S.acts.sec = (el) => { st.section = el.dataset.v; st.picks.clear(); if (st.section === "carpet" && !st.carpets.length) st.carpets.push(newCarpet()); render(); };
  S.acts.addCarpet = () => { syncCarpets(); st.carpets.push(newCarpet()); render(); };
  S.acts.delCarpet = (el) => { syncCarpets(); st.carpets.splice(Number(el.dataset.i), 1); render(); };
  if (st.section === "carpet") st.carpets.push(newCarpet());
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
  const phTile = (p) => `<div class="ph" data-act="photo" data-id="${p.id}"><img loading="lazy" src="${esc(urls[p.path] || "")}" alt=""><span class="tag">${p.caption ? esc(p.caption) : { before: "قبل", after: "بعد", inspection: "فحص" }[p.stage] || "أخرى"}</span></div>`;
  const wa = waPhone(j.customer_phone);
  const today = ymd(new Date());
  const [loy, wbal, offers] = await Promise.all([
    j.loyalty_free || !(S.settings.loyalty?.sections || ["wash"]).includes(j.section) ? null : loyaltyInfo(j.customer_id, j.id).catch(() => null),
    can("payments") ? walletBalance(j.customer_id).catch(() => 0) : 0,
    canInfo ? q(sb.from("offers").select("*").is("deleted_at", null).eq("active", true)).then((r) => r.filter((o) => (!o.section || o.section === j.section) && (!o.starts_on || o.starts_on <= today) && (!o.ends_on || o.ends_on >= today))).catch(() => []) : [],
  ]);
  const isCarpet = j.section === "carpet";
  const ins = j.inspection;
  const audios = await q(sb.from("job_audio").select("*").eq("job_id", id).is("deleted_at", null).order("created_at")).catch(() => []);
  const media = {};
  const mpaths = [...audios.map((a) => a.path), j.sign_in_path, j.sign_out_path].filter(Boolean);
  if (mpaths.length) { const { data } = await sb.storage.from("photos").createSignedUrls(mpaths, 3600); (data || []).forEach((d) => d.signedUrl && (media[d.path] = d.signedUrl)); }
  const insZones = ins ? Object.entries(ins.zones || {}) : [];
  const appliedOffer = j.offer_id ? (offers.find((o) => o.id === j.offer_id) || { name: "عرض" }) : null;

  m.innerHTML = `
    ${j.deleted_at ? '<div class="card" style="background:var(--bad-soft);color:var(--bad)">هذا الأمر في السلة</div>' : ""}
    <div class="card">
      <div class="card-title"><div style="display:flex;gap:6px;flex-wrap:wrap">${statusBadge(j.status)} ${secBadge(j.section)}</div>
        ${canInfo ? `<button class="icon-btn" data-act="editInfo">${icon("edit")}</button>` : ""}</div>
      <div style="font-weight:700;font-size:17px"><a href="#/customer/${j.customer_id}">${esc(j.customer_name)}</a></div>
      <div class="small">${j.section === "carpet" && !j.plate ? "" : j.plate || j.make ? icon("car", 'width="15" height="15" style="vertical-align:-3px"') + " " + carLine(j) : '<span class="muted">بدون سيارة محددة</span>'}</div>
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
      ${j.rating ? `<div class="card" style="margin:10px 0 0;box-shadow:none;background:${j.rating >= 4 ? "var(--ok-soft)" : "var(--bad-soft)"};border:0"><b>تقييم العميل: ${"★".repeat(j.rating)}${"☆".repeat(5 - j.rating)}</b>${j.rating_note ? `<div class="small">${esc(j.rating_note)}</div>` : ""}</div>` : ""}
      ${!j.deleted_at ? `<div class="btns" style="margin-top:10px">
        ${wa && j.status === "approved" ? `<button class="btn sm" data-act="waReady">${icon("chat", 'width="15" height="15"')} إبلاغ العميل: جاهزة</button>` : ""}
        ${wa && j.status === "delivered" && !j.rating ? `<button class="btn sm" data-act="waReview">${icon("chat", 'width="15" height="15"')} طلب تقييم</button>` : ""}
        ${(can("jobs_create") || can("bookings")) && j.status !== "cancelled" ? `<button class="btn sm" data-act="trip">جدولة استلام/توصيل</button>` : ""}</div>` : ""}
    </div>

    ${(isCarpet && j.pickup_address) || loy || j.loyalty_free || offers.length || appliedOffer || wbal > 0 || (j.section !== "maint" || ins) ? `<div class="card">
      ${isCarpet && j.pickup_address ? `<div class="small"><b>عنوان الاستلام/التوصيل:</b> ${esc(j.pickup_address)}</div><div class="divider"></div>` : ""}
      ${j.loyalty_free ? `<div><span class="badge st-approved">🎁 غسلة مجانية (كارت الولاء)</span></div>` : loy ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div><b>كارت الولاء:</b> <span class="num">${Math.min(loy.stamps, loy.every - 1)} / ${loy.every - 1}</span> <span class="small muted">قبل هذه الزيارة</span></div>
        ${loy.eligible && canInfo ? `<button class="btn sm ok" data-act="loyFree">🎁 تطبيق الغسلة المجانية</button>` : loy.eligible ? '<span class="badge st-approved">مستحق غسلة مجانية</span>' : ""}</div>` : ""}
      ${appliedOffer ? `<div style="margin-top:8px"><span class="badge st-new">العرض: ${esc(appliedOffer.name)}</span> ${canInfo ? `<button class="btn ghost sm" data-act="offerOff">إلغاء العرض</button>` : ""}</div>`
        : offers.length && canInfo && !j.loyalty_free ? `<div style="margin-top:8px"><button class="btn sm" data-act="offer">تطبيق عرض (${offers.length})</button></div>` : ""}
      ${wbal > 0 ? `<div class="small" style="margin-top:8px">رصيد العميل المدفوع مقدماً: <b style="color:var(--ok)">${money(wbal)}</b></div>` : ""}
      ${j.section !== "carpet" || ins ? `<div class="divider"></div><div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <div><b>فحص قبل الشغل:</b> ${ins ? (insZones.length ? insZones.map(([k, v]) => `${ZONES.find((z) => z[0] === k)?.[1]}: ${esc(v)}`).join("، ") : "لا توجد ملاحظات") + (ins.agreed ? " · ✓ وافق العميل" : "") : '<span class="muted">لم يتم</span>'}
        ${ins?.belongings?.length || ins?.belongings_note ? `<div class="small"><b>أغراض العميل:</b> ${esc([...(ins.belongings || []), ins.belongings_note].filter(Boolean).join("، "))}</div>` : ""}
        ${ins?.notes ? `<div class="small muted">${esc(ins.notes)}</div>` : ""}</div>
        ${canInfo ? `<button class="btn sm" data-act="inspect">${ins ? "تعديل" : "فحص"}</button>` : ""}</div>` : ""}
    </div>` : ""}

    <div class="card">
      <div class="card-title"><h3>${isCarpet ? `السجاد (${items.length}) · في المكان ${items.filter((i) => (i.item_status || "received") !== "delivered").length}` : "الخدمات وقطع الغيار"}</h3><div class="btns">
        ${isCarpet && can("jobs_edit") && !j.deleted_at && items.some((i) => (i.item_status || "received") !== "delivered") ? `<button class="btn sm ok" data-act="deliverPieces">تسليم سجاد</button>` : ""}
        ${isCarpet && can("jobs_edit") && !j.deleted_at && items.length && items.every((i) => i.item_status === "delivered") && !["delivered", "cancelled", "rejected"].includes(j.status) ? `<button class="btn sm ok" data-act="closeCarpet">كل السجاد اتسلّم — إغلاق الأوردر</button>` : ""}
        ${canItems ? `<button class="btn sm primary" data-act="addItem">${icon("plus", 'width="15" height="15"')} إضافة</button>` : ""}</div></div>
      ${items.length ? `<table class="items"><thead><tr><th>البيان</th><th>الكمية</th>${showMoney ? "<th>السعر</th><th style='text-align:end'>الإجمالي</th>" : ""}</tr></thead><tbody>
        ${items.map((it) => `<tr ${canItems ? `data-act="editItem" data-id="${it.id}" style="cursor:pointer"` : ""}>
          <td><div style="font-weight:600">${esc(it.description)}</div><div class="small muted">${isCarpet && it.width ? `${num(it.width)} × ${num(it.length)} م` : KINDS[it.kind]}</div>
            ${isCarpet ? `<div style="margin-top:4px">${pieceBtn(it, can("jobs_edit") && !j.deleted_at).replace('data-act="next"', 'data-act="istat"')}</div>` : ""}</td>
          <td class="num">${num(it.qty)}</td>${showMoney ? `<td class="num">${num(it.unit_price)}</td><td class="n num">${num(it.qty * it.unit_price)}</td>` : ""}</tr>`).join("")}
      </tbody></table>` : '<div class="muted small">لم تتم إضافة بنود بعد</div>'}
      ${showMoney ? `<div class="totals">
        <span class="muted">المجموع</span><span class="num">${money(j.subtotal)}</span>
        <span class="muted">الخصم ${canInfo ? `<button class="btn ghost sm" style="padding:0 6px" data-act="discount">تعديل</button>` : ""}</span><span class="num">${money(j.discount)}</span>
        <span class="g">الإجمالي</span><span class="g num">${money(j.total)}</span>
        <span class="muted">المدفوع</span><span class="num" style="color:var(--ok)">${money(j.paid)}</span>
        <span class="muted">المتبقي</span><span class="num" style="color:${Number(j.balance) > 0.009 ? "var(--bad)" : "var(--ok)"};font-weight:700">${money(j.balance)}</span>
        ${approver && Number(j.cost) > 0 ? `<span class="muted small">التكلفة (قطع ومستهلكات) · الربح التقديري</span><span class="num small">${num(j.cost)} · ${num(j.total - j.cost)}</span>` : ""}
      </div>` : ""}
    </div>

    ${can("payments") ? `<div class="card">
      <div class="card-title"><h3>التحصيل</h3>${!j.deleted_at && j.status !== "cancelled" ? `<button class="btn sm ok" data-act="pay">${icon("plus", 'width="15" height="15"')} تحصيل</button>` : ""}</div>
      ${pays.length ? `<div class="list">${pays.map((p) => `<div class="row" style="box-shadow:none" data-act="payRow" data-id="${p.id}"><div class="main">
        <div class="t num">${money(p.amount)} · ${payLabel(p.method)}</div><div class="s">${fmtDate(p.created_at)} · ${person(p.created_by)}${p.notes ? " · " + esc(p.notes) : ""}</div></div></div>`).join("")}</div>` : '<div class="muted small">لا توجد مدفوعات</div>'}
    </div>` : ""}

    <div class="card">
      <div class="card-title"><h3>الصور (${photos.length})</h3>${photos.some((p) => p.stage === "before") && photos.some((p) => p.stage === "after") ? `<button class="btn sm primary" data-act="collage">تصميم قبل/بعد</button>` : ""}</div>
      <div class="photos">
        ${photos.map(phTile).join("")}
        ${!j.deleted_at ? `<label class="ph add">${icon("camera", 'width="26" height="26"')}صور قبل<input type="file" accept="image/*" multiple hidden data-stage="before"></label>
        <label class="ph add">${icon("camera", 'width="26" height="26"')}صور بعد<input type="file" accept="image/*" multiple hidden data-stage="after"></label>
        ${j.section !== "maint" || ins ? `<label class="ph add">${icon("camera", 'width="26" height="26"')}صور فحص<input type="file" accept="image/*" multiple hidden data-stage="inspection"></label>` : ""}` : ""}
      </div>
      <div id="upState" class="small muted" style="margin-top:8px"></div>
    </div>

    <div class="card">
      <div class="card-title"><h3>ملاحظات صوتية (${audios.length})</h3>${!j.deleted_at ? `<button class="btn sm" data-act="rec">🎙️ تسجيل</button>` : ""}</div>
      ${audios.map((a) => `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><audio controls preload="none" src="${esc(media[a.path] || "")}" style="flex:1;height:38px"></audio>
        <span class="small muted" style="white-space:nowrap">${person(a.created_by)} · ${fmtDate(a.created_at)}</span>
        ${can("photos_delete") || a.created_by === S.me.id ? `<button class="icon-btn" data-act="delAudio" data-id="${a.id}">${icon("trash")}</button>` : ""}</div>`).join("") || '<div class="muted small">سجّل وصف العطل أو أي ملاحظة بصوتك بدل الكتابة.</div>'}
    </div>

    ${j.sign_in_path || j.sign_out_path || !j.deleted_at ? `<div class="card"><div class="card-title"><h3>توقيعات العميل</h3>
      ${!j.deleted_at ? `<div class="btns">${!j.sign_in_path ? `<button class="btn sm" data-act="signIn">توقيع الاستلام</button>` : ""}${!j.sign_out_path && ["approved", "delivered"].includes(j.status) ? `<button class="btn sm" data-act="signOut">توقيع التسليم</button>` : ""}</div>` : ""}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div><div class="small muted">عند الاستلام</div>${j.sign_in_path ? `<img src="${esc(media[j.sign_in_path] || "")}" style="width:100%;background:#fff;border-radius:8px;border:1px solid var(--line)">` : '<div class="small muted">—</div>'}</div>
        <div><div class="small muted">عند التسليم</div>${j.sign_out_path ? `<img src="${esc(media[j.sign_out_path] || "")}" style="width:100%;background:#fff;border-radius:8px;border:1px solid var(--line)">` : '<div class="small muted">—</div>'}</div>
      </div></div>` : ""}

    <div class="btns" style="justify-content:center">
      ${wa ? `<button class="btn" data-act="wa">${icon("chat", 'width="17" height="17"')} إرسال للعميل</button>` : ""}
      <button class="btn" data-act="print">${icon("print", 'width="17" height="17"')} طباعة</button>
      ${can("audit") ? `<button class="btn" data-act="history">${icon("history", 'width="17" height="17"')} سجل التعديلات</button>` : ""}
      ${can("delete") && !j.deleted_at ? `<button class="btn danger" data-act="del">${icon("trash", 'width="17" height="17"')} حذف</button>` : ""}
    </div>`;

  const reload = () => viewJob(id);
  const tplVars = () => ({ name: j.customer_name, plate: j.plate || "", center: S.settings.appName, total: `${num(j.total)} ${S.settings.currency}`, number: j.number, link: S.settings.reviewLink || "" });
  S.acts.waReady = () => openWa(j.customer_phone, tpl("ready", tplVars()));
  S.acts.waReview = () => openWa(j.customer_phone, tpl("review", { ...tplVars(), link: rateLink(j.rating_token) }));
  S.acts.trip = async () => {
    const c = await q(sb.from("customers").select("*").eq("id", j.customer_id).single());
    tripModal({ kind: j.status === "approved" || j.status === "delivered" ? "delivery" : "pickup", job_id: j.id, customer_id: c.id, name: c.name, phone: c.phone,
      address: j.pickup_address || [c.address_text, addrLine(c).replace(/<[^>]+>/g, "")].filter(Boolean)[0] || "", location_url: c.location_url }, () => toast("تمت جدولة المشوار"));
  };
  S.acts.inspect = () => inspectionModal(j, reload);
  S.acts.loyFree = async () => {
    if (!(await confirmBox(`تطبيق غسلة مجانية؟ سيصبح الخصم ${money(j.subtotal)} ويبدأ الكارت من جديد.`, { ok: "تطبيق", danger: false }))) return;
    await q(sb.from("job_orders").update({ loyalty_free: true, discount: Number(j.subtotal), offer_id: null }).eq("id", id));
    toast("تم تطبيق الغسلة المجانية"); reload();
  };
  S.acts.offer = () => modal({
    title: "تطبيق عرض", noForm: true,
    body: `<div class="list">${offers.map((o) => { const d = o.kind === "percent" ? Number(j.subtotal) * o.value / 100 : Math.min(Number(o.value), Number(j.subtotal)); return `<div class="row" data-act="pick" data-id="${o.id}" data-d="${d.toFixed(2)}"><div class="main"><div class="t">${esc(o.name)}</div><div class="s">${o.kind === "percent" ? `${num(o.value)}%` : money(o.value)}</div></div><div class="end num" style="color:var(--ok);font-weight:700">- ${num(d)}</div></div>`; }).join("")}</div>`,
    acts: { pick: async (el) => { await q(sb.from("job_orders").update({ offer_id: el.dataset.id, discount: Number(el.dataset.d) }).eq("id", id)); closeModal(); toast("تم تطبيق العرض"); reload(); } },
  });
  S.acts.offerOff = async () => { await q(sb.from("job_orders").update({ offer_id: null, discount: 0 }).eq("id", id)); reload(); };
  S.acts.istat = async (el, e) => {
    e?.stopPropagation();
    if (!can("jobs_edit")) return;
    const it = items.find((x) => x.id === el.dataset.id);
    const r = await advancePiece(it);
    if (r === null) return deliverPiecesModal(j, items, reload);
    reload();
  };
  S.acts.deliverPieces = () => deliverPiecesModal(j, items, reload);
  S.acts.closeCarpet = async () => { await q(sb.from("job_orders").update({ status: "delivered" }).eq("id", j.id)); toast("تم إغلاق الأوردر"); reload(); };
  S.acts.collage = () => beforeAfterModal(j, photos).catch(fail);
  S.acts.rec = () => recordVoice(j, reload);
  S.acts.delAudio = async (el) => { if (await confirmBox("حذف الرسالة الصوتية؟", { ok: "حذف" })) { await q(sb.from("job_audio").update({ deleted_at: new Date().toISOString(), deleted_by: S.me.id }).eq("id", el.dataset.id)); reload(); } };
  S.acts.signIn = async () => { const b = await signaturePad("توقيع العميل على الاستلام"); if (b) { await uploadSignature(j, b, "in"); reload(); } };
  S.acts.signOut = async () => { const b = await signaturePad("توقيع العميل على التسليم"); if (b) { await uploadSignature(j, b, "out"); reload(); } };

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
    if (to === "delivered" && !j.sign_out_path) { const b = await signaturePad("توقيع العميل على الاستلام (التسليم)"); if (b) await uploadSignature(j, b, "out").catch(fail); }
    toast(STATUS[to]); refreshPendingDot(); reload();
  };

  S.acts.editInfo = async () => {
    const cars = await q(sb.from("cars").select("*").eq("customer_id", j.customer_id).is("deleted_at", null));
    const techs = S.techs.filter((t) => t.active || t.id === j.technician_id);
    modal({
      title: "تعديل بيانات الأمر",
      body: `${selectField("section", "القسم", secList().map((x) => [x, S.settings.sections[x]]), j.section)}
        ${j.section === "carpet" ? "" : selectField("car_id", "السيارة", [["", "— بدون —"], ...cars.map((c) => [c.id, [c.plate, c.make, c.model].filter(Boolean).join(" ") || "سيارة"])], j.car_id)}
        <div class="grid2">${j.section === "carpet" ? "" : field("odometer", "العداد", j.odometer, { type: "number" })}
          ${selectField("technician_id", "الفني", [["", "— بدون —"], ...techs.map((t) => [t.id, t.name])], j.technician_id)}</div>
        ${field("technician_name", "أو اكتب اسم الفني", j.technician_name)}
        ${field("complaint", "المطلوب / الشكوى", j.complaint, { type: "textarea" })}
        ${field("notes", "ملاحظات داخلية", j.notes, { type: "textarea" })}
        ${field("pickup_address", "عنوان الاستلام / التوصيل", j.pickup_address)}`,
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        await q(sb.from("job_orders").update({
          section: f.section, car_id: j.section === "carpet" ? j.car_id : nul(f.car_id), odometer: j.section === "carpet" ? j.odometer : numOrNull(f.odometer), technician_id: nul(f.technician_id),
          technician_name: nul(f.technician_name), complaint: nul(f.complaint), notes: nul(f.notes), pickup_address: nul(f.pickup_address),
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

  const itemModal = async (it) => {
    const isNew = !it;
    const svcs = S.services.filter((x) => x.active && x.section === j.section);
    it = it || (isCarpet ? { kind: "service", qty: "", description: `سجادة ${items.length + 1}`, unit_price: S.settings.carpetPrice || svcs[0]?.price || "", service_id: svcs[0]?.id } : { kind: "service", qty: 1 });
    const parts = await q(sb.from("stock_v").select("id,name,unit,sale_price,unit_cost,on_hand").is("deleted_at", null).eq("active", true).eq("kind", "part").order("name")).catch(() => []);
    modal({
      title: isNew ? "إضافة بند" : "تعديل بند",
      body: `<div class="seg" style="margin-bottom:12px">${Object.entries(KINDS).map(([k, l]) => `<button type="button" data-act="kind" data-v="${k}" class="${it.kind === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <input type="hidden" name="kind" value="${it.kind}">
        ${svcs.length ? selectField("service_id", "من قائمة الخدمات", [["", "— كتابة يدوية —"], ...svcs.map((x) => [x.id, x.name + (x.price != null && showMoney ? ` (${num(svcPrice(x, j.car_size))}${isCarpet ? "/م²" : ""})` : "")])], it.service_id || "", 'id="svcSel"') : ""}
        ${parts.length ? selectField("stock_item_id", "قطعة من المخزن (تُخصم تلقائياً)", [["", "—"], ...parts.map((x) => [x.id, `${x.name} — متاح ${num(x.on_hand)}`])], it.stock_item_id || "", 'id="partSel"') : ""}
        ${field("description", "البيان", it.description, { req: true, attrs: 'id="descIn"' })}
        ${isCarpet ? `<div class="grid2">${field("width", "العرض (م)", it.width ?? "", { type: "number", attrs: 'id="wIn"' })}${field("length", "الطول (م)", it.length ?? "", { type: "number", attrs: 'id="lIn"' })}</div>` : ""}
        <div class="grid2">${field("qty", isCarpet ? "المساحة م² (أو العدد)" : "الكمية", it.qty, { type: "number", attrs: 'id="qtyIn"' })}
          ${showMoney ? field("unit_price", isCarpet ? "السعر للمتر / للوحدة" : "سعر الوحدة", it.unit_price ?? "", { type: "number", attrs: 'id="priceIn"' }) : ""}</div>
        ${isCarpet && isNew ? `<div class="field"><label>صورة السجادة (اختياري)</label><input class="input" type="file" accept="image/*" id="cpImg"></div>` : ""}
        ${showMoney && approver ? field("unit_cost", "تكلفة الوحدة (اختياري — تُحسب تلقائياً من المخزن)", it.unit_cost ?? "", { type: "number" }) : ""}
        ${!isNew ? `<button type="button" class="btn danger block" style="margin-bottom:10px" data-act="delItem">${icon("trash", 'width="16" height="16"')} حذف البند</button>` : ""}`,
      acts: {
        kind: (el) => { $$("#modal [data-act=kind]").forEach((b) => b.classList.toggle("on", b === el)); $('#modal [name=kind]').value = el.dataset.v; },
        delItem: async () => { await q(sb.from("job_items").delete().eq("id", it.id)); closeModal(); reload(); },
      },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        if (!f.description) throw new Error("اكتب البيان");
        const rec = { kind: f.kind, service_id: nul(f.service_id), description: f.description, qty: Number(f.qty || 1), stock_item_id: nul(f.stock_item_id) };
        if (rec.stock_item_id) rec.kind = "part";
        if (isCarpet) { rec.width = numOrNull(f.width); rec.length = numOrNull(f.length); if (isNew) rec.item_status = "received"; }
        if (showMoney) rec.unit_price = Number(f.unit_price || 0);
        if ("unit_cost" in f) rec.unit_cost = numOrNull(f.unit_cost);
        const img = $("#cpImg")?.files?.[0];
        if (isNew) await q(sb.from("job_items").insert({ ...rec, job_id: id, unit_price: rec.unit_price ?? 0 }));
        else await q(sb.from("job_items").update(rec).eq("id", it.id));
        if (img) {
          const path = `${j.center_id}/${id}/${crypto.randomUUID()}.jpg`;
          const { error } = await sb.storage.from("photos").upload(path, await compressImage(img), { contentType: "image/jpeg" });
          if (error) throw error;
          await q(sb.from("job_photos").insert({ job_id: id, path, stage: "before", caption: rec.description }));
        }
        closeModal(); reload();
      },
    });
    const sel = $("#svcSel");
    if (sel) sel.addEventListener("change", () => {
      const sv = S.services.find((x) => x.id === sel.value);
      if (!sv) return;
      $("#descIn").value = sv.name;
      if ($("#priceIn") && sv.price != null) $("#priceIn").value = svcPrice(sv, j.car_size);
    });
    const ps = $("#partSel");
    if (ps) ps.addEventListener("change", () => {
      const pt = parts.find((x) => x.id === ps.value);
      if (!pt) return;
      $("#descIn").value = pt.name;
      $("#modal [name=kind]").value = "part";
      $$("#modal [data-act=kind]").forEach((b) => b.classList.toggle("on", b.dataset.v === "part"));
      if ($("#priceIn") && pt.sale_price != null) $("#priceIn").value = pt.sale_price;
    });
    const area = () => { const w = Number($("#wIn")?.value), l = Number($("#lIn")?.value); if (w > 0 && l > 0) $("#qtyIn").value = +(w * l).toFixed(2); };
    $("#wIn")?.addEventListener("input", area); $("#lIn")?.addEventListener("input", area);
  };
  S.acts.addItem = () => itemModal(null);
  S.acts.editItem = (el) => itemModal(items.find((x) => x.id === el.dataset.id));

  S.acts.pay = () => modal({
    title: "تحصيل مبلغ",
    body: `${field("amount", `المبلغ (${esc(S.settings.currency)})`, Number(j.balance) > 0 ? Number(j.balance).toFixed(2).replace(/\.00$/, "") : "", { type: "number", req: true })}
      ${selectField("method", "طريقة الدفع", [...S.settings.payMethods.map((x) => [x.id, x.label]), ...(wbal > 0 ? [["wallet", `من رصيد العميل (متاح ${num(wbal)})`]] : [])], "cash")}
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
  S.acts.print = () => printJob(j, items, pays, media);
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

function printJob(j, items, pays, media = {}) {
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
    ${j.inspection?.belongings?.length || j.inspection?.belongings_note ? `<p>أغراض العميل في السيارة: ${esc([...(j.inspection.belongings || []), j.inspection.belongings_note].filter(Boolean).join("، "))}</p>` : ""}
    ${j.sign_in_path || j.sign_out_path ? `<table style="margin-top:10px"><tr><td>توقيع الاستلام<br>${j.sign_in_path ? `<img src="${esc(media[j.sign_in_path] || "")}" style="height:70px">` : ""}</td>
      <td>توقيع التسليم<br>${j.sign_out_path ? `<img src="${esc(media[j.sign_out_path] || "")}" style="height:70px">` : ""}</td></tr></table>` : ""}
    <p style="margin-top:24px">${esc(S.settings.receiptNote || "")}</p>`;
  const imgs = $$("#print img");
  Promise.all(imgs.map((im) => (im.complete ? 1 : new Promise((r) => { im.onload = im.onerror = r; })))).then(() => window.print());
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
    ...(can("expenses") || can("reports") ? [["expense", "المصروفات حسب الصنف"], ["expense_worker", "يوميات ومرتبات كل عامل"]] : []),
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
    <div class="seg" style="margin-bottom:12px">${[["all", "الكل"], ...secList().map((x) => [x, sec(x)])].map(([v, l]) => `<button data-act="rsec" data-v="${v}" class="${R.section === v ? "on" : ""}">${l}</button>`).join("")}</div>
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
    data.comm = can("prices_view") ? await commissionRows(jobs, from, to).catch(() => []) : [];
    data.exps = (can("expenses") || can("reports")) && can("prices_view") && R.section === "all"
      ? await fetchAll(() => sb.from("expenses").select("*").is("deleted_at", null).gte("spent_on", R.from).lte("spent_on", R.to)).catch(() => []) : [];
    if (data.exps.length && !S.expCats) await loadExpCats().catch(() => {});
    draw();
  };
  const draw = () => {
    const { jobs, items, pays } = data;
    const valid = jobs.filter((j) => !["cancelled", "rejected"].includes(j.status));
    const revenue = valid.reduce((s, j) => s + Number(j.total), 0);
    const cost = valid.reduce((s, j) => s + Number(j.cost), 0);
    const collected = pays.filter((p) => p.method !== "wallet").reduce((s, p) => s + Number(p.amount), 0);
    const topups = pays.filter((p) => p.kind === "topup").reduce((s, p) => s + Number(p.amount), 0);
    const expTotal = data.exps.reduce((a, e) => a + Number(e.amount), 0);
    const expBy = (k) => data.exps.filter((e) => e.kind === k).reduce((a, e) => a + Number(e.amount), 0);
    const subPaid = pays.filter((p) => p.kind === "subscription" && p.method !== "wallet").reduce((s, p) => s + Number(p.amount), 0);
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
    else if (G === "expense") data.exps.forEach((e) => add(e.category_id || "", (S.expCats || []).find((c) => c.id === e.category_id)?.name || "بدون صنف", 1, Number(e.amount)));
    else if (G === "expense_worker") data.exps.filter((e) => e.technician_id).forEach((e) => add(e.technician_id, S.techs.find((t) => t.id === e.technician_id)?.name || "—", 1, Number(e.amount)));
    else if (G === "method") pays.forEach((p) => add(p.method, p.method === "wallet" ? "من الرصيد (مدفوع مسبقاً)" : S.settings.payMethods.find((x) => x.id === p.method)?.label || p.method, 1, Number(p.amount)));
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
    const cntLabel = G === "service" ? "الكمية" : ["method", "expense", "expense_worker"].includes(G) ? "عدد العمليات" : G === "kind" ? "عدد البنود" : "عدد الأوامر";
    $("#repBody").innerHTML = `
      <div class="stats">
        <div class="stat brand"><div class="l">عدد الأوامر</div><div class="v num">${valid.length}</div><div class="small muted">${jobs.length - valid.length ? `+${jobs.length - valid.length} ملغي/مرفوض` : ""}</div></div>
        ${showMoney ? `<div class="stat"><div class="l">الإيرادات</div><div class="v num">${num(revenue)}</div></div>` : ""}
        ${can("payments") ? `<div class="stat ok"><div class="l">المحصّل في الفترة</div><div class="v num">${num(collected)}</div>${topups || subPaid ? `<div class="small muted">منها شحن رصيد ${num(topups)} · اشتراكات ${num(subPaid)}</div>` : ""}</div>` : ""}
        ${showMoney ? `<div class="stat ${due > 0 ? "bad" : ""}"><div class="l">المتبقي على أوامر الفترة</div><div class="v num">${num(due)}</div></div>` : ""}
        ${showMoney && can("jobs_approve") && cost > 0 ? `<div class="stat"><div class="l">التكلفة (قطع ومستهلكات)</div><div class="v num">${num(cost)}</div></div>
          <div class="stat ok"><div class="l">الربح التقديري</div><div class="v num">${num(revenue - cost)}</div></div>` : ""}
        ${data.exps.length ? `<div class="stat bad" data-act="goExp"><div class="l">المصروفات والمرتبات</div><div class="v num">${num(expTotal)}</div><div class="small muted">يوميات ${num(expBy("daily"))} · مرتبات وسلف ${num(expBy("salary") + expBy("advance"))}</div></div>
          <div class="stat ${revenue - cost - expTotal >= 0 ? "ok" : "bad"}"><div class="l">صافي الربح</div><div class="v num">${num(revenue - cost - expTotal)}</div><div class="small muted">الإيرادات − التكلفة − المصروفات</div></div>` : ""}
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
      </div>
      ${data.comm?.length ? `<div class="card"><h3>عمولات الفنيين والعمال</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>الاسم</th><th style="text-align:end">الأوامر</th><th style="text-align:end">غسلات الاشتراك</th><th style="text-align:end">الإيراد</th><th style="text-align:end">العمولة</th></tr></thead><tbody>
        ${data.comm.map((r) => `<tr><td>${esc(r.name)}</td><td class="n">${r.jobs}</td><td class="n">${r.visits}</td><td class="n">${num(r.revenue)}</td><td class="n"><b>${num(r.commission)}</b></td></tr>`).join("")}</tbody></table></div>
        <p class="small muted" style="margin:8px 0 0">تُضبط العمولة لكل فني من «المزيد ← الفنيين».</p></div>` : ""}`;
    $("#grpSel").addEventListener("change", (e) => { R.group = e.target.value; draw(); });
  };
  S.acts.range = (el) => { setRange(el.dataset.v); $$("[data-act=range]").forEach((b) => b.classList.toggle("on", b === el)); $("#customRange [name=from]").value = R.from; $("#customRange [name=to]").value = R.to; load(); };
  S.acts.rsec = (el) => { R.section = el.dataset.v; $$("[data-act=rsec]").forEach((b) => b.classList.toggle("on", b === el)); load(); };
  S.acts.goExp = () => (location.hash = "#/expenses");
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
    ["#/subs", "الاشتراكات وجدول اليوم", "غسيل العمارات والكمبوندات، الباقات، ملصقات QR"],
    (can("bookings") || can("jobs_create")) && ["#/bookings", "الحجوزات", "حجوزات العملاء من الرابط أو التليفون"],
    can("reports") && can("prices_view") && ["#/owner", "لوحة المالك", "مقارنة الشهر بالسابق، الأهداف، أوقات الذروة، أفضل الخدمات والعمال"],
    (S.me.role === "manager" || (can("reports") && can("prices_view"))) && ["#/ask", "اسأل التطبيق", "اكتب سؤالك عن المركز بالعربي والذكاء الاصطناعي يرد من بياناتك"],
    ["#/queue", "شاشة الطابور", "ترتيب السيارات ووقت الانتظار"],
    can("customers_view") && ["#/reminders", "تذكير الصيانة الدورية", "السيارات المستحقة ورسائل واتساب جاهزة"],
    ["#/trips", "الاستلام والتوصيل", "مشاوير السائق اليومية بالعناوين والخريطة"],
    can("suppliers") && ["#/suppliers", "الموردين", "فواتير الشراء الآجل والسداد والمستحق"],
    ["#/notifs", "الإشعارات", "تفعيل الإشعارات على هذا الجهاز"],
    can("settings") && ["#/backups", "النسخ الاحتياطية", "نسخة أسبوعية تلقائية وتحميل Excel"],
    S.isPlatform && ["#/platform", "إدارة المراكز المشتركة", "تفعيل وإيقاف المراكز التي تشترك في التطبيق"],
    S.settings.carpetEnabled && ["#/carpets", sec("carpet"), "كل أوردرات السجاد وحالة كل قطعة"],
    (can("offers") || can("customers_view")) && ["#/offers", "العروض والعملاء الغائبين", "رسائل واتساب لمن لم يزرنا من فترة"],
    can("payments") && ["#/shift", "الوردية وتقفيل الخزنة", "مطابقة الدرج مع المسجل"],
    (can("expenses") || can("reports")) && ["#/expenses", "المصاريف والمرتبات واليوميات", "المصروفات بالأصناف، يوميات العمال، المرتبات والسلف"],
    (can("stock") || can("prices_view")) && ["#/stock", "المخزن", "المستهلكات وقطع الغيار وتكلفة الغسلة"],
    can("settings") && ["#/settings", "الإعدادات العامة", "اسم التطبيق، طرق الدفع، الحجز، الولاء، الرسائل"],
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
  S.acts.logout = async () => {
    if (oqGet().length && !(await confirmBox(`فيه ${oqGet().length} عملية محفوظة على الجهاز لم تُرفع بعد. الخروج سيحذفها. متابعة؟`, { ok: "خروج" }))) return;
    oqSet([]); if ("caches" in window) caches.delete("sc-data").catch(() => {});
    await sb.auth.signOut(); S.me = null; showLogin();
  };
}

async function viewSettings() {
  if (!can("settings")) throw new Error("ليس لديك صلاحية");
  const m = page("الإعدادات العامة", { back: true });
  const st = JSON.parse(JSON.stringify(S.settings));
  const secAll = ["maint", "wash", "carpet"];
  const checks = (n, vals = []) => `<div class="chips" style="flex-wrap:wrap">${secAll.map((x) => `<label class="chip" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" name="${n}_${x}" ${vals.includes(x) ? "checked" : ""}> ${esc(st.sections[x])}</label>`).join("")}</div>`;
  const render = () => {
    m.innerHTML = `<form id="sf">
      <div class="card"><h3>بيانات المركز</h3>
        ${field("appName", "اسم التطبيق / المركز", st.appName, { req: true })}
        <div class="grid2">${field("phone", "تليفون المركز", st.phone, { attrs: 'dir="ltr"' })}${field("currency", "العملة", st.currency)}</div>
        ${field("address", "العنوان", st.address)}
        ${field("receiptNote", "ملاحظة أسفل الفاتورة", st.receiptNote)}
      </div>
      <div class="card"><h3>أسماء الأقسام</h3>
        <div class="grid2">${field("sec_maint", "قسم 1", st.sections.maint)}${field("sec_wash", "قسم 2", st.sections.wash)}${field("sec_carpet", "قسم 3", st.sections.carpet)}</div>
        <label class="check"><input type="checkbox" name="carpetEnabled" ${st.carpetEnabled ? "checked" : ""}> تفعيل قسم غسيل السجاد</label>
        ${field("carpetPrice", "سعر متر السجاد الافتراضي", st.carpetPrice ?? "", { type: "number" })}</div>
      <div class="card"><h3>كارت الولاء</h3>
        <label class="check"><input type="checkbox" name="loy_enabled" ${st.loyalty.enabled ? "checked" : ""}> تفعيل كارت الولاء (يعمل تلقائياً على رقم العميل)</label>
        ${field("loy_every", "كل كم زيارة تكون واحدة مجانية؟ (مثال 10 = التاسعة مدفوعة والعاشرة مجاناً)", st.loyalty.every, { type: "number" })}
        ${checks("loy_sec", st.loyalty.sections)}</div>
      <div class="card"><h3>الحجز من رابط العملاء</h3>
        <label class="check"><input type="checkbox" name="bk_enabled" ${st.booking.enabled ? "checked" : ""}> تفعيل رابط الحجز</label>
        <div class="small muted" style="margin:6px 0">الأقسام المتاحة للحجز:</div>${checks("bk_sec", st.booking.sections)}
        ${field("bk_slots", "المواعيد المتاحة (كل موعد في سطر)", (st.booking.slots || []).join("\n"), { type: "textarea" })}
        ${field("bk_note", "رسالة تظهر في صفحة الحجز", st.booking.note, { ph: "مثال: الاستلام من الجراج متاح داخل الكمبوند" })}</div>
      <div class="card"><h3>شاشة الطابور</h3>
        <div class="grid2">${field("q_bays", "عدد أماكن الغسيل", st.queue.bays, { type: "number" })}${field("q_minutes", "متوسط وقت الغسلة (دقيقة)", st.queue.minutes, { type: "number" })}</div>
        ${checks("q_sec", st.queue.sections)}</div>
      <div class="card"><h3>شعار المركز</h3><p class="small muted" style="margin-top:0">يظهر في تصميم «قبل/بعد».</p>
        <div style="display:flex;gap:10px;align-items:center"><div id="logoPrev" style="width:64px;height:64px;border-radius:12px;background:var(--bg);display:flex;align-items:center;justify-content:center;overflow:hidden"></div>
        <label class="btn sm">رفع شعار<input type="file" accept="image/png,image/jpeg,image/webp" hidden id="logoIn"></label>${st.logoPath ? `<button type="button" class="btn sm danger" data-act="logoDel">إزالة</button>` : ""}</div></div>
      ${S.me.role === "manager" ? `<div class="card"><h3>الذكاء الاصطناعي (اسأل التطبيق)</h3>
        <p class="small muted" style="margin-top:0">ضع مفتاح Claude API الخاص بك. المفتاح يُحفظ على السيرفر فقط ولا يظهر مرة أخرى لأي مستخدم. التكلفة على حسابك في Anthropic حسب الاستخدام.</p>
        <div id="aiState" class="small" style="margin-bottom:8px"></div>
        <div style="display:flex;gap:8px"><input class="input" id="aiKey" type="password" dir="ltr" placeholder="sk-ant-..." autocomplete="off"><button type="button" class="btn" data-act="aiSave">حفظ</button></div>
        <button type="button" class="btn ghost sm" data-act="aiDel" style="margin-top:6px">حذف المفتاح</button></div>` : ""}
      <div class="card"><h3>الصيانة الدورية</h3>
        <div class="grid2">${field("mt_km", "كل كم كيلو (افتراضي)", st.maint.intervalKm, { type: "number" })}${field("mt_months", "أو كل كم شهر", st.maint.intervalMonths, { type: "number" })}</div></div>
      <div class="card"><h3>الأهداف الشهرية</h3><p class="small muted" style="margin-top:0">اتركها صفراً لو لا تريد هدفاً.</p>
        <div class="grid2">${field("tg_revenue", "الإيرادات", st.targets.revenue || "", { type: "number" })}${field("tg_jobs", "عدد الأوامر", st.targets.jobs || "", { type: "number" })}
          ${field("tg_washes", "عدد الغسلات", st.targets.washes || "", { type: "number" })}${field("tg_subs", "اشتراكات جديدة", st.targets.subscriptions || "", { type: "number" })}</div></div>
      <div class="card"><h3>الرصيد المدفوع مقدماً</h3>
        ${field("topups", "باقات الشحن (سطر لكل باقة: المدفوع=الرصيد)", (st.topupPackages || []).map((p) => `${p.pay}=${p.get}`).join("\n"), { type: "textarea", attrs: 'dir="ltr"' })}</div>
      <div class="card"><h3>رسائل واتساب</h3>
        ${field("reviewLink", "رابط تقييم جوجل ماب (يظهر للعميل بعد تقييم 4 أو 5 نجوم)", st.reviewLink, { attrs: 'dir="ltr"', ph: "https://g.page/r/..." })}
        ${field("inactiveDays", "العميل يعتبر غائباً بعد (يوم)", st.inactiveDays, { type: "number" })}
        <p class="small muted">المتغيرات: {name} الاسم · {plate} اللوحة · {center} اسم المركز · {total} الإجمالي · {link} رابط التقييم · {offer} العرض · {booking} رابط الحجز · {date} التاريخ · {slot} الموعد</p>
        ${[["ready", "السيارة جاهزة"], ["review", "طلب التقييم (الرابط يفتح صفحة التقييم)"], ["service", "تذكير الصيانة الدورية"], ["offer", "عرض للعملاء الغائبين"], ["expiry", "انتهاء الاشتراك"], ["confirm", "تأكيد الحجز"]].map(([k, l]) => field(`tpl_${k}`, l, st.templates[k], { type: "textarea" })).join("")}</div>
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
    afterRender();
  };
  const collect = () => {
    const fd = new FormData($("#sf"));
    const f = fdObj(fd);
    const secs = (n) => secAll.filter((x) => fd.get(`${n}_${x}`) === "on");
    st.carpetEnabled = fd.get("carpetEnabled") === "on";
    st.carpetPrice = numOrNull(f.carpetPrice);
    st.loyalty = { enabled: fd.get("loy_enabled") === "on", every: Math.max(2, Number(f.loy_every || 10)), sections: secs("loy_sec") };
    st.booking = { enabled: fd.get("bk_enabled") === "on", sections: secs("bk_sec"), slots: (f.bk_slots || "").split("\n").map((x) => x.trim()).filter(Boolean), note: f.bk_note || "" };
    st.queue = { bays: Math.max(1, Number(f.q_bays || 2)), minutes: Math.max(5, Number(f.q_minutes || 30)), sections: secs("q_sec") };
    st.topupPackages = (f.topups || "").split("\n").map((l) => l.split("=").map((x) => Number(x.trim()))).filter(([a, b]) => a > 0 && b >= a).map(([pay, get]) => ({ pay, get }));
    st.reviewLink = f.reviewLink || ""; st.inactiveDays = Math.max(1, Number(f.inactiveDays || 30));
    st.maint = { intervalKm: Math.max(500, Number(f.mt_km || 5000)), intervalMonths: Math.max(1, Number(f.mt_months || 6)) };
    st.targets = { revenue: Number(f.tg_revenue || 0), jobs: Number(f.tg_jobs || 0), washes: Number(f.tg_washes || 0), subscriptions: Number(f.tg_subs || 0) };
    st.templates = Object.fromEntries(Object.keys(DEFAULT_SETTINGS.templates).map((k) => [k, f[`tpl_${k}`] || DEFAULT_SETTINGS.templates[k]]));
    Object.assign(st, { appName: f.appName, phone: f.phone, currency: f.currency || "ج.م", address: f.address, receiptNote: f.receiptNote });
    st.sections = { maint: f.sec_maint || DEFAULT_SETTINGS.sections.maint, wash: f.sec_wash || DEFAULT_SETTINGS.sections.wash, carpet: f.sec_carpet || DEFAULT_SETTINGS.sections.carpet };
    st.labels = Object.fromEntries(["phase", "building", "floor", "apartment"].map((k) => [k, f[`lbl_${k}`] || DEFAULT_SETTINGS.labels[k]]));
    st.payMethods = st.payMethods.map((p, i) => ({ ...p, label: f[`pm_${i}`] || p.label }));
  };
  const afterRender = async () => {
    if (st.logoPath) { const { data } = await sb.storage.from("photos").createSignedUrl(st.logoPath, 600); if (data && $("#logoPrev")) $("#logoPrev").innerHTML = `<img src="${esc(data.signedUrl)}" style="max-width:100%;max-height:100%">`; }
    $("#logoIn")?.addEventListener("change", async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const ext = f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg";
        const path = `${S.center.id}/branding/logo_${Date.now()}.${ext}`;
        const { error } = await sb.storage.from("photos").upload(path, f, { contentType: f.type });
        if (error) throw error;
        collect(); st.logoPath = path; await saveSt(); render();
      } catch (er) { fail(er); }
    });
    if ($("#aiState")) $("#aiState").innerHTML = (await sb.rpc("has_ai_key").then((r) => r.data).catch(() => false)) ? '<span class="badge st-approved">المفتاح محفوظ ✓</span>' : '<span class="badge st-cancelled">لا يوجد مفتاح</span>';
  };
  const saveSt = async () => { const c = await q(sb.from("centers").update({ settings: { ...st }, name: st.appName }).eq("id", S.center.id).select().single()); S.center = c; applySettings(); };
  S.acts.logoDel = async () => { collect(); st.logoPath = null; await saveSt(); render(); };
  S.acts.aiSave = async () => { const k = $("#aiKey").value.trim(); if (!k.startsWith("sk-")) return toast("المفتاح يبدأ بـ sk-", true); const { error } = await sb.rpc("set_ai_key", { p_key: k }); if (error) throw error; $("#aiKey").value = ""; toast("تم حفظ المفتاح"); afterRender(); };
  S.acts.aiDel = async () => { if (!(await confirmBox("حذف مفتاح الذكاء الاصطناعي؟", { ok: "حذف" }))) return; await sb.rpc("set_ai_key", { p_key: "" }); afterRender(); };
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
    m.innerHTML = `<div class="seg" style="margin-bottom:12px">${secList().map((s) => `<button data-act="sec" data-v="${s}" class="${S.svcSec === s ? "on" : ""}">${sec(s)}</button>`).join("")}</div>
      <p class="small muted">اترك السعر فارغاً لو السعر يختلف كل مرة ويُكتب يدوياً.</p>
      <div class="list">${list.length ? list.map((s) => `<div class="row" data-act="edit" data-id="${s.id}"><div class="main"><div class="t">${esc(s.name)}</div>
        <div class="s">${s.price != null ? money(s.price) : "سعر يدوي"}${s.price_suv != null ? ` · SUV ${num(s.price_suv)}` : ""}${s.price_van != null ? ` · فان ${num(s.price_van)}` : ""}${s.active ? "" : " · موقوفة"}</div></div></div>`).join("") : '<div class="empty">أضف خدمات القسم</div>'}</div>`;
  };
  const reloadList = async () => { S.services = await q(sb.from("services").select("*").is("deleted_at", null).order("sort").order("name")); render(); };
  const svcModal = (s) => {
    const isNew = !s;
    s = s || { section: S.svcSec, active: true, sort: 0 };
    modal({
      title: isNew ? "خدمة جديدة" : "تعديل خدمة",
      body: `${field("name", "اسم الخدمة", s.name, { req: true })}
        ${selectField("section", "القسم", secList().map((x) => [x, S.settings.sections[x]]), s.section)}
        <div class="grid2">${field("price", s.section === "carpet" ? "سعر المتر (اختياري)" : "السعر — ملاكي (اختياري)", s.price ?? "", { type: "number" })}${field("sort", "الترتيب", s.sort, { type: "number" })}
          ${s.section !== "carpet" ? field("price_suv", "السعر — SUV / جيب", s.price_suv ?? "", { type: "number", ph: "فارغ = نفس سعر الملاكي" }) + field("price_van", "السعر — فان / ميكروباص", s.price_van ?? "", { type: "number", ph: "فارغ = نفس سعر الملاكي" }) : ""}</div>
        <label class="check"><input type="checkbox" name="active" ${s.active ? "checked" : ""}> الخدمة مفعلة</label>
        ${s.section === "maint" || isNew ? `<label class="check"><input type="checkbox" name="is_periodic" ${s.is_periodic ? "checked" : ""}> صيانة دورية (مثل تغيير الزيت) — تُحسب منها مواعيد التذكير</label>` : ""}
        ${!isNew ? '<div id="recipeBox"></div>' : '<p class="small muted">بعد الحفظ يمكنك ربط الخدمة بالمستهلكات (شامبو، واكس...) لحساب تكلفة الغسلة.</p>'}
        ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin:10px 0" data-act="del">حذف الخدمة</button>` : ""}<div style="height:10px"></div>`,
      acts: {
        del: async () => { await q(sb.from("services").update({ deleted_at: new Date().toISOString() }).eq("id", s.id)); closeModal(); reloadList(); },
        rAdd: async () => {
          const qty = Number($("#rQty").value);
          if (!(qty > 0)) return toast("اكتب الكمية", true);
          await q(sb.from("service_recipes").upsert({ service_id: s.id, item_id: $("#rItem").value, qty }, { onConflict: "service_id,item_id" }));
          drawRecipe();
        },
        rDel: async (el) => { await q(sb.from("service_recipes").delete().eq("id", el.dataset.id)); drawRecipe(); },
      },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        if (!f.name) throw new Error("اكتب اسم الخدمة");
        const rec = { name: f.name, section: f.section, price: numOrNull(f.price), sort: Number(f.sort || 0), active: fd.get("active") === "on", is_periodic: fd.get("is_periodic") === "on",
          price_suv: numOrNull(f.price_suv), price_van: numOrNull(f.price_van) };
        if (isNew) await q(sb.from("services").insert(rec)); else await q(sb.from("services").update(rec).eq("id", s.id));
        closeModal(); toast("تم الحفظ"); reloadList();
      },
    });
    const drawRecipe = async () => { const b = $("#recipeBox"); if (b) b.innerHTML = await recipeEditor(s.id).catch((e) => `<p class="small muted">${esc(errMsg(e))}</p>`); };
    if (!isNew) drawRecipe();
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
      <div class="s">${t.section ? sec(t.section) : "كل الأقسام"} · ${{ daily: `يومية ${num(t.daily_rate)}`, monthly: `مرتب ${num(t.monthly_salary)}`, none: "عمولة فقط" }[t.pay_type || "daily"]}${t.phone ? " · " + esc(t.phone) : ""}${t.active ? "" : " · موقوف"}</div></div></div>`).join("") : '<div class="empty">أضف الفنيين</div>'}</div>`;
  };
  const reloadList = async () => { S.techs = await q(sb.from("technicians").select("*").is("deleted_at", null).order("name")); render(); };
  const tModal = (t) => {
    const isNew = !t;
    t = t || { active: true };
    modal({
      title: isNew ? "فني جديد" : "تعديل فني",
      body: `${field("name", "الاسم", t.name, { req: true })}
        ${selectField("section", "القسم", [["", "كل الأقسام"], ...secList().map((x) => [x, S.settings.sections[x]])], t.section || "")}
        <div class="grid2">${selectField("commission_type", "العمولة", [["none", "بدون"], ["percent", "نسبة من الأمر %"], ["fixed", "مبلغ ثابت لكل أمر"]], t.commission_type || "none")}${field("commission_value", "قيمة العمولة", t.commission_value ?? 0, { type: "number" })}</div>
        ${field("visit_rate", "مبلغ لكل غسلة اشتراك", t.visit_rate ?? 0, { type: "number" })}
        <div class="divider"></div>
        ${selectField("pay_type", "طريقة الحساب", [["daily", "يومية"], ["monthly", "مرتب شهري"], ["none", "بدون (عمولة فقط)"]], t.pay_type || "daily")}
        <div class="grid2">${field("daily_rate", "قيمة اليومية", t.daily_rate ?? 0, { type: "number" })}${field("monthly_salary", "المرتب الشهري", t.monthly_salary ?? 0, { type: "number" })}</div>
        ${field("phone", "التليفون", t.phone, { attrs: 'dir="ltr"' })}
        <label class="check"><input type="checkbox" name="active" ${t.active ? "checked" : ""}> مفعل</label>
        ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin:10px 0" data-act="del">حذف</button>` : ""}<div style="height:10px"></div>`,
      acts: { del: async () => { await q(sb.from("technicians").update({ deleted_at: new Date().toISOString() }).eq("id", t.id)); closeModal(); reloadList(); } },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        if (!f.name) throw new Error("اكتب الاسم");
        const rec = { name: f.name, section: nul(f.section), phone: nul(f.phone), active: fd.get("active") === "on", commission_type: f.commission_type || "none", commission_value: Number(f.commission_value || 0), visit_rate: Number(f.visit_rate || 0),
          pay_type: f.pay_type || "daily", daily_rate: Number(f.daily_rate || 0), monthly_salary: Number(f.monthly_salary || 0) };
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
  const tabs = [["job_orders", "أوامر الشغل"], ["customers", "العملاء"], ["cars", "السيارات"], ["job_photos", "الصور"], ["payments", "المدفوعات"], ["services", "الخدمات"], ["technicians", "الفنيين"],
    ["subscriptions", "الاشتراكات"], ["plans", "الباقات"], ["bookings", "الحجوزات"], ["offers", "العروض"], ["stock_items", "المخزن"], ["expenses", "المصروفات"], ["suppliers", "الموردين"], ["supplier_tx", "حركات الموردين"], ["trips", "المشاوير"]];
  S.trashTab = S.trashTab || "job_orders";
  const sel = {
    job_orders: "id,number,deleted_at,deleted_by,customers(name)", customers: "id,name,phone,deleted_at,deleted_by",
    cars: "id,plate,make,model,deleted_at,deleted_by", job_photos: "id,path,job_id,deleted_at,deleted_by",
    payments: "id,amount,method,deleted_at,deleted_by", services: "id,name,deleted_at,deleted_by", technicians: "id,name,deleted_at,deleted_by",
    subscriptions: "id,deleted_at,deleted_by,customers(name)", plans: "id,name,deleted_at,deleted_by", bookings: "id,name,phone,booking_date,deleted_at,deleted_by",
    offers: "id,name,deleted_at,deleted_by", stock_items: "id,name,deleted_at,deleted_by", expenses: "id,amount,kind,spent_on,notes,deleted_at,deleted_by",
    suppliers: "id,name,deleted_at,deleted_by", supplier_tx: "id,kind,amount,tx_date,deleted_at,deleted_by,suppliers(name)", trips: "id,kind,name,trip_date,deleted_at,deleted_by",
  };
  const title = (t, r) => ({
    job_orders: `أمر شغل #${r.number} — ${esc(r.customers?.name || "")}`, customers: `${esc(r.name)} ${esc(r.phone || "")}`,
    cars: esc([r.plate, r.make, r.model].filter(Boolean).join(" ") || "سيارة"), job_photos: "صورة", payments: `${money(r.amount)} — ${payLabel(r.method)}`,
    services: esc(r.name), technicians: esc(r.name), subscriptions: `اشتراك — ${esc(r.customers?.name || "")}`, plans: esc(r.name),
    bookings: `${esc(r.name)} — ${fmtDate(r.booking_date, false)}`, offers: esc(r.name), stock_items: esc(r.name),
    suppliers: esc(r.name), supplier_tx: `${{ bill: "فاتورة", payment: "سداد", return: "مرتجع" }[r.kind]} ${money(r.amount)} — ${esc(r.suppliers?.name || "")}`,
    trips: `${r.kind === "pickup" ? "استلام" : "توصيل"} — ${esc(r.name || "")} ${fmtDate(r.trip_date, false)}`,
    expenses: `${EXP_KIND[r.kind] || "مصروف"} ${money(r.amount)} — ${fmtDate(r.spent_on, false)}${r.notes ? " · " + esc(r.notes) : ""}`,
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

// =====================================================================
// Car wash features (Carzila): subscriptions, wallet, loyalty, companies,
// offers, bookings, queue, inspection, shifts, stock, commissions, carpet
// =====================================================================
const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const ITEM_STATUS = { received: "استلام", washing: "غسيل", drying: "تجفيف", ready: "جاهزة", delivered: "تم التسليم" };
const ZONES = [["front", "الأمام"], ["rear", "الخلف"], ["right", "الجانب الأيمن"], ["left", "الجانب الأيسر"], ["roof", "السقف"], ["hood", "الكبوت"], ["trunk", "الشنطة"], ["wheels", "الجنوط"], ["glass", "الزجاج"], ["interior", "الداخل"]];
const SUB_STATUS = { active: "ساري", paused: "موقوف", ended: "منتهي", cancelled: "ملغي" };
const BOOK_STATUS = { new: "جديد", confirmed: "مؤكد", done: "تم", cancelled: "ملغي" };

function tpl(key, vars) {
  const t = S.settings.templates?.[key] || DEFAULT_SETTINGS.templates[key] || "";
  return t.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? "")).replace(/\n{3,}/g, "\n\n").trim();
}
function openWa(phone, text) {
  const p = waPhone(phone);
  if (!p) return toast("لا يوجد رقم تليفون للعميل", true);
  window.open(`https://wa.me/${p}?text=${encodeURIComponent(text)}`, "_blank");
}
const bookingLink = () => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}book.html?c=${S.center.id}`;
const subLink = (token) => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}#/sub/${token}`;
async function walletBalance(customerId) {
  const r = await q(sb.from("wallets_v").select("balance").eq("customer_id", customerId).maybeSingle());
  return Number(r?.balance || 0);
}
async function pickCustomer(title = "اختر العميل") {
  return new Promise((res) => {
    modal({
      title, noForm: true,
      body: `<div class="search">${icon("search")}<input class="input" id="pcQ" placeholder="الاسم أو التليفون أو اللوحة" autocomplete="off"></div><div class="list" id="pcR"></div>`,
      acts: {
        pc: async (el) => { closeModal(); res(await q(sb.from("customers").select("*, cars(*)").eq("id", el.dataset.id).single())); },
        close: () => { closeModal(); res(null); },
      },
    });
    const inp = $("#pcQ");
    inp.focus();
    inp.addEventListener("input", debounce(async () => {
      const r = inp.value.trim() ? await searchCustomers(inp.value).catch(() => []) : [];
      $("#pcR").innerHTML = r.map((c) => customerRow(c, "pc")).join("") || (inp.value.trim() ? '<div class="muted small">لا توجد نتائج</div>' : "");
    }));
  });
}
async function loadQr() {
  if (window.qrcode) return;
  await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "qrcode.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
function qrSvg(text) {
  const qr = window.qrcode(0, "M"); qr.addData(text); qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

// ---------------------------------------------------------------- wallet (prepaid balance)
function topupModal(c, onDone) {
  const pk = S.settings.topupPackages || [];
  modal({
    title: `شحن رصيد — ${esc(c.name)}`,
    body: `${pk.length ? `<div class="chips" style="flex-wrap:wrap">${pk.map((p, i) => `<button type="button" class="chip" data-act="pk" data-i="${i}">ادفع ${num(p.pay)} واحصل على ${num(p.get)}</button>`).join("")}</div>` : ""}
      <div class="grid2">${field("pay", `المبلغ المدفوع (${esc(S.settings.currency)})`, "", { type: "number", req: true })}${field("bonus", "رصيد إضافي هدية", "0", { type: "number" })}</div>
      ${selectField("method", "طريقة الدفع", S.settings.payMethods.map((x) => [x.id, x.label]), "cash")}
      ${field("notes", "ملاحظات", "", { type: "textarea" })}`,
    submit: "شحن الرصيد",
    acts: { pk: (el) => { const p = pk[el.dataset.i]; $("#modal [name=pay]").value = p.pay; $("#modal [name=bonus]").value = Math.max(0, p.get - p.pay); } },
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const pay = Number(f.pay), bonus = Number(f.bonus || 0);
      if (!(pay > 0)) throw new Error("اكتب المبلغ");
      const p = await q(sb.from("payments").insert({ customer_id: c.id, amount: pay, method: f.method, kind: "topup", notes: nul(f.notes) || "شحن رصيد" }).select().single());
      const tx = [{ customer_id: c.id, amount: pay, kind: "topup", payment_id: p.id, notes: nul(f.notes) }];
      if (bonus > 0) tx.push({ customer_id: c.id, amount: bonus, kind: "bonus", payment_id: p.id, notes: "هدية شحن" });
      await q(sb.from("wallet_tx").insert(tx));
      closeModal(); toast(`تم شحن ${num(pay + bonus)}`); onDone?.();
    },
  });
}
async function walletHistory(c) {
  const rows = await q(sb.from("wallet_tx").select("*").eq("customer_id", c.id).is("deleted_at", null).order("created_at", { ascending: false }).limit(200));
  const K = { topup: "شحن", bonus: "هدية", use: "استخدام", refund: "استرداد", adjust: "تسوية" };
  modal({
    title: `حركة رصيد ${esc(c.name)}`, noForm: true,
    body: rows.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${rows.map((r) => `<tr><td>${K[r.kind]}</td><td class="n" style="color:${r.amount > 0 ? "var(--ok)" : "var(--bad)"}">${num(r.amount)}</td><td class="small muted">${fmtDate(r.created_at)}</td><td class="small muted">${person(r.created_by)}</td></tr>`).join("")}</tbody></table></div>` : '<div class="muted">لا توجد حركات</div>',
  });
}

// ---------------------------------------------------------------- loyalty
async function loyaltyInfo(customerId, excludeJobId) {
  const L = S.settings.loyalty;
  if (!L?.enabled) return null;
  const jobs = await q(sb.from("job_orders").select("id,created_at,loyalty_free,section,status").eq("customer_id", customerId).is("deleted_at", null)
    .in("section", L.sections?.length ? L.sections : ["wash"]).not("status", "in", "(cancelled,rejected)").order("created_at"));
  let stamps = 0;
  for (const j of jobs) { if (j.id === excludeJobId) continue; if (j.loyalty_free) stamps = 0; else stamps++; }
  const every = Math.max(2, Number(L.every || 10));
  return { stamps, every, eligible: stamps >= every - 1 };
}

// ---------------------------------------------------------------- company statement
async function companyStatement(c) {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  modal({
    title: `كشف حساب — ${esc(c.name)}`, noForm: true, wide: true,
    body: `<div class="grid2">${field("m", "الشهر", month, { type: "month", attrs: 'id="stM"' })}<div class="field"><label>&nbsp;</label><label class="check" style="border:0"><input type="checkbox" id="stUnpaid" checked> غير المدفوع فقط</label></div></div><div id="stBody"><div class="loader"></div></div>`,
  });
  const draw = async () => {
    const [y, mm] = $("#stM").value.split("-").map(Number);
    const from = new Date(y, mm - 1, 1).toISOString(), to = new Date(y, mm, 1).toISOString();
    let jobs = await q(sb.from("jobs_v").select("*").eq("customer_id", c.id).is("deleted_at", null).not("status", "in", "(cancelled,rejected)").gte("created_at", from).lt("created_at", to).order("created_at"));
    if ($("#stUnpaid").checked) jobs = jobs.filter((j) => Number(j.balance) > 0.009);
    const tot = jobs.reduce((s, j) => s + Number(j.total), 0), paid = jobs.reduce((s, j) => s + Number(j.paid), 0), bal = tot - paid;
    $("#stBody").innerHTML = `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>الأمر</th><th>التاريخ</th><th>السيارة</th><th style="text-align:end">الإجمالي</th><th style="text-align:end">المتبقي</th></tr></thead><tbody>
      ${jobs.map((j) => `<tr><td>#${j.number}</td><td>${fmtDate(j.created_at, false)}</td><td>${esc(j.plate || "")}</td><td class="n">${num(j.total)}</td><td class="n">${num(j.balance)}</td></tr>`).join("") || '<tr><td colspan="5" class="muted">لا توجد أوامر</td></tr>'}
      </tbody><tfoot><tr><th colspan="3">الإجمالي</th><th style="text-align:end">${num(tot)}</th><th style="text-align:end">${num(bal)}</th></tr></tfoot></table></div>
      <div class="btns" style="margin-top:12px">${bal > 0.009 && can("payments") ? `<button class="btn ok" data-act="stPay">تحصيل الكشف</button>` : ""}
        <button class="btn" data-act="stPrint">${icon("print", 'width="16" height="16"')} طباعة</button>
        <button class="btn" data-act="stWa">${icon("chat", 'width="16" height="16"')} إرسال واتساب</button>
        <button class="btn" data-act="stCsv">Excel</button></div>`;
    Object.assign(modalActs, {
      stPrint: () => {
        $("#print").innerHTML = `<h2 style="margin:0">${esc(S.settings.appName)}</h2><div>${esc(S.settings.phone || "")}</div><hr>
          <h3>كشف حساب: ${esc(c.name)} — شهر ${esc($("#stM").value)}</h3>
          <table><tr><th>الأمر</th><th>التاريخ</th><th>السيارة</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th></tr>
          ${jobs.map((j) => `<tr><td>${j.number}</td><td>${fmtDate(j.created_at, false)}</td><td>${esc(j.plate || "")}</td><td>${num(j.total)}</td><td>${num(j.paid)}</td><td>${num(j.balance)}</td></tr>`).join("")}</table>
          <p><b>الإجمالي: ${money(tot)} · المدفوع: ${money(paid)} · المتبقي: ${money(bal)}</b></p>`;
        window.print();
      },
      stWa: () => openWa(c.phone, `كشف حساب ${S.settings.appName}\n${c.name} — شهر ${$("#stM").value}\nعدد الأوامر: ${jobs.length}\nالإجمالي: ${num(tot)} ${S.settings.currency}\nالمدفوع: ${num(paid)}\nالمتبقي: ${num(bal)}`),
      stCsv: () => downloadCSV(`statement_${$("#stM").value}.csv`, [["الأمر", "التاريخ", "السيارة", "الإجمالي", "المدفوع", "المتبقي"], ...jobs.map((j) => [j.number, fmtDate(j.created_at, false), j.plate, j.total, j.paid, j.balance])]),
      stPay: () => {
        const unpaid = jobs.filter((j) => Number(j.balance) > 0.009);
        const due = unpaid.reduce((s, j) => s + Number(j.balance), 0);
        modal({
          title: "تحصيل الكشف",
          body: `${field("amount", `المبلغ (المستحق ${num(due)})`, due.toFixed(2).replace(/\.00$/, ""), { type: "number", req: true })}
            ${selectField("method", "طريقة الدفع", S.settings.payMethods.map((x) => [x.id, x.label]), "bank")}${field("notes", "ملاحظات", "", { type: "textarea" })}
            <p class="small muted">يُوزَّع المبلغ على الأوامر من الأقدم للأحدث.</p>`,
          onSubmit: async (fd) => {
            const f = fdObj(fd);
            let left = Number(f.amount);
            if (!(left > 0)) throw new Error("اكتب المبلغ");
            const rows = [];
            for (const j of unpaid) { if (left <= 0.009) break; const a = Math.min(left, Number(j.balance)); rows.push({ job_id: j.id, customer_id: c.id, amount: +a.toFixed(2), method: f.method, notes: nul(f.notes) || `كشف ${$("#stM")?.value || ""}` }); left -= a; }
            if (rows.length) await q(sb.from("payments").insert(rows));
            closeModal(); toast(`تم تحصيل ${num(Number(f.amount) - Math.max(0, left))}`);
          },
        });
      },
    });
  };
  $("#stM").addEventListener("change", () => draw().catch(fail));
  $("#stUnpaid").addEventListener("change", () => draw().catch(fail));
  await draw();
}

// ---------------------------------------------------------------- subscriptions
async function viewSubs(_, params) {
  const m = page("الاشتراكات", { action: can("subscriptions") ? `<button class="btn primary sm" data-act="newSub">${icon("plus", 'width="16" height="16"')} اشتراك</button>` : "" });
  const tab = params.tab || "today";
  S.subsTab = tab;
  const tabs = [["today", "جدول اليوم"], ["list", "الاشتراكات"], can("subscriptions") && ["plans", "الباقات"]].filter(Boolean);
  m.innerHTML = `<div class="seg" style="margin-bottom:12px">${tabs.map(([v, l]) => `<button data-act="tab" data-v="${v}" class="${tab === v ? "on" : ""}">${l}</button>`).join("")}</div><div id="subBody"><div class="loader"></div></div>`;
  S.acts.tab = (el) => { S.subsTab = el.dataset.v; location.hash = `#/subs?tab=${el.dataset.v}`; };
  S.acts.newSub = async () => { const c = await pickCustomer("اشتراك جديد — اختر العميل"); if (c) subModal(null, c, (s) => (location.hash = `#/sub/${s.id}`)); };
  S.acts.openSub = (el) => (location.hash = `#/sub/${el.dataset.id}`);
  if (tab === "today") return subsToday(params);
  if (tab === "plans") return plansTab();
  return subsList();
}

async function subsToday(params) {
  const box = $("#subBody");
  const date = params.date || ymd(new Date());
  const wd = new Date(date + "T12:00:00").getDay();
  const tech = S.subTech || "";
  const [subs, visits] = await Promise.all([
    q(sb.from("subs_v").select("*").is("deleted_at", null).eq("status", "active").lte("starts_on", date).gte("ends_on", date).contains("days", [wd])),
    q(sb.from("sub_visits").select("*").eq("visit_date", date)),
  ]);
  const vmap = Object.fromEntries(visits.map((v) => [v.subscription_id, v]));
  let list = subs.filter((s) => s.washes_total == null || s.remaining > 0 || vmap[s.id]);
  if (tech) list = list.filter((s) => s.technician_id === tech);
  list.sort((a, b) => `${a.phase || ""}|${a.building || ""}|${a.floor || ""}|${a.apartment || ""}`.localeCompare(`${b.phase || ""}|${b.building || ""}|${b.floor || ""}|${b.apartment || ""}`, "ar", { numeric: true }));
  const done = list.filter((s) => vmap[s.id]?.status === "done").length;
  const groups = new Map();
  list.forEach((s) => { const k = [s.phase && `${S.settings.labels.phase} ${s.phase}`, s.building && `${S.settings.labels.building} ${s.building}`].filter(Boolean).join(" · ") || "بدون عنوان محدد"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
  const washTechs = S.techs.filter((t) => t.active && (!t.section || t.section === "wash"));
  box.innerHTML = `
    <div class="grid2">${field("d", "اليوم", date, { type: "date", attrs: 'id="sdDate"' })}${selectField("t", "العامل", [["", "الكل"], ...washTechs.map((t) => [t.id, t.name])], tech, 'id="sdTech"')}</div>
    <div class="card" style="display:flex;justify-content:space-between;align-items:center"><div><b>${WEEKDAYS[wd]}</b> · ${list.length} سيارة</div><div class="num" style="font-weight:800;color:var(--ok)">${done} / ${list.length} تم</div></div>
    ${[...groups].map(([g, arr]) => `<div class="card-title" style="margin-top:6px"><h3>${esc(g)}</h3><span class="small muted">${arr.length}</span></div>
      <div class="list" style="margin-bottom:10px">${arr.map((s) => { const v = vmap[s.id]; return `<div class="row" style="${v?.status === "done" ? "opacity:.6" : ""}">
        <div class="main" data-act="openSub" data-id="${s.id}"><div class="t">${esc(s.plate || s.make || "سيارة")} · ${esc(s.customer_name)}</div>
        <div class="s">${[s.floor && `${lbl("floor")} ${esc(s.floor)}`, s.apartment && `${lbl("apartment")} ${esc(s.apartment)}`, s.tech && esc(s.tech), s.remaining != null && `متبقي ${s.remaining}`].filter(Boolean).join(" · ")}</div></div>
        <div class="end">${v ? `<span class="badge ${v.status === "done" ? "st-approved" : "st-cancelled"}">${v.status === "done" ? "تم ✓" : "تخطي"}</span>` : `<button class="btn sm ok" data-act="visit" data-id="${s.id}">تم</button> <button class="btn sm" data-act="skip" data-id="${s.id}">تخطي</button>`}</div></div>`; }).join("")}</div>`).join("") || '<div class="empty">لا توجد سيارات مجدولة لهذا اليوم</div>'}`;
  $("#sdDate").addEventListener("change", (e) => (location.hash = `#/subs?tab=today&date=${e.target.value}`));
  $("#sdTech").addEventListener("change", (e) => { S.subTech = e.target.value; subsToday({ date }); });
  S.acts.visit = (el) => visitModal(list.find((s) => s.id === el.dataset.id), date, () => subsToday({ date }));
  S.acts.skip = async (el) => {
    await q(sb.from("sub_visits").insert({ subscription_id: el.dataset.id, visit_date: date, status: "skipped" }));
    subsToday({ date });
  };
}

function visitModal(s, date, onDone) {
  modal({
    title: `تسجيل غسلة — ${esc(s.plate || s.customer_name)}`,
    body: `${selectField("technician_id", "العامل", [["", "—"], ...S.techs.filter((t) => t.active).map((t) => [t.id, t.name])], s.technician_id || "")}
      <div class="field"><label>صورة بعد الغسيل (اختياري)</label><input class="input" type="file" name="photo" accept="image/*"></div>
      ${field("notes", "ملاحظات", "", { type: "textarea" })}`,
    submit: "تم الغسيل",
    onSubmit: async (fd, form) => {
      const f = fdObj(fd);
      let photo_path = null;
      const file = $("input[type=file]", form).files[0];
      if (file) {
        const blob = await compressImage(file, 1280, 0.72);
        photo_path = `${S.center.id}/subs/${s.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("photos").upload(photo_path, blob, { contentType: "image/jpeg" });
        if (error) throw error;
      }
      await q(sb.from("sub_visits").insert({ subscription_id: s.id, visit_date: date, status: "done", technician_id: nul(f.technician_id), photo_path, notes: nul(f.notes) }));
      closeModal(); toast("تم تسجيل الغسلة"); onDone?.();
    },
  });
}

async function subsList() {
  const box = $("#subBody");
  const F = S.subsF || (S.subsF = "active");
  const chips = [["active", "سارية"], ["expiring", "تنتهي قريباً"], ["unpaid", "عليها متبقي"], ["paused", "موقوفة"], ["ended", "منتهية"], ["all", "الكل"]];
  let qy = sb.from("subs_v").select("*").is("deleted_at", null).order("ends_on");
  if (F === "active" || F === "expiring") qy = qy.eq("status", "active");
  if (F === "paused") qy = qy.eq("status", "paused");
  if (F === "ended") qy = qy.in("status", ["ended", "cancelled"]);
  let rows = await q(qy.limit(500));
  if (F === "expiring") rows = rows.filter((s) => s.days_left <= 5 || (s.remaining != null && s.remaining <= 2));
  if (F === "unpaid") rows = rows.filter((s) => Number(s.balance) > 0.009 && s.status !== "cancelled");
  box.innerHTML = `<div class="search">${icon("search")}<input class="input" id="sbQ" placeholder="بحث بالاسم أو اللوحة أو العمارة"></div>
    <div class="chips">${chips.map(([v, l]) => `<button class="chip ${F === v ? "on" : ""}" data-act="sf" data-v="${v}">${l}</button>`).join("")}</div>
    <div class="list" id="sbL"></div>`;
  const draw = () => {
    const t = normAr($("#sbQ").value);
    const r = t ? rows.filter((s) => normAr(`${s.customer_name} ${s.plate} ${s.phase} ${s.building} ${s.customer_phone}`).includes(t)) : rows;
    $("#sbL").innerHTML = r.map(subRow).join("") || '<div class="empty">لا توجد اشتراكات</div>';
  };
  $("#sbQ").addEventListener("input", draw);
  S.acts.sf = (el) => { S.subsF = el.dataset.v; subsList(); };
  draw();
}
const subRow = (s) => `<div class="row" data-act="openSub" data-id="${s.id}"><div class="main">
  <div class="t">${esc(s.customer_name)} · ${esc(s.plate || s.make || "")}</div>
  <div class="s">${esc(s.plan_name || "اشتراك")} · ${s.days?.length ? s.days.map((d) => WEEKDAYS[d]).join("، ") : ""}</div>
  <div class="s">${[s.phase && `${lbl("phase")} ${esc(s.phase)}`, s.building && `${lbl("building")} ${esc(s.building)}`].filter(Boolean).join(" · ")}</div></div>
  <div class="end"><span class="badge ${s.status === "active" ? (s.days_left <= 5 ? "st-pending_approval" : "st-approved") : "st-cancelled"}">${SUB_STATUS[s.status]}</span>
  <div class="small num" style="margin-top:4px">${s.days_left >= 0 ? `باقي ${s.days_left} يوم` : "انتهى"}</div>
  ${s.remaining != null ? `<div class="small num muted">${s.used}/${s.washes_total} غسلة</div>` : `<div class="small num muted">${s.used} غسلة</div>`}
  ${Number(s.balance) > 0.009 && can("prices_view") ? `<div class="small num" style="color:var(--bad)">متبقي ${num(s.balance)}</div>` : ""}</div></div>`;

function subModal(sub, customer, onSaved) {
  const isNew = !sub?.id;
  sub = sub || {};
  const cars = (customer?.cars || []).filter((c) => !c.deleted_at);
  const plans = S.plans || [];
  const days = new Set(sub.days || []);
  modal({
    title: isNew ? `اشتراك جديد — ${esc(customer.name)}` : "تعديل الاشتراك",
    body: `${selectField("plan_id", "الباقة", [["", "— بدون باقة —"], ...plans.filter((p) => p.active || p.id === sub.plan_id).map((p) => [p.id, `${p.name} (${num(p.price)})`])], sub.plan_id || "", 'id="plSel"')}
      ${selectField("car_id", "السيارة", [["", "—"], ...cars.map((c) => [c.id, [c.plate, c.make, c.model].filter(Boolean).join(" ") || "سيارة"])], sub.car_id || cars[0]?.id || "")}
      <div class="grid2">${field("starts_on", "البداية", sub.starts_on || ymd(new Date()), { type: "date", req: true })}${field("ends_on", "النهاية", sub.ends_on || ymd(Date.now() + 29 * 864e5), { type: "date", req: true })}
        ${field("price", `السعر (${esc(S.settings.currency)})`, sub.price ?? "", { type: "number" })}${field("washes_total", "عدد الغسلات (فارغ = حسب الأيام)", sub.washes_total ?? "", { type: "number" })}</div>
      <div class="field"><label>أيام الغسيل</label><div class="chips" style="flex-wrap:wrap" id="dayChips">${WEEKDAYS.map((d, i) => `<button type="button" class="chip ${days.has(i) ? "on" : ""}" data-act="day" data-i="${i}">${d}</button>`).join("")}</div></div>
      ${selectField("technician_id", "العامل المسؤول", [["", "—"], ...S.techs.filter((t) => t.active).map((t) => [t.id, t.name])], sub.technician_id || "")}
      ${field("notes", "ملاحظات (مكان الركن، رقم الجراج...)", sub.notes, { type: "textarea" })}
      ${isNew && can("payments") ? `<div class="divider"></div><div class="grid2">${field("pay", "تحصيل الآن (اختياري)", "", { type: "number" })}${selectField("method", "طريقة الدفع", [...S.settings.payMethods.map((x) => [x.id, x.label]), ["wallet", "من رصيد العميل"]], "cash")}</div>` : ""}`,
    acts: { day: (el) => { const i = Number(el.dataset.i); days.has(i) ? days.delete(i) : days.add(i); el.classList.toggle("on"); } },
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      if (!days.size) throw new Error("اختر أيام الغسيل");
      if (f.ends_on < f.starts_on) throw new Error("تاريخ النهاية قبل البداية");
      const rec = { plan_id: nul(f.plan_id), car_id: nul(f.car_id), starts_on: f.starts_on, ends_on: f.ends_on, price: Number(f.price || 0), washes_total: numOrNull(f.washes_total), days: [...days].sort(), technician_id: nul(f.technician_id), notes: nul(f.notes) };
      let saved;
      if (isNew) {
        saved = await q(sb.from("subscriptions").insert({ ...rec, customer_id: customer.id }).select().single());
        if (Number(f.pay) > 0) await q(sb.from("payments").insert({ subscription_id: saved.id, customer_id: customer.id, amount: Number(f.pay), method: f.method, kind: "subscription", notes: "اشتراك" }));
      } else saved = await q(sb.from("subscriptions").update(rec).eq("id", sub.id).select().single());
      closeModal(); toast("تم الحفظ"); onSaved?.(saved);
    },
  });
  $("#plSel")?.addEventListener("change", (e) => {
    const p = plans.find((x) => x.id === e.target.value);
    if (!p) return;
    const fm = $("#modal form");
    fm.price.value = p.price; fm.washes_total.value = p.washes ?? "";
    const st = new Date(fm.starts_on.value + "T12:00:00");
    fm.ends_on.value = ymd(st.getTime() + (p.period_days - 1) * 864e5);
    days.clear(); (p.days || []).forEach((d) => days.add(d));
    $$("#dayChips .chip").forEach((b) => b.classList.toggle("on", days.has(Number(b.dataset.i))));
  });
}

async function viewSub(idOrToken) {
  const m = page("اشتراك", { back: true });
  const isToken = /^[0-9a-f]{18}$/.test(idOrToken);
  const s = await q(sb.from("subs_v").select("*").eq(isToken ? "qr_token" : "id", idOrToken).maybeSingle());
  if (!s) { m.innerHTML = '<div class="empty">الاشتراك غير موجود</div>'; return; }
  const [visits, pays] = await Promise.all([
    q(sb.from("sub_visits").select("*").eq("subscription_id", s.id).order("visit_date", { ascending: false })),
    can("payments") ? q(sb.from("payments").select("*").eq("subscription_id", s.id).is("deleted_at", null).order("created_at")) : [],
  ]);
  const today = ymd(new Date());
  const todayV = visits.find((v) => v.visit_date === today);
  const active = s.status === "active" && s.starts_on <= today && s.ends_on >= today && (s.washes_total == null || s.remaining > 0);
  const edit = can("subscriptions");
  m.innerHTML = `
    <div class="card" style="border:2px solid ${active ? "var(--ok)" : "var(--bad)"}">
      <div class="card-title"><span class="badge ${active ? "st-approved" : "st-rejected"}" style="font-size:14px">${active ? "اشتراك ساري ✓" : s.status !== "active" ? SUB_STATUS[s.status] : "غير ساري اليوم"}</span>
        ${edit ? `<button class="icon-btn" data-act="edit">${icon("edit")}</button>` : ""}</div>
      <div style="font-weight:700;font-size:17px"><a href="#/customer/${s.customer_id}">${esc(s.customer_name)}</a></div>
      <div class="small">${carLine(s) || ""}</div>
      <div class="small muted">${[s.phase && `${lbl("phase")} ${esc(s.phase)}`, s.building && `${lbl("building")} ${esc(s.building)}`, s.floor && `${lbl("floor")} ${esc(s.floor)}`, s.apartment && `${lbl("apartment")} ${esc(s.apartment)}`].filter(Boolean).join(" · ")}</div>
      <div class="divider"></div>
      <dl class="kv"><dt>الباقة</dt><dd>${esc(s.plan_name || "—")}</dd><dt>المدة</dt><dd>${fmtDate(s.starts_on, false)} ← ${fmtDate(s.ends_on, false)} (${s.days_left >= 0 ? `باقي ${s.days_left} يوم` : "انتهى"})</dd>
        <dt>الأيام</dt><dd>${(s.days || []).map((d) => WEEKDAYS[d]).join("، ")}</dd><dt>الغسلات</dt><dd>${s.used}${s.washes_total != null ? ` من ${s.washes_total} (متبقي ${s.remaining})` : ""}</dd>
        <dt>العامل</dt><dd>${esc(s.tech || "—")}</dd>
        ${can("prices_view") ? `<dt>السعر</dt><dd>${money(s.price)}</dd><dt>المدفوع</dt><dd style="color:var(--ok)">${money(s.paid)}</dd><dt>المتبقي</dt><dd style="color:${Number(s.balance) > 0.009 ? "var(--bad)" : "var(--ok)"}">${money(s.balance)}</dd>` : ""}</dl>
      ${s.notes ? `<p class="small muted">${esc(s.notes)}</p>` : ""}
      <div class="btns" style="margin-top:12px">
        ${!todayV && active ? `<button class="btn ok" data-act="visit">تسجيل غسلة اليوم</button>` : todayV ? `<span class="badge st-approved">اليوم: ${todayV.status === "done" ? "تم الغسيل" : "تخطي"}</span>` : ""}
        ${can("payments") && Number(s.balance) > 0.009 ? `<button class="btn" data-act="pay">تحصيل</button>` : ""}
        ${edit ? `<button class="btn" data-act="renew">تجديد</button>` : ""}
        ${edit && s.status === "active" ? `<button class="btn" data-act="st" data-v="paused">إيقاف مؤقت</button>` : ""}
        ${edit && s.status !== "active" ? `<button class="btn" data-act="st" data-v="active">تفعيل</button>` : ""}
        <button class="btn" data-act="qr">ملصق QR</button>
        <button class="btn" data-act="wa">${icon("chat", 'width="16" height="16"')} تذكير بالانتهاء</button>
        ${can("delete") ? `<button class="btn danger" data-act="del">حذف</button>` : ""}
      </div>
    </div>
    <div class="card"><h3>سجل الغسلات (${visits.length})</h3>
      <div class="list">${visits.map((v) => `<div class="row" style="box-shadow:none" ${v.photo_path ? `data-act="vphoto" data-p="${esc(v.photo_path)}"` : ""}><div class="main"><div class="t">${fmtDate(v.visit_date, false)} · ${WEEKDAYS[new Date(v.visit_date + "T12:00:00").getDay()]}</div>
        <div class="s">${v.status === "done" ? "تم" : "تخطي"}${v.technician_id ? " · " + esc(S.techs.find((t) => t.id === v.technician_id)?.name || "") : ""} · ${person(v.created_by)}${v.notes ? " · " + esc(v.notes) : ""}</div></div>
        ${v.photo_path ? icon("camera", 'width="20" height="20" style="color:var(--muted)"') : ""}
        ${can("subscriptions") ? `<button class="icon-btn" data-act="delVisit" data-id="${v.id}">${icon("trash")}</button>` : ""}</div>`).join("") || '<div class="muted small">لا توجد غسلات بعد</div>'}</div></div>
    ${pays.length ? `<div class="card"><h3>المدفوعات</h3>${pays.map((p) => `<div class="small">${money(p.amount)} · ${payLabel(p.method)} · ${fmtDate(p.created_at)}</div>`).join("")}</div>` : ""}`;
  const reload = () => viewSub(s.id);
  const cust = async () => q(sb.from("customers").select("*, cars(*)").eq("id", s.customer_id).single());
  S.acts.visit = () => visitModal(s, today, reload);
  S.acts.edit = async () => subModal(s, await cust(), reload);
  S.acts.renew = async () => {
    const start = s.ends_on >= today ? ymd(new Date(s.ends_on + "T12:00:00").getTime() + 864e5) : today;
    const span = Math.round((new Date(s.ends_on) - new Date(s.starts_on)) / 864e5);
    subModal({ plan_id: s.plan_id, car_id: s.car_id, price: s.price, washes_total: s.washes_total, days: s.days, technician_id: s.technician_id, notes: s.notes, starts_on: start, ends_on: ymd(new Date(start + "T12:00:00").getTime() + span * 864e5) }, await cust(), (n) => (location.hash = `#/sub/${n.id}`));
  };
  S.acts.st = async (el) => { await q(sb.from("subscriptions").update({ status: el.dataset.v }).eq("id", s.id)); reload(); };
  S.acts.pay = () => modal({
    title: "تحصيل اشتراك",
    body: `${field("amount", "المبلغ", Number(s.balance).toFixed(2).replace(/\.00$/, ""), { type: "number", req: true })}${selectField("method", "طريقة الدفع", [...S.settings.payMethods.map((x) => [x.id, x.label]), ["wallet", "من رصيد العميل"]], "cash")}${field("notes", "ملاحظات", "", { type: "textarea" })}`,
    onSubmit: async (fd) => { const f = fdObj(fd); await q(sb.from("payments").insert({ subscription_id: s.id, customer_id: s.customer_id, amount: Number(f.amount), method: f.method, kind: "subscription", notes: nul(f.notes) })); closeModal(); toast("تم التحصيل"); reload(); },
  });
  S.acts.wa = () => openWa(s.customer_phone, tpl("expiry", { name: s.customer_name, plate: s.plate || "", date: fmtDate(s.ends_on, false), center: S.settings.appName }));
  S.acts.qr = () => printStickers([s]);
  S.acts.del = async () => { if (await confirmBox("حذف الاشتراك؟ سيذهب للسلة.", { ok: "حذف" })) { await q(sb.from("subscriptions").update({ deleted_at: new Date().toISOString() }).eq("id", s.id)); history.back(); } };
  S.acts.delVisit = async (el, e) => { e.stopPropagation(); if (await confirmBox("حذف هذه الغسلة من السجل؟", { ok: "حذف" })) { await q(sb.from("sub_visits").delete().eq("id", el.dataset.id)); reload(); } };
  S.acts.vphoto = async (el) => { const { data } = await sb.storage.from("photos").createSignedUrl(el.dataset.p, 600); if (data?.signedUrl) window.open(data.signedUrl, "_blank"); };
}

async function printStickers(subs) {
  await loadQr();
  $("#print").innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:8mm">${subs.map((s) => `
    <div style="width:62mm;border:1px solid #999;border-radius:4mm;padding:3mm;text-align:center;page-break-inside:avoid">
      <div style="font-weight:700">${esc(S.settings.appName)}</div>
      <div style="width:44mm;margin:2mm auto">${qrSvg(subLink(s.qr_token))}</div>
      <div style="font-weight:700">${esc(s.plate || "")}</div><div style="font-size:9pt">مشترك — ${esc(s.plan_name || "")}</div></div>`).join("")}</div>`;
  window.print();
}

async function plansTab() {
  const box = $("#subBody");
  S.plans = await q(sb.from("plans").select("*").is("deleted_at", null).order("price"));
  box.innerHTML = `<div style="text-align:start;margin-bottom:10px"><button class="btn primary sm" data-act="addPlan">${icon("plus", 'width="15" height="15"')} باقة</button></div>
    <div class="list">${S.plans.map((p) => `<div class="row" data-act="editPlan" data-id="${p.id}"><div class="main"><div class="t">${esc(p.name)}</div>
      <div class="s">${money(p.price)} · ${p.period_days} يوم · ${p.washes ? `${p.washes} غسلة` : "حسب الأيام"} · ${(p.days || []).map((d) => WEEKDAYS[d]).join("، ")}${p.active ? "" : " · موقوفة"}</div></div></div>`).join("") || '<div class="empty">أضف باقات الاشتراك (مثلاً: غسيل 3 مرات أسبوعياً)</div>'}</div>`;
  const pm = (p) => {
    const isNew = !p; p = p || { period_days: 30, active: true, days: [] };
    const days = new Set(p.days || []);
    modal({
      title: isNew ? "باقة جديدة" : "تعديل باقة",
      body: `${field("name", "اسم الباقة", p.name, { req: true, ph: "مثال: غسيل خارجي 3 مرات أسبوعياً" })}
        <div class="grid2">${field("price", "السعر", p.price ?? "", { type: "number", req: true })}${field("period_days", "المدة (يوم)", p.period_days, { type: "number" })}${field("washes", "عدد الغسلات (اختياري)", p.washes ?? "", { type: "number" })}</div>
        <div class="field"><label>الأيام الافتراضية</label><div class="chips" style="flex-wrap:wrap">${WEEKDAYS.map((d, i) => `<button type="button" class="chip ${days.has(i) ? "on" : ""}" data-act="day" data-i="${i}">${d}</button>`).join("")}</div></div>
        ${field("notes", "وصف", p.notes, { type: "textarea" })}<label class="check"><input type="checkbox" name="active" ${p.active ? "checked" : ""}> مفعلة</label>
        ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin:10px 0" data-act="del">حذف الباقة</button>` : ""}<div style="height:10px"></div>`,
      acts: { day: (el) => { const i = Number(el.dataset.i); days.has(i) ? days.delete(i) : days.add(i); el.classList.toggle("on"); }, del: async () => { await q(sb.from("plans").update({ deleted_at: new Date().toISOString() }).eq("id", p.id)); closeModal(); plansTab(); } },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        const rec = { name: f.name, price: Number(f.price || 0), period_days: Number(f.period_days || 30), washes: numOrNull(f.washes), days: [...days].sort(), notes: nul(f.notes), active: fd.get("active") === "on" };
        if (!rec.name) throw new Error("اكتب اسم الباقة");
        if (isNew) await q(sb.from("plans").insert(rec)); else await q(sb.from("plans").update(rec).eq("id", p.id));
        closeModal(); toast("تم الحفظ"); plansTab();
      },
    });
  };
  S.acts.addPlan = () => pm(null);
  S.acts.editPlan = (el) => pm(S.plans.find((x) => x.id === el.dataset.id));
}

// ---------------------------------------------------------------- bookings
async function viewBookings() {
  if (!can("bookings") && !can("jobs_create")) throw new Error("ليس لديك صلاحية");
  const m = page("الحجوزات", { action: `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} حجز</button>` });
  const F = S.bkF || (S.bkF = "upcoming");
  const chips = [["upcoming", "القادمة"], ["new", "جديدة"], ["today", "اليوم"], ["done", "تمت"], ["cancelled", "ملغاة"]];
  const today = ymd(new Date());
  let qy = sb.from("bookings").select("*, services(name)").is("deleted_at", null).order("booking_date").order("created_at");
  if (F === "upcoming") qy = qy.gte("booking_date", today).in("status", ["new", "confirmed"]);
  if (F === "new") qy = qy.eq("status", "new");
  if (F === "today") qy = qy.eq("booking_date", today);
  if (F === "done") qy = qy.eq("status", "done").order("booking_date", { ascending: false });
  if (F === "cancelled") qy = qy.eq("status", "cancelled");
  const rows = await q(qy.limit(300));
  const on = S.settings.booking?.enabled;
  m.innerHTML = `
    <div class="card"><div class="card-title"><h3>رابط الحجز للعملاء</h3><span class="badge ${on ? "st-approved" : "st-cancelled"}">${on ? "مفعل" : "غير مفعل"}</span></div>
      ${on ? `<div class="small muted" dir="ltr" style="word-break:break-all">${esc(bookingLink())}</div>
        <div class="btns" style="margin-top:8px"><button class="btn sm" data-act="copy">نسخ الرابط</button><a class="btn sm" target="_blank" href="${esc(bookingLink())}">فتح</a></div>`
      : `<p class="small muted" style="margin:0">فعّل الحجز من الإعدادات العامة ثم شارك الرابط على واتساب وإنستجرام وصفحة جوجل.</p>`}</div>
    <div class="chips">${chips.map(([v, l]) => `<button class="chip ${F === v ? "on" : ""}" data-act="f" data-v="${v}">${l}</button>`).join("")}</div>
    <div class="list">${rows.map((b) => `<div class="row" data-act="open" data-id="${b.id}"><div class="main">
      <div class="t">${esc(b.name)} · <span dir="ltr">${esc(b.phone)}</span></div>
      <div class="s">${fmtDate(b.booking_date, false)}${b.slot ? " · " + esc(b.slot) : ""} · ${esc(b.services?.name || sec(b.section))}</div>
      <div class="s">${[b.plate, b.car_desc, b.address].filter(Boolean).map(esc).join(" · ")}</div></div>
      <div class="end"><span class="badge ${{ new: "st-pending_approval", confirmed: "st-new", done: "st-approved", cancelled: "st-cancelled" }[b.status]}">${BOOK_STATUS[b.status]}</span>${b.source === "web" ? '<div class="small muted" style="margin-top:4px">من الرابط</div>' : ""}</div></div>`).join("") || '<div class="empty">لا توجد حجوزات</div>'}</div>`;
  S.acts.f = (el) => { S.bkF = el.dataset.v; viewBookings(); };
  S.acts.copy = async () => { try { await navigator.clipboard.writeText(bookingLink()); toast("تم نسخ الرابط"); } catch { prompt("انسخ الرابط", bookingLink()); } };
  S.acts.add = () => bookingModal(null, viewBookings);
  S.acts.open = (el) => bookingActions(rows.find((b) => b.id === el.dataset.id), viewBookings);
}

function bookingModal(b, onDone) {
  const isNew = !b; b = b || { booking_date: ymd(new Date()), section: "wash" };
  const slots = S.settings.booking?.slots || [];
  modal({
    title: isNew ? "حجز جديد" : "تعديل الحجز",
    body: `<div class="grid2">${field("name", "الاسم", b.name, { req: true })}${field("phone", "التليفون", b.phone, { req: true, type: "tel", attrs: 'dir="ltr"' })}
      ${field("booking_date", "التاريخ", b.booking_date, { type: "date", req: true })}${slots.length ? selectField("slot", "الموعد", [["", "—"], ...slots.map((s) => [s, s])], b.slot || "") : field("slot", "الموعد", b.slot)}
      ${field("plate", "رقم اللوحة", b.plate)}${field("car_desc", "السيارة", b.car_desc)}</div>
      ${selectField("service_id", "الخدمة", [["", "—"], ...S.services.filter((s) => s.active).map((s) => [s.id, `${S.settings.sections[s.section]} — ${s.name}`])], b.service_id || "")}
      ${field("address", "العنوان (لو استلام من المكان)", b.address)}${field("notes", "ملاحظات", b.notes, { type: "textarea" })}`,
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const svc = S.services.find((s) => s.id === f.service_id);
      const rec = { name: f.name, phone: f.phone.replace(/\D/g, ""), booking_date: f.booking_date, slot: nul(f.slot), plate: nul(f.plate), car_desc: nul(f.car_desc), service_id: nul(f.service_id), section: svc?.section || "wash", address: nul(f.address), notes: nul(f.notes) };
      if (isNew) await q(sb.from("bookings").insert({ ...rec, source: "staff", status: "confirmed" })); else await q(sb.from("bookings").update(rec).eq("id", b.id));
      closeModal(); toast("تم الحفظ"); onDone?.();
    },
  });
}

function bookingActions(b, onDone) {
  modal({
    title: `${esc(b.name)} — ${fmtDate(b.booking_date, false)}`, noForm: true,
    body: `<dl class="kv"><dt>التليفون</dt><dd dir="ltr">${esc(b.phone)}</dd><dt>الموعد</dt><dd>${esc(b.slot || "—")}</dd><dt>الخدمة</dt><dd>${esc(b.services?.name || "—")}</dd>
      ${b.plate ? `<dt>اللوحة</dt><dd>${esc(b.plate)}</dd>` : ""}${b.car_desc ? `<dt>السيارة</dt><dd>${esc(b.car_desc)}</dd>` : ""}${b.address ? `<dt>العنوان</dt><dd>${esc(b.address)}</dd>` : ""}
      <dt>الحالة</dt><dd>${BOOK_STATUS[b.status]}</dd></dl>${b.notes ? `<p class="small">${esc(b.notes)}</p>` : ""}
      <div class="btns" style="margin-top:14px">
        ${b.status === "new" ? `<button class="btn primary" data-act="confirm">تأكيد + رسالة واتساب</button>` : ""}
        ${["new", "confirmed"].includes(b.status) && can("jobs_create") ? `<button class="btn ok" data-act="toJob">تحويل لأمر شغل</button>` : ""}
        ${b.job_id ? `<button class="btn" data-act="job">فتح أمر الشغل</button>` : ""}
        <a class="btn" href="tel:${esc(b.phone)}">اتصال</a>
        <button class="btn" data-act="edit">تعديل</button>
        ${["new", "confirmed"].includes(b.status) ? `<button class="btn danger" data-act="cancel">إلغاء الحجز</button>` : ""}</div>`,
    acts: {
      confirm: async () => {
        await q(sb.from("bookings").update({ status: "confirmed" }).eq("id", b.id));
        openWa(b.phone, tpl("confirm", { name: b.name, center: S.settings.appName, date: fmtDate(b.booking_date, false), slot: b.slot || "" }));
        closeModal(); onDone?.();
      },
      cancel: async () => { await q(sb.from("bookings").update({ status: "cancelled" }).eq("id", b.id)); closeModal(); onDone?.(); },
      edit: () => bookingModal(b, onDone),
      job: () => { closeModal(); location.hash = `#/job/${b.job_id}`; },
      toJob: async () => {
        const digits = b.phone.slice(-10);
        let cust = (await q(sb.from("customers").select("*, cars(*)").is("deleted_at", null).ilike("phone", `%${digits}`).limit(1)))[0];
        if (!cust) cust = { ...(await q(sb.from("customers").insert({ name: b.name, phone: b.phone, address_text: b.address }).select().single())), cars: [] };
        let car = (cust.cars || []).find((c) => !c.deleted_at && b.plate && normAr(c.plate) === normAr(b.plate)) || (!b.plate && (cust.cars || []).filter((c) => !c.deleted_at).length === 1 ? cust.cars.find((c) => !c.deleted_at) : null);
        if (!car && (b.plate || b.car_desc)) car = await q(sb.from("cars").insert({ customer_id: cust.id, plate: b.plate, make: b.car_desc }).select().single());
        const svc = S.services.find((s) => s.id === b.service_id);
        const job = await q(sb.from("job_orders").insert({ section: svc?.section || b.section || "wash", customer_id: cust.id, car_id: car?.id || null, booking_id: b.id, complaint: b.notes, pickup_address: b.address }).select().single());
        if (svc) await q(sb.from("job_items").insert({ job_id: job.id, kind: "service", service_id: svc.id, description: svc.name, qty: 1, unit_price: svc.price || 0 }));
        await q(sb.from("bookings").update({ status: "done", job_id: job.id }).eq("id", b.id));
        closeModal(); toast(`تم إنشاء أمر الشغل #${job.number}`); location.hash = `#/job/${job.id}`;
      },
    },
  });
}

// ---------------------------------------------------------------- queue screen
async function viewQueue() {
  const m = page("الطابور", { action: `<button class="btn sm" data-act="fs">ملء الشاشة</button>` });
  const Qs = S.settings.queue || {};
  const sections = Qs.sections?.length ? Qs.sections : ["wash"];
  const draw = async () => {
    if (!$("#qBox")) return;
    const since = startOfDay().toISOString();
    const jobs = await q(sb.from("jobs_v").select("id,number,plate,make,model,customer_name,status,section,created_at,tech").is("deleted_at", null)
      .in("section", sections).in("status", ["new", "in_progress", "pending_approval", "approved"]).gte("created_at", new Date(Date.now() - 2 * 864e5).toISOString()).order("created_at"));
    const waiting = jobs.filter((j) => j.status === "new"), working = jobs.filter((j) => ["in_progress", "pending_approval"].includes(j.status)), ready = jobs.filter((j) => j.status === "approved");
    const bays = Math.max(1, Number(Qs.bays || 2)), mins = Math.max(5, Number(Qs.minutes || 30));
    const card = (j, extra = "") => `<div class="row" data-act="openJob" data-id="${j.id}" style="padding:14px"><div class="main"><div class="t" style="font-size:20px">${esc(j.plate || j.make || "#" + j.number)}</div><div class="s">${esc(j.customer_name)}${j.tech ? " · " + esc(j.tech) : ""}</div></div><div class="end">${extra}</div></div>`;
    $("#qBox").innerHTML = `
      <div class="stats" style="grid-template-columns:repeat(3,1fr)"><div class="stat warn"><div class="l">في الانتظار</div><div class="v">${waiting.length}</div></div>
        <div class="stat brand"><div class="l">جاري الغسيل</div><div class="v">${working.length}</div></div><div class="stat ok"><div class="l">جاهزة</div><div class="v">${ready.length}</div></div></div>
      <div class="qcols" style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
        <div><h3>في الانتظار</h3><div class="list">${waiting.map((j, i) => card(j, `<div class="small muted">الدور ${i + 1}</div><div style="font-weight:800">~${Math.ceil((i + 1 + working.length) / bays) * mins - (working.length ? Math.round(mins / 2) : 0)} د</div>`)).join("") || '<div class="muted small">لا يوجد</div>'}</div></div>
        <div><h3>جاري الغسيل</h3><div class="list">${working.map((j) => card(j, statusBadge(j.status))).join("") || '<div class="muted small">لا يوجد</div>'}</div></div>
        <div><h3>جاهزة للاستلام</h3><div class="list">${ready.map((j) => card(j, '<span class="badge st-approved" style="font-size:14px">جاهزة</span>')).join("") || '<div class="muted small">لا يوجد</div>'}</div></div>
      </div><p class="small muted" style="text-align:center">يتحدث تلقائياً كل 30 ثانية · ${new Date().toLocaleTimeString("ar-EG-u-nu-latn", { hour: "numeric", minute: "2-digit" })}</p>`;
  };
  m.innerHTML = `<div id="qBox"><div class="loader"></div></div>`;
  S.acts.openJob = (el) => (location.hash = `#/job/${el.dataset.id}`);
  S.acts.fs = () => document.documentElement.requestFullscreen?.().catch(() => {});
  clearInterval(S.qTimer);
  S.qTimer = setInterval(() => { if (parseHash().path === "queue") draw().catch(() => {}); else clearInterval(S.qTimer); }, 30000);
  await draw();
}

// ---------------------------------------------------------------- offers & inactive customers
async function viewOffers(_, params) {
  const m = page("العروض والعملاء الغائبين");
  const tab = params.tab || S.ofTab || "inactive";
  S.ofTab = tab;
  m.innerHTML = `<div class="seg" style="margin-bottom:12px"><button data-act="t" data-v="inactive" class="${tab === "inactive" ? "on" : ""}">العملاء الغائبين</button><button data-act="t" data-v="offers" class="${tab === "offers" ? "on" : ""}">العروض</button></div><div id="ofBody"><div class="loader"></div></div>`;
  S.acts.t = (el) => (location.hash = `#/offers?tab=${el.dataset.v}`);
  S.offers = await q(sb.from("offers").select("*").is("deleted_at", null).order("created_at", { ascending: false }));
  if (tab === "offers") return offersTab();
  const days = Number(S.inDays || S.settings.inactiveDays || 30);
  const cutoff = new Date(Date.now() - days * 864e5).toISOString();
  const rows = (await q(sb.from("customer_visits_v").select("*").gt("visits", 0).lt("last_visit", cutoff).order("last_visit", { ascending: false }).limit(500)));
  const today = ymd(new Date());
  const live = S.offers.filter((o) => o.active && (!o.ends_on || o.ends_on >= today) && (!o.starts_on || o.starts_on <= today));
  $("#ofBody").innerHTML = `
    <div class="grid2">${field("d", "لم يزوروا منذ (يوم)", days, { type: "number", attrs: 'id="inD"' })}${selectField("o", "العرض المرسل", [["", "بدون عرض"], ...live.map((o) => [o.id, o.name])], S.inOffer || live[0]?.id || "", 'id="inO"')}</div>
    <p class="small muted">${rows.length} عميل. اضغط «واتساب» لكل عميل وستُفتح الرسالة جاهزة. يُعلَّم العميل بأنه «تم التواصل» حتى لا تكرر الرسالة.</p>
    <div class="list">${rows.map((c) => { const contacted = c.last_contacted_at && c.last_contacted_at > c.last_visit; return `<div class="row" style="${contacted ? "opacity:.55" : ""}">
      <div class="main" data-act="cust" data-id="${c.customer_id}"><div class="t">${esc(c.name)}</div><div class="s">آخر زيارة ${fmtDate(c.last_visit, false)} · ${c.visits} زيارة${contacted ? ` · تم التواصل ${fmtDate(c.last_contacted_at, false)}` : ""}</div></div>
      <button class="btn sm ok" data-act="wa" data-id="${c.customer_id}">واتساب</button></div>`; }).join("") || '<div class="empty">لا يوجد عملاء غائبون</div>'}</div>`;
  $("#inD").addEventListener("change", (e) => { S.inDays = e.target.value; viewOffers(_, { tab: "inactive" }); });
  $("#inO").addEventListener("change", (e) => (S.inOffer = e.target.value));
  S.acts.cust = (el) => (location.hash = `#/customer/${el.dataset.id}`);
  S.acts.wa = async (el) => {
    const c = rows.find((r) => r.customer_id === el.dataset.id);
    const o = S.offers.find((x) => x.id === $("#inO").value);
    openWa(c.phone, tpl("offer", { name: c.name, center: S.settings.appName, offer: o ? (o.message || `${o.name}: خصم ${o.kind === "percent" ? o.value + "%" : num(o.value) + " " + S.settings.currency}`) : "", booking: S.settings.booking?.enabled ? bookingLink() : "" }));
    await sb.from("customers").update({ last_contacted_at: new Date().toISOString() }).eq("id", c.customer_id);
    el.closest(".row").style.opacity = ".55";
  };
}
async function offersTab() {
  $("#ofBody").innerHTML = `${can("offers") ? `<div style="margin-bottom:10px"><button class="btn primary sm" data-act="add">${icon("plus", 'width="15" height="15"')} عرض</button></div>` : ""}
    <div class="list">${S.offers.map((o) => `<div class="row" data-act="edit" data-id="${o.id}"><div class="main"><div class="t">${esc(o.name)}</div>
      <div class="s">خصم ${o.kind === "percent" ? `${num(o.value)}%` : money(o.value)}${o.section ? " · " + sec(o.section) : ""}${o.ends_on ? ` · حتى ${fmtDate(o.ends_on, false)}` : ""}${o.active ? "" : " · موقوف"}</div></div></div>`).join("") || '<div class="empty">لا توجد عروض</div>'}</div>`;
  const om = (o) => {
    const isNew = !o; o = o || { kind: "percent", active: true };
    modal({
      title: isNew ? "عرض جديد" : "تعديل عرض",
      body: `${field("name", "اسم العرض", o.name, { req: true, ph: "مثال: خصم يوم الثلاثاء" })}
        <div class="grid2">${selectField("kind", "نوع الخصم", [["percent", "نسبة %"], ["amount", "مبلغ ثابت"]], o.kind)}${field("value", "القيمة", o.value ?? "", { type: "number", req: true })}
        ${field("starts_on", "من", o.starts_on || "", { type: "date" })}${field("ends_on", "إلى", o.ends_on || "", { type: "date" })}</div>
        ${selectField("section", "القسم", [["", "كل الأقسام"], ...secList().map((s) => [s, S.settings.sections[s]])], o.section || "")}
        ${field("message", "نص الرسالة للعميل (اختياري)", o.message, { type: "textarea" })}<label class="check"><input type="checkbox" name="active" ${o.active ? "checked" : ""}> مفعل</label>
        ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin:10px 0" data-act="del">حذف</button>` : ""}<div style="height:10px"></div>`,
      acts: { del: async () => { await q(sb.from("offers").update({ deleted_at: new Date().toISOString() }).eq("id", o.id)); closeModal(); viewOffers(null, { tab: "offers" }); } },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        const rec = { name: f.name, kind: f.kind, value: Number(f.value), starts_on: nul(f.starts_on), ends_on: nul(f.ends_on), section: nul(f.section), message: nul(f.message), active: fd.get("active") === "on" };
        if (!rec.name || !(rec.value > 0)) throw new Error("اكتب الاسم والقيمة");
        if (isNew) await q(sb.from("offers").insert(rec)); else await q(sb.from("offers").update(rec).eq("id", o.id));
        closeModal(); toast("تم الحفظ"); viewOffers(null, { tab: "offers" });
      },
    });
  };
  S.acts.add = () => om(null);
  S.acts.edit = (el) => can("offers") && om(S.offers.find((x) => x.id === el.dataset.id));
}

// ---------------------------------------------------------------- shifts (cash closing)
async function shiftExpected(sh) {
  const pays = await q(sb.from("payments").select("amount,method").eq("created_by", sh.user_id).is("deleted_at", null).gte("created_at", sh.opened_at).lte("created_at", sh.closed_at || new Date().toISOString()));
  const exp = {};
  pays.filter((p) => p.method !== "wallet").forEach((p) => (exp[p.method] = (exp[p.method] || 0) + Number(p.amount)));
  exp.cash = (exp.cash || 0) + Number(sh.opening_cash || 0);
  const outs = await q(sb.from("expenses").select("amount,method").eq("created_by", sh.user_id).is("deleted_at", null).gte("created_at", sh.opened_at).lte("created_at", sh.closed_at || new Date().toISOString())).catch(() => []);
  const sp = await q(sb.from("supplier_tx").select("amount,method").eq("created_by", sh.user_id).eq("kind", "payment").is("deleted_at", null).gte("created_at", sh.opened_at).lte("created_at", sh.closed_at || new Date().toISOString())).catch(() => []);
  sp.forEach((o) => outs.push({ amount: o.amount, method: o.method || "cash" }));
  outs.forEach((o) => (exp[o.method] = (exp[o.method] || 0) - Number(o.amount)));
  exp._out = outs.reduce((a, o) => a + Number(o.amount), 0);
  return exp;
}
async function viewShift() {
  if (!can("payments")) throw new Error("ليس لديك صلاحية");
  const m = page("الوردية وتقفيل الخزنة");
  const open = await q(sb.from("shifts").select("*").eq("user_id", S.me.id).is("closed_at", null).maybeSingle());
  const hist = await q(sb.from("shifts").select("*").not("closed_at", "is", null).order("opened_at", { ascending: false }).limit(60));
  let body = "";
  if (!open) {
    body = `<div class="card"><h3>لا توجد وردية مفتوحة</h3><p class="small muted">افتح وردية في بداية الشغل واكتب النقدية الموجودة في الدرج.</p><button class="btn primary" data-act="open">فتح وردية</button></div>`;
  } else {
    const exp = await shiftExpected(open);
    body = `<div class="card"><div class="card-title"><h3>ورديتك مفتوحة منذ ${fmtDate(open.opened_at)}</h3></div>
      <div class="tbl-wrap"><table class="tbl"><tbody><tr><td>نقدية البداية</td><td class="n">${num(open.opening_cash)}</td></tr>
      ${exp._out ? `<tr><td>مصروفات دفعتها أثناء الوردية</td><td class="n" style="color:var(--bad)">- ${num(exp._out)}</td></tr>` : ""}
      ${Object.entries(exp).filter(([k]) => k !== "_out").map(([k, v]) => `<tr><td>${k === "cash" ? "كاش متوقع في الدرج" : payLabel(k)}</td><td class="n"><b>${num(v)}</b></td></tr>`).join("")}</tbody></table></div>
      <button class="btn warn block" style="margin-top:12px" data-act="close">تقفيل الوردية</button></div>`;
    S.acts.close = () => modal({
      title: "تقفيل الوردية",
      body: `<p class="small muted">اكتب المبالغ الفعلية الموجودة (عدّ الدرج وراجع التحويلات).</p>
        ${Object.keys(exp).filter((k) => k !== "_out").map((k) => field(`c_${k}`, `${k === "cash" ? "الكاش في الدرج" : payLabel(k)} (المتوقع ${num(exp[k])})`, "", { type: "number" })).join("")}
        ${field("notes", "ملاحظات", "", { type: "textarea" })}`,
      submit: "تقفيل",
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        const counted = {}; let diff = 0;
        delete exp._out;
        Object.keys(exp).forEach((k) => { counted[k] = Number(f[`c_${k}`] || 0); diff += counted[k] - exp[k]; });
        await q(sb.from("shifts").update({ closed_at: new Date().toISOString(), expected: exp, counted, diff: +diff.toFixed(2), notes: nul(f.notes) }).eq("id", open.id));
        closeModal(); toast(Math.abs(diff) < 0.01 ? "تم التقفيل — الحساب مظبوط ✓" : `تم التقفيل — الفرق ${num(diff)}`, Math.abs(diff) >= 0.01); viewShift();
      },
    });
  }
  m.innerHTML = `${body}<h3>الورديات السابقة</h3><div class="list">${hist.map((h) => `<div class="row" data-act="h" data-id="${h.id}"><div class="main"><div class="t">${person(h.user_id)}</div>
    <div class="s">${fmtDate(h.opened_at)} ← ${fmtDate(h.closed_at)}</div></div><div class="end"><span class="badge ${Math.abs(h.diff || 0) < 0.01 ? "st-approved" : "st-rejected"}">${Math.abs(h.diff || 0) < 0.01 ? "مظبوط" : `فرق ${num(h.diff)}`}</span></div></div>`).join("") || '<div class="muted small">لا يوجد</div>'}</div>`;
  S.acts.open = () => modal({
    title: "فتح وردية", body: field("opening_cash", "النقدية في الدرج الآن", "0", { type: "number" }), submit: "فتح",
    onSubmit: async (fd) => { await q(sb.from("shifts").insert({ opening_cash: Number(fdObj(fd).opening_cash || 0) })); closeModal(); viewShift(); },
  });
  S.acts.h = (el) => {
    const h = hist.find((x) => x.id === el.dataset.id);
    const keys = [...new Set([...Object.keys(h.expected || {}), ...Object.keys(h.counted || {})])];
    modal({ title: `وردية ${person(h.user_id)}`, noForm: true, body: `<p class="small muted">${fmtDate(h.opened_at)} ← ${fmtDate(h.closed_at)}</p>
      <table class="tbl"><thead><tr><th></th><th>المتوقع</th><th>الفعلي</th><th>الفرق</th></tr></thead><tbody>${keys.map((k) => `<tr><td>${k === "cash" ? "كاش" : payLabel(k)}</td><td class="n">${num(h.expected?.[k])}</td><td class="n">${num(h.counted?.[k])}</td><td class="n">${num((h.counted?.[k] || 0) - (h.expected?.[k] || 0))}</td></tr>`).join("")}</tbody></table>${h.notes ? `<p>${esc(h.notes)}</p>` : ""}` });
  };
}

// ---------------------------------------------------------------- stock (consumables & parts)
async function viewStock() {
  const m = page("المخزن", { back: true, action: can("stock") ? `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} صنف</button>` : "" });
  const items = await q(sb.from("stock_v").select("*").is("deleted_at", null).order("name"));
  S.stock = items;
  const low = items.filter((i) => i.active && Number(i.on_hand) <= Number(i.min_qty));
  const value = items.reduce((s, i) => s + Number(i.stock_value || 0), 0);
  m.innerHTML = `<div class="stats"><div class="stat"><div class="l">عدد الأصناف</div><div class="v">${items.length}</div></div>
      <div class="stat ${low.length ? "bad" : "ok"}"><div class="l">تحت الحد الأدنى</div><div class="v">${low.length}</div></div>
      ${can("prices_view") ? `<div class="stat brand"><div class="l">قيمة المخزن</div><div class="v num">${num(value)}</div></div>` : ""}</div>
    <div class="list">${items.map((i) => `<div class="row" data-act="item" data-id="${i.id}"><div class="main"><div class="t">${esc(i.name)}</div>
      <div class="s">${i.kind === "part" ? "قطعة غيار" : "مستهلكات"}${can("prices_view") ? ` · تكلفة ${num(i.unit_cost)}/${esc(i.unit)}` : ""}${i.active ? "" : " · موقوف"}</div></div>
      <div class="end"><div class="num" style="font-weight:800;color:${Number(i.on_hand) <= Number(i.min_qty) ? "var(--bad)" : "var(--text)"}">${num(i.on_hand)}</div><div class="small muted">${esc(i.unit)}</div></div></div>`).join("") || '<div class="empty">أضف الأصناف: شامبو، واكس، مايكروفايبر، فلاتر...</div>'}</div>
    <p class="small muted">ربط الخدمة بالمستهلكات من «الخدمات والأسعار» ← تعديل الخدمة. الخصم من المخزن يتم تلقائياً مع كل أمر شغل.</p>`;
  const im = (it) => {
    const isNew = !it; it = it || { unit: "قطعة", kind: "consumable", active: true, min_qty: 0, unit_cost: 0 };
    modal({
      title: isNew ? "صنف جديد" : "تعديل صنف",
      body: `${field("name", "اسم الصنف", it.name, { req: true })}
        <div class="grid2">${selectField("kind", "النوع", [["consumable", "مستهلكات"], ["part", "قطعة غيار للبيع"]], it.kind)}${field("unit", "الوحدة", it.unit, { ph: "لتر، كيلو، قطعة" })}
        ${field("unit_cost", "تكلفة الوحدة", it.unit_cost, { type: "number" })}${field("sale_price", "سعر البيع (للقطع)", it.sale_price ?? "", { type: "number" })}
        ${field("min_qty", "الحد الأدنى للتنبيه", it.min_qty, { type: "number" })}${isNew ? field("opening", "الكمية الحالية", "", { type: "number" }) : ""}</div>
        <label class="check"><input type="checkbox" name="active" ${it.active ? "checked" : ""}> مفعل</label><div style="height:10px"></div>`,
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        const rec = { name: f.name, kind: f.kind, unit: f.unit || "قطعة", unit_cost: Number(f.unit_cost || 0), sale_price: numOrNull(f.sale_price), min_qty: Number(f.min_qty || 0), active: fd.get("active") === "on" };
        if (!rec.name) throw new Error("اكتب الاسم");
        if (isNew) {
          const x = await q(sb.from("stock_items").insert(rec).select().single());
          if (Number(f.opening)) await q(sb.from("stock_moves").insert({ item_id: x.id, qty: Number(f.opening), kind: "adjust", unit_cost: rec.unit_cost, notes: "رصيد افتتاحي" }));
        } else await q(sb.from("stock_items").update(rec).eq("id", it.id));
        closeModal(); toast("تم الحفظ"); viewStock();
      },
    });
  };
  S.acts.add = () => im(null);
  S.acts.item = async (el) => {
    const it = items.find((x) => x.id === el.dataset.id);
    const moves = await q(sb.from("stock_moves").select("*, job_orders(number)").eq("item_id", it.id).order("created_at", { ascending: false }).limit(100));
    const K = { purchase: "شراء", use: "استهلاك", sale: "بيع", adjust: "جرد/تسوية", return: "مرتجع" };
    modal({
      title: esc(it.name), noForm: true, wide: true,
      body: `<div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat"><div class="l">الرصيد</div><div class="v num">${num(it.on_hand)} ${esc(it.unit)}</div></div>${can("prices_view") ? `<div class="stat"><div class="l">القيمة</div><div class="v num">${num(it.stock_value)}</div></div>` : ""}</div>
        ${can("stock") ? `<div class="btns" style="margin-bottom:12px"><button class="btn ok" data-act="buy">إضافة كمية (شراء)</button><button class="btn" data-act="count">جرد</button><button class="btn" data-act="editIt">تعديل</button>${can("delete") ? `<button class="btn danger" data-act="delIt">حذف</button>` : ""}</div>` : ""}
        <div class="tbl-wrap"><table class="tbl"><tbody>${moves.map((mv) => `<tr><td>${K[mv.kind]}${mv.job_orders ? ` #${mv.job_orders.number}` : ""}</td><td class="n" style="color:${mv.qty > 0 ? "var(--ok)" : "var(--bad)"}">${num(mv.qty)}</td><td class="small muted">${fmtDate(mv.created_at)}</td><td class="small muted">${esc(mv.notes || "")}</td></tr>`).join("") || '<tr><td class="muted">لا توجد حركات</td></tr>'}</tbody></table></div>`,
      acts: {
        editIt: () => im(it),
        delIt: async () => { await q(sb.from("stock_items").update({ deleted_at: new Date().toISOString() }).eq("id", it.id)); closeModal(); viewStock(); },
        buy: async () => { const sups = can("suppliers") ? await q(sb.from("suppliers").select("id,name").is("deleted_at", null).eq("active", true).order("name")).catch(() => []) : []; modal({
          title: `شراء — ${esc(it.name)}`,
          body: `<div class="grid2">${field("qty", `الكمية (${esc(it.unit)})`, "", { type: "number", req: true })}${field("unit_cost", "تكلفة الوحدة", it.unit_cost, { type: "number" })}</div>
            ${sups.length ? `<div class="grid2">${selectField("supplier_id", "المورد", [["", "— بدون —"], ...sups.map((x) => [x.id, x.name])], "")}${selectField("pay", "الدفع", [["cash", "كاش الآن"], ["credit", "آجل (على حساب المورد)"]], "cash")}</div>` : ""}
            ${field("notes", "ملاحظات", "")}`,
          onSubmit: async (fd) => {
            const f = fdObj(fd); const qty = Number(f.qty), cost = Number(f.unit_cost || it.unit_cost);
            if (!(qty > 0)) throw new Error("اكتب الكمية");
            await q(sb.from("stock_moves").insert({ item_id: it.id, qty, kind: "purchase", unit_cost: cost, notes: nul(f.notes) || (f.supplier_id ? sups.find((x) => x.id === f.supplier_id)?.name : null) }));
            if (f.supplier_id) {
              const amt = +(qty * cost).toFixed(2);
              await q(sb.from("supplier_tx").insert({ supplier_id: f.supplier_id, kind: "bill", amount: amt, notes: `${it.name} × ${num(qty)} ${it.unit}` }));
              if (f.pay === "cash") await q(sb.from("supplier_tx").insert({ supplier_id: f.supplier_id, kind: "payment", amount: amt, method: "cash", notes: "دفع مع الشراء" }));
            }
            const onHand = Math.max(0, Number(it.on_hand));
            const avg = onHand + qty > 0 ? (onHand * Number(it.unit_cost) + qty * cost) / (onHand + qty) : cost;
            await q(sb.from("stock_items").update({ unit_cost: +avg.toFixed(2) }).eq("id", it.id));
            closeModal(); toast("تمت الإضافة"); viewStock();
          },
        }); },
        count: () => modal({
          title: `جرد — ${esc(it.name)}`, body: `${field("real", `الكمية الفعلية (المسجل ${num(it.on_hand)})`, "", { type: "number", req: true })}${field("notes", "ملاحظات", "")}`,
          onSubmit: async (fd) => {
            const f = fdObj(fd); const d = +(Number(f.real) - Number(it.on_hand)).toFixed(3);
            if (d !== 0) await q(sb.from("stock_moves").insert({ item_id: it.id, qty: d, kind: "adjust", unit_cost: it.unit_cost, notes: nul(f.notes) || "جرد" }));
            closeModal(); toast(d ? `تمت التسوية (${num(d)})` : "الرصيد مطابق"); viewStock();
          },
        }),
      },
    });
  };
}

async function recipeEditor(serviceId) {
  const [items, rec] = await Promise.all([
    q(sb.from("stock_items").select("*").is("deleted_at", null).eq("active", true).eq("kind", "consumable").order("name")),
    q(sb.from("service_recipes").select("*").eq("service_id", serviceId)),
  ]);
  const cost = rec.reduce((s, r) => s + r.qty * Number(items.find((i) => i.id === r.item_id)?.unit_cost || 0), 0);
  return `<div class="divider"></div><h3 style="font-size:15px;margin:0 0 6px">مستهلكات الخدمة (تُخصم من المخزن تلقائياً)</h3>
    ${rec.map((r) => { const it = items.find((i) => i.id === r.item_id); return `<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0"><span>${esc(it?.name || "؟")} — ${num(r.qty)} ${esc(it?.unit || "")}</span><button type="button" class="icon-btn" data-act="rDel" data-id="${r.id}">${icon("trash")}</button></div>`; }).join("") || '<div class="small muted">لا توجد مستهلكات مربوطة</div>'}
    ${items.length ? `<div style="display:flex;gap:6px;margin-top:8px"><select class="input" id="rItem">${items.map((i) => `<option value="${i.id}">${esc(i.name)} (${esc(i.unit)})</option>`).join("")}</select><input class="input" id="rQty" type="number" step="any" inputmode="decimal" placeholder="الكمية" style="max-width:100px"><button type="button" class="btn sm" data-act="rAdd">إضافة</button></div>` : '<div class="small muted">أضف أصنافاً للمخزن أولاً</div>'}
    ${can("prices_view") && cost ? `<p class="small" style="margin:8px 0 0">تكلفة المستهلكات للخدمة: <b>${num(cost)}</b></p>` : ""}`;
}

// ---------------------------------------------------------------- inspection (before washing)
function inspectionModal(j, onSaved) {
  const ins = j.inspection || {};
  const z = { ...(ins.zones || {}) };
  const types = ["خدش", "انبعاج", "كسر", "بهتان"];
  modal({
    title: "فحص السيارة قبل الشغل",
    body: `<p class="small muted">اضغط على المكان لتسجيل ملاحظة. الضغطات المتتالية تغيّر النوع.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">${ZONES.map(([k, l]) => `<button type="button" class="btn ${z[k] ? "danger" : ""}" data-act="zone" data-k="${k}">${l}${z[k] ? ` · ${esc(z[k])}` : ""}</button>`).join("")}</div>
      ${field("notes", "ملاحظات الفحص", ins.notes, { type: "textarea", ph: "مثال: خدش قديم في الباب الخلفي الأيمن" })}
      <div class="divider"></div><h3 style="font-size:15px;margin:0 0 6px">أغراض العميل في السيارة</h3>
      <div class="chips" style="flex-wrap:wrap">${BELONGINGS.map((b) => `<label class="chip" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" name="bel" value="${esc(b)}" ${(ins.belongings || []).includes(b) ? "checked" : ""}> ${esc(b)}</label>`).join("")}</div>
      ${field("bel_other", "أغراض أخرى / تفاصيل (مثلاً: مبلغ 500 جنيه في الدرج)", ins.belongings_note)}
      <label class="check"><input type="checkbox" name="agreed" ${ins.agreed ? "checked" : ""}> العميل اطّلع على الملاحظات ووافق</label>
      <label class="check"><input type="checkbox" name="sign" ${j.sign_in_path ? "" : "checked"}> توقيع العميل على الاستلام بعد الحفظ</label>
      <p class="small muted">أضف صور الملاحظات من قسم الصور بزر «صور فحص».</p>`,
    submit: "حفظ الفحص",
    acts: {
      zone: (el) => {
        const k = el.dataset.k, cur = z[k];
        const nx = cur ? types[types.indexOf(cur) + 1] : types[0];
        if (nx) z[k] = nx; else delete z[k];
        el.classList.toggle("danger", !!z[k]);
        el.textContent = ZONES.find((x) => x[0] === k)[1] + (z[k] ? ` · ${z[k]}` : "");
      },
    },
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      await q(sb.from("job_orders").update({ inspection: { zones: z, notes: nul(f.notes), agreed: fd.get("agreed") === "on", belongings: fd.getAll("bel"), belongings_note: nul(f.bel_other), at: new Date().toISOString(), by: S.me.id } }).eq("id", j.id));
      const wantSign = fd.get("sign") === "on";
      closeModal(); toast("تم حفظ الفحص");
      if (wantSign) { const b = await signaturePad("توقيع العميل على الاستلام والملاحظات"); if (b) await uploadSignature(j, b, "in").catch(fail); }
      onSaved?.();
    },
  });
}

// ---------------------------------------------------------------- commissions (used by reports)
async function commissionRows(jobs, from, to) {
  const visits = await fetchAll(() => sb.from("sub_visits").select("technician_id,status").eq("status", "done").gte("visit_date", from.slice(0, 10)).lt("visit_date", to.slice(0, 10)));
  const map = new Map();
  const get = (t) => { if (!map.has(t.id)) map.set(t.id, { name: t.name, jobs: 0, revenue: 0, visits: 0, commission: 0 }); return map.get(t.id); };
  jobs.filter((j) => j.technician_id && !["cancelled", "rejected"].includes(j.status)).forEach((j) => {
    const t = S.techs.find((x) => x.id === j.technician_id); if (!t) return;
    const r = get(t); r.jobs++; r.revenue += Number(j.total);
    if (t.commission_type === "percent") r.commission += Number(j.total) * Number(t.commission_value) / 100;
    if (t.commission_type === "fixed") r.commission += Number(t.commission_value);
  });
  visits.forEach((v) => { const t = S.techs.find((x) => x.id === v.technician_id); if (!t) return; const r = get(t); r.visits++; r.commission += Number(t.visit_rate || 0); });
  return [...map.values()].sort((a, b) => b.commission - a.commission);
}


// ---------------------------------------------------------------- carpet pieces: status button & partial delivery
const PIECE_NEXT = { received: "washing", washing: "drying", drying: "ready", ready: "delivered" };
function pieceBtn(i, canEdit) {
  const s = i.item_status || "received";
  const nx = PIECE_NEXT[s];
  return `<button class="pst pst-${s}" ${canEdit && nx ? `data-act="next" data-id="${i.id}" title="نقل إلى: ${ITEM_STATUS[nx]}"` : "disabled"}>${ITEM_STATUS[s]}${s === "delivered" ? " ✓" : ""}</button>`;
}
async function advancePiece(it) {
  const s = it.item_status || "received";
  const nx = PIECE_NEXT[s];
  if (!nx) return false;
  if (nx === "delivered") return null; // delivery goes through the delivery sheet (payment choice)
  await q(sb.from("job_items").update({ item_status: nx }).eq("id", it.id));
  return true;
}
function deliverPiecesModal(j, its, onDone) {
  const showMoney = can("prices_view");
  const open = its.filter((i) => (i.item_status || "received") !== "delivered");
  if (!open.length) return toast("كل السجاد تم تسليمه");
  const val = (i) => Number(i.qty || 0) * Number(i.unit_price || 0);
  modal({
    title: `تسليم سجاد — أوردر #${j.number}`,
    body: `<p class="small muted" style="margin-top:0">اختر السجاد الذي سيستلمه العميل الآن.</p>
      ${open.map((i) => `<label class="check"><input type="checkbox" name="p_${i.id}" ${(i.item_status || "received") === "ready" ? "checked" : ""} data-v="${val(i)}">
        <span style="flex:1"><b>${esc(i.description)}</b>${i.width ? ` <span class="small muted">${num(i.length)} × ${num(i.width)} م</span>` : ""}
        <span class="small muted"> · ${ITEM_STATUS[i.item_status || "received"]}</span></span>${showMoney ? `<span class="num">${num(val(i))}</span>` : ""}</label>`).join("")}
      ${showMoney ? `<div class="card" style="box-shadow:none;margin:12px 0;background:var(--bg)"><div style="display:flex;justify-content:space-between"><span>قيمة السجاد المختار</span><b class="num" id="dvSel">0</b></div>
        <div style="display:flex;justify-content:space-between" class="small muted"><span>المتبقي على الأوردر كله</span><span class="num">${num(j.balance)}</span></div></div>` : ""}
      ${can("payments") ? `<div class="seg" style="margin-bottom:12px"><button type="button" class="on" data-act="pm" data-v="now">تحصيل قيمتها الآن</button><button type="button" data-act="pm" data-v="later">على حساب الأوردر</button></div>
        <input type="hidden" name="pay" value="now">
        <div id="dvPay"><div class="grid2">${field("amount", "المبلغ المحصّل", "", { type: "number", attrs: 'id="dvAmt"' })}${selectField("method", "طريقة الدفع", S.settings.payMethods.map((x) => [x.id, x.label]), "cash")}</div></div>` : ""}`,
    submit: "تأكيد التسليم",
    acts: {
      pm: (el) => {
        $$("#modal [data-act=pm]").forEach((b) => b.classList.toggle("on", b === el));
        $("#modal [name=pay]").value = el.dataset.v;
        $("#dvPay").classList.toggle("hidden", el.dataset.v === "later");
      },
    },
    onSubmit: async (fd) => {
      const ids = open.filter((i) => fd.get(`p_${i.id}`) === "on").map((i) => i.id);
      if (!ids.length) throw new Error("اختر سجادة واحدة على الأقل");
      const names = open.filter((i) => ids.includes(i.id)).map((i) => i.description).join("، ");
      const amount = Number(fd.get("amount") || 0);
      if (fd.get("pay") === "now" && amount > 0) {
        await q(sb.from("payments").insert({ job_id: j.id, customer_id: j.customer_id, amount, method: fd.get("method"), notes: `تسليم: ${names}` }));
      }
      await q(sb.from("job_items").update({ item_status: "delivered" }).in("id", ids));
      const allDone = its.every((i) => ids.includes(i.id) || (i.item_status || "received") === "delivered");
      if (allDone && j.status !== "delivered") {
        const { error } = await sb.from("job_orders").update({ status: "delivered" }).eq("id", j.id);
        if (error && !/delivered/.test(j.status)) toast("تم تسليم السجاد، لكن تعذر إغلاق الأوردر: " + errMsg(error), true);
      }
      closeModal();
      const sig = await signaturePad(`توقيع العميل على استلام: ${names}`);
      if (sig) await uploadSignature(j, sig, "out").catch(fail);
      toast(allDone ? "تم تسليم الأوردر بالكامل" : `تم تسليم ${ids.length} — باقي ${open.length - ids.length} في المكان`);
      onDone?.();
    },
  });
  const upd = () => {
    const sum = $$("#modal input[type=checkbox][name^=p_]").filter((c) => c.checked).reduce((a, c) => a + Number(c.dataset.v), 0);
    if ($("#dvSel")) $("#dvSel").textContent = num(+sum.toFixed(2));
    if ($("#dvAmt")) $("#dvAmt").value = Math.max(0, Math.min(sum, Number(j.balance))).toFixed(2).replace(/\.00$/, "");
  };
  $$("#modal input[type=checkbox][name^=p_]").forEach((c) => c.addEventListener("change", upd));
  upd();
}

// ---------------------------------------------------------------- carpets board
async function viewCarpets(_, params) {
  const m = page("السجاد", { fab: false, action: can("jobs_create") ? `<button class="btn primary sm" data-act="new">${icon("plus", 'width="16" height="16"')} أوردر سجاد</button>` : "" });
  const F = params.f || S.cpF || "active";
  S.cpF = F;
  const jobs = await q(sb.from("jobs_v").select("*").eq("section", "carpet").is("deleted_at", null).not("status", "in", "(cancelled,rejected)").order("created_at", { ascending: false }).limit(400));
  const items = jobs.length ? await fetchAll(() => sb.from("job_items").select("*").in("job_id", jobs.map((j) => j.id)).order("created_at")) : [];
  const byJob = {};
  items.forEach((i) => (byJob[i.job_id] = byJob[i.job_id] || []).push(i));
  const st = (i) => i.item_status || "received";
  const count = (k) => items.filter((i) => (k === "washing" ? ["washing", "drying"].includes(st(i)) : st(i) === k)).length;
  const chips = [["active", "لم تُسلَّم", items.filter((i) => st(i) !== "delivered").length], ["received", "استلام", count("received")], ["washing", "تحت الغسيل/التجفيف", count("washing")],
    ["ready", "جاهزة للتسليم", count("ready")], ["delivered", "تم التسليم", count("delivered")], ["all", "الكل", items.length]];
  const match = (i) => F === "all" ? true : F === "active" ? st(i) !== "delivered" : F === "washing" ? ["washing", "drying"].includes(st(i)) : st(i) === F;
  const list = jobs.filter((j) => (byJob[j.id] || []).some(match) || (F === "all" && !(byJob[j.id] || []).length));
  const showMoney = can("prices_view");
  const canEdit = can("jobs_edit");
  const badge = (i) => pieceBtn(i, canEdit);
  const inHouse = items.filter((i) => st(i) !== "delivered");
  const inHouseArea = inHouse.reduce((a, i) => a + Number(i.qty || 0), 0);
  const inHouseCust = new Set(inHouse.map((i) => jobs.find((j) => j.id === i.job_id)?.customer_id)).size;
  m.innerHTML = `
    <div class="inhouse" data-act="f" data-v="active"><div><div style="font-weight:700">السجاد الموجود في المكان الآن</div>
      <div class="small" style="opacity:.85">${num(+inHouseArea.toFixed(2))} م² · لعدد ${inHouseCust} عميل</div></div><div class="v num">${inHouse.length}</div></div>
    <div class="stats">
      <div class="stat" data-act="f" data-v="received"><div class="l">استلام (لم تبدأ)</div><div class="v num">${count("received")}</div></div>
      <div class="stat brand" data-act="f" data-v="washing"><div class="l">تحت الغسيل / التجفيف</div><div class="v num">${count("washing")}</div></div>
      <div class="stat ok" data-act="f" data-v="ready"><div class="l">جاهزة للتسليم</div><div class="v num">${count("ready")}</div></div>
      <div class="stat" data-act="f" data-v="delivered"><div class="l">تم التسليم</div><div class="v num">${count("delivered")}</div></div>
    </div>
    <div class="search">${icon("search")}<input class="input" id="cpQ" placeholder="بحث بالاسم أو التليفون أو رقم الأوردر"></div>
    <div class="chips">${chips.map(([v, l, n]) => `<button class="chip ${F === v ? "on" : ""}" data-act="f" data-v="${v}">${l} (${n})</button>`).join("")}</div>
    ${canEdit ? '<p class="small muted" style="margin:0 0 8px">اضغط على حالة أي سجادة لنقلها للمرحلة التالية: استلام ← غسيل ← تجفيف ← جاهزة ← تم التسليم.</p>' : ""}
    <div class="list" id="cpL">${list.map((j) => {
      const its = byJob[j.id] || [];
      const area = its.reduce((a, i) => a + Number(i.qty || 0), 0);
      const allReady = its.length && its.every((i) => ["ready", "delivered"].includes(st(i))) && its.some((i) => st(i) === "ready");
      const anyOpen = its.some((i) => st(i) !== "delivered");
      const left = its.filter((i) => st(i) !== "delivered").length;
      return `<div class="card" data-q="${esc(normAr(`${j.customer_name} ${j.customer_phone} ${j.number}`))}" style="margin:0">
        <div class="card-title"><div><a href="#/job/${j.id}" style="font-weight:800">#${j.number} · ${esc(j.customer_name)}</a>
          <div class="small muted"><span dir="ltr">${esc(j.customer_phone || "")}</span> · ${fmtDate(j.created_at, false)} · ${its.length} قطعة · ${num(+area.toFixed(2))} م²</div>
          ${anyOpen && left < its.length ? `<div class="small" style="color:var(--warn);font-weight:700">تم تسليم ${its.length - left} — باقي ${left} في المكان</div>` : ""}
          ${j.pickup_address ? `<div class="small muted">${esc(j.pickup_address)}</div>` : ""}</div>
          <div class="end">${statusBadge(j.status)}${showMoney ? `<div class="small num" style="margin-top:4px;font-weight:700">${money(j.total)}</div>${Number(j.balance) > 0.009 ? `<div class="small num" style="color:var(--bad)">متبقي ${num(j.balance)}</div>` : ""}` : ""}</div></div>
        <table class="items"><tbody>${its.map((i) => `<tr><td><b>${esc(i.description)}</b>${i.width ? `<div class="small muted">${num(i.length)} × ${num(i.width)} م = ${num(i.qty)} م²</div>` : ""}</td><td style="text-align:end">${badge(i)}</td></tr>`).join("") || '<tr><td class="muted small">لا توجد قطع</td></tr>'}</tbody></table>
        <div class="btns" style="margin-top:8px">
          ${allReady && j.customer_phone ? `<button class="btn sm" data-act="waReady" data-id="${j.id}">${icon("chat", 'width="15" height="15"')} إبلاغ العميل: جاهزة</button>` : ""}
          ${anyOpen && canEdit && its.some((i) => st(i) === "ready") ? `<button class="btn sm ok" data-act="deliver" data-id="${j.id}">تسليم سجاد</button>` : ""}
          <a class="btn sm" href="#/job/${j.id}">التفاصيل</a></div>
      </div>`;
    }).join("") || '<div class="empty">لا توجد أوردرات في هذا التصنيف</div>'}</div>`;
  $("#cpQ").addEventListener("input", (e) => { const t = normAr(e.target.value); $$("#cpL > .card").forEach((c) => (c.style.display = !t || c.dataset.q.includes(t) ? "" : "none")); });
  S.acts.f = (el) => (location.hash = `#/carpets?f=${el.dataset.v}`);
  S.acts.new = () => { S.lastSection = "carpet"; localStorage.setItem("sc_section", "carpet"); location.hash = "#/new"; };
  S.acts.next = async (el) => {
    if (!canEdit) return;
    const it = items.find((x) => x.id === el.dataset.id);
    const r = await advancePiece(it);
    if (r === null) return deliverPiecesModal(jobs.find((j) => j.id === it.job_id), byJob[it.job_id], () => viewCarpets(null, { f: F }));
    viewCarpets(null, { f: F });
  };
  S.acts.waReady = (el) => {
    const j = jobs.find((x) => x.id === el.dataset.id);
    openWa(j.customer_phone, `مرحباً ${j.customer_name}\nالسجاد الخاص بك (أوردر رقم ${j.number}) جاهز للتسليم من ${S.settings.appName}.${showMoney ? `\nالإجمالي: ${num(j.total)} ${S.settings.currency}${Number(j.balance) > 0.009 ? ` — المتبقي ${num(j.balance)}` : ""}` : ""}`);
  };
  S.acts.deliver = (el) => {
    const j = jobs.find((x) => x.id === el.dataset.id);
    deliverPiecesModal(j, byJob[j.id] || [], () => viewCarpets(null, { f: F }));
  };
}


// ---------------------------------------------------------------- expenses, daily wages, salaries
const EXP_KIND = { expense: "مصروف", daily: "يومية", salary: "مرتب", advance: "سلفة" };
const monthNow = () => ymd(new Date()).slice(0, 7);
const monthRange = (m) => { const [y, mm] = m.split("-").map(Number); return [ymd(new Date(y, mm - 1, 1)), ymd(new Date(y, mm, 0))]; };
async function loadExpCats() {
  S.expCats = await q(sb.from("expense_categories").select("*").is("deleted_at", null).order("sort").order("name"));
  return S.expCats;
}
const catOf = (kind) => (S.expCats || []).find((c) => c.kind === kind && c.active);
const workers = (pred = () => true) => S.techs.filter((t) => t.active && pred(t));

async function viewExpenses(_, params) {
  if (!can("expenses") && !can("reports")) throw new Error("ليس لديك صلاحية");
  const tab = params.tab || "list";
  const m = page("المصاريف والمرتبات", { action: can("expenses") && tab === "list" ? `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} مصروف</button>` : "" });
  await loadExpCats();
  const tabs = [["list", "المصروفات"], ["daily", "اليوميات"], ["salary", "المرتبات والسلف"], ["cats", "الأصناف"]];
  m.innerHTML = `<div class="seg" style="margin-bottom:12px">${tabs.map(([v, l]) => `<button data-act="tab" data-v="${v}" class="${tab === v ? "on" : ""}">${l}</button>`).join("")}</div><div id="exBody"><div class="loader"></div></div>`;
  S.acts.tab = (el) => (location.hash = `#/expenses?tab=${el.dataset.v}`);
  S.acts.add = () => expenseModal(null, () => viewExpenses(null, params));
  if (tab === "daily") return dailyTab(params);
  if (tab === "salary") return salaryTab(params);
  if (tab === "cats") return catsTab();
  return expensesList(params);
}

function expenseModal(e, onDone, preset = {}) {
  const isNew = !e?.id;
  e = e || { spent_on: ymd(new Date()), method: "cash", ...preset };
  const cats = S.expCats.filter((c) => c.active || c.id === e.category_id);
  modal({
    title: isNew ? "مصروف جديد" : "تعديل مصروف",
    body: `${selectField("category_id", "الصنف", cats.map((c) => [c.id, c.name]), e.category_id || cats.find((c) => c.kind === "expense")?.id || "", 'id="exCat"')}
      <div class="grid2">${field("amount", `المبلغ (${esc(S.settings.currency)})`, e.amount ?? "", { type: "number", req: true })}${field("spent_on", "التاريخ", e.spent_on, { type: "date", req: true })}</div>
      <div class="grid2">${selectField("method", "طريقة الدفع", S.settings.payMethods.map((x) => [x.id, x.label]), e.method)}
        ${selectField("technician_id", "العامل (اختياري)", [["", "—"], ...workers().map((t) => [t.id, t.name])], e.technician_id || "")}</div>
      ${field("notes", "البيان / ملاحظات", e.notes, { type: "textarea", ph: "مثال: فاتورة كهرباء شهر 11" })}
      ${isNew ? `<div class="field"><label>صورة الإيصال (اختياري)</label><input class="input" type="file" accept="image/*" id="exImg"></div>` : ""}
      ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin-bottom:10px" data-act="del">حذف</button>` : ""}`,
    acts: { del: async () => { await q(sb.from("expenses").update({ deleted_at: new Date().toISOString() }).eq("id", e.id)); closeModal(); toast("تم الحذف"); onDone?.(); } },
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const amount = Number(f.amount);
      if (!(amount > 0)) throw new Error("اكتب المبلغ");
      const cat = S.expCats.find((c) => c.id === f.category_id);
      const rec = { category_id: nul(f.category_id), kind: cat?.kind || "expense", amount, spent_on: f.spent_on, method: f.method, technician_id: nul(f.technician_id), notes: nul(f.notes) };
      if (["salary", "advance"].includes(rec.kind)) rec.period = e.period || f.spent_on.slice(0, 7);
      const img = $("#exImg")?.files?.[0];
      if (img) {
        rec.photo_path = `${S.center.id}/expenses/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("photos").upload(rec.photo_path, await compressImage(img, 1400, 0.75), { contentType: "image/jpeg" });
        if (error) throw error;
      }
      if (isNew) await q(sb.from("expenses").insert(rec)); else await q(sb.from("expenses").update(rec).eq("id", e.id));
      closeModal(); toast("تم الحفظ"); onDone?.();
    },
  });
}

async function expensesList(params) {
  const box = $("#exBody");
  const month = params.m || monthNow();
  const catF = params.c || "";
  const [from, to] = monthRange(month);
  let qy = sb.from("expenses").select("*").is("deleted_at", null).gte("spent_on", from).lte("spent_on", to).order("spent_on", { ascending: false }).order("created_at", { ascending: false });
  if (catF) qy = qy.eq("category_id", catF);
  const rows = await fetchAll(() => qy);
  const total = rows.reduce((a, r) => a + Number(r.amount), 0);
  const byCat = new Map();
  rows.forEach((r) => { const k = r.category_id || ""; byCat.set(k, (byCat.get(k) || 0) + Number(r.amount)); });
  const catName = (id) => S.expCats.find((c) => c.id === id)?.name || "بدون صنف";
  const maxC = Math.max(1, ...byCat.values());
  box.innerHTML = `
    <div class="grid2">${field("m", "الشهر", month, { type: "month", attrs: 'id="exM"' })}${selectField("c", "الصنف", [["", "كل الأصناف"], ...S.expCats.map((c) => [c.id, c.name])], catF, 'id="exC"')}</div>
    <div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat bad"><div class="l">إجمالي المصروفات</div><div class="v num">${num(total)}</div></div>
      <div class="stat"><div class="l">عدد العمليات</div><div class="v num">${rows.length}</div></div></div>
    ${byCat.size > 1 ? `<div class="card"><h3>حسب الصنف</h3><table class="tbl"><tbody>${[...byCat].sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr class="click" data-act="fc" data-id="${k}"><td class="bar-cell"><i style="width:${Math.round(v / maxC * 100)}%"></i><span>${esc(catName(k))}</span></td><td class="n">${num(v)}</td></tr>`).join("")}</tbody></table></div>` : ""}
    <div class="list">${rows.map((r) => `<div class="row" data-act="edit" data-id="${r.id}"><div class="main">
      <div class="t">${esc(catName(r.category_id))}${r.technician_id ? " · " + esc(S.techs.find((t) => t.id === r.technician_id)?.name || "") : ""}</div>
      <div class="s">${fmtDate(r.spent_on, false)} · ${payLabel(r.method)}${r.days ? ` · ${num(r.days)} يوم × ${num(r.rate)}` : ""}${r.notes ? " · " + esc(r.notes) : ""} · ${person(r.created_by)}</div></div>
      <div class="end"><div class="num" style="font-weight:800;color:var(--bad)">${num(r.amount)}</div>${r.photo_path ? icon("camera", 'width="16" height="16" style="color:var(--muted)"') : ""}</div></div>`).join("") || '<div class="empty">لا توجد مصروفات في هذا الشهر</div>'}</div>
    ${rows.length ? `<div style="margin-top:12px"><button class="btn sm" data-act="csv">تصدير Excel</button></div>` : ""}`;
  $("#exM").addEventListener("change", (e) => (location.hash = `#/expenses?tab=list&m=${e.target.value}&c=${catF}`));
  $("#exC").addEventListener("change", (e) => (location.hash = `#/expenses?tab=list&m=${month}&c=${e.target.value}`));
  S.acts.fc = (el) => (location.hash = `#/expenses?tab=list&m=${month}&c=${el.dataset.id}`);
  S.acts.edit = async (el) => {
    const r = rows.find((x) => x.id === el.dataset.id);
    if (r.photo_path && !can("expenses")) { const { data } = await sb.storage.from("photos").createSignedUrl(r.photo_path, 600); if (data) window.open(data.signedUrl, "_blank"); return; }
    if (!can("expenses")) return;
    expenseModal(r, () => expensesList(params));
    if (r.photo_path) {
      const { data } = await sb.storage.from("photos").createSignedUrl(r.photo_path, 600);
      if (data) $("#modal form")?.insertAdjacentHTML("afterbegin", `<a href="${esc(data.signedUrl)}" target="_blank"><img src="${esc(data.signedUrl)}" style="width:100%;max-height:220px;object-fit:contain;border-radius:10px;margin-bottom:10px"></a>`);
    }
  };
  S.acts.csv = () => downloadCSV(`expenses_${month}.csv`, [["التاريخ", "الصنف", "النوع", "المبلغ", "طريقة الدفع", "العامل", "الأيام", "سعر اليوم", "البيان", "المستخدم"],
    ...rows.map((r) => [r.spent_on, catName(r.category_id), EXP_KIND[r.kind], r.amount, r.method === "cash" ? "كاش" : S.settings.payMethods.find((x) => x.id === r.method)?.label || r.method, S.techs.find((t) => t.id === r.technician_id)?.name || "", r.days, r.rate, r.notes, S.people[r.created_by] || ""])]);
}

async function dailyTab(params) {
  const box = $("#exBody");
  const date = params.d || ymd(new Date());
  const all = params.all === "1";
  const list = workers((t) => all || t.pay_type === "daily");
  const [done, monthRows] = await Promise.all([
    q(sb.from("expenses").select("*").is("deleted_at", null).eq("kind", "daily").eq("spent_on", date)),
    q(sb.from("expenses").select("technician_id,amount,days").is("deleted_at", null).eq("kind", "daily").gte("spent_on", monthRange(date.slice(0, 7))[0]).lte("spent_on", monthRange(date.slice(0, 7))[1])),
  ]);
  const doneMap = Object.fromEntries(done.map((d) => [d.technician_id, d]));
  const mTot = {};
  monthRows.forEach((r) => { const o = (mTot[r.technician_id] = mTot[r.technician_id] || { amount: 0, days: 0 }); o.amount += Number(r.amount); o.days += Number(r.days || 0); });
  const canEd = can("expenses");
  box.innerHTML = `
    <div class="grid2">${field("d", "اليوم", date, { type: "date", attrs: 'id="dyD"' })}<div class="field"><label>&nbsp;</label><label class="check" style="border:0"><input type="checkbox" id="dyAll" ${all ? "checked" : ""}> إظهار كل العمال</label></div></div>
    ${!list.length ? `<div class="empty">لا يوجد عمال باليومية.<br>أضف العمال من «المزيد ← الفنيين والعمال» واختر طريقة الحساب «يومية».</div>` : `
    <p class="small muted" style="margin-top:0">اختر العمال الحاضرين اليوم. يمكنك تعديل عدد الأيام (مثلاً نص يوم = 0.5) أو قيمة اليومية.</p>
    <form id="dyF"><div class="list">${list.map((t) => { const d = doneMap[t.id]; return `<div class="row" style="cursor:default;${d ? "opacity:.65" : ""}">
      <input type="checkbox" name="w_${t.id}" ${d ? "disabled checked" : ""} style="width:22px;height:22px;accent-color:var(--brand)">
      <div class="main"><div class="t">${esc(t.name)}</div><div class="s">${d ? `تم التسجيل: ${num(d.amount)}` : `هذا الشهر: ${num(mTot[t.id]?.days || 0)} يوم · ${num(mTot[t.id]?.amount || 0)}`}</div></div>
      ${d ? (canEd && can("delete") ? `<button type="button" class="icon-btn" data-act="undo" data-id="${d.id}">${icon("trash")}</button>` : "") : `
      <input class="input" style="width:64px;padding:8px" type="number" step="any" inputmode="decimal" name="days_${t.id}" value="1" title="أيام">
      <input class="input" style="width:84px;padding:8px" type="number" step="any" inputmode="decimal" name="rate_${t.id}" value="${Number(t.daily_rate) || ""}" placeholder="اليومية">`}
    </div>`; }).join("")}</div>
    ${canEd ? `<div class="card" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center"><div>الإجمالي المختار: <b class="num" id="dySum">0</b></div><button class="btn primary" type="submit">تسجيل اليوميات</button></div>` : ""}</form>`}
    <div class="card"><h3>إجمالي يوميات شهر ${esc(date.slice(0, 7))}</h3><table class="tbl"><thead><tr><th>العامل</th><th style="text-align:end">الأيام</th><th style="text-align:end">المبلغ</th></tr></thead><tbody>
      ${Object.entries(mTot).map(([id, o]) => `<tr><td>${esc(S.techs.find((t) => t.id === id)?.name || "—")}</td><td class="n">${num(o.days)}</td><td class="n">${num(o.amount)}</td></tr>`).join("") || '<tr><td colspan="3" class="muted">لا يوجد</td></tr>'}
      </tbody>${Object.keys(mTot).length ? `<tfoot><tr><th>الإجمالي</th><th style="text-align:end">${num(Object.values(mTot).reduce((a, o) => a + o.days, 0))}</th><th style="text-align:end">${num(Object.values(mTot).reduce((a, o) => a + o.amount, 0))}</th></tr></tfoot>` : ""}</table></div>`;
  $("#dyD").addEventListener("change", (e) => (location.hash = `#/expenses?tab=daily&d=${e.target.value}${all ? "&all=1" : ""}`));
  $("#dyAll").addEventListener("change", (e) => (location.hash = `#/expenses?tab=daily&d=${date}${e.target.checked ? "&all=1" : ""}`));
  const form = $("#dyF");
  const sum = () => {
    if (!$("#dySum")) return;
    const fd = new FormData(form);
    const s2 = list.filter((t) => !doneMap[t.id] && fd.get(`w_${t.id}`) === "on").reduce((a, t) => a + Number(fd.get(`days_${t.id}`) || 0) * Number(fd.get(`rate_${t.id}`) || 0), 0);
    $("#dySum").textContent = num(+s2.toFixed(2));
  };
  form?.addEventListener("input", sum);
  form?.addEventListener("change", sum);
  form?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const cat = catOf("daily");
    const rows = list.filter((t) => !doneMap[t.id] && fd.get(`w_${t.id}`) === "on").map((t) => {
      const days = Number(fd.get(`days_${t.id}`) || 0), rate = Number(fd.get(`rate_${t.id}`) || 0);
      return { kind: "daily", category_id: cat?.id || null, technician_id: t.id, days, rate, amount: +(days * rate).toFixed(2), spent_on: date, method: "cash" };
    });
    if (!rows.length) return toast("اختر عاملاً واحداً على الأقل", true);
    const bad = rows.find((r) => !(r.amount > 0));
    if (bad) return toast(`اكتب قيمة اليومية لـ ${S.techs.find((t) => t.id === bad.technician_id)?.name}`, true);
    const btn = $("button[type=submit]", form); btn.disabled = true;
    try {
      await q(sb.from("expenses").insert(rows));
      for (const r of rows) { const t = S.techs.find((x) => x.id === r.technician_id); if (t && Number(t.daily_rate) !== r.rate && r.rate > 0) await sb.from("technicians").update({ daily_rate: r.rate }).eq("id", t.id).then(() => (t.daily_rate = r.rate)); }
      toast(`تم تسجيل ${rows.length} يومية`); dailyTab(params);
    } catch (er) { fail(er); btn.disabled = false; }
  });
  S.acts.undo = async (el) => { if (await confirmBox("حذف هذه اليومية؟", { ok: "حذف" })) { await q(sb.from("expenses").update({ deleted_at: new Date().toISOString() }).eq("id", el.dataset.id)); dailyTab(params); } };
  sum();
}

async function salaryTab(params) {
  const box = $("#exBody");
  const month = params.m || monthNow();
  const rows = await q(sb.from("expenses").select("*").is("deleted_at", null).in("kind", ["salary", "advance"]).eq("period", month));
  const sumOf = (id, k) => rows.filter((r) => r.technician_id === id && r.kind === k).reduce((a, r) => a + Number(r.amount), 0);
  const monthly = workers((t) => t.pay_type === "monthly");
  const advOthers = [...new Set(rows.filter((r) => r.kind === "advance").map((r) => r.technician_id))].filter((id) => !monthly.some((t) => t.id === id));
  const canEd = can("expenses");
  const tot = { sal: 0, adv: 0, paid: 0, left: 0 };
  const card = (t) => {
    const sal = Number(t.monthly_salary || 0), adv = sumOf(t.id, "advance"), paid = sumOf(t.id, "salary"), left = Math.max(0, sal - adv - paid);
    tot.sal += sal; tot.adv += adv; tot.paid += paid; tot.left += left;
    return `<div class="card" style="margin-bottom:8px"><div class="card-title"><b>${esc(t.name)}</b>${left < 0.01 && sal ? '<span class="badge st-approved">تم الصرف</span>' : ""}</div>
      <dl class="kv"><dt>المرتب</dt><dd class="num">${num(sal)}</dd><dt>السلف</dt><dd class="num" style="color:var(--warn)">${num(adv)}</dd><dt>المصروف</dt><dd class="num" style="color:var(--ok)">${num(paid)}</dd><dt>الباقي</dt><dd class="num" style="color:${left > 0 ? "var(--bad)" : "var(--ok)"}">${num(left)}</dd></dl>
      ${canEd ? `<div class="btns" style="margin-top:10px">${left > 0 ? `<button class="btn sm ok" data-act="pay" data-id="${t.id}" data-left="${left}">صرف المرتب</button>` : ""}<button class="btn sm" data-act="adv" data-id="${t.id}">سلفة</button></div>` : ""}</div>`;
  };
  const cards = monthly.map(card).join("");
  box.innerHTML = `
    <div class="grid2">${field("m", "الشهر", month, { type: "month", attrs: 'id="slM"' })}${canEd ? `<div class="field"><label>&nbsp;</label><button class="btn" data-act="adv" data-id="">+ سلفة لأي عامل</button></div>` : ""}</div>
    ${monthly.length ? `<div class="stats"><div class="stat"><div class="l">إجمالي المرتبات</div><div class="v num">${num(tot.sal)}</div></div><div class="stat warn"><div class="l">السلف</div><div class="v num">${num(tot.adv)}</div></div>
      <div class="stat ok"><div class="l">تم صرفه</div><div class="v num">${num(tot.paid)}</div></div><div class="stat bad"><div class="l">الباقي</div><div class="v num">${num(tot.left)}</div></div></div>${cards}`
      : `<div class="empty">لا يوجد عمال بمرتب شهري.<br>من «المزيد ← الفنيين والعمال» اختر طريقة الحساب «مرتب شهري» واكتب المرتب.</div>`}
    ${advOthers.length ? `<div class="card"><h3>سلف عمال اليومية هذا الشهر</h3><table class="tbl"><tbody>${advOthers.map((id) => `<tr><td>${esc(S.techs.find((t) => t.id === id)?.name || "—")}</td><td class="n">${num(sumOf(id, "advance"))}</td></tr>`).join("")}</tbody></table></div>` : ""}
    <div class="card"><h3>حركات الشهر</h3>${rows.length ? `<table class="tbl"><tbody>${rows.sort((a, b) => b.created_at.localeCompare(a.created_at)).map((r) => `<tr><td>${EXP_KIND[r.kind]}</td><td>${esc(S.techs.find((t) => t.id === r.technician_id)?.name || "")}</td><td class="n">${num(r.amount)}</td><td class="small muted">${fmtDate(r.spent_on, false)}</td>${canEd && can("delete") ? `<td><button class="icon-btn" data-act="delRow" data-id="${r.id}">${icon("trash")}</button></td>` : ""}</tr>`).join("")}</tbody></table>` : '<div class="muted small">لا يوجد</div>'}</div>`;
  $("#slM").addEventListener("change", (e) => (location.hash = `#/expenses?tab=salary&m=${e.target.value}`));
  const reload = () => salaryTab({ m: month });
  const payModal = (kind, techId, amount) => modal({
    title: kind === "salary" ? `صرف مرتب ${month}` : "سلفة",
    body: `${selectField("technician_id", "العامل", workers().map((t) => [t.id, t.name]), techId)}
      <div class="grid2">${field("amount", "المبلغ", amount ? (+amount).toFixed(2).replace(/\.00$/, "") : "", { type: "number", req: true })}${field("spent_on", "التاريخ", ymd(new Date()), { type: "date" })}</div>
      ${selectField("method", "طريقة الدفع", S.settings.payMethods.map((x) => [x.id, x.label]), "cash")}${field("notes", "ملاحظات", "")}`,
    submit: kind === "salary" ? "صرف" : "تسجيل السلفة",
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      if (!(Number(f.amount) > 0)) throw new Error("اكتب المبلغ");
      await q(sb.from("expenses").insert({ kind, category_id: catOf(kind)?.id || null, technician_id: f.technician_id, amount: Number(f.amount), spent_on: f.spent_on, method: f.method, period: month, notes: nul(f.notes) }));
      closeModal(); toast("تم التسجيل"); reload();
    },
  });
  S.acts.pay = (el) => payModal("salary", el.dataset.id, el.dataset.left);
  S.acts.adv = (el) => payModal("advance", el.dataset.id || workers()[0]?.id, "");
  S.acts.delRow = async (el) => { if (await confirmBox("حذف هذه الحركة؟", { ok: "حذف" })) { await q(sb.from("expenses").update({ deleted_at: new Date().toISOString() }).eq("id", el.dataset.id)); reload(); } };
}

async function catsTab() {
  const box = $("#exBody");
  const canEd = can("expenses");
  box.innerHTML = `${canEd ? `<div style="margin-bottom:10px"><button class="btn primary sm" data-act="addCat">${icon("plus", 'width="15" height="15"')} صنف</button></div>` : ""}
    ${["expense", "daily", "salary", "advance"].map((k) => { const cs = S.expCats.filter((c) => c.kind === k); return cs.length ? `<h3 style="font-size:14px;margin:10px 0 6px">${{ expense: "مصروفات عامة", daily: "اليوميات", salary: "المرتبات", advance: "السلف" }[k]}</h3>
      <div class="list">${cs.map((c) => `<div class="row" data-act="editCat" data-id="${c.id}"><div class="main"><div class="t">${esc(c.name)}</div>${c.active ? "" : '<div class="s">موقوف</div>'}</div></div>`).join("")}</div>` : ""; }).join("")}`;
  const cm = (c) => {
    const isNew = !c; c = c || { kind: "expense", active: true };
    modal({
      title: isNew ? "صنف جديد" : "تعديل صنف",
      body: `${field("name", "اسم الصنف", c.name, { req: true })}${selectField("kind", "النوع", Object.entries({ expense: "مصروف عام", daily: "يوميات", salary: "مرتبات", advance: "سلف" }), c.kind)}
        <label class="check"><input type="checkbox" name="active" ${c.active ? "checked" : ""}> مفعل</label>
        ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin:10px 0" data-act="del">حذف</button>` : ""}<div style="height:10px"></div>`,
      acts: { del: async () => { await q(sb.from("expense_categories").update({ deleted_at: new Date().toISOString() }).eq("id", c.id)); closeModal(); await loadExpCats(); catsTab(); } },
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        if (!f.name) throw new Error("اكتب الاسم");
        const rec = { name: f.name, kind: f.kind, active: fd.get("active") === "on" };
        if (isNew) await q(sb.from("expense_categories").insert(rec)); else await q(sb.from("expense_categories").update(rec).eq("id", c.id));
        closeModal(); toast("تم الحفظ"); await loadExpCats(); catsTab();
      },
    });
  };
  S.acts.addCat = () => cm(null);
  S.acts.editCat = (el) => canEd && cm(S.expCats.find((x) => x.id === el.dataset.id));
}


// =====================================================================
// Platform & growth: reminders, backups, notifications, owner dashboard,
// targets, ratings, suppliers, trips, multi-center admin
// =====================================================================
const appBase = () => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}`;
const rateLink = (token) => `${appBase()}rate.html?t=${token}`;
async function loadScript(src, globalName) {
  if (globalName && window[globalName]) return;
  await new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("تعذر تحميل الملف")); document.head.appendChild(s); });
}
const pct = (a, b) => (b ? Math.round(((a - b) / Math.abs(b)) * 100) : null);
const delta = (a, b, goodUp = true) => {
  const p = pct(a, b);
  if (p === null) return '<span class="small muted">—</span>';
  const good = goodUp ? p >= 0 : p <= 0;
  return `<span class="small" style="color:${good ? "var(--ok)" : "var(--bad)"};font-weight:700">${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}%</span>`;
};
const bar = (v, max, color = "var(--brand)") => `<div style="height:8px;background:var(--line);border-radius:6px;overflow:hidden"><div style="height:100%;width:${Math.min(100, Math.round((v / Math.max(1, max)) * 100))}%;background:${color}"></div></div>`;

// ---------------------------------------------------------------- notifications (bell + push)
const lastSeenKey = () => `sc_notif_seen_${S.me?.id}`;
async function refreshBell() {
  try {
    const seen = localStorage.getItem(lastSeenKey()) || "1970-01-01";
    const { count } = await sb.from("notifications").select("id", { count: "exact", head: true }).gt("created_at", seen);
    const b = $("#bellDot");
    if (b) { b.textContent = count; b.classList.toggle("hidden", !count); }
  } catch { /* ignore */ }
}
async function viewNotifs() {
  const m = page("الإشعارات", { back: true });
  const rows = await q(sb.from("notifications").select("*").order("created_at", { ascending: false }).limit(100));
  const seen = localStorage.getItem(lastSeenKey()) || "1970-01-01";
  localStorage.setItem(lastSeenKey(), new Date().toISOString());
  refreshBell();
  const pushOn = await pushState();
  m.innerHTML = `
    <div class="card"><div class="card-title"><h3>إشعارات هذا الجهاز</h3><span class="badge ${pushOn === "on" ? "st-approved" : "st-cancelled"}">${pushOn === "on" ? "مفعلة" : pushOn === "unsupported" ? "غير مدعومة" : "غير مفعلة"}</span></div>
      ${pushOn === "unsupported" ? `<p class="small muted" style="margin:0">على الآيفون: ثبّت التطبيق أولاً من زر المشاركة ← «إضافة إلى الشاشة الرئيسية»، ثم افتحه من الأيقونة وفعّل الإشعارات.</p>`
        : pushOn === "on" ? `<button class="btn sm" data-act="pushOff">إيقاف الإشعارات على هذا الجهاز</button> <button class="btn sm" data-act="pushTest">إشعار تجريبي</button>`
        : `<p class="small muted" style="margin:0 0 8px">يصلك إشعار فوري بالحجوزات الجديدة، والأوامر التي تنتظر اعتمادك، والمخزن القليل، والاشتراكات التي تنتهي، وفروق الورديات، والتقييمات المنخفضة.</p><button class="btn primary" data-act="pushOn">تفعيل الإشعارات</button>`}</div>
    <div class="list">${rows.map((n) => `<a class="row" href="${esc(n.url || "#/home")}" style="${n.created_at > seen ? "border-color:var(--brand)" : ""}"><div class="main"><div class="t">${esc(n.title)}</div>
      <div class="s">${n.body ? esc(n.body) + " · " : ""}${fmtDate(n.created_at)}</div></div>${n.created_at > seen ? '<span class="badge st-new">جديد</span>' : ""}</a>`).join("") || '<div class="empty">لا توجد إشعارات</div>'}</div>`;
  S.acts.pushOn = async () => { await enablePush(); viewNotifs(); };
  S.acts.pushOff = async () => { await disablePush(); viewNotifs(); };
  S.acts.pushTest = async () => {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification(S.settings.appName, { body: "الإشعارات تعمل على هذا الجهاز ✓", icon: "icon-192.png", dir: "rtl", lang: "ar" });
  };
}
async function pushState() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window) || !CFG.VAPID_PUBLIC) return "unsupported";
  try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); return sub && Notification.permission === "granted" ? "on" : "off"; } catch { return "off"; }
}
function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return toast("لم يتم السماح بالإشعارات من المتصفح", true);
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(CFG.VAPID_PUBLIC) }));
  const j = sub.toJSON();
  await q(sb.from("push_subs").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent.slice(0, 200), user_id: S.me.id }, { onConflict: "endpoint" }));
  toast("تم تفعيل الإشعارات على هذا الجهاز");
}
async function disablePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await sb.from("push_subs").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
  toast("تم إيقاف الإشعارات");
}

// ---------------------------------------------------------------- maintenance reminders
async function viewReminders(_, params) {
  const m = page("تذكير الصيانة الدورية", { back: true });
  const F = params.f || "due";
  const today = ymd(new Date());
  let qy = sb.from("cars_due_v").select("*").order("next_service_date");
  if (F === "due") qy = qy.lte("next_service_date", ymd(Date.now() + 7 * 864e5)).gte("next_service_date", ymd(Date.now() - 90 * 864e5));
  if (F === "month") qy = qy.lte("next_service_date", ymd(Date.now() + 31 * 864e5)).gte("next_service_date", today);
  const rows = await q(qy.limit(500));
  const list = F === "done" ? rows.filter((r) => r.last_reminded_at) : F === "due" ? rows : rows;
  const chips = [["due", "مستحقة (خلال أسبوع)"], ["month", "خلال شهر"], ["all", "كل المواعيد"]];
  m.innerHTML = `<div class="chips">${chips.map(([v, l]) => `<button class="chip ${F === v ? "on" : ""}" data-act="f" data-v="${v}">${l}</button>`).join("")}</div>
    <p class="small muted">الموعد القادم يُحسب تلقائياً عند تسليم أمر صيانة (العداد + ${num(S.settings.maint?.intervalKm || 5000)} كم، أو بعد ${S.settings.maint?.intervalMonths || 6} شهور). تقدر تغيّر المدة من الإعدادات، ومن «الخدمات» تحدد الخدمات التي تُحسب منها (مثل تغيير الزيت).</p>
    <div class="list">${list.map((r) => `<div class="row" style="${r.last_reminded_at ? "opacity:.6" : ""}"><div class="main" data-act="cust" data-id="${r.customer_id}">
      <div class="t">${esc(r.plate || [r.make, r.model].filter(Boolean).join(" ") || "سيارة")} · ${esc(r.customer_name)}</div>
      <div class="s">${fmtDate(r.next_service_date, false)} ${r.days_left < 0 ? `<b style="color:var(--bad)">(متأخرة ${-r.days_left} يوم)</b>` : r.days_left === 0 ? "<b>(اليوم)</b>" : `(بعد ${r.days_left} يوم)`}${r.next_service_km ? ` · عند ${num(r.next_service_km)} كم` : ""}</div>
      ${r.last_reminded_at ? `<div class="s">تم التذكير ${fmtDate(r.last_reminded_at, false)}</div>` : ""}</div>
      ${r.customer_phone ? `<button class="btn sm ok" data-act="wa" data-id="${r.id}">واتساب</button>` : ""}</div>`).join("") || '<div class="empty">لا توجد سيارات مستحقة</div>'}</div>`;
  S.acts.f = (el) => (location.hash = `#/reminders?f=${el.dataset.v}`);
  S.acts.cust = (el) => (location.hash = `#/customer/${el.dataset.id}`);
  S.acts.wa = async (el) => {
    const r = rows.find((x) => x.id === el.dataset.id);
    openWa(r.customer_phone, tpl("service", { name: r.customer_name, plate: r.plate || "", center: S.settings.appName, date: fmtDate(r.next_service_date, false), km: r.next_service_km ? ` — عند ${num(r.next_service_km)} كم` : "", booking: S.settings.booking?.enabled ? bookingLink() : "" }));
    await sb.from("cars").update({ last_reminded_at: new Date().toISOString() }).eq("id", r.id);
    el.closest(".row").style.opacity = ".6";
  };
}

// ---------------------------------------------------------------- backups
async function viewBackups() {
  if (!can("settings")) throw new Error("ليس لديك صلاحية");
  const m = page("النسخ الاحتياطية", { back: true });
  const rows = await q(sb.from("backups").select("id,kind,size_bytes,created_at").order("created_at", { ascending: false }));
  m.innerHTML = `<div class="card"><p style="margin-top:0">كل يوم جمعة تُعمل نسخة تلقائية من كل بيانات المركز، ويوصلك إشعار. حمّل الملف واحفظه على الموبايل أو جوجل درايف، حتى يكون معك نسخة خارج النظام.</p>
      <div class="btns"><button class="btn primary" data-act="now">عمل نسخة الآن وتحميلها</button></div></div>
    <div class="list">${rows.map((b) => `<div class="row" data-act="dl" data-id="${b.id}"><div class="main"><div class="t">${fmtDate(b.created_at)}</div>
      <div class="s">${b.kind === "auto" ? "تلقائية" : "يدوية"} · ${num(Math.round((b.size_bytes || 0) / 1024))} KB</div></div><button class="btn sm">تحميل Excel</button></div>`).join("") || '<div class="empty">لا توجد نسخ بعد</div>'}</div>
    <p class="small muted">يُحتفظ بآخر 8 نسخ.</p>`;
  const download = async (id) => {
    toast("جاري تجهيز الملف...");
    const [b] = await Promise.all([q(sb.from("backups").select("data,created_at").eq("id", id).single()), loadScript("xlsx.full.min.js", "XLSX")]);
    const wb = XLSX.utils.book_new();
    Object.entries(b.data).forEach(([t, rowsT]) => {
      const flat = (rowsT || []).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v !== null && typeof v === "object" ? JSON.stringify(v) : v])));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(flat.length ? flat : [{}]), t.slice(0, 31));
    });
    XLSX.writeFile(wb, `backup_${ymd(b.created_at)}.xlsx`);
  };
  S.acts.dl = (el) => download(el.dataset.id).catch(fail);
  S.acts.now = async () => { const { data, error } = await sb.rpc("backup_now"); if (error) throw error; await download(data); viewBackups(); };
}

// ---------------------------------------------------------------- owner dashboard + targets
async function monthStats(month) {
  const [from, to] = monthRange(month);
  const fromTs = new Date(from + "T00:00:00").toISOString();
  const toD = new Date(to + "T00:00:00"); toD.setDate(toD.getDate() + 1);
  const toTs = toD.toISOString();
  const [jobs, pays, exps, newCust, newSubs, items] = await Promise.all([
    fetchAll(() => sb.from("jobs_v").select("id,section,status,total,cost,balance,created_at,technician_id,tech,rating,customer_id").is("deleted_at", null).gte("created_at", fromTs).lt("created_at", toTs)),
    can("payments") ? fetchAll(() => sb.from("payments").select("amount,method,kind").is("deleted_at", null).gte("created_at", fromTs).lt("created_at", toTs)) : [],
    can("expenses") || can("reports") ? fetchAll(() => sb.from("expenses").select("amount,kind").is("deleted_at", null).gte("spent_on", from).lte("spent_on", to)).catch(() => []) : [],
    sb.from("customers").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", fromTs).lt("created_at", toTs).then((r) => r.count || 0),
    sb.from("subscriptions").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", fromTs).lt("created_at", toTs).then((r) => r.count || 0),
    fetchAll(() => sb.from("items_v").select("description,service_id,qty,unit_price,status,job_deleted").is("job_deleted", null).gte("job_date", fromTs).lt("job_date", toTs)),
  ]);
  const valid = jobs.filter((j) => !["cancelled", "rejected"].includes(j.status));
  const revenue = valid.reduce((a, j) => a + Number(j.total), 0);
  const cost = valid.reduce((a, j) => a + Number(j.cost), 0);
  const expenses = exps.reduce((a, e) => a + Number(e.amount), 0);
  const rated = valid.filter((j) => j.rating);
  return {
    jobs: valid, revenue, cost, expenses, net: revenue - cost - expenses,
    collected: pays.filter((p) => p.method !== "wallet").reduce((a, p) => a + Number(p.amount), 0),
    count: valid.length, wash: valid.filter((j) => j.section === "wash").length, avg: valid.length ? revenue / valid.length : 0,
    newCust, newSubs, rating: rated.length ? rated.reduce((a, j) => a + j.rating, 0) / rated.length : null, ratedN: rated.length,
    low: rated.filter((j) => j.rating <= 3).length,
    items: items.filter((i) => !["cancelled", "rejected"].includes(i.status)),
  };
}
async function viewOwner(_, params) {
  if (!can("reports") || !can("prices_view")) throw new Error("ليس لديك صلاحية");
  const m = page("لوحة المالك");
  const month = params.m || monthNow();
  const [y, mm] = month.split("-").map(Number);
  const prev = ymd(new Date(y, mm - 2, 1)).slice(0, 7);
  m.innerHTML = `${field("m", "الشهر", month, { type: "month", attrs: 'id="owM"' })}<div id="owB"><div class="loader"></div></div>`;
  $("#owM").addEventListener("change", (e) => (location.hash = `#/owner?m=${e.target.value}`));
  const [a, b] = await Promise.all([monthStats(month), monthStats(prev)]);
  const T = S.settings.targets || {};
  const card = (l, v, pv, cls = "", goodUp = true, fmt = num) => `<div class="stat ${cls}"><div class="l">${l}</div><div class="v num">${fmt(v)}</div><div>${delta(v, pv, goodUp)} <span class="small muted">الشهر السابق ${fmt(pv)}</span></div></div>`;
  // top services
  const svc = new Map();
  a.items.forEach((i) => { const k = i.service_id || normAr(i.description); const o = svc.get(k) || { name: i.description, n: 0, v: 0 }; o.n += Number(i.qty); o.v += i.qty * i.unit_price; svc.set(k, o); });
  const top = [...svc.values()].sort((x, z) => z.v - x.v).slice(0, 6);
  const maxTop = Math.max(1, ...top.map((t) => t.v));
  // weekday
  const wd = Array(7).fill(0);
  a.jobs.forEach((j) => (wd[new Date(j.created_at).getDay()] += Number(j.total)));
  const maxWd = Math.max(1, ...wd);
  // techs
  const tech = new Map();
  a.jobs.filter((j) => j.tech).forEach((j) => { const o = tech.get(j.tech) || { n: 0, v: 0 }; o.n++; o.v += Number(j.total); tech.set(j.tech, o); });
  const techs = [...tech].sort((x, z) => z[1].v - x[1].v).slice(0, 5);
  const secs = secList().map((s) => [s, a.jobs.filter((j) => j.section === s).reduce((x, j) => x + Number(j.total), 0)]);
  const tgt = (l, v, t) => (t ? `<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between" class="small"><b>${l}</b><span class="num">${num(Math.round(v))} / ${num(t)} (${Math.round((v / t) * 100)}%)</span></div>${bar(v, t, v >= t ? "var(--ok)" : "var(--brand)")}</div>` : "");
  $("#owB").innerHTML = `
    <div class="stats">
      ${card("الإيرادات", a.revenue, b.revenue, "brand")}
      ${card("صافي الربح", a.net, b.net, a.net >= 0 ? "ok" : "bad")}
      ${card("المصروفات والمرتبات", a.expenses, b.expenses, "bad", false)}
      ${card("المحصّل", a.collected, b.collected, "ok")}
      ${card("عدد الأوامر", a.count, b.count)}
      ${card("متوسط الفاتورة", Math.round(a.avg), Math.round(b.avg))}
      ${card("عملاء جدد", a.newCust, b.newCust)}
      ${card("اشتراكات جديدة", a.newSubs, b.newSubs)}
      <div class="stat ${a.rating && a.rating < 4 ? "warn" : "ok"}"><div class="l">متوسط التقييم</div><div class="v num">${a.rating ? a.rating.toFixed(1) + " ★" : "—"}</div><div class="small muted">${a.ratedN} تقييم${a.low ? ` · <b style="color:var(--bad)">${a.low} منخفض</b>` : ""}</div></div>
    </div>
    ${T.revenue || T.jobs || T.washes || T.subscriptions ? `<div class="card"><h3>الأهداف</h3>${tgt("الإيرادات", a.revenue, T.revenue)}${tgt("عدد الأوامر", a.count, T.jobs)}${tgt("غسلات", a.wash, T.washes)}${tgt("اشتراكات جديدة", a.newSubs, T.subscriptions)}</div>` : `<div class="card small muted">حدد أهدافك الشهرية من الإعدادات العامة ← الأهداف الشهرية.</div>`}
    <div class="card"><h3>الإيراد حسب القسم</h3>${secs.map(([s, v]) => `<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between" class="small"><span>${sec(s)}</span><b class="num">${num(v)}</b></div>${bar(v, Math.max(1, ...secs.map((x) => x[1])))}</div>`).join("")}</div>
    <div class="card"><h3>أكثر الخدمات دخلاً</h3>${top.map((t) => `<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between" class="small"><span>${esc(t.name)} <span class="muted">(${num(t.n)})</span></span><b class="num">${num(t.v)}</b></div>${bar(t.v, maxTop, "var(--ok)")}</div>`).join("") || '<div class="muted small">لا يوجد</div>'}</div>
    <div class="card"><h3>أيام الأسبوع</h3>${wd.map((v, i) => `<div style="display:grid;grid-template-columns:70px 1fr 70px;gap:8px;align-items:center;margin-bottom:6px" class="small"><span>${WEEKDAYS[i]}</span>${bar(v, maxWd, "var(--info)")}<b class="num" style="text-align:end">${num(v)}</b></div>`).join("")}</div>
    ${peakHours(a.jobs)}
    ${techs.length ? `<div class="card"><h3>أفضل الفنيين / العمال</h3><table class="tbl"><tbody>${techs.map(([n, o]) => `<tr><td>${esc(n)}</td><td class="n">${o.n} أمر</td><td class="n"><b>${num(o.v)}</b></td></tr>`).join("")}</tbody></table></div>` : ""}`;
}
async function targetsCard() {
  const T = S.settings.targets || {};
  if (!(T.revenue || T.jobs || T.washes || T.subscriptions) || !can("reports") || !can("prices_view")) return "";
  const a = await monthStats(monthNow()).catch(() => null);
  if (!a) return "";
  const day = new Date().getDate(), days = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const row = (l, v, t) => (t ? `<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between" class="small"><b>${l}</b><span class="num">${num(Math.round(v))} / ${num(t)}</span></div>${bar(v, t, v / t >= day / days ? "var(--ok)" : "var(--warn)")}</div>` : "");
  return `<a class="card" href="#/owner" style="display:block;color:var(--text)"><div class="card-title"><h3>أهداف الشهر</h3><span class="small muted">مر ${day} من ${days} يوم</span></div>
    ${row("الإيرادات", a.revenue, T.revenue)}${row("عدد الأوامر", a.count, T.jobs)}${row("غسلات", a.wash, T.washes)}${row("اشتراكات جديدة", a.newSubs, T.subscriptions)}</a>`;
}

// ---------------------------------------------------------------- suppliers
async function viewSuppliers() {
  if (!can("suppliers")) throw new Error("ليس لديك صلاحية");
  const m = page("الموردين", { back: true, action: `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} مورد</button>` });
  const rows = await q(sb.from("suppliers_v").select("*").is("deleted_at", null).order("name"));
  const total = rows.reduce((a, r) => a + Math.max(0, Number(r.balance)), 0);
  m.innerHTML = `<div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat bad"><div class="l">إجمالي المستحق للموردين</div><div class="v num">${num(total)}</div></div><div class="stat"><div class="l">عدد الموردين</div><div class="v">${rows.length}</div></div></div>
    <div class="list">${rows.map((r) => `<div class="row" data-act="open" data-id="${r.id}"><div class="main"><div class="t">${esc(r.name)}</div>
      <div class="s">${r.phone ? `<span dir="ltr">${esc(r.phone)}</span> · ` : ""}${r.next_due ? `أقرب استحقاق ${fmtDate(r.next_due, false)}` : r.last_tx ? `آخر حركة ${fmtDate(r.last_tx, false)}` : "لا توجد حركات"}</div></div>
      <div class="end"><div class="num" style="font-weight:800;color:${Number(r.balance) > 0.009 ? "var(--bad)" : "var(--ok)"}">${num(r.balance)}</div><div class="small muted">مستحق</div></div></div>`).join("") || '<div class="empty">أضف الموردين (مستلزمات الغسيل، قطع الغيار، الكيماويات...)</div>'}</div>`;
  S.acts.add = () => supplierModal(null, viewSuppliers);
  S.acts.open = (el) => supplierSheet(rows.find((r) => r.id === el.dataset.id), viewSuppliers);
}
function supplierModal(s, onDone) {
  const isNew = !s; s = s || { active: true };
  modal({
    title: isNew ? "مورد جديد" : "تعديل مورد",
    body: `${field("name", "اسم المورد", s.name, { req: true })}${field("phone", "التليفون", s.phone, { type: "tel", attrs: 'dir="ltr"' })}${field("notes", "ملاحظات", s.notes, { type: "textarea" })}
      ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin-bottom:10px" data-act="del">حذف المورد</button>` : ""}`,
    acts: { del: async () => { await q(sb.from("suppliers").update({ deleted_at: new Date().toISOString() }).eq("id", s.id)); closeModal(); onDone?.(); } },
    onSubmit: async (fd) => {
      const f = fdObj(fd); if (!f.name) throw new Error("اكتب الاسم");
      const rec = { name: f.name, phone: nul(f.phone), notes: nul(f.notes) };
      if (isNew) await q(sb.from("suppliers").insert(rec)); else await q(sb.from("suppliers").update(rec).eq("id", s.id));
      closeModal(); toast("تم الحفظ"); onDone?.();
    },
  });
}
async function supplierSheet(s, onDone) {
  const tx = await q(sb.from("supplier_tx").select("*").eq("supplier_id", s.id).is("deleted_at", null).order("tx_date", { ascending: false }).order("created_at", { ascending: false }));
  const K = { bill: "فاتورة", payment: "سداد", return: "مرتجع" };
  modal({
    title: esc(s.name), noForm: true, wide: true,
    body: `<div class="stats" style="grid-template-columns:repeat(3,1fr)"><div class="stat"><div class="l">الفواتير</div><div class="v num" style="font-size:18px">${num(s.bills)}</div></div>
        <div class="stat ok"><div class="l">المسدد</div><div class="v num" style="font-size:18px">${num(s.paid)}</div></div><div class="stat bad"><div class="l">المستحق</div><div class="v num" style="font-size:18px">${num(s.balance)}</div></div></div>
      <div class="btns" style="margin-bottom:12px"><button class="btn" data-act="bill">+ فاتورة شراء</button><button class="btn ok" data-act="pay">سداد</button><button class="btn" data-act="ret">مرتجع</button><button class="btn" data-act="edit">تعديل</button>
        ${s.phone ? `<a class="btn" href="tel:${esc(s.phone)}">اتصال</a>` : ""}</div>
      <div class="tbl-wrap"><table class="tbl"><tbody>${tx.map((t) => `<tr><td>${K[t.kind]}${t.ref ? ` <span class="small muted">${esc(t.ref)}</span>` : ""}</td><td class="n" style="color:${t.kind === "bill" ? "var(--bad)" : "var(--ok)"}">${num(t.amount)}</td>
        <td class="small muted">${fmtDate(t.tx_date, false)}${t.due_date ? ` · يستحق ${fmtDate(t.due_date, false)}` : ""}</td><td class="small muted">${esc(t.notes || "")}</td>
        ${can("delete") ? `<td><button class="icon-btn" data-act="delTx" data-id="${t.id}">${icon("trash")}</button></td>` : ""}</tr>`).join("") || '<tr><td class="muted">لا توجد حركات</td></tr>'}</tbody></table></div>`,
    acts: {
      edit: () => supplierModal(s, onDone),
      bill: () => supplierTxModal(s, "bill", onDone),
      pay: () => supplierTxModal(s, "payment", onDone, Math.max(0, Number(s.balance))),
      ret: () => supplierTxModal(s, "return", onDone),
      delTx: async (el) => { if (await confirmBox("حذف هذه الحركة؟", { ok: "حذف" })) { await q(sb.from("supplier_tx").update({ deleted_at: new Date().toISOString() }).eq("id", el.dataset.id)); closeModal(); onDone?.(); } },
    },
  });
}
function supplierTxModal(s, kind, onDone, amount = "") {
  modal({
    title: { bill: "فاتورة شراء", payment: "سداد للمورد", return: "مرتجع للمورد" }[kind] + " — " + esc(s.name),
    body: `<div class="grid2">${field("amount", "المبلغ", amount ? (+amount).toFixed(2).replace(/\.00$/, "") : "", { type: "number", req: true })}${field("tx_date", "التاريخ", ymd(new Date()), { type: "date" })}
      ${kind === "bill" ? field("due_date", "تاريخ الاستحقاق (لو آجل)", "", { type: "date" }) : selectField("method", "طريقة الدفع", S.settings.payMethods.map((x) => [x.id, x.label]), "cash")}
      ${field("ref", kind === "bill" ? "رقم الفاتورة" : "مرجع", "")}</div>
      ${kind === "bill" ? `<label class="check"><input type="checkbox" name="paidNow"> تم الدفع كاش الآن (ليست آجل)</label>` : ""}
      ${field("notes", "ملاحظات", "", { type: "textarea" })}
      ${kind === "bill" ? `<div class="field"><label>صورة الفاتورة (اختياري)</label><input class="input" type="file" accept="image/*" id="stImg"></div>` : ""}`,
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const amt = Number(f.amount); if (!(amt > 0)) throw new Error("اكتب المبلغ");
      const rec = { supplier_id: s.id, kind, amount: amt, tx_date: f.tx_date, due_date: nul(f.due_date), method: kind === "bill" ? null : f.method, ref: nul(f.ref), notes: nul(f.notes) };
      const img = $("#stImg")?.files?.[0];
      if (img) {
        rec.photo_path = `${S.center.id}/suppliers/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("photos").upload(rec.photo_path, await compressImage(img, 1600, 0.75), { contentType: "image/jpeg" });
        if (error) throw error;
      }
      await q(sb.from("supplier_tx").insert(rec));
      if (kind === "bill" && fd.get("paidNow") === "on") await q(sb.from("supplier_tx").insert({ supplier_id: s.id, kind: "payment", amount: amt, tx_date: f.tx_date, method: "cash", ref: nul(f.ref), notes: "دفع مع الفاتورة" }));
      closeModal(); toast("تم الحفظ"); onDone?.();
    },
  });
}

// ---------------------------------------------------------------- pickup & delivery trips
const TRIP_KIND = { pickup: "استلام", delivery: "توصيل" };
const mapsUrl = (t) => t.location_url || (t.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.address)}` : "");
function tripModal(t, onDone) {
  const isNew = !t?.id; t = t || {};
  const drivers = S.techs.filter((x) => x.active);
  const slots = S.settings.booking?.slots || [];
  modal({
    title: isNew ? "مشوار جديد" : "تعديل مشوار",
    body: `<div class="seg" style="margin-bottom:12px">${Object.entries(TRIP_KIND).map(([k, l]) => `<button type="button" data-act="k" data-v="${k}" class="${(t.kind || "pickup") === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <input type="hidden" name="kind" value="${t.kind || "pickup"}">
      <div class="grid2">${field("name", "اسم العميل", t.name, { req: true })}${field("phone", "التليفون", t.phone, { type: "tel", attrs: 'dir="ltr"' })}</div>
      ${field("address", "العنوان", t.address, { type: "textarea", req: true })}
      ${field("location_url", "لينك اللوكيشن (جوجل ماب — اختياري)", t.location_url, { attrs: 'dir="ltr"' })}
      <div class="grid2">${field("trip_date", "اليوم", t.trip_date || ymd(new Date()), { type: "date" })}${slots.length ? selectField("slot", "الموعد", [["", "—"], ...slots.map((s) => [s, s])], t.slot || "") : field("slot", "الموعد", t.slot)}</div>
      ${selectField("driver_id", "السائق / المندوب", [["", "—"], ...drivers.map((d) => [d.id, d.name])], t.driver_id || "")}
      ${field("notes", "ملاحظات", t.notes, { type: "textarea" })}
      ${!isNew && can("delete") ? `<button type="button" class="btn danger block" style="margin-bottom:10px" data-act="del">حذف المشوار</button>` : ""}`,
    acts: {
      k: (el) => { $$("#modal [data-act=k]").forEach((b) => b.classList.toggle("on", b === el)); $("#modal [name=kind]").value = el.dataset.v; },
      del: async () => { await q(sb.from("trips").update({ deleted_at: new Date().toISOString() }).eq("id", t.id)); closeModal(); onDone?.(); },
    },
    onSubmit: async (fd) => {
      const f = fdObj(fd);
      const rec = { kind: f.kind, name: f.name, phone: nul(f.phone), address: f.address, location_url: nul(f.location_url), trip_date: f.trip_date, slot: nul(f.slot), driver_id: nul(f.driver_id), notes: nul(f.notes),
        job_id: t.job_id || null, booking_id: t.booking_id || null, customer_id: t.customer_id || null };
      if (!rec.address) throw new Error("اكتب العنوان");
      if (isNew) await q(sb.from("trips").insert(rec)); else await q(sb.from("trips").update(rec).eq("id", t.id));
      closeModal(); toast("تم الحفظ"); onDone?.();
    },
  });
}
async function viewTrips(_, params) {
  const m = page("الاستلام والتوصيل", { action: can("jobs_create") || can("bookings") ? `<button class="btn primary sm" data-act="add">${icon("plus", 'width="16" height="16"')} مشوار</button>` : "" });
  const date = params.d || ymd(new Date());
  const drv = S.tripDrv || "";
  let qy = sb.from("trips").select("*, job_orders(number)").is("deleted_at", null).eq("trip_date", date).order("slot").order("created_at");
  if (drv) qy = qy.eq("driver_id", drv);
  const rows = await q(qy);
  const late = await q(sb.from("trips").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("status", "pending").lt("trip_date", ymd(new Date()))).catch(() => null);
  const pending = rows.filter((r) => r.status === "pending").length;
  m.innerHTML = `<div class="grid2">${field("d", "اليوم", date, { type: "date", attrs: 'id="trD"' })}${selectField("drv", "السائق", [["", "الكل"], ...S.techs.filter((t) => t.active).map((t) => [t.id, t.name])], drv, 'id="trDrv"')}</div>
    <div class="card" style="display:flex;justify-content:space-between"><b>${rows.length} مشوار</b><span>${pending ? `<b style="color:var(--warn)">${pending} لم يتم</b>` : '<b style="color:var(--ok)">كله تم ✓</b>'}</span></div>
    <div class="list">${rows.map((t) => `<div class="card" style="margin:0;${t.status !== "pending" ? "opacity:.65" : ""}">
      <div class="card-title"><div><span class="badge ${t.kind === "pickup" ? "st-new" : "st-in_progress"}">${TRIP_KIND[t.kind]}</span> <b>${esc(t.name || "")}</b>${t.job_orders ? ` <a class="small" href="#/job/${t.job_id}">#${t.job_orders.number}</a>` : ""}</div>
        <span class="badge ${{ pending: "st-pending_approval", done: "st-approved", failed: "st-rejected" }[t.status]}">${{ pending: "لم يتم", done: "تم ✓", failed: "لم ينجح" }[t.status]}</span></div>
      <div class="small">${esc(t.address || "")}</div>
      <div class="small muted">${t.slot ? esc(t.slot) + " · " : ""}${t.driver_id ? esc(S.techs.find((x) => x.id === t.driver_id)?.name || "") : "بدون سائق"}${t.notes ? " · " + esc(t.notes) : ""}</div>
      <div class="btns" style="margin-top:10px">${mapsUrl(t) ? `<a class="btn sm" target="_blank" href="${esc(mapsUrl(t))}">الخريطة</a>` : ""}
        ${t.phone ? `<a class="btn sm" href="tel:${esc(t.phone)}">اتصال</a><button class="btn sm" data-act="wa" data-id="${t.id}">واتساب</button>` : ""}
        ${t.status === "pending" && can("jobs_edit") ? `<button class="btn sm ok" data-act="done" data-id="${t.id}">تم</button><button class="btn sm danger" data-act="failed" data-id="${t.id}">لم ينجح</button>` : ""}
        ${can("jobs_create") || can("bookings") ? `<button class="btn sm" data-act="edit" data-id="${t.id}">تعديل</button>` : ""}</div></div>`).join("") || '<div class="empty">لا توجد مشاوير في هذا اليوم</div>'}</div>
    ${late?.count ? `<p class="small" style="color:var(--bad)">${late.count} مشوار من أيام سابقة لم يتم — غيّر التاريخ لمراجعتها.</p>` : ""}`;
  $("#trD").addEventListener("change", (e) => (location.hash = `#/trips?d=${e.target.value}`));
  $("#trDrv").addEventListener("change", (e) => { S.tripDrv = e.target.value; viewTrips(null, { d: date }); });
  const reload = () => viewTrips(null, { d: date });
  S.acts.add = () => tripModal({ trip_date: date }, reload);
  S.acts.edit = (el) => tripModal(rows.find((r) => r.id === el.dataset.id), reload);
  S.acts.wa = (el) => { const t = rows.find((r) => r.id === el.dataset.id); openWa(t.phone, `مرحباً ${t.name || ""}، مندوب ${S.settings.appName} في الطريق إليك ${t.kind === "pickup" ? "للاستلام" : "للتوصيل"}.`); };
  S.acts.failed = (el) => modal({
    title: "لم ينجح المشوار", body: field("notes", "السبب", "", { type: "textarea", req: true }), submit: "حفظ", danger: true,
    onSubmit: async (fd) => { await q(sb.from("trips").update({ status: "failed", notes: fdObj(fd).notes, done_at: new Date().toISOString() }).eq("id", el.dataset.id)); closeModal(); reload(); },
  });
  S.acts.done = (el) => modal({
    title: "تأكيد المشوار",
    body: `<div class="field"><label>صورة (اختياري)</label><input class="input" type="file" accept="image/*" id="trImg"></div>${field("notes", "ملاحظات", "")}`,
    submit: "تم",
    onSubmit: async (fd) => {
      const t = rows.find((r) => r.id === el.dataset.id);
      const rec = { status: "done", done_at: new Date().toISOString() };
      if (fdObj(fd).notes) rec.notes = fdObj(fd).notes;
      const img = $("#trImg")?.files?.[0];
      if (img) {
        rec.photo_path = `${S.center.id}/trips/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("photos").upload(rec.photo_path, await compressImage(img, 1400, 0.75), { contentType: "image/jpeg" });
        if (error) throw error;
      }
      await q(sb.from("trips").update(rec).eq("id", t.id));
      closeModal(); toast("تم"); reload();
    },
  });
}

// ---------------------------------------------------------------- platform admin (centers)
async function viewPlatform() {
  const m = page("إدارة المراكز المشتركة", { back: true });
  const { data, error } = await sb.rpc("platform_centers");
  if (error) throw error;
  const rows = data || [];
  const signup = `${appBase()}signup.html`;
  const ST = { pending: ["قيد المراجعة", "st-pending_approval"], active: ["مفعل", "st-approved"], suspended: ["موقوف", "st-rejected"] };
  m.innerHTML = `<div class="card"><h3>رابط التسجيل للمراكز الجديدة</h3><div class="small muted" dir="ltr" style="word-break:break-all">${esc(signup)}</div>
      <div class="btns" style="margin-top:8px"><button class="btn sm" data-act="copy">نسخ الرابط</button></div>
      <p class="small muted" style="margin:8px 0 0">أي مركز يسجّل يظهر هنا «قيد المراجعة» ويصلك إشعار. لا يرى المركز أي شيء حتى تفعّله أنت.</p></div>
    <div class="stats"><div class="stat"><div class="l">المراكز</div><div class="v">${rows.length}</div></div><div class="stat ok"><div class="l">مفعلة</div><div class="v">${rows.filter((r) => r.status === "active").length}</div></div>
      <div class="stat warn"><div class="l">قيد المراجعة</div><div class="v">${rows.filter((r) => r.status === "pending").length}</div></div></div>
    <div class="list">${rows.map((c) => `<div class="row" data-act="edit" data-id="${c.id}"><div class="main"><div class="t">${esc(c.name)}</div>
      <div class="s">${esc(c.owner_name || "")} ${c.owner_phone ? `· <span dir="ltr">${esc(c.owner_phone)}</span>` : ""} · مستخدم: <span dir="ltr">${esc(c.manager || "")}</span></div>
      <div class="s">${c.users} مستخدم · ${c.customers} عميل · ${c.jobs} أمر${c.last_job ? ` · آخر نشاط ${fmtDate(c.last_job, false)}` : ""}${c.paid_until ? ` · مدفوع حتى ${fmtDate(c.paid_until, false)}` : ""}</div></div>
      <div class="end"><span class="badge ${ST[c.status][1]}">${ST[c.status][0]}</span>${c.paid_until && c.paid_until < ymd(new Date()) ? '<div class="small" style="color:var(--bad)">انتهى الاشتراك</div>' : ""}</div></div>`).join("")}</div>`;
  S.acts.copy = async () => { try { await navigator.clipboard.writeText(signup); toast("تم النسخ"); } catch { prompt("انسخ الرابط", signup); } };
  S.acts.edit = (el) => {
    const c = rows.find((r) => r.id === el.dataset.id);
    modal({
      title: esc(c.name),
      body: `${selectField("status", "الحالة", [["active", "مفعل"], ["pending", "قيد المراجعة"], ["suspended", "موقوف"]], c.status)}
        <div class="grid2">${field("paid_until", "مدفوع حتى", c.paid_until || "", { type: "date" })}${field("plan", "الباقة", c.plan || "basic")}</div>
        ${field("notes", "ملاحظات", c.admin_notes, { type: "textarea" })}
        ${c.owner_phone ? `<div class="btns" style="margin-bottom:12px"><a class="btn sm" href="tel:${esc(c.owner_phone)}">اتصال</a><a class="btn sm" target="_blank" href="https://wa.me/${waPhone(c.owner_phone)}">واتساب</a></div>` : ""}`,
      onSubmit: async (fd) => {
        const f = fdObj(fd);
        const { error: e2 } = await sb.rpc("platform_set_center", { p_id: c.id, p_status: f.status, p_paid_until: nul(f.paid_until), p_plan: f.plan, p_notes: nul(f.notes) });
        if (e2) throw e2;
        closeModal(); toast("تم الحفظ"); viewPlatform();
      },
    });
  };
}


// =====================================================================
// Extras: car-size pricing, before/after design, belongings & signatures,
// voice notes, peak hours, AI questions
// =====================================================================
const SIZES = { sedan: "ملاكي", suv: "SUV / جيب", van: "فان / ميكروباص" };
function svcPrice(svc, size) {
  if (!svc) return 0;
  if (size === "suv" && svc.price_suv != null) return Number(svc.price_suv);
  if (size === "van" && svc.price_van != null) return Number(svc.price_van);
  return svc.price != null ? Number(svc.price) : 0;
}
const BELONGINGS = ["نظارة", "فلوس", "أوراق العربية / الرخصة", "موبايل / شاحن", "مفاتيح أخرى", "أغراض شخصية", "مقعد أطفال"];

// ---------------------------------------------------------------- signature pad (stacked above any open sheet)
function signaturePad(title = "توقيع العميل") {
  return new Promise((res) => {
    const ov = document.createElement("div");
    ov.className = "overlay";
    ov.style.zIndex = 75;
    ov.innerHTML = `<div class="sheet" style="max-width:560px"><div class="sheet-h"><h2>${title}</h2></div>
      <p class="small muted" style="margin-top:0">خلّي العميل يوقّع بصباعه داخل المربع.</p>
      <canvas id="sigC" style="width:100%;height:220px;background:#fff;border:2px dashed var(--line);border-radius:12px;touch-action:none"></canvas>
      <div class="btns" style="margin-top:12px"><button class="btn primary" style="flex:1" data-s="ok">حفظ التوقيع</button><button class="btn" data-s="clear">مسح</button><button class="btn" data-s="skip">تخطي</button></div></div>`;
    document.body.appendChild(ov);
    const c = $("#sigC", ov);
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    c.width = r.width * dpr; c.height = r.height * dpr;
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr); ctx.lineWidth = 2.6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111";
    let drawing = false, drawn = false, last = null;
    const pos = (e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    c.addEventListener("pointerdown", (e) => { drawing = true; last = pos(e); c.setPointerCapture(e.pointerId); });
    c.addEventListener("pointermove", (e) => { if (!drawing) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke(); last = p; drawn = true; });
    const end = () => (drawing = false);
    c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
    ov.addEventListener("click", (e) => {
      const a = e.target.closest("[data-s]")?.dataset.s;
      if (a === "clear") { ctx.clearRect(0, 0, c.width, c.height); drawn = false; }
      if (a === "skip") { ov.remove(); res(null); }
      if (a === "ok") { if (!drawn) return toast("لم يتم التوقيع", true); c.toBlob((b) => { ov.remove(); res(b); }, "image/png"); }
    });
  });
}
async function uploadSignature(job, blob, kind) {
  const path = `${job.center_id}/${job.id}/sign_${kind}_${Date.now()}.png`;
  const { error } = await sb.storage.from("photos").upload(path, blob, { contentType: "image/png" });
  if (error) throw error;
  await q(sb.from("job_orders").update({ [kind === "in" ? "sign_in_path" : "sign_out_path"]: path }).eq("id", job.id));
  return path;
}

// ---------------------------------------------------------------- before / after design for social media
async function storageBitmap(path) {
  const { data, error } = await sb.storage.from("photos").download(path);
  if (error) throw error;
  return createImageBitmap(data);
}
function drawCover(ctx, img, x, y, w, h) {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s, sh = h / s;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}
async function beforeAfterModal(j, photos) {
  const befores = photos.filter((p) => p.stage === "before"), afters = photos.filter((p) => p.stage === "after");
  if (!befores.length || !afters.length) return toast("محتاج صورة «قبل» وصورة «بعد» على الأقل", true);
  let bi = 0, ai = 0, layout = "v", blob = null;
  const W = 1080, H = 1350;
  const render = async () => {
    $("#baPrev").innerHTML = '<div class="loader"></div>';
    const [b, a] = await Promise.all([storageBitmap(befores[bi].path), storageBitmap(afters[ai].path)]);
    let logo = null;
    if (S.settings.logoPath) logo = await storageBitmap(S.settings.logoPath).catch(() => null);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#0e1218"; ctx.fillRect(0, 0, W, H);
    const footer = 150, gap = 8, area = H - footer;
    if (layout === "v") { drawCover(ctx, b, 0, 0, W, area / 2 - gap / 2); drawCover(ctx, a, 0, area / 2 + gap / 2, W, area / 2 - gap / 2); }
    else { drawCover(ctx, b, W / 2 + gap / 2, 0, W / 2 - gap / 2, area); drawCover(ctx, a, 0, 0, W / 2 - gap / 2, area); }
    const pill = (txt, x, y, bg) => {
      ctx.font = 'bold 46px "IBM Plex Sans Arabic", Tahoma, sans-serif'; ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const w = ctx.measureText(txt).width + 60;
      ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 38, w, 76, 38); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.fillText(txt, x, y + 2);
    };
    if (layout === "v") { pill("قبل", W - 130, 70, "rgba(210,58,58,.92)"); pill("بعد", W - 130, area / 2 + 70, "rgba(22,163,74,.95)"); }
    else { pill("قبل", W * 0.75, 70, "rgba(210,58,58,.92)"); pill("بعد", W * 0.25, 70, "rgba(22,163,74,.95)"); }
    ctx.fillStyle = "#0f6fd6"; ctx.fillRect(0, area, W, footer);
    let tx = W - 50;
    if (logo) { const lh = 100, lw = (logo.width / logo.height) * lh; ctx.drawImage(logo, W - 40 - lw, area + (footer - lh) / 2, lw, lh); tx = W - 70 - lw; }
    ctx.direction = "rtl"; ctx.textAlign = "right"; ctx.fillStyle = "#fff"; ctx.textBaseline = "middle";
    ctx.font = 'bold 54px "IBM Plex Sans Arabic", Tahoma, sans-serif'; ctx.fillText(S.settings.appName || "", tx, area + 55);
    ctx.font = '36px "IBM Plex Sans Arabic", Tahoma, sans-serif'; ctx.fillText([S.settings.phone, S.settings.address].filter(Boolean).join(" · "), tx, area + 110);
    blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", 0.9));
    $("#baPrev").innerHTML = `<img src="${URL.createObjectURL(blob)}" style="width:100%;border-radius:12px">`;
  };
  modal({
    title: "تصميم قبل / بعد للسوشيال", noForm: true,
    body: `<div class="seg" style="margin-bottom:10px"><button data-act="lay" data-v="v" class="on">فوق وتحت</button><button data-act="lay" data-v="h">جنب بعض</button></div>
      <div class="btns" style="margin-bottom:10px">${befores.length > 1 ? `<button class="btn sm" data-act="nb">صورة «قبل» تانية (${befores.length})</button>` : ""}${afters.length > 1 ? `<button class="btn sm" data-act="na">صورة «بعد» تانية (${afters.length})</button>` : ""}</div>
      <div id="baPrev"></div>
      <div class="btns" style="margin-top:12px">${navigator.canShare ? `<button class="btn primary" style="flex:1" data-act="share">مشاركة</button>` : ""}<button class="btn" style="flex:1" data-act="dl">تحميل الصورة</button></div>
      ${!S.settings.logoPath && can("settings") ? '<p class="small muted">ارفع شعار المركز من الإعدادات العامة ليظهر في التصميم.</p>' : ""}`,
    acts: {
      lay: (el) => { layout = el.dataset.v; $$("#modal [data-act=lay]").forEach((x) => x.classList.toggle("on", x === el)); render().catch(fail); },
      nb: () => { bi = (bi + 1) % befores.length; render().catch(fail); },
      na: () => { ai = (ai + 1) % afters.length; render().catch(fail); },
      dl: () => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `before_after_${j.number}.jpg`; a.click(); },
      share: async () => {
        const file = new File([blob], `before_after_${j.number}.jpg`, { type: "image/jpeg" });
        if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: S.settings.appName }).catch(() => {});
        else modalActs.dl();
      },
    },
  });
  await render();
}

// ---------------------------------------------------------------- voice notes
async function recordVoice(j, onDone) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("التسجيل الصوتي غير مدعوم على هذا المتصفح", true);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast("لم يتم السماح باستخدام الميكروفون", true); }
  const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/aac"].find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = []; const t0 = Date.now();
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const ov = document.createElement("div");
  ov.className = "overlay"; ov.style.zIndex = 75;
  ov.innerHTML = `<div class="sheet" style="max-width:420px;text-align:center"><h2 style="margin:6px 0">جاري التسجيل…</h2>
    <div id="recT" class="num" style="font-size:40px;font-weight:800;color:var(--bad)">0:00</div>
    <div class="btns" style="margin-top:14px"><button class="btn ok" style="flex:1" data-r="stop">إيقاف وحفظ</button><button class="btn" data-r="cancel">إلغاء</button></div></div>`;
  document.body.appendChild(ov);
  const timer = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); $("#recT", ov).textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; if (s >= 180) ov.querySelector("[data-r=stop]").click(); }, 500);
  rec.start(1000);
  ov.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-r]")?.dataset.r; if (!a) return;
    clearInterval(timer);
    const stopped = new Promise((r) => (rec.onstop = r));
    rec.stop(); await stopped;
    stream.getTracks().forEach((t) => t.stop());
    ov.remove();
    if (a === "cancel") return;
    try {
      const type = rec.mimeType || mime || "audio/webm";
      const ext = type.includes("mp4") || type.includes("aac") ? "m4a" : "webm";
      const blob = new Blob(chunks, { type: type.split(";")[0] });
      const path = `${j.center_id}/${j.id}/voice_${Date.now()}.${ext}`;
      const { error } = await sb.storage.from("photos").upload(path, blob, { contentType: type.split(";")[0] === "audio/aac" ? "audio/aac" : ext === "m4a" ? "audio/mp4" : "audio/webm" });
      if (error) throw error;
      await q(sb.from("job_audio").insert({ job_id: j.id, path, seconds: Math.round((Date.now() - t0) / 1000) }));
      toast("تم حفظ الرسالة الصوتية"); onDone?.();
    } catch (er) { fail(er); }
  });
}

// ---------------------------------------------------------------- peak hours (owner dashboard)
function peakHours(jobs) {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  jobs.forEach((j) => { const d = new Date(j.created_at); grid[d.getDay()][d.getHours()]++; });
  let h0 = 8; for (let h = 0; h < 8; h++) if (grid.some((r) => r[h])) { h0 = h; break; }
  const hours = Array.from({ length: 24 - h0 }, (_, i) => i + h0); // من 8 ص (أو أبكر لو فيه شغل) → 11 م
  const max = Math.max(1, ...grid.flat());
  const h12 = (h) => (h === 0 ? "12ص" : h === 12 ? "12م" : h > 12 ? `${h - 12}م` : `${h}ص`);
  let best = [0, 0, 0];
  grid.forEach((r, d) => r.forEach((v, h) => { if (v > best[2]) best = [d, h, v]; }));
  return `<div class="card"><h3>أوقات الذروة</h3>
    <table style="border-collapse:separate;border-spacing:2px;font-size:9.5px;width:100%;table-layout:fixed"><tr><td style="width:44px"></td>${hours.map((h) => `<td style="text-align:center;color:var(--muted);overflow:visible;white-space:nowrap">${(h - h0) % (hours.length > 16 ? 3 : 2) === 0 ? h12(h) : ""}</td>`).join("")}</tr>
    ${grid.map((r, d) => `<tr><td style="white-space:nowrap;color:var(--muted);font-size:10.5px">${WEEKDAYS[d]}</td>${hours.map((h) => `<td title="${r[h]}" style="height:20px;border-radius:4px;background:${r[h] ? `rgba(15,111,214,${0.15 + 0.85 * (r[h] / max)})` : "var(--line)"}"></td>`).join("")}</tr>`).join("")}</table>
    ${best[2] ? `<p class="small" style="margin:8px 0 0">أزحم وقت: <b>${WEEKDAYS[best[0]]} الساعة ${h12(best[1])}</b> (${best[2]} أمر). جهّز عمالاً أكثر في هذا الوقت.</p>` : ""}</div>`;
}

// ---------------------------------------------------------------- AI questions
async function viewAsk() {
  if (!(S.me.role === "manager" || (can("reports") && can("prices_view")))) throw new Error("ليس لديك صلاحية");
  const m = page("اسأل التطبيق", { back: true });
  const has = await sb.rpc("has_ai_key").then((r) => r.data === true).catch(() => false);
  const ideas = ["كام كسبنا الشهر ده مقارنة باللي فات؟", "مين أكتر العملاء عليهم فلوس؟", "أنهي خدمة بتكسب أكتر؟", "المصروفات زادت في إيه؟", "مين أحسن فني الشهر ده؟", "إيه اللي محتاج أعمله الأسبوع ده؟"];
  S.askLog = S.askLog || [];
  const draw = () => {
    $("#askLog").innerHTML = S.askLog.map((x) => `<div class="card" style="margin-bottom:8px"><div class="small muted">${esc(x.q)}</div><div style="white-space:pre-wrap;margin-top:6px">${esc(x.a)}</div></div>`).reverse().join("");
  };
  m.innerHTML = `${!has ? `<div class="card" style="background:var(--warn-soft)"><b>محتاج مفتاح Claude API</b><p class="small" style="margin:6px 0 0">${S.me.role === "manager" ? "أضفه من الإعدادات العامة ← الذكاء الاصطناعي. التكلفة على حسابك في Anthropic حسب الاستخدام." : "اطلب من المدير إضافته من الإعدادات."}</p></div>` : ""}
    <div class="field"><textarea class="input" id="askQ" placeholder="اكتب سؤالك عن المركز… مثال: كام كسبنا من السجاد الشهر ده؟"></textarea></div>
    <button class="btn primary block" data-act="ask" ${has ? "" : "disabled"}>اسأل</button>
    <div class="chips" style="flex-wrap:wrap;margin-top:10px">${ideas.map((i) => `<button class="chip" data-act="idea">${esc(i)}</button>`).join("")}</div>
    <p class="small muted">الإجابة من ملخص بيانات مركزك (آخر 13 شهر). راجع الأرقام المهمة من التقارير قبل أي قرار.</p>
    <div id="askLog"></div>`;
  draw();
  S.acts.idea = (el) => { $("#askQ").value = el.textContent; };
  S.acts.ask = async (el) => {
    const qtext = $("#askQ").value.trim();
    if (qtext.length < 3) return toast("اكتب سؤالك", true);
    el.disabled = true; el.textContent = "جاري التفكير…";
    try {
      const { data, error } = await sb.functions.invoke("ask", { body: { question: qtext } });
      if (error) throw new Error(await fnError(error));
      if (data?.error) throw new Error(data.error);
      S.askLog.push({ q: qtext, a: data.answer }); $("#askQ").value = ""; draw();
    } catch (er) { fail(er); } finally { el.disabled = false; el.textContent = "اسأل"; }
  };
}

// ---------------------------------------------------------------- offline bar
function updateOfflineBar() {
  let bar = $("#offBar");
  const n = oqGet().length, failedN = JSON.parse(localStorage.getItem(OQ_FAILED) || "[]").length;
  const off = !navigator.onLine;
  if (!off && !n && !failedN) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement("div"); bar.id = "offBar"; bar.style.cssText = "position:fixed;inset-inline:0;bottom:calc(var(--nav-h) + env(safe-area-inset-bottom));z-index:29;text-align:center;font-size:12.5px;font-weight:700;padding:6px;color:#fff"; document.body.appendChild(bar); }
  bar.style.background = off ? "#b45309" : failedN ? "var(--bad)" : "var(--brand)";
  bar.textContent = off ? `بدون إنترنت${n ? ` · ${n} عملية محفوظة على الجهاز` : ""} — تُرفع تلقائياً عند رجوع النت`
    : n ? `جاري رفع ${n} عملية محفوظة…` : `${failedN} عملية لم تُرفع (مرفوضة من النظام) — راجع المدير`;
}

// ---------------------------------------------------------------- start
boot();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
