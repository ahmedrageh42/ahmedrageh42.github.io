/* حسابات المركبات — PWA */
const VERSION = '2.9.0';
const VAPID = 'BHoNoI_RrbslDVDfjYhWf5hN3SE3pOkYhbJlqiJeNv4Z_dE-Rk3l5E3XuoV4lGGm50bY35I2CZIjwt-a7d1kPe0';
const SB_URL = 'https://pjzlanfkbrovkknwzbdx.supabase.co';
const SB_KEY = 'sb_publishable_nfyuHEXeWlqUBVve6RGmoQ_DqV2yRYo';
const DOMAIN = 'fleet.app';

const sb = supabase.createClient(SB_URL, SB_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'fleet-auth' }
});

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  del: k => localStorage.removeItem(k)
};
// Arabic/Persian digits -> 0-9 (Android Arabic keyboards type ١٢٣ instead of 123)
const latinDigits = v => String(v || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const cleanPass = v => latinDigits(v).trim();
const CAT_ICONS = [[/ميكانيكا/, '🔧'], [/دوكو/, '🎨'], [/سمكر/, '🔨'], [/عفش/, '⚙️'], [/كاوتش|إطار/, '🛞'], [/بطاري/, '🔋'], [/زيت|زيوت/, '🛢️'], [/فلتر|فلاتر/, '🧪'], [/كهرب/, '⚡'], [/وقود|بنزين|سولار/, '⛽'], [/إنشاء|انشاء/, '🏗️'], [/معدات/, '🛠️'], [/مياه|حمام/, '🚿'], [/غسيل/, '🧽'], [/قطع/, '📦'], [/عهدة|تسوية|إيراد|وارد/, '💰']];
const TILE_COLORS = [['#EAF1FF', '#2F6BFF'], ['#FFF5DF', '#E09A00'], ['#E7F7EF', '#1FA971'], ['#F1ECFF', '#7A5AF8'], ['#FFECEC', '#E5484D'], ['#E6F6FB', '#0EA5C6']];
const catIcon = (name, k) => (CAT_ICONS.find(([re]) => re.test(name || '')) || [0, k === 'income' ? '💰' : '🧾'])[1];
const catStyle = name => { let h = 0; for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const [bg] = TILE_COLORS[h % TILE_COLORS.length]; return `background:${bg}`; };
const initials = n => String(n || '؟').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const normVeh = v => String(v || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, ' ').trim();
const vehKey = v => normVeh(v).replace(/\s/g, '').toLowerCase();
const money = n => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const pad = n => String(n).padStart(2, '0');
const toLocalInput = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toDateInput = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtDate = d => new Date(d).toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtTime = d => new Date(d).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
const fmtDT = d => new Date(d).toLocaleString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const parseAmount = s => {
  s = String(s || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,،٬]/g, '').replace(/٫/g, '.').replace(/[^\d.]/g, '');
  const n = parseFloat(s); return isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
let toastT;
function toast(msg) {
  let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', 2600);
}
function show(id) { ['lock', 'login', 'app'].forEach(x => $('#' + x).classList.toggle('hidden', x !== id)); }

/* ---------- state ---------- */
let me = ls.get('me', null);
let cats = ls.get('cats', []);
let custodies = ls.get('custodies', []);
let alertDays = ls.get('alertDays', 3), minCash = +ls.get('minCash', 0), lockedUntil = ls.get('lockedUntil', null) ? new Date(ls.get('lockedUntil', null)) : null;
let kind = 'expense', cat = null, customWhen = false;
let period = 'this';
let selMode = false, statusDefault = 'approved'; const selIds = new Set();
const P = f => !!(me && me.active !== false && (me.is_admin || (me.perms || {})[f]));
const can = {
  admin: () => !!me?.is_admin,
  viewAll: () => P('view_all'),
  approve: () => P('approve'),
  totals: () => P('view_totals'),
  treasury: () => P('view_treasury'),
  custody: () => P('manage_custody'),
  list: () => P('view_own') || P('view_own_approved') || P('view_all') || P('approve') || P('edit_all'),
  pendingOnly: () => !(P('view_own_approved') || P('view_all') || P('approve') || P('edit_all')),
  editTx: t => P('edit_all') || P('approve') || (P('edit_own') && t.created_by === me?.id)
};
const PERMS = [
  ['view_own', 'يشوف حركاته اللي لسه مستنية الموافقة'],
  ['view_own_approved', 'يشوف حركاته بعد ما تتعتمد'],
  ['view_all', 'يشوف كل الحركات (بتاعة كل الحسابات)'],
  ['view_totals', 'يشوف الإجماليات ويصدّر Excel'],
  ['add_income', 'يسجّل وارد'],
  ['pay_treasury', 'يصرف من الخزنة مباشرة (من غير عهدة)'],
  ['backdate', 'يغيّر تاريخ الحركة'],
  ['edit_own', 'يعدّل ويحذف حركاته'],
  ['edit_all', 'يعدّل ويحذف أي حركة'],
  ['approve', 'يوافق ويرفض الحركات'],
  ['auto_approve', 'حركاته تتعتمد تلقائي من غير موافقة'],
  ['view_treasury', 'يشوف صفحة الخزنة والرصيد'],
  ['manage_custody', 'يصرف ويسوّي العهد']
];
const PRESETS = {
  'إدخال فقط': ['view_own', 'pay_treasury', 'backdate'],
  'مندوب بعهدة': ['view_own'],
  'مشرف': ['view_own', 'view_all', 'view_totals', 'add_income', 'pay_treasury', 'backdate', 'edit_all', 'approve', 'auto_approve']
};

/* ---------- receipts: on-device store, compression, signed links ---------- */
const idb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('fleet', 1); r.onupgradeneeded = () => r.result.createObjectStore('blobs'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const run = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('blobs', mode); const rq = fn(t.objectStore('blobs')); t.oncomplete = () => res(rq.result); t.onerror = () => rej(t.error); }); };
  return { get: k => run('readonly', st => st.get(k)), set: (k, v) => run('readwrite', st => st.put(v, k)), del: k => run('readwrite', st => st.delete(k)) };
})();
async function compressImage(file) {
  if (file.type === 'application/pdf') { if (file.size > 5 * 1048576) throw new Error('الملف أكبر من 5 ميجا'); return file; }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('تعذّر قراءة الصورة')); i.src = url; });
    const max = 1600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.72));
  } finally { URL.revokeObjectURL(url); }
}
const rcExt = b => b.type === 'application/pdf' ? 'pdf' : 'jpg';
const signed = {};
async function receiptUrl(path) {
  const hit = signed[path]; if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await sb.storage.from('receipts').createSignedUrl(path, 3600);
  if (error) throw error;
  signed[path] = { url: data.signedUrl, exp: Date.now() + 3300000 }; return data.signedUrl;
}
async function uploadReceipt(id, blob) {
  const path = `${me.id}/${id}.${rcExt(blob)}`;
  const { error } = await sb.storage.from('receipts').upload(path, blob, { upsert: true, contentType: blob.type || 'image/jpeg' });
  if (error) throw error;
  return path;
}
async function removeReceipts(rows) {
  rows = rows.filter(r => r.receipt_path);
  let done = 0;
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    const { error: se } = await sb.storage.from('receipts').remove(part.map(r => r.receipt_path));
    if (se) throw se;
    const { error } = await sb.from('transactions').update({ receipt_path: null, receipt_removed_at: new Date().toISOString() }).in('id', part.map(r => r.id));
    if (error) throw error;
    part.forEach(r => delete signed[r.receipt_path]);
    done += part.length;
  }
  return done;
}
async function receiptSrc(t) {
  if (t.receipt_path) return receiptUrl(t.receipt_path);
  if (t.receipt_local) { const b = await idb.get('rc:' + t.id); return b ? URL.createObjectURL(b) : null; }
  return null;
}
function openViewer(t, actions) {
  const host = document.createElement('div'); host.className = 'viewer';
  host.innerHTML = `<div class="vtop"><button id="vClose">✕ إغلاق</button><span>🧾 الفاتورة</span></div>
    <div class="vimg" id="vImg"><span style="color:#fff">جارٍ التحميل…</span></div>
    <div class="vinfo">${txRow(t)}${actions ? `<div class="apv" style="margin-top:8px"><button class="ok" id="vOk">✓ موافقة</button><button class="no" id="vNo">✗ رفض</button></div>` : ''}
      ${actions ? '' : '<button class="btn sec" id="vPrint" style="margin-top:4px">🖨️ طباعة / PDF</button>'}
      ${can.admin() && t.receipt_path ? `<button class="btn ${actions ? '' : 'red'}" id="vOkDel" style="margin-top:4px">${actions ? '✓ موافقة ومسح الصورة' : '🗑️ مسح صورة الفاتورة'}</button>` : ''}</div>`;
  document.body.appendChild(host);
  const close = () => host.remove();
  $('#vClose', host).onclick = close;
  if ($('#vPrint', host)) $('#vPrint', host).onclick = () => { close(); outChooser(() => printVoucher(t)); };
  receiptSrc(t).then(u => {
    if (!u) { $('#vImg', host).innerHTML = '<span style="color:#fff">مفيش فاتورة</span>'; return; }
    const pdf = (t.receipt_path || '').endsWith('.pdf');
    $('#vImg', host).innerHTML = pdf ? `<a href="${u}" target="_blank" style="color:#fff;font-size:18px">📄 فتح ملف PDF</a>` : `<img src="${u}" alt="">`;
  }).catch(e => { $('#vImg', host).innerHTML = `<span style="color:#fff">${esc(e.message)}</span>`; });
  if ($('#vOkDel', host)) $('#vOkDel', host).onclick = async () => {
    if (!actions && !confirm('مسح صورة الفاتورة نهائيًا؟')) return;
    try {
      if (actions) await actions.ok();
      await removeReceipts([t]); toast(actions ? 'تمت الموافقة ومسح الصورة ✓' : 'تم مسح الصورة'); close(); closeSheet(); refreshCurrent(); loadApprovals();
    } catch (e) { toast('خطأ: ' + e.message); }
  };
  if (actions) {
    $('#vOk', host).onclick = () => { close(); actions.ok(); };
    $('#vNo', host).onclick = () => { close(); actions.no(); };
  }
}
async function attachThumbs(box, list) {
  for (const el of $$('[data-rc]', box)) {
    const t = list.find(x => x.id === el.dataset.rc); if (!t) continue;
    try { const u = await receiptSrc(t); if (!u) continue;
      if ((t.receipt_path || '').endsWith('.pdf')) el.outerHTML = `<button class="btn sec sm" data-rcopen="${t.id}">📄 عرض الفاتورة (PDF)</button>`;
      else { el.src = u; el.classList.remove('hidden'); }
    } catch {}
  }
}

/* ---------- offline queue + sync ---------- */
const queue = () => ls.get('queue', []);
const setQueue = q => { ls.set('queue', q); updateBadge(); };
let syncing = false;
async function flush() {
  if (syncing || !navigator.onLine) { updateBadge(); return; }
  const q = queue(); if (!q.length) { updateBadge(); return; }
  syncing = true; updateBadge();
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return;
    for (const item of q) {
      if (item.created_by !== session.user.id) continue;
      const row = { ...item }; delete row.receipt_local; delete row.receipt_ext;
      if (item.receipt_local) {
        try {
          const b = await idb.get('rc:' + item.id);
          if (b) row.receipt_path = await uploadReceipt(item.id, b);
        } catch (e) { console.warn('receipt upload', e); toast('تعذّر رفع الفاتورة — هنحاول تاني'); break; }
      }
      const { error } = await sb.from('transactions').insert(row);
      if (!error || error.code === '23505') {
        setQueue(queue().filter(x => x.id !== item.id));
        if (item.receipt_local) idb.del('rc:' + item.id).catch(() => {});
      } else { console.warn('sync error', error); toast('تعذّر رفع حركة: ' + error.message); break; }
    }
  } finally { syncing = false; updateBadge(); }
  if (!queue().length) { refreshCurrent(); }
}
function updateBadge() {
  const b = $('#syncBadge'); if (!b) return;
  const n = queue().length;
  if (!navigator.onLine) { b.textContent = n ? `غير متصل • ${n} معلّق` : 'غير متصل'; b.classList.add('off'); }
  else if (n) { b.textContent = `جارٍ الرفع • ${n}`; b.classList.add('off'); }
  else { b.textContent = 'متزامن ✓'; b.classList.remove('off'); }
}
window.addEventListener('online', flush);
window.addEventListener('offline', updateBadge);
setInterval(flush, 30000);

/* ---------- auth ---------- */
async function loadProfile(uid) {
  const { data, error } = await sb.from('profiles').select('*').eq('id', uid).single();
  if (error) throw error;
  me = data; ls.set('me', me); return me;
}
async function loadCats() {
  const { data } = await sb.from('categories').select('*').order('sort');
  if (data) { cats = data; ls.set('cats', cats); }
}
async function loadCustodies() {
  if (!navigator.onLine) return custodies;
  const [{ data }, { data: st }] = await Promise.all([sb.rpc('custody_balances'), sb.from('app_settings').select('*')]);
  if (data) { custodies = data; ls.set('custodies', custodies); }
  const d = (st || []).find(x => x.k === 'custody_alert_days');
  if (d) { alertDays = +d.v || 3; ls.set('alertDays', alertDays); }
  if (st) {
    minCash = +((st.find(x => x.k === 'min_cash') || {}).v || 0); ls.set('minCash', minCash);
    const lu = (st.find(x => x.k === 'locked_until') || {}).v; lockedUntil = lu ? new Date(lu) : null; ls.set('lockedUntil', lu || null);
  }
  return custodies;
}
const openCustodies = () => custodies.filter(c => c.status === 'open');
const myCustodies = () => openCustodies().filter(c => c.holder_user_id && c.holder_user_id === me?.id);
const payableCustodies = () => can.custody() ? openCustodies() : myCustodies();
const custodyName = id => { const c = custodies.find(x => x.id === id); return c ? c.holder : ''; };
const daysSince = d => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
function renderCustodyAlert() {
  const box = $('#custodyAlert'); if (!box) return;
  const seeAll = can.treasury() || can.custody();
  const open = seeAll ? openCustodies() : [];
  const late = open.filter(c => daysSince(c.given_at) >= alertDays);
  const nb = (seeAll ? late.length : 0) + (can.approve() ? pendingRows.length : 0);
  let html = '';
  for (const c of myCustodies()) {
    html += `<div class="card" style="border:2px solid var(--warn)"><b>💼 عهدتك — متبقي معاك ${money(c.remaining)} ج</b>
      <div class="kpis" style="margin-top:10px"><div class="kpi"><small>استلمت</small><b>${money(c.amount)}</b></div><div class="kpi"><small>صرفت (معتمد)</small><b class="amt expense">${money(c.spent)}</b></div><div class="kpi"><small>بانتظار الموافقة</small><b style="color:var(--warn)">${money(c.pending)}</b></div></div>
      <div class="muted" style="margin-top:6px">من ${fmtDT(c.given_at)}${c.note ? ' • ' + esc(c.note) : ''}</div></div>`;
  }
  if (late.length) {
    html += `<div class="alert red" id="alertBox" style="cursor:pointer"><b>⚠️ عهد متأخرة لم تُسوَّ (${late.length})</b>
      ${late.map(c => `${esc(c.holder)}: متبقي ${money(c.remaining)} ج — منذ ${daysSince(c.given_at)} يوم`).join('<br>')}</div>`;
  }
  box.innerHTML = html;
  if ($('#alertBox')) $('#alertBox').onclick = () => go(can.treasury() || can.custody() ? 'cash' : 'home');
  if ($('#pendAlert')) $('#pendAlert').onclick = () => go('list');
}
function renderPayFrom(sel, current) {
  const opts = [...payableCustodies()];
  if (current && !opts.some(c => c.id === current)) { const c = custodies.find(x => x.id === current); if (c) opts.push(c); }
  const tre = P('pay_treasury');
  sel.innerHTML = (tre ? '<option value="">الخزنة</option>' : '') + opts.map(c => `<option value="${c.id}">${c.holder_user_id === me?.id ? 'عهدتي' : 'عهدة: ' + esc(c.holder)} (متبقي ${money(c.remaining)})</option>`).join('');
  const mine = myCustodies()[0];
  sel.value = current !== undefined && current !== null && [...sel.options].some(o => o.value === current) ? current : (mine ? mine.id : (sel.options[0]?.value ?? ''));
  return sel.options.length;
}
function updatePayFrom() {
  const n = renderPayFrom($('#payFrom'), $('#payFrom').dataset.touched ? $('#payFrom').value : null);
  const exp = kind === 'expense';
  $('#payFromBox').classList.toggle('hidden', !(exp && n > 0 && (n > 1 || $('#payFrom').value)));
  const blocked = exp && n === 0;
  $('#saveBtn').disabled = blocked;
  $('#noPay').classList.toggle('hidden', !blocked);
}
async function initLoginScreen() {
  show('login'); $('#loginErr').textContent = '';
  let setup = false;
  if (navigator.onLine) {
    const { data } = await sb.rpc('has_users');
    setup = data === false;
  }
  $('#setupFields').classList.toggle('hidden', !setup);
  $('#loginSub').textContent = setup ? 'إعداد أول مرة — إنشاء حساب المدير' : 'تسجيل الدخول';
  $('#loginBtn').textContent = setup ? 'إنشاء حساب المدير' : 'دخول';
  $('#lgPass').autocomplete = setup ? 'new-password' : 'current-password';
  $('#loginForm').dataset.setup = setup ? '1' : '';
}
$('#eyeBtn').onclick = () => { const i = $('#lgPass'); i.type = i.type === 'password' ? 'text' : 'password'; };
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#loginBtn'); btn.disabled = true; $('#loginErr').textContent = '';
  const username = latinDigits($('#lgUser').value).replace(/\s+/g, '').toLowerCase();
  const password = $('#lgPass').value;
  try {
    if (!navigator.onLine) throw new Error('يلزم اتصال بالإنترنت لتسجيل الدخول أول مرة');
    if ($('#loginForm').dataset.setup) {
      const r = await callAdmin({ action: 'bootstrap', setup_code: $('#setupCode').value, username, password, full_name: $('#setupName').value.trim() });
      if (r.error) throw new Error(r.error);
    }
    // try what was typed, then common phone-keyboard slips: Arabic digits, auto-capital first letter, extra spaces
    const raw = password, c = cleanPass(raw);
    const tries = [...new Set([raw, c, c.charAt(0).toLowerCase() + c.slice(1), c.charAt(0).toUpperCase() + c.slice(1)])].filter(Boolean);
    let data, error;
    for (const pw of tries) {
      ({ data, error } = await sb.auth.signInWithPassword({ email: `${username}@${DOMAIN}`, password: pw }));
      if (!error || !/invalid/i.test(error.message)) break;
    }
    if (error) throw new Error(/invalid/i.test(error.message) ? 'اسم المستخدم أو كلمة المرور غير صحيحة' : /banned/i.test(error.message) ? 'هذا الحساب موقوف' : error.message);
    await loadProfile(data.user.id);
    if (!me.active) { await sb.auth.signOut(); throw new Error('هذا الحساب موقوف'); }
    sessionStorage.setItem('unlocked', '1'); sessionStorage.setItem('logged', '1');
    logEvent('login');
    await startApp();
    if (!ls.get('guideSeen', 0)) setTimeout(guideSheet, 800);
  } catch (err) { $('#loginErr').textContent = err.message; }
  finally { btn.disabled = false; }
});
async function logout() {
  if (queue().length && !confirm(`يوجد ${queue().length} حركة لم تُرفع بعد. لو خرجت الآن ستُحذف من هذا الجهاز. متابعة؟`)) return;
  if (me && navigator.onLine) await sb.from('login_log').insert({ user_id: me.id, event: 'logout', device: deviceName() }).then(() => {}, () => {});
  await sb.auth.signOut({ scope: 'local' }).catch(() => {});
  ['me', 'queue', 'bio', 'cats'].forEach(ls.del);
  me = null; location.reload();
}

// session expired / revoked on another device -> ask to log in again (offline queue is kept)
let relogging = false;
function sessionExpired() {
  if (relogging || !me) return; relogging = true;
  ls.del('me'); me = null; sessionStorage.removeItem('unlocked');
  initLoginScreen().then(() => { $('#loginErr').textContent = 'انتهت جلستك على الجهاز ده — سجّل الدخول تاني (الحركات اللي لسه ماترفعتش محفوظة).'; relogging = false; });
}
sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && me && !relogging) sessionExpired(); });
async function invokeFn(name, body, retry = true) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) {
    const st = error.context?.status;
    if (st === 401 && retry) {
      const { error: re } = await sb.auth.refreshSession();
      if (!re) return invokeFn(name, body, false);
      sessionExpired(); return { error: 'انتهت الجلسة — سجّل الدخول تاني' };
    }
    try { const j = await error.context.json(); return { error: j.error || error.message }; } catch { return { error: error.message }; }
  }
  return data;
}
const callAdmin = body => invokeFn('admin-users', body);

/* ---------- biometric lock (WebAuthn, on-device) ---------- */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function bioAvailable() {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}
async function bioEnable() {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    rp: { name: 'حسابات المركبات' },
    user: { id: new TextEncoder().encode(me.id), name: me.username, displayName: me.full_name || me.username },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    timeout: 60000
  } });
  ls.set('bio', { id: b64u(cred.rawId), uid: me.id });
}
async function bioVerify() {
  const bio = ls.get('bio', null); if (!bio) return true;
  await navigator.credentials.get({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    allowCredentials: [{ type: 'public-key', id: unb64u(bio.id), transports: ['internal'] }],
    userVerification: 'required', timeout: 60000
  } });
  return true;
}
async function showLock(keep) {
  closeSheet(); show('lock');
  $('#unlockBtn').onclick = async () => {
    try {
      await bioVerify(); sessionStorage.setItem('unlocked', '1'); sessionStorage.setItem('logged', '1'); lastAct = Date.now(); logEvent('unlock');
      show('app');
      if (!keep) { go('home', true); resetForm(); }
      refreshAll().then(ok => { if (ok !== false) { if (!keep || view !== 'add') refreshCurrent(); flush(); } });
    }
    catch { toast('لم يتم التحقق — حاول مرة أخرى'); }
  };
  $('#lockLogout').onclick = logout;
  setTimeout(() => $('#unlockBtn').click(), 300);
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (me && ls.get('bio', null) && hiddenAt && Date.now() - hiddenAt > lockMins() * 60000 && $('#lock').classList.contains('hidden')) { sessionStorage.removeItem('unlocked'); showLock(true); return; }
  if (me) { flush(); loadUnread(); }
});

/* ---------- app start ---------- */
async function boot() {
  $('#ver').textContent = VERSION;
  const { data: { session } } = await sb.auth.getSession();
  if (!session && !me) return initLoginScreen();
  if (!session && navigator.onLine) { me = null; ls.del('me'); return initLoginScreen(); }
  if (ls.get('bio', null) && !sessionStorage.getItem('unlocked')) { prepApp(); refreshAll(); return showLock(); }
  await startApp();
}
// draw instantly from what's saved on the device
function prepApp() {
  applyPerms(); renderCats(); renderVehicles(); updateBadge(); updatePayFrom(); renderCustodyAlert(); paintBell();
}
// then refresh everything from the server in parallel (one round trip instead of five in a row)
let refreshing = null;
function refreshAll() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    if (!navigator.onLine || !me) return true;
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return true;
      const [u] = await Promise.all([sb.auth.getUser(), loadProfile(session.user.id).catch(() => {}), loadCats(), loadPeople(), loadCustodies(), loadVehicles()]);
      const ue = u.error;
      if (ue && (ue.status === 401 || ue.status === 403 || /session/i.test(ue.message))) { sessionExpired(); return false; }
      if (me && !me.active) { alert('هذا الحساب موقوف'); logout(); return false; }
      prepApp(); loadUnread(); renderPushUI();
      return true;
    } catch (e) { console.warn(e); return true; }
  })().finally(() => { refreshing = null; });
  return refreshing;
}
async function startApp() {
  prepApp();
  if (!sessionStorage.getItem('logged')) { sessionStorage.setItem('logged', '1'); logEvent('open'); }
  show('app'); go('home', true); resetForm();
  if (await refreshAll() === false) return;
  refreshCurrent(); flush();
}
function applyPerms() {
  $('#meName').textContent = me?.full_name || '';
  $('#meAvatar').textContent = initials(me?.full_name || me?.username);
  $('#meSince').textContent = me?.created_at ? 'عضو منذ ' + new Date(me.created_at).toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' }) : '';
  $('#meUser').textContent = me?.username || '';
  $('#meRole').textContent = can.admin() ? 'مدير كامل' : can.approve() ? 'مشرف' : 'مستخدم';
  $('#adminArea').classList.toggle('hidden', !can.admin());
  $('#cashTab').classList.toggle('hidden', !(can.treasury() || can.custody()));
  $('.tabs [data-v="list"]').classList.toggle('hidden', !can.list());
  $('#kindSeg [data-k="income"]').classList.toggle('hidden', !P('add_income'));
  if (!P('add_income') && kind === 'income') { kind = 'expense'; $$('#kindSeg button').forEach(x => x.classList.toggle('on', x.dataset.k === 'expense')); }
  $('#whenToggle').classList.toggle('hidden', !P('backdate'));
  $('#kpiBox').classList.toggle('hidden', !can.totals());
  $('#cashTop').classList.toggle('hidden', !can.treasury());
  $('#chartBox').classList.toggle('hidden', !can.treasury());
  $('#addCustodyBtn').classList.toggle('hidden', !can.custody());
  $('#fUser').classList.toggle('hidden', !can.viewAll());
  statusDefault = can.pendingOnly() ? 'all' : 'approved';
  if (can.pendingOnly()) { $('#fStatus').value = 'all'; $('#fStatus').classList.add('hidden'); } else $('#fStatus').classList.remove('hidden');
  if (me) people[me.id] = me.full_name || me.username;
  $('#exportBtn').classList.toggle('hidden', !can.totals());
  $('#printListBtn').classList.toggle('hidden', !can.list());
  $('#printCashBtn').classList.toggle('hidden', !can.treasury());
  $('#goList').classList.toggle('hidden', can.treasury());
  $('.tabs [data-v="list"]').lastChild.textContent = can.viewAll() ? 'الحركات' : 'حركاتي';
}

/* ---------- notifications: bell, list, icon badge, push ---------- */
let unreadN = ls.get('unread', 0);
function paintBell() {
  const b = $('#bellCount'); b.textContent = unreadN > 99 ? '99+' : unreadN; b.classList.toggle('hidden', !unreadN);
  try { if (navigator.setAppBadge) unreadN ? navigator.setAppBadge(unreadN) : navigator.clearAppBadge(); } catch {}
}
async function loadUnread() {
  if (!navigator.onLine || !me) return paintBell();
  const { count } = await sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
  if (typeof count === 'number') { unreadN = count; ls.set('unread', count); }
  paintBell();
}
const KIND_ICON = { pending: '⏳', new: '🆕', approved: '✅', rejected: '❌', deleted: '🗑️', edited: '✏️', custody: '💼', low_cash: '⚠️', login: '📱' };
async function openNotifs() {
  const s = sheet(`<h3>🔔 الإشعارات</h3><div id="nList"><p class="muted">جارٍ التحميل…</p></div><button class="btn sec" id="nX">إغلاق</button>`);
  $('#nX', s).onclick = closeSheet;
  const { data, error } = await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(60);
  if (error) { $('#nList', s).innerHTML = `<p class="err">${esc(error.message)}</p>`; return; }
  $('#nList', s).innerHTML = (data || []).length ? data.map(n => `<div class="notif ${n.read_at ? '' : 'unread'}" data-tx="${n.tx_id || ''}" data-kind="${n.kind || ''}">
      <span class="ic-tile" style="width:40px;height:40px;font-size:18px;background:var(--bg)">${KIND_ICON[n.kind] || '🔔'}</span>
      <div style="flex:1;min-width:0"><div class="nt">${esc(n.title.replace(/^\S+\s/, ''))}</div><div class="nb">${esc(n.body || '')}</div><div class="nd">${fmtDT(n.created_at)}</div></div></div>`).join('')
    : '<div class="empty">مفيش إشعارات لسه</div>';
  $$('.notif', s).forEach(el => el.onclick = async () => {
    const id = el.dataset.tx, k = el.dataset.kind; closeSheet();
    if (k === 'pending' && can.approve()) return go('list');
    if (k === 'login') return go('set');
    if (k === 'custody' || k === 'low_cash') return go(can.treasury() || can.custody() ? 'cash' : 'home');
    if (id) { const { data: t } = await sb.from('transactions').select('*').eq('id', id).maybeSingle(); if (t) { txDetails(t); return; } }
    go('list');
  });
  if ((data || []).some(n => !n.read_at)) {
    await sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    unreadN = 0; ls.set('unread', 0); paintBell();
  }
}
$('#bellBtn').onclick = openNotifs;
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'open-notifs') openNotifs(); });

const b64ToBytes = b => { const p = '='.repeat((4 - b.length % 4) % 4); const r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function pushState() {
  if (!pushSupported()) return { ok: false, why: isIOS() && !isStandalone() ? 'ثبّت التطبيق على الشاشة الرئيسية الأول (من Safari ← مشاركة ← إضافة إلى الشاشة الرئيسية)، وبعدين فعّل من جوه التطبيق' : 'الجهاز أو المتصفح ده مش بيدعم الإشعارات' };
  if (Notification.permission === 'denied') return { ok: false, denied: true, why: 'الإشعارات مقفولة للتطبيق ده من إعدادات الموبايل' };
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return { ok: !!sub && Notification.permission === 'granted', sub };
}
async function enablePush() {
  try {
    if (!pushSupported()) { toast((await pushState()).why); return; }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('لازم تسمح بالإشعارات علشان توصلك'); return renderPushUI(); }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) });
    const j = sub.toJSON();
    const { error } = await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_id: me.id }, { onConflict: 'endpoint' });
    if (error) throw error;
    toast('تم تفعيل الإشعارات ✓');
  } catch (e) { toast('تعذّر التفعيل: ' + e.message); }
  renderPushUI();
}
async function renderPushUI() {
  const st = await pushState().catch(() => ({ ok: false }));
  // keep the server copy of this device's subscription fresh (it can change)
  if (st.ok && st.sub && me) { const j = st.sub.toJSON(); sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_id: me.id }, { onConflict: 'endpoint' }).then(() => {}); }
  $('#pushCard').classList.toggle('hidden', st.ok || ls.get('pushCardHidden', false));
  if (!st.ok && st.why) $('#pushCardTxt').textContent = st.why;
  $('#pushCardBtn').classList.toggle('hidden', !!st.why && !pushSupported());
  $('#pushState').textContent = st.ok ? 'مفعّلة ✓' : (st.why || 'مش مفعّلة');
  $('#pushBtn').textContent = st.ok ? 'إعادة التفعيل' : 'تفعيل';
  $('#pushBtn').disabled = !pushSupported() || !!st.denied;
  $('#pushTestBtn').classList.toggle('hidden', !st.ok);
}
$('#pushCardBtn').onclick = enablePush;
$('#pushBtn').onclick = enablePush;
$('#pushTestBtn').onclick = async () => { const r = await callNotify({ action: 'push_test' }); toast(r.error || (r.sent ? 'اتبعت — بص على الإشعارات' : 'ماوصلش — جرّب "إعادة التفعيل"')); };
if (/[?&]notifs=1/.test(location.search)) setTimeout(() => me && openNotifs(), 1500);

/* ---------- home hero ---------- */
/* ---------- home page ---------- */
const isEntryUser = () => !(can.approve() || can.treasury() || can.custody() || can.viewAll());
let hstats = ls.get('hstats', null);
async function loadHomeStats() {
  if (!navigator.onLine || !can.viewAll()) return hstats;
  const now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth(), 1), d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const { data, error } = await sb.from('transactions').select('kind,category,amount,occurred_at').eq('deleted', false).eq('status', 'approved').eq('kind', 'expense').gte('occurred_at', m0.toISOString()).limit(10000);
  if (error) return hstats;
  let month = 0, today = 0; const byCat = {};
  data.filter(r => r.kind === 'expense').forEach(r => { const a = +r.amount; month += a; if (new Date(r.occurred_at) >= d0) today += a; byCat[r.category || '—'] = (byCat[r.category || '—'] || 0) + a; });
  hstats = { month, today, cats: Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5), at: Date.now() };
  ls.set('hstats', hstats); return hstats;
}
function renderHomeHero() {
  const box = $('#homeHero'), h = hstats, c = ls.get('cash', null);
  if (can.treasury()) {
    box.innerHTML = `<div class="home-hero" id="heroCard"><small>رصيد الخزنة</small><div class="big">${c ? money(c.cash) : '—'} <small style="font-size:16px">ج</small></div>
      <div class="mini"><div><small>مصروف النهارده</small><b>${h ? money(h.today) : '—'}</b></div><div><small>مصروفات الشهر</small><b>${c ? money(c.mExp) : '—'}</b></div><div><small>مع الأفراد</small><b>${c ? money(c.custody_out) : '—'}</b></div></div></div>`;
    $('#heroCard').onclick = () => go('cash');
    if (!c || Date.now() - new Date(c.at).getTime() > 60000) loadCashData().then(renderHomeHero).catch(() => {});
  } else if (can.viewAll()) {
    box.innerHTML = `<div class="home-hero" id="heroCard"><small>مصروف النهارده</small><div class="big">${h ? money(h.today) : '—'} <small style="font-size:16px">ج</small></div>
      <div class="mini"><div><small>مصروفات الشهر</small><b>${h ? money(h.month) : '—'}</b></div></div></div>`;
    $('#heroCard').onclick = () => go('list');
  } else box.innerHTML = '';
}
function renderTopCats() {
  const box = $('#topCats'), h = hstats;
  if (!can.viewAll() || !h || !h.cats.length) { box.innerHTML = ''; return; }
  const max = h.cats[0][1] || 1;
  box.innerHTML = `<div class="sec-head"><b>أكبر البنود الشهر ده</b></div><div class="card">${h.cats.map(([n, v]) => `<div class="cat-row" data-cat="${esc(n)}" style="cursor:pointer">
    <span class="ic-tile" style="${catStyle(n)};width:40px;height:40px;font-size:18px">${catIcon(n)}</span>
    <div class="cb"><div class="top"><span>${esc(n)}</span><span>${money(v)}</span></div><div class="trk"><i style="width:${Math.max(4, v / max * 100)}%"></i></div></div>
    <span class="pc">${h.month ? Math.round(v / h.month * 100) : 0}%</span></div>`).join('')}</div>`;
  $$('[data-cat]', box).forEach(el => el.onclick = () => { go('list'); $('#fCat').value = el.dataset.cat; loadList(); });
}
function renderCustodyStrip() {
  const box = $('#custodyStrip');
  if (!(can.treasury() || can.custody())) { box.innerHTML = ''; return; }
  const open = openCustodies().sort((a, b) => new Date(a.given_at) - new Date(b.given_at));
  if (!open.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="sec-head"><b>مين معاه عهدة</b><button class="linkbtn" id="stripAll">الكل</button></div><div class="card" style="padding:14px 12px"><div class="strip">${open.map(c => {
    const late = daysSince(c.given_at) >= alertDays;
    return `<div class="p" data-cid="${c.id}"><div class="av ${late ? 'late' : ''}">${initials(c.holder)}</div><div class="nm">${esc(String(c.holder).split(/[\s—-]+/)[0])}</div><div class="am ${late ? 'late' : ''}">${money(c.remaining)}</div></div>`;
  }).join('')}</div></div>`;
  $('#stripAll').onclick = () => go('cash');
  $$('[data-cid]', box).forEach(el => el.onclick = () => custodySheet(custodies.find(c => c.id === el.dataset.cid)));
}
function renderQuickActions() {
  const box = $('#quickActions');
  if (isEntryUser()) { box.classList.add('hidden'); return; }
  const acts = [['add', '➕', 'مصروف', '#EAF1FF', true]];
  if (can.custody()) acts.push(['custody', '💼', 'صرف عهدة', '#FFF5DF', true]);
  if (can.approve()) acts.push(['approve', '✅', 'الموافقات', '#E7F7EF', true]);
  if (can.totals()) acts.push(['report', '🖨️', 'تقرير الشهر', '#F1ECFF', true]);
  box.innerHTML = acts.map(([k, i, l, bg]) => `<button data-qa="${k}"><span class="qi" style="background:${bg}">${i}</span>${l}${k === 'approve' && pendingRows.length ? `<span class="qn">${pendingRows.length}</span>` : ''}</button>`).join('');
  box.style.gridTemplateColumns = `repeat(${acts.length},1fr)`;
  box.classList.remove('hidden');
  $$('[data-qa]', box).forEach(b => b.onclick = async () => {
    const k = b.dataset.qa;
    if (k === 'add') go('add');
    if (k === 'custody') $('#addCustodyBtn').click();
    if (k === 'approve') go('list');
    if (k === 'report') { setPeriod('this'); $('#fStatus').value = 'approved'; ['#fText', '#fVeh'].forEach(x => $(x).value = ''); $('#fCat').value = ''; $('#fUser').value = ''; $('#fKind').value = ''; go('list', true); await loadList(); outChooser(printList); }
  });
}
function renderHomeApprovals() {
  const box = $('#homeApprovals');
  if (!can.approve() || !pendingRows.length) { box.innerHTML = ''; return; }
  renderApprovalCard(box, pendingRows.slice(0, 3), pendingRows.length);
}
function setPeriod(p, from, to) {
  period = p;
  $$('#periodSeg button').forEach(x => x.classList.toggle('on', x.dataset.p === p));
  $('#customRange').classList.toggle('hidden', p !== 'custom');
  if (from) $('#dFrom').value = toDateInput(from);
  if (to) $('#dTo').value = toDateInput(to);
}
function homeSearch() {
  const v = $('#homeSearch').value.trim(); if (!v) return;
  const isPlate = /\d/.test(v) && (vehicles.some(x => vehKey(x).includes(vehKey(v))) || /^[؀-ۿ\s]{1,8}\d+$|^\d+$/.test(v));
  $('#fVeh').value = isPlate ? v : ''; $('#fText').value = isPlate ? '' : v;
  $('#fCat').value = ''; $('#fKind').value = '';
  setPeriod('custom', new Date(Date.now() - 365 * 86400000), new Date());
  if (can.viewAll() || can.approve()) $('#fStatus').value = 'all';
  $('#homeSearch').value = ''; $('#homeSearch').blur();
  go('list');
}
$('#homeSearch').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); homeSearch(); } });
$('#homeSearch').addEventListener('search', homeSearch);
$('#bigAdd').onclick = () => go('add');
function renderHome() {
  const entry = isEntryUser();
  $('#bigAdd').classList.toggle('hidden', !entry);
  $('#homeSearchBox').classList.toggle('hidden', !can.list() || (entry && !P('view_own_approved')));
  renderHomeHero(); renderQuickActions(); renderHomeApprovals(); renderCustodyStrip(); renderTopCats();
}
async function refreshHome() {
  renderHome();
  await Promise.all([loadHomeStats(), loadCustodies(), can.approve() ? loadApprovals() : null].filter(Boolean)).catch(() => {});
  renderHome(); renderCustodyAlert();
}
$('#seeAll').onclick = () => go('list');
$('#goList').onclick = () => go('list');

/* ---------- treasury extras (v2.7) ---------- */
function renderCashExtras(c) {
  if (!can.treasury()) { ['#cashHint', '#cmpBox', '#vehBox'].forEach(x => $(x).innerHTML = ''); renderCashActions(); renderHolders(); return; }
  // (3)+(4) min balance + coverage
  let h = '';
  if (minCash && +c.cash < minCash) h += `<div class="hint bad">⚠️ الرصيد أقل من الحد الأدنى (${money(minCash)} ج)</div>`;
  if (c.avgDay > 0) { const d = Math.floor(Math.max(0, +c.cash) / c.avgDay); h += `<div class="hint ${d < 7 ? 'bad' : ''}">⏱️ الرصيد يكفي حوالي <b>${d}</b> يوم — متوسط الصرف ${money(Math.round(c.avgDay))} ج في اليوم</div>`; }
  if (lockedUntil) { const lm = new Date(lockedUntil.getTime() - 86400000); h += `<div class="hint" style="background:var(--bg);color:var(--muted)">🔒 مقفول لحد آخر ${MONTHS_AR[lm.getMonth()]} ${lm.getFullYear()}</div>`; }
  $('#cashHint').innerHTML = h;
  // (6) compare with last month
  if (c.cmp) {
    const { cur, prev, cats } = c.cmp, pct = prev ? Math.round((cur - prev) / prev * 100) : null;
    $('#cmpBox').innerHTML = `<div class="sec-title">مقارنة بالشهر اللي فات</div><div class="card">
      <div class="cmp-row"><b>مصروف ${MONTHS_AR[new Date().getMonth()]} لحد النهارده</b><span><b>${money(cur)}</b> ${pct === null ? '' : `<span class="${pct > 0 ? 'up' : 'down'}">${pct > 0 ? '↑' : '↓'} ${Math.abs(pct)}%</span>`}</span></div>
      <div class="cmp-row"><span class="muted">نفس الفترة الشهر اللي فات</span><span class="muted">${money(prev)}</span></div>
      ${cats.length ? '<div class="muted" style="margin:10px 0 2px;font-size:12px">أكتر البنود اللي اتغيرت</div>' + cats.map(([n, a, b]) => `<div class="cmp-row"><span>${catIcon(n)} ${esc(n)}</span><span>${money(a)} <span class="${a > b ? 'up' : 'down'}">${a > b ? '↑' : '↓'} ${money(Math.abs(a - b))}</span></span></div>`).join('') : ''}</div>`;
  }
  // (7) top vehicles
  $('#vehBox').innerHTML = c.topVeh?.length ? `<div class="sec-title">أكتر 5 عربيات صرف الشهر ده</div><div class="card">${c.topVeh.map(([v, a]) => `<div class="cat-row" data-veh="${esc(v)}" style="cursor:pointer"><span class="ic-tile" style="background:var(--brand-soft);width:40px;height:40px;font-size:18px">🚗</span>
    <div class="cb"><div class="top"><span>${esc(v)}</span><span>${money(a)}</span></div><div class="trk"><i style="width:${Math.max(4, a / c.topVeh[0][1] * 100)}%"></i></div></div><span class="pc">${c.mExp ? Math.round(a / c.mExp * 100) : 0}%</span></div>`).join('')}</div>` : '';
  $$('[data-veh]', $('#vehBox')).forEach(el => el.onclick = () => { setPeriod('this'); $('#fVeh').value = el.dataset.veh; $('#fText').value = ''; go('list'); });
  renderCashActions(); renderHolders();
}
function renderCashActions() {
  const acts = [];
  if (P('add_income')) acts.push(['dep', '💵', 'إيداع', '#E7F7EF']);
  if (can.treasury()) acts.push(['book', '📒', 'دفتر الخزنة', '#EAF1FF'], ['count', '🧮', 'جرد الخزنة', '#FFF5DF']);
  if (can.admin()) acts.push(['set', '🔒', 'قفل وحد أدنى', '#F1ECFF']);
  const box = $('#cashActions');
  box.innerHTML = acts.map(([k, i, l, bg]) => `<button data-ca="${k}"><span class="qi" style="background:${bg}">${i}</span>${l}</button>`).join('');
  box.style.gridTemplateColumns = `repeat(${acts.length || 1},1fr)`;
  box.classList.toggle('hidden', !acts.length);
  $$('[data-ca]', box).forEach(b => b.onclick = () => ({ dep: deposit, book: cashBook, count: cashCount, set: cashSettings })[b.dataset.ca]());
}
// (5) deposit
function deposit() {
  go('add'); resetForm();
  const kb = $('#kindSeg [data-k="income"]'); if (kb) kb.click();
  toast('💵 سجّل الإيداع واضغط حفظ');
}
// (8) clickable chart bars
function openMonth(y, m) {
  setPeriod('custom', new Date(y, m, 1), new Date(y, m + 1, 0));
  ['#fText', '#fVeh', '#fCat', '#fUser', '#fKind', '#fRc', '#fMin', '#fMax'].forEach(x => $(x).value = '');
  $('#fStatus').value = 'approved'; $('#fKind').value = 'expense';
  go('list');
}
// (1) cash book
async function cashBook(p = 'this') {
  if (!navigator.onLine) return toast('دفتر الخزنة يحتاج اتصال');
  const now = new Date();
  let from = p === 'last' ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  let to = p === 'last' ? new Date(now.getFullYear(), now.getMonth(), 1) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
  if (p && typeof p === 'object') ({ from, to } = p);
  const s = sheet(`<h3>📒 دفتر الخزنة</h3>
    <div class="seg" id="cbSeg"><button data-p="this" class="${p === 'this' ? 'on' : ''}">الشهر الحالي</button><button data-p="last" class="${p === 'last' ? 'on' : ''}">الشهر الماضي</button><button data-p="custom" class="${typeof p === 'object' ? 'on' : ''}">فترة</button></div>
    <div class="row ${typeof p === 'object' ? '' : 'hidden'}" id="cbRange" style="margin-top:10px"><div><label class="f">من</label><input class="in" type="date" id="cbFrom" value="${toDateInput(from)}"></div><div><label class="f">إلى</label><input class="in" type="date" id="cbTo" value="${toDateInput(new Date(to - 86400000))}"></div></div>
    <div id="cbBody" style="margin-top:12px"><p class="muted">جارٍ التحميل…</p></div>
    <button class="btn sec" id="cbPrint">🖨️ طباعة / PDF</button><button class="btn sec" id="cbX">إغلاق</button>`);
  $('#cbX', s).onclick = closeSheet;
  $$('#cbSeg button', s).forEach(b => b.onclick = () => b.dataset.p === 'custom' ? ($('#cbRange', s).classList.remove('hidden'), $$('#cbSeg button', s).forEach(x => x.classList.toggle('on', x === b))) : cashBook(b.dataset.p));
  const rng = () => { const f = $('#cbFrom', s).value, t = $('#cbTo', s).value; if (f && t) cashBook({ from: new Date(f + 'T00:00'), to: new Date(new Date(t + 'T00:00').getTime() + 86400000) }); };
  $('#cbFrom', s).onchange = rng; $('#cbTo', s).onchange = rng;
  try {
    const [{ data: op, error: e1 }, { data: txs, error: e2 }, { data: cus, error: e3 }] = await Promise.all([
      sb.rpc('treasury_summary', { p_to: from.toISOString() }),
      sb.from('transactions').select('id,kind,amount,category,note,vehicle,occurred_at,created_by').eq('deleted', false).eq('status', 'approved').is('custody_id', null).gte('occurred_at', from.toISOString()).lt('occurred_at', to.toISOString()).limit(10000),
      sb.from('custodies').select('id,holder,amount,given_at,status,returned_amount,closed_at,note').eq('deleted', false)]);
    if (e1 || e2 || e3) throw (e1 || e2 || e3);
    const rows = [];
    (txs || []).forEach(t => rows.push({ at: t.occurred_at, d: `${t.category || ''}${t.vehicle ? ' • 🚗 ' + t.vehicle : ''}${t.note ? ' — ' + t.note : ''}`, who: people[t.created_by] || '', inn: t.kind === 'income' ? +t.amount : 0, out: t.kind === 'expense' ? +t.amount : 0 }));
    (cus || []).forEach(c => {
      if (new Date(c.given_at) >= from && new Date(c.given_at) < to) rows.push({ at: c.given_at, d: `💼 صرف عهدة — ${c.holder}${c.note ? ' — ' + c.note : ''}`, inn: 0, out: +c.amount });
      if (c.status === 'closed' && +c.returned_amount && new Date(c.closed_at) >= from && new Date(c.closed_at) < to) rows.push({ at: c.closed_at, d: `↩️ مرتجع عهدة — ${c.holder}`, inn: +c.returned_amount, out: 0 });
    });
    rows.sort((a, b) => new Date(a.at) - new Date(b.at));
    const open = +(op?.[0]?.cash || 0); let bal = open;
    rows.forEach(r => { bal += r.inn - r.out; r.bal = bal; });
    const tin = rows.reduce((x, r) => x + r.inn, 0), tout = rows.reduce((x, r) => x + r.out, 0);
    const table = cls => `<table class="${cls}"><thead><tr><th>التاريخ</th><th>البيان</th><th>داخل</th><th>خارج</th><th>الرصيد</th></tr></thead><tbody>
      <tr class="op"><td></td><td>رصيد أول المدة</td><td></td><td></td><td class="n num">${money(open)}</td></tr>
      ${rows.map(r => `<tr><td class="num">${toDateInput(new Date(r.at))}</td><td>${esc(r.d)}${r.who ? `<br><small class="muted">${esc(r.who)}</small>` : ''}</td><td class="n num" style="color:var(--inc)">${r.inn ? money(r.inn) : ''}</td><td class="n num" style="color:var(--exp)">${r.out ? money(r.out) : ''}</td><td class="n num">${money(r.bal)}</td></tr>`).join('')}
      <tr class="op tot"><td></td><td>رصيد آخر المدة</td><td class="n num">${money(tin)}</td><td class="n num">${money(tout)}</td><td class="n num">${money(bal)}</td></tr></tbody></table>`;
    $('#cbBody', s).innerHTML = `<div class="kpis"><div class="kpi"><small>أول المدة</small><b>${money(open)}</b></div><div class="kpi"><small>داخل</small><b class="amt income">${money(tin)}</b></div><div class="kpi"><small>خارج</small><b class="amt expense">${money(tout)}</b></div></div>
      <div class="kpi" style="margin-top:8px;text-align:center"><small>رصيد آخر المدة</small><b>${money(bal)} ج</b></div>
      <div style="overflow-x:auto;margin-top:10px">${table('cb-tbl')}</div>
      <p class="muted" style="font-size:12px">مصروفات العهد مش هنا لأنها بتتخصم من العهدة نفسها. اللي بيظهر هو صرف العهدة من الخزنة والمرتجع منها.</p>`;
    $('#cbPrint', s).onclick = () => { closeSheet(); outChooser(() => printDoc('دفتر الخزنة', periodLabel(from, to), `<div class="kv"><div><small>رصيد أول المدة</small><b>${money(open)}</b></div><div><small>إجمالي الداخل</small><b>${money(tin)}</b></div><div><small>إجمالي الخارج</small><b>${money(tout)}</b></div><div><small>رصيد آخر المدة</small><b>${money(bal)}</b></div></div>${table('')}`)); };
  } catch (e) { $('#cbBody', s).innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
// (2) cash count
async function cashCount() {
  if (!navigator.onLine) return toast('الجرد يحتاج اتصال');
  const c = await loadCashData().catch(() => ls.get('cash', null)); if (!c) return;
  const s = sheet(`<h3>🧮 جرد الخزنة</h3>
    <div class="kpi" style="text-align:center"><small>المفروض يكون في الخزنة (حسب الأبلكيشن)</small><b style="font-size:24px">${money(c.cash)} ج</b></div>
    <label class="f">المبلغ اللي في إيدك فعلًا</label><input class="in amount" id="ccAct" inputmode="decimal" placeholder="0" autocomplete="off">
    <p id="ccDiff" class="muted" style="font-weight:700"></p>
    <label class="f">ملاحظة (اختياري)</label><input class="in" id="ccNote">
    <button class="btn" id="ccSave">حفظ الجرد</button>
    <div class="sec-title">الجرد اللي فات</div><div id="ccHist"><p class="muted">جارٍ التحميل…</p></div>
    <button class="btn sec" id="ccX">إغلاق</button>`);
  $('#ccX', s).onclick = closeSheet;
  $('#ccAct', s).oninput = () => { const a = parseAmount($('#ccAct', s).value), d = a - c.cash;
    $('#ccDiff', s).innerHTML = !$('#ccAct', s).value ? '' : Math.abs(d) < 0.01 ? '<span style="color:var(--inc)">✓ الخزنة مظبوطة</span>' : d < 0 ? `<span style="color:var(--exp)">⚠️ عجز ${money(-d)} ج</span>` : `<span style="color:var(--warn)">زيادة ${money(d)} ج</span>`; };
  $('#ccSave', s).onclick = async () => {
    if (!$('#ccAct', s).value.trim()) return toast('اكتب المبلغ اللي معاك');
    const { error } = await sb.from('cash_counts').insert({ expected: c.cash, actual: parseAmount($('#ccAct', s).value), note: $('#ccNote', s).value.trim() || null, created_by: me.id });
    if (error) return toast('خطأ: ' + error.message); toast('اتحفظ الجرد ✓'); cashCount();
  };
  const { data } = await sb.from('cash_counts').select('*').order('counted_at', { ascending: false }).limit(30);
  const hist = data || [];
  $('#ccHist', s).innerHTML = hist.length ? hist.map(r => `<div class="cmp-row"><span>${fmtDT(r.counted_at)}<br><small class="muted">${esc(people[r.created_by] || '')} • المفروض ${money(r.expected)} • الفعلي ${money(r.actual)}${r.note ? ' • ' + esc(r.note) : ''}</small></span>
    <span>${Math.abs(+r.diff) < 0.01 ? '<span class="down">✓ مظبوط</span>' : +r.diff < 0 ? `<span class="up">عجز ${money(-r.diff)}</span>` : `<span style="color:var(--warn);font-weight:800">زيادة ${money(r.diff)}</span>`}${can.admin() ? ` <button class="linkbtn" data-ccdel="${r.id}" style="color:var(--muted)">✕</button>` : ''}</span></div>`).join('') : '<p class="muted">مفيش جرد قبل كده</p>';
  $$('[data-ccdel]', s).forEach(b => b.onclick = async () => { if (!confirm('مسح الجرد ده؟')) return; await sb.from('cash_counts').delete().eq('id', b.dataset.ccdel); cashCount(); });
}
// (3)+(10) settings: min cash + month lock
function cashSettings() {
  const now = new Date(), opts = [];
  for (let i = 1; i <= 12; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); opts.push(d); }
  const lm = lockedUntil ? new Date(lockedUntil.getTime() - 86400000) : null;
  const s = sheet(`<h3>🔒 قفل الشهور والحد الأدنى</h3>
    <div class="sec-title" style="margin-top:0">⚠️ الحد الأدنى لرصيد الخزنة</div>
    <p class="muted" style="margin-top:0">لما الرصيد ينزل تحت المبلغ ده يجيلك إشعار (وللي معاهم صلاحية الخزنة). اكتب 0 عشان تلغيه.</p>
    <input class="in amount" id="msAmt" inputmode="decimal" value="${minCash || ''}" placeholder="0">
    <button class="btn" id="msSave">حفظ الحد الأدنى</button>
    <div class="sec-title">🔒 قفل الشهر</div>
    <p class="muted" style="margin-top:0">${lm ? `مقفول دلوقتي لحد آخر <b>${MONTHS_AR[lm.getMonth()]} ${lm.getFullYear()}</b>.` : 'مفيش شهور مقفولة.'} الشهر المقفول محدش يقدر يضيف أو يعدّل فيه حركة غيرك إنت.</p>
    <label class="f">اقفل لحد آخر شهر</label>
    <select class="in" id="lkSel">${opts.map(d => `<option value="${new Date(d.getFullYear(), d.getMonth() + 1, 1).toISOString()}">${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}</option>`).join('')}</select>
    <button class="btn" id="lkSave">🔒 قفل</button>
    ${lm ? '<button class="btn sec" id="lkOpen">🔓 فتح كل الشهور</button>' : ''}
    <button class="btn sec" id="lkX">إغلاق</button>`);
  $('#lkX', s).onclick = closeSheet;
  const save = async (k, v, msg) => { const { error } = await sb.from('app_settings').upsert({ k, v }); if (error) return toast('خطأ: ' + error.message); toast(msg); await loadCustodies(); closeSheet(); loadCash(); };
  $('#msSave', s).onclick = () => save('min_cash', String(parseAmount($('#msAmt', s).value) || 0), 'تم حفظ الحد الأدنى ✓');
  $('#lkSave', s).onclick = () => { const o = $('#lkSel', s).selectedOptions[0]; if (confirm(`قفل كل الحركات لحد آخر ${o.textContent}؟`)) save('locked_until', o.value, '🔒 تم القفل'); };
  if ($('#lkOpen', s)) $('#lkOpen', s).onclick = () => { if (confirm('فتح كل الشهور المقفولة؟')) save('locked_until', '', '🔓 تم فتح القفل'); };
}
// (9) custody history per person
function renderHolders() {
  const box = $('#holdersBox');
  if (!(can.treasury() || can.custody()) || !custodies.length) { box.innerHTML = ''; return; }
  const by = {};
  custodies.forEach(c => { const k = c.holder_user_id || c.holder; (by[k] = by[k] || { name: c.holder, list: [] }).list.push(c); });
  const rows = Object.entries(by).map(([k, x]) => {
    const l = x.list, closed = l.filter(c => c.status === 'closed');
    const days = closed.map(c => (new Date(c.closed_at) - new Date(c.given_at)) / 86400000), avg = days.length ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : null;
    const late = l.filter(c => (c.status === 'open' ? daysSince(c.given_at) : (new Date(c.closed_at) - new Date(c.given_at)) / 86400000) >= alertDays).length;
    return { k, name: x.name, l, got: l.reduce((a, c) => a + +c.amount, 0), spent: l.reduce((a, c) => a + +c.spent, 0), ret: l.reduce((a, c) => a + +c.returned_amount, 0), avg, late, open: l.filter(c => c.status === 'open').length };
  }).sort((a, b) => b.got - a.got);
  box.innerHTML = `<div class="sec-title">سجل العهد لكل شخص</div><div class="card">${rows.map(r => `<div class="grp" data-hk="${esc(r.k)}"><div class="ic-tile" style="background:var(--brand-soft);color:var(--brand);font-weight:800">${initials(r.name)}</div>
    <div class="mid"><b>${esc(r.name)}</b><small>${r.l.length} عهدة${r.open ? ' • ' + r.open + ' مفتوحة' : ''} • صرف ${money(r.spent)} • رجّع ${money(r.ret)}${r.avg !== null ? ' • متوسط التسوية ' + r.avg + ' يوم' : ''}${r.late ? ` • <span style="color:var(--exp)">اتأخر ${r.late} مرة</span>` : ''}</small></div>
    <div class="amt">${money(r.got)}</div></div>`).join('')}</div>`;
  $$('[data-hk]', box).forEach(el => el.onclick = () => {
    const r = rows.find(x => x.k === el.dataset.hk);
    const s = sheet(`<h3>💼 عهد ${esc(r.name)}</h3>
      <div class="kpis"><div class="kpi"><small>استلم</small><b>${money(r.got)}</b></div><div class="kpi"><small>صرف</small><b class="amt expense">${money(r.spent)}</b></div><div class="kpi"><small>رجّع</small><b>${money(r.ret)}</b></div></div>
      <p class="muted">${r.avg !== null ? 'متوسط مدة التسوية: ' + r.avg + ' يوم • ' : ''}اتأخر عن ${alertDays} أيام: ${r.late} مرة</p>
      <div id="hkList">${r.l.slice().sort((a, b) => new Date(b.given_at) - new Date(a.given_at)).map(custodyRow).join('')}</div>
      <button class="btn sec" id="hkX">إغلاق</button>`);
    $('#hkX', s).onclick = closeSheet;
    $$('.cus', s).forEach(e => e.onclick = () => custodySheet(custodies.find(c => c.id === e.dataset.id)));
  });
}

/* ---------- auto-lock (8) ---------- */
const lockMins = () => +ls.get('autoLock', 5) || 5;
let lastAct = Date.now();
['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(ev => document.addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true, capture: true }));
setInterval(() => {
  if (!me || !ls.get('bio', null) || document.hidden || !$('#lock').classList.contains('hidden')) return;
  if (Date.now() - lastAct > lockMins() * 60000) { sessionStorage.removeItem('unlocked'); showLock(true); }
}, 15000);
/* ---------- login log (9) ---------- */
function deviceName() {
  const u = navigator.userAgent, pwa = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  let d = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'iPad' : /Macintosh|Mac OS X/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Android/.test(u) ? 'Android' : 'جهاز';
  if (d === 'Android') { const m = u.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/); if (m && m[1] && !/^K$/.test(m[1].trim())) d += ' — ' + m[1].trim(); }
  const b = /Edg\//.test(u) ? 'Edge' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /FxiOS|Firefox/.test(u) ? 'Firefox' : /Safari/.test(u) ? 'Safari' : '';
  return d + (pwa ? ' (التطبيق)' : b ? ` (${b})` : '');
}
function logEvent(event) {
  if (!me || !navigator.onLine) return;
  sb.from('login_log').insert({ user_id: me.id, event, device: deviceName(), ua: navigator.userAgent.slice(0, 300) }).then(() => {}, () => {});
}
const EV_TXT = { login: '🔑 دخول بكلمة المرور', unlock: '🔓 فتح بـ Face ID', open: '📲 فتح الأبلكيشن', logout: '🚪 خروج' };
const loginRow = (r, showUser) => `<div class="cmp-row"><span>${EV_TXT[r.event] || r.event}${showUser ? ` — <b>${esc(people[r.user_id] || '—')}</b>` : ''}<br><small class="muted">${esc(r.device || '')}</small></span><span class="muted" style="font-size:12px;text-align:left">${fmtDT(r.at)}</span></div>`;
async function loginsSheet(uid) {
  const all = can.admin() && !uid;
  const users = Object.entries(people);
  const s = sheet(`<h3>📱 ${all ? 'سجل دخول المستخدمين' : 'سجل دخولي'}</h3>
    ${all ? `<select class="in" id="llUser"><option value="">كل المستخدمين</option>${users.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('')}</select>
    <label class="switch" style="margin:6px 0"><span>الدخول بكلمة المرور بس</span><input type="checkbox" id="llOnly"></label>` : ''}
    <div id="llList"><p class="muted">جارٍ التحميل…</p></div><button class="btn sec" id="llX">إغلاق</button>`);
  $('#llX', s).onclick = closeSheet;
  const load = async () => {
    let q = sb.from('login_log').select('*').order('at', { ascending: false }).limit(150);
    const u = all ? $('#llUser', s).value : (uid || me.id); if (u) q = q.eq('user_id', u);
    if (all && $('#llOnly', s).checked) q = q.eq('event', 'login');
    const { data, error } = await q;
    if (error) return $('#llList', s).innerHTML = `<p class="err">${esc(error.message)}</p>`;
    const devs = [...new Set((data || []).map(r => r.device))];
    $('#llList', s).innerHTML = (data || []).length ? `<p class="muted" style="font-size:12px">${devs.length} جهاز مختلف في آخر ${data.length} عملية</p>` + data.map(r => loginRow(r, all)).join('') : '<p class="muted">مفيش تسجيلات لسه</p>';
  };
  if (all) { $('#llUser', s).onchange = load; $('#llOnly', s).onchange = load; }
  load();
}
async function loadLoginsPreview() {
  const { data } = await sb.from('login_log').select('*').neq('event', 'open').order('at', { ascending: false }).limit(5);
  $('#loginsPreview').innerHTML = (data || []).length ? data.map(r => loginRow(r, true)).join('') : '<p class="muted" style="margin:0">مفيش تسجيلات لسه — هتبدأ تظهر من دلوقتي.</p>';
}
$('#myLoginsBtn').onclick = () => loginsSheet(me.id);
$('#allLoginsBtn').onclick = () => loginsSheet();
$('#autoLock').onchange = e => { ls.set('autoLock', +e.target.value); lastAct = Date.now(); toast('تم الحفظ ✓'); };

/* ---------- theme (11) ---------- */
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = ls.get('theme', 'auto'), d = t === 'dark' || (t === 'auto' && darkMQ.matches);
  if (d) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = d ? '#0D1322' : '#F4F7FD';
}
darkMQ.addEventListener?.('change', applyTheme);
$('#themeSel').value = ls.get('theme', 'auto');
$('#themeSel').onchange = e => { ls.set('theme', e.target.value); applyTheme(); };
applyTheme();
/* ---------- user guide (10) ---------- */
function guideSheet() {
  const sec = (title, who, items, ordered = true) => `<details><summary>${title}${who ? `<span class="who">${who}</span>` : ''}</summary><${ordered ? 'ol' : 'ul'}>${items.map(i => `<li>${i}</li>`).join('')}</${ordered ? 'ol' : 'ul'}></details>`;
  const parts = [
    sec('➕ إزاي أسجّل مصروف', '', [
      'دوس على زرار <b>➕</b> اللي في النص تحت.',
      'اختار <b>البند</b> (زيوت، كاوتش، مصنعية…).',
      'اكتب <b>المبلغ</b>.',
      'اكتب <b>رقم العربية</b> و<b>البيان</b> (إيه اللي اتعمل).',
      'دوس <b>📷 صورة الفاتورة</b> وصوّرها — مهم عشان المراجعة.',
      'التاريخ والوقت بيتسجلوا لوحدهم. لو المصروف كان في يوم تاني دوس على التاريخ وغيّره.',
      'دوس <b>حفظ</b>.']),
    sec('💼 العهدة', '', [
      'لو معاك عهدة، أي مصروف بتسجله بيتخصم منها لوحده.',
      'المتبقي معاك بيظهر في الصفحة الرئيسية.',
      'لما تخلص، سلّم الباقي للمدير وهو يسوّي العهدة.']),
    sec('⏳ حالة الحركة', '', [
      '⏳ <b>بانتظار الموافقة</b>: المدير لسه ما راجعهاش.',
      '✓ <b>معتمدة</b>: اتوافق عليها.',
      '✗ <b>مرفوضة</b>: سبب الرفض بيظهر تحتها.',
      'بيجيلك إشعار في كل الحالات.',
      'لو عدّلت حركة بعد ما اتعتمدت، بترجع للمراجعة تاني.'], false),
    sec('📶 من غير نت', '', [
      'سجّل عادي حتى لو مفيش نت.',
      'الحركة بتتحفظ على الموبايل، وفوق بيظهر "بانتظار الرفع".',
      'أول ما النت يرجع بتترفع لوحدها. ما تعملش خروج قبل ما تترفع.'], false),
    sec('📲 تثبيت الأبلكيشن على الموبايل', '', [
      '<b>آيفون:</b> افتح الرابط من Safari ← زرار المشاركة ⬆️ ← "إضافة إلى الشاشة الرئيسية".',
      '<b>أندرويد:</b> افتح الرابط من Chrome ← النقط الـ 3 ⋮ ← "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية".',
      'افتحه بعد كده من الأيقونة مش من المتصفح.'], false),
    sec('🔔 الإشعارات و Face ID', '', [
      'من <b>حسابي</b> ← "الإشعارات على الجهاز ده" ← تفعيل.',
      'على الآيفون الإشعارات بتشتغل بس لو الأبلكيشن متثبت على الشاشة الرئيسية.',
      'لو الإشعار من غير صوت: إعدادات الآيفون ← الإشعارات ← حسابات المركبات ← الأصوات.',
      'من <b>حسابي</b> فعّل "القفل بالبصمة / Face ID" واختار القفل التلقائي.'], false),
    sec('🔍 البحث والتقارير', '', [
      'من مربع البحث في الرئيسية اكتب رقم العربية أو اسم البند.',
      'في <b>الحركات</b>: اختار الفترة، وفلتر بالعربية أو البند أو الشخص من "⚙️ فلاتر أكتر".',
      'رتّب بالأكبر مبلغًا أو جمّع حسب البند أو العربية.',
      '⭐ <b>حفظ البحث</b> عشان ترجعله بضغطة.',
      '🖨️ طباعة أو PDF، و📊 Excel.'], false),
  ];
  if (can.approve()) parts.push(sec('✅ الموافقات', 'للمراجعين', [
    'الحركات المستنية بتظهر في الرئيسية وفي الحركات.',
    'دوس على صورة الفاتورة تشوفها جنب الحركة.',
    'اسحب الحركة <b>يمين ✓ موافقة</b> أو <b>شمال ✗ رفض</b>.',
    'أو دوس <b>☑️ تحديد</b> واختار كذا حركة ووافق عليهم مرة واحدة.'], false));
  if (can.treasury() || can.custody()) parts.push(sec('💰 الخزنة والعهد', 'للخزنة', [
    '<b>💼 صرف عهدة</b>: اختار الشخص والمبلغ.',
    '<b>تسوية العهدة</b>: دوس على العهدة ← اكتب المرتجع ← تسوية.',
    '<b>📒 دفتر الخزنة</b>: كل داخل وخارج بالرصيد بعد كل حركة.',
    '<b>🧮 جرد الخزنة</b>: اكتب اللي في إيدك ويقولك عجز ولا زيادة.',
    '<b>💵 إيداع</b>: لتسجيل فلوس داخلة للخزنة.'], false));
  if (can.admin()) parts.push(sec('⚙️ إدارة الأبلكيشن', 'للمدير', [
    '<b>المستخدمين</b>: من حسابي ← إضافة مستخدم، ودوس على أي مستخدم لتعديل صلاحياته.',
    '<b>البنود</b>: إضافة أو مسح من حسابي.',
    '<b>🔒 قفل الشهر والحد الأدنى</b>: من صفحة الخزنة.',
    '<b>📱 سجل الدخول</b>: من حسابي — وبيجيلك إشعار لو حد دخل من جهاز جديد.',
    '<b>🧹 صور الفواتير</b>: امسح صور الحركات المعتمدة القديمة لتوفير المساحة.'], false));
  const s = sheet(`<h3>📖 دليل الاستخدام</h3><p class="muted" style="margin-top:0">دوس على أي عنوان يفتحلك الشرح.</p>
    <div class="guide card" style="box-shadow:none;background:var(--bg)">${parts.join('')}</div>
    <button class="btn" id="gX">تمام</button>`);
  $('#gX', s).onclick = closeSheet;
  $('details', s).open = true;
  ls.set('guideSeen', 1);
}
$('#guideBtn').onclick = guideSheet;

/* ---------- navigation ---------- */
let view = 'add';
const titles = { home: 'الرئيسية', add: 'حركة جديدة', list: 'الحركات', cash: 'الخزنة', set: 'حسابي' };
function go(v, noFetch) {
  if (v === 'cash' && !(can.treasury() || can.custody())) v = 'home';
  if (v === 'list' && !can.list()) v = 'home';
  view = v;
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  ['home', 'add', 'list', 'cash', 'set'].forEach(x => $('#v-' + x).classList.toggle('hidden', x !== v));
  $('#title').textContent = v === 'home' ? `أهلًا، ${(me?.full_name || '').split(' ')[0]} 👋` : v === 'list' && !can.viewAll() ? 'حركاتي' : titles[v];
  document.querySelector('header.top').classList.toggle('hidden', v === 'cash' && can.treasury());
  window.scrollTo(0, 0);
  if (!noFetch) refreshCurrent();
}
$$('.tabs button').forEach(b => b.onclick = () => go(b.dataset.v));
function refreshCurrent() {
  if (!me || $('#app').classList.contains('hidden')) return;
  if (view === 'home') { loadUnread(); loadRecent(); refreshHome(); }
  if (view === 'add') loadCustodies().then(() => updatePayFrom());
  if (view !== 'list') loadApprovals();
  if (view === 'cash') loadCash();
  if (view === 'list') loadList();
  if (view === 'set') loadSettings();
}

/* ---------- ADD ---------- */
$$('#kindSeg button').forEach(b => b.onclick = () => {
  kind = b.dataset.k; cat = null;
  $$('#kindSeg button').forEach(x => x.classList.toggle('on', x === b));
  renderCats(); updatePayFrom();
});
function catsFor(k) { return cats.filter(c => c.active && (c.kind === k || c.kind === 'both')); }
function renderCats() {
  const box = $('#catChips');
  box.innerHTML = catsFor(kind).map(c => `<button type="button" class="chip ${cat === c.name ? 'on' : ''}" data-c="${esc(c.name)}"><span>${catIcon(c.name, c.kind)}</span>${esc(c.name)}</button>`).join('')
    || '<span class="muted">لا توجد بنود</span>';
  $$('.chip', box).forEach(ch => ch.onclick = () => { cat = cat === ch.dataset.c ? null : ch.dataset.c; renderCats(); });
  // filter select in list
  const sel = $('#fCat'); const cur = sel.value;
  sel.innerHTML = '<option value="">كل البنود</option>' + [...new Set(cats.map(c => c.name))].map(n => `<option>${esc(n)}</option>`).join('');
  sel.value = cur;
}
let whenTimer;
function resetForm() {
  $('#amt').value = ''; $('#note').value = ''; $('#vehicle').value = ''; setReceipt(null); cat = null; customWhen = false; delete $('#payFrom').dataset.touched; updatePayFrom();
  $('#whenInput').classList.add('hidden'); $('#whenToggle').textContent = 'تعديل التاريخ';
  renderCats(); tickWhen();
  clearInterval(whenTimer); whenTimer = setInterval(tickWhen, 20000);
}
function tickWhen() { if (!customWhen) $('#whenTxt').textContent = 'الآن: ' + fmtDT(new Date()); }
$('#whenToggle').onclick = () => {
  customWhen = !customWhen;
  $('#whenInput').classList.toggle('hidden', !customWhen);
  $('#whenToggle').textContent = customWhen ? 'استخدام الوقت الحالي' : 'تعديل التاريخ';
  if (customWhen) { $('#whenInput').value = toLocalInput(new Date()); $('#whenTxt').textContent = 'تاريخ مخصّص'; } else tickWhen();
};
$('#payFrom').onchange = () => { $('#payFrom').dataset.touched = '1'; };
let rcBlob = null;
function setReceipt(b) {
  rcBlob = b;
  $('#rcPrev').classList.toggle('hidden', !b); $('#rcBtns').classList.toggle('hidden', !!b);
  if (b) { $('#rcImg').src = b.type === 'application/pdf' ? 'icon-192.png' : URL.createObjectURL(b); $('#rcInfo').textContent = `${b.type === 'application/pdf' ? 'PDF' : 'صورة'} • ${Math.round(b.size / 1024)} KB`; }
}
const pickReceipt = async e => {
  const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
  try { setReceipt(await compressImage(f)); } catch (err) { toast(err.message); }
};
$('#rcCam').onclick = () => $('#rcCamIn').click();
$('#rcLib').onclick = () => $('#rcLibIn').click();
$('#rcCamIn').onchange = pickReceipt; $('#rcLibIn').onchange = pickReceipt;
$('#rcDel').onclick = () => setReceipt(null);
$('#saveBtn').onclick = async () => {
  const amount = parseAmount($('#amt').value);
  if (!amount) { toast('اكتب المبلغ'); $('#amt').focus(); return; }
  if (!cat) { toast('اختر البند'); return; }
  let when = new Date();
  if (customWhen) { const v = $('#whenInput').value; if (!v) { toast('اختر التاريخ'); return; } when = new Date(v); }
  const item = { id: uuid(), kind, amount, category: cat, note: $('#note').value.trim() || null, vehicle: normVeh($('#vehicle').value) || null, occurred_at: when.toISOString(), created_by: me.id,
    custody_id: kind === 'expense' && $('#payFrom').value ? $('#payFrom').value : null };
  if (kind === 'expense' && !item.custody_id && !P('pay_treasury')) { toast('مفيش عهدة معاك — كلّم المدير'); return; }
  if (kind === 'income' && !P('add_income')) { toast('ليس لديك صلاحية تسجيل وارد'); return; }
  if (!can.admin() && lockedUntil && when < lockedUntil) { toast('🔒 الشهر ده مقفول — اختار تاريخ أحدث أو كلّم المدير'); return; }
  if (rcBlob) {
    try { await idb.set('rc:' + item.id, rcBlob); item.receipt_local = true; item.receipt_ext = rcExt(rcBlob); }
    catch { toast('تعذّر حفظ الفاتورة على الجهاز'); return; }
  }
  setQueue([...queue(), item]);
  toast(!navigator.onLine ? 'تم الحفظ على الجهاز — سيُرفع عند الاتصال' : P('auto_approve') ? 'تم الحفظ ✓' : 'تم الإرسال ✓ — بانتظار موافقة المدير');
  if (item.vehicle && !vehicles.includes(item.vehicle)) { vehicles.unshift(item.vehicle); ls.set('vehicles', vehicles); renderVehicles(); }
  resetForm(); go('home'); flush();
};
async function loadRecent() {
  const pend = queue().slice().reverse();
  let rows = ls.get('recent', []);
  if (navigator.onLine) {
    const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
    let q = sb.from('transactions').select('*').eq('created_by', me.id).eq('deleted', false);
    if (!can.pendingOnly()) q = q.gte('occurred_at', m0.toISOString());
    const { data } = await q.order('created_at', { ascending: false }).limit(can.pendingOnly() ? 50 : 5);
    if (data) { rows = data; ls.set('recent', rows); }
  }
  if (can.pendingOnly()) rows = rows.filter(r => r.status !== 'approved');
  $('#recentTitle').textContent = can.pendingOnly() ? 'حركاتك اللي مستنية الموافقة' : 'آخر حركاتك هذا الشهر';
  $('#seeAll').classList.toggle('hidden', !can.list());
  const all = [...pend.map(x => ({ ...x, _p: 1 })), ...rows.filter(r => !pend.some(p => p.id === r.id))].slice(0, can.pendingOnly() ? 50 : 6);
  $('#recentList').innerHTML = all.length ? all.map(txRow).join('') : (can.pendingOnly() ? '<div class="empty">مفيش حركات مستنية الموافقة ✓</div>' : '<div class="empty">لا توجد حركات بعد</div>');
  bindRows($('#recentList'), all);
}
function txRow(t) {
  const who = t._who || people[t.created_by] || (t.created_by === me?.id ? me.full_name : '');
  const st = t._p ? '<div class="pend">⏳ لم تُرفع بعد</div>'
    : t.status === 'pending' ? '<span class="st pending">⏳ بانتظار موافقة المدير</span>'
    : t.status === 'rejected' ? `<span class="st rejected">✗ مرفوضة${t.reject_reason ? ': ' + esc(t.reject_reason) : ''}</span>` : '';
  return `<div class="tx ${t.status === 'rejected' ? 'rej' : ''}" data-id="${t.id}">
    <div class="ic" style="${catStyle(t.category)}">${catIcon(t.category, t.kind)}</div>
    <div class="mid"><div>${esc(t.category || '')}${t.vehicle ? ' • 🚗 ' + esc(t.vehicle) : ''}${t.note ? ' — ' + esc(t.note) : ''}</div>
      <small>${fmtDT(t.occurred_at)}${t.receipt_path || t.receipt_local ? ' • 🧾' : t.receipt_removed_at ? ' • 🧾✓' : ''}${who ? ' • 👤 ' + esc(who) : ''}${t.custody_id ? ' • <span class="from">من عهدة ' + esc(custodyName(t.custody_id)) + '</span>' : ''}</small>${st}</div>
    <div class="amt ${t.kind}">${t.kind === 'income' ? '+' : '−'}${money(t.amount)}</div></div>`;
}
function bindRows(box, list) {
  $$('.tx', box).forEach(el => el.onclick = () => {
    const t = list.find(x => x.id === el.dataset.id); if (!t) return;
    if (t._p) return editPending(t);
    txDetails(t);
  });
}

/* ---------- LIST / REPORTS ---------- */
function range() {
  const now = new Date(); let from, to;
  if (period === 'this') { from = new Date(now.getFullYear(), now.getMonth(), 1); to = new Date(now.getFullYear(), now.getMonth() + 1, 1); }
  else if (period === 'last') { from = new Date(now.getFullYear(), now.getMonth() - 1, 1); to = new Date(now.getFullYear(), now.getMonth(), 1); }
  else {
    const f = $('#dFrom').value, t = $('#dTo').value;
    from = f ? new Date(f + 'T00:00') : new Date(now.getFullYear(), now.getMonth(), 1);
    to = t ? new Date(new Date(t + 'T00:00').getTime() + 86400000) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
  }
  return { from, to };
}
$$('#periodSeg button').forEach(b => b.onclick = () => {
  period = b.dataset.p; $$('#periodSeg button').forEach(x => x.classList.toggle('on', x === b));
  $('#customRange').classList.toggle('hidden', period !== 'custom');
  if (period === 'custom' && !$('#dFrom').value) { const r = range(); $('#dFrom').value = toDateInput(r.from); $('#dTo').value = toDateInput(new Date(r.to - 86400000)); }
  loadList();
});
['#dFrom', '#dTo', '#fKind', '#fCat'].forEach(s => $(s).onchange = loadList);
let people = ls.get('people', {});
let lastRows = [];
let vehicles = ls.get('vehicles', []);
function renderVehicles() { $('#vehDl').innerHTML = vehicles.map(v => `<option value="${esc(v)}">`).join(''); }
async function loadVehicles() {
  if (navigator.onLine) { const { data } = await sb.rpc('vehicle_list'); if (data) { vehicles = data.map(x => typeof x === 'string' ? x : x.vehicle_list); ls.set('vehicles', vehicles); } }
  renderVehicles();
}
async function loadPeople() {
  if (!navigator.onLine) return;
  const { data: ps } = await sb.from('profiles').select('id,full_name,username');
  if (ps) { people = Object.fromEntries(ps.map(p => [p.id, p.full_name || p.username])); ls.set('people', people); }
  const sel = $('#fUser'), cur = sel.value;
  sel.innerHTML = '<option value="">كل الحسابات</option>' + Object.entries(people).map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('');
  sel.value = cur;
}
async function loadList() {
  const { from, to } = range();
  const fk = $('#fKind').value, fc = $('#fCat').value, fu = $('#fUser').value, fs = $('#fStatus').value;
  const ft = $('#fText').value.trim().toLowerCase(), fv = vehKey($('#fVeh').value);
  let rows = null;
  if (navigator.onLine) {
    let q = sb.from('transactions').select('*').eq('deleted', false).gte('occurred_at', from.toISOString()).lt('occurred_at', to.toISOString()).order('occurred_at', { ascending: false }).limit(5000);
    if (fk) q = q.eq('kind', fk); if (fc) q = q.eq('category', fc); if (fu) q = q.eq('created_by', fu);
    if (fs !== 'all') q = q.eq('status', fs);
    const { data, error } = await q;
    if (!error) rows = data;
    await loadPeople();
    if (can.approve()) loadApprovals();
  }
  const match = r => new Date(r.occurred_at) >= from && new Date(r.occurred_at) < to && (!fk || r.kind === fk) && (!fc || r.category === fc) && (!fu || r.created_by === fu);
  if (!rows) rows = ls.get('listCache', []).filter(r => match(r) && (fs === 'all' || r.status === fs));
  else if (period === 'this' && !fk && !fc && !fu && fs === 'all') ls.set('listCache', rows);
  const pend = (fs === 'all' || fs === 'pending') ? queue().filter(match).map(x => ({ ...x, _p: 1 })) : [];
  let all = [...pend, ...rows.filter(r => !pend.some(p => p.id === r.id))]
    .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));
  if (can.pendingOnly()) all = all.filter(r => r.status !== 'approved');
  if (fv) all = all.filter(r => vehKey(r.vehicle).includes(fv));
  if (ft) all = all.filter(r => `${r.note || ''} ${r.category || ''} ${people[r.created_by] || ''} ${r.custody_id ? custodyName(r.custody_id) : ''}`.toLowerCase().includes(ft));
  // extra filters (8)
  const frc = $('#fRc').value, fmin = parseAmount($('#fMin').value), fmax = parseAmount($('#fMax').value);
  if (frc === 'no') all = all.filter(r => !r.receipt_path && !r.receipt_local && !r.receipt_removed_at);
  if (frc === 'yes') all = all.filter(r => r.receipt_path || r.receipt_local || r.receipt_removed_at);
  if (fmin) all = all.filter(r => +r.amount >= fmin);
  if (fmax) all = all.filter(r => +r.amount <= fmax);
  lastRows = all;
  selIds.forEach(id => { if (!all.some(r => r.id === id)) selIds.delete(id); });
  const ok = all.filter(r => r.status === 'approved');
  const inc = ok.filter(r => r.kind === 'income').reduce((s, r) => s + +r.amount, 0);
  const exp = ok.filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0);
  $('#kInc').textContent = money(inc); $('#kExp').textContent = money(exp);
  $('#kNet').textContent = money(inc - exp); $('#kNet').className = 'amt ' + (inc - exp >= 0 ? 'income' : 'expense');
  const np = all.filter(r => r.status !== 'approved').length;
  $('#kNote').textContent = (fv ? `🚗 ${normVeh($('#fVeh').value)}: صرف ${money(exp)} ج في الفترة — ` : '') + `${all.length} حركة` + (np ? ` — الإجماليات للمعتمدة فقط (${np} غير معتمدة)` : '');
  renderChips(); renderSaved();
  renderListBody();
}
/* ---- list rendering: sort (2) + group (1,3) ---- */
const SORTS = { new: (a, b) => new Date(b.occurred_at) - new Date(a.occurred_at), old: (a, b) => new Date(a.occurred_at) - new Date(b.occurred_at), big: (a, b) => b.amount - a.amount, small: (a, b) => a.amount - b.amount };
function dayLabel(d) {
  const x = new Date(d), t = new Date(); t.setHours(0, 0, 0, 0); x.setHours(0, 0, 0, 0);
  const diff = Math.round((t - x) / 86400000);
  if (diff === 0) return 'النهارده';
  if (diff === 1) return 'امبارح';
  return fmtDate(d);
}
const openGroups = new Set();
function grpKey(r, g) { return g === 'category' ? (r.category || '—') : g === 'vehicle' ? (r.vehicle ? normVeh(r.vehicle) : 'بدون رقم عربية') : g === 'user' ? (people[r.created_by] || '—') : ''; }
function sums(rows) {
  const ok = rows.filter(r => r.status === 'approved' || r._p || r.status === 'pending');
  return { exp: ok.filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0), inc: ok.filter(r => r.kind === 'income').reduce((s, r) => s + +r.amount, 0) };
}
function rowHtml(t) {
  let h = txRow(t);
  if (selMode) h = h.replace('<div class="ic"', `<div class="ck">${selIds.has(t.id) ? '✓' : ''}</div><div class="ic"`).replace('class="tx ', `class="tx ${selIds.has(t.id) ? 'sel ' : ''}`);
  else if (can.approve() && t.status === 'pending' && !t._p) h = `<div class="swipe-wrap" data-sw="${t.id}"><div class="sw-bg"><span>✓ موافقة</span><span>رفض ✗</span></div>${h}</div>`;
  return h;
}
function renderListBody() {
  const box = $('#txList'), all = lastRows.slice().sort(SORTS[$('#fSort').value] || SORTS.new), g = $('#fGroup').value;
  if (!all.length) { box.innerHTML = '<div class="card empty">لا توجد نتائج</div>'; return; }
  if (g === 'none') box.innerHTML = `<div class="card" style="padding:0 14px;margin-top:12px">${all.map(rowHtml).join('')}</div>`;
  else if (g === 'day') {
    const groups = new Map();
    all.forEach(r => { const k = toDateInput(new Date(r.occurred_at)); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    let keys = [...groups.keys()]; if ($('#fSort').value !== 'old') keys.sort().reverse(); else keys.sort();
    box.innerHTML = keys.map(k => {
      const rs = groups.get(k), s = sums(rs);
      return `<div class="day"><span>${dayLabel(rs[0].occurred_at)}${rs.length > 1 ? ' • ' + rs.length + ' حركات' : ''}</span><span>${s.exp ? 'منصرف ' + money(s.exp) : ''}${s.inc ? (s.exp ? ' • ' : '') + 'وارد ' + money(s.inc) : ''}</span></div><div class="card" style="padding:0 14px">${rs.map(rowHtml).join('')}</div>`;
    }).join('');
  } else {
    const groups = new Map();
    all.forEach(r => { const k = grpKey(r, g); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    const tot = sums(all).exp || 1;
    const list = [...groups.entries()].map(([k, rs]) => ({ k, rs, ...sums(rs) })).sort((a, b) => (b.exp + b.inc) - (a.exp + a.inc));
    const icon = k => g === 'category' ? `<div class="ic-tile" style="${catStyle(k)}">${catIcon(k)}</div>` : `<div class="ic-tile" style="background:var(--brand-soft);color:var(--brand);font-weight:800">${g === 'vehicle' ? '🚗' : initials(k)}</div>`;
    box.innerHTML = `<div class="card" style="padding:0 14px;margin-top:12px">${list.map(x => `<div class="grp" data-g="${esc(x.k)}">${icon(x.k)}
      <div class="mid"><b>${esc(x.k)}</b><small>${x.rs.length} حركة${x.exp ? ' • ' + Math.round(x.exp / tot * 100) + '% من المصروف' : ''} ${openGroups.has(g + x.k) ? '▴' : '▾'}</small></div>
      <div class="amt">${x.exp ? '<span class="expense">−' + money(x.exp) + '</span>' : ''}${x.inc ? '<div class="income">+' + money(x.inc) + '</div>' : ''}</div></div>
      ${openGroups.has(g + x.k) ? `<div class="grp-body">${x.rs.map(rowHtml).join('')}</div>` : ''}`).join('')}</div>`;
    $$('.grp', box).forEach(el => el.onclick = () => { const id = g + el.dataset.g; openGroups.has(id) ? openGroups.delete(id) : openGroups.add(id); renderListBody(); });
  }
  bindListRows(box);
}
function bindListRows(box) {
  $$('.tx', box).forEach(el => el.onclick = () => {
    if (el.dataset.swiped) { delete el.dataset.swiped; return; }
    const t = lastRows.find(x => x.id === el.dataset.id); if (!t) return;
    if (selMode) { selIds.has(t.id) ? selIds.delete(t.id) : selIds.add(t.id); renderListBody(); updateSelBar(); return; }
    if (t._p) return editPending(t);
    txDetails(t);
  });
  $$('[data-sw]', box).forEach(bindSwipe);
}
/* ---- swipe to approve / reject (6) ---- */
function bindSwipe(w) {
  const row = $('.tx', w), bg = $('.sw-bg', w);
  let x0 = 0, y0 = 0, dx = 0, horiz = null;
  w.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; horiz = null; row.style.transition = 'none'; }, { passive: true });
  w.addEventListener('touchmove', e => {
    const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
    if (horiz === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) horiz = Math.abs(mx) > Math.abs(my);
    if (!horiz) return;
    e.preventDefault(); dx = mx;
    row.style.transform = `translateX(${dx}px)`;
    bg.style.background = dx > 0 ? 'var(--inc)' : 'var(--exp)';
    bg.style.justifyContent = dx > 0 ? 'flex-end' : 'flex-start';
    bg.children[0].style.display = dx > 0 ? '' : 'none'; bg.children[1].style.display = dx > 0 ? 'none' : '';
  }, { passive: false });
  w.addEventListener('touchend', () => {
    row.style.transition = '';
    if (!horiz) return;
    row.dataset.swiped = 1; setTimeout(() => delete row.dataset.swiped, 400);
    const id = w.dataset.sw;
    if (dx > 90) { row.style.transform = 'translateX(110%)'; setStatus([id], 'approved'); }
    else if (dx < -90) { row.style.transform = ''; const why = prompt('سبب الرفض (اختياري):', ''); if (why !== null) setStatus([id], 'rejected', why); }
    else row.style.transform = '';
  });
}
/* ---- multi-select (4) ---- */
const selRows = () => lastRows.filter(r => selIds.has(r.id));
const partialSel = () => selMode && selIds.size > 0;
const srcRows = () => partialSel() ? selRows() : lastRows;
function updateSelBar() {
  $('#selBar').classList.toggle('hidden', !selMode);
  $('#selBtn').textContent = selMode ? '✕ إلغاء التحديد' : '☑️ تحديد';
  const rs = selRows(), pend = rs.filter(r => r.status === 'pending');
  $('#selCount').textContent = `${rs.length} محددة${rs.length ? ' — ' + money(rs.reduce((s, r) => s + (r.kind === 'expense' ? +r.amount : 0), 0)) + ' ج' : ''}`;
  $('#selOk').classList.toggle('hidden', !(can.approve() && pend.length));
  $('#selNo').classList.toggle('hidden', !(can.approve() && pend.length));
  $('#selXls').classList.toggle('hidden', !can.totals());
}
function setSelMode(on) { selMode = on; selIds.clear(); renderListBody(); updateSelBar(); }
$('#selBtn').onclick = () => setSelMode(!selMode);
$('#selCancel').onclick = () => setSelMode(false);
$('#selAll').onclick = () => { const allOn = lastRows.every(r => selIds.has(r.id)); lastRows.forEach(r => allOn ? selIds.delete(r.id) : selIds.add(r.id)); renderListBody(); updateSelBar(); };
$('#selOk').onclick = async () => { const ids = selRows().filter(r => r.status === 'pending').map(r => r.id); if (!ids.length || !confirm(`موافقة على ${ids.length} حركة؟`)) return; await setStatus(ids, 'approved'); setSelMode(false); };
$('#selNo').onclick = async () => { const ids = selRows().filter(r => r.status === 'pending').map(r => r.id); if (!ids.length) return; const why = prompt(`رفض ${ids.length} حركة — سبب الرفض (اختياري):`, ''); if (why === null) return; await setStatus(ids, 'rejected', why); setSelMode(false); };
$('#selXls').onclick = () => { if (!selIds.size) return toast('حدد حركات الأول'); $('#exportBtn').onclick(); };
$('#selPrint').onclick = () => { if (!selIds.size) return toast('حدد حركات الأول'); outChooser(printList); };
/* ---- filter chips (7) ---- */
const F_IDS = ['fText', 'fVeh', 'fUser', 'fStatus', 'fKind', 'fCat', 'fRc', 'fMin', 'fMax', 'fSort', 'fGroup', 'dFrom', 'dTo'];
function renderChips() {
  const ch = [];
  const add = (label, clear) => ch.push({ label, clear });
  const optTxt = id => $('#' + id).selectedOptions[0]?.textContent || '';
  if (period !== 'this') add(period === 'last' ? 'الشهر الماضي' : `${$('#dFrom').value || '…'} ← ${$('#dTo').value || '…'}`, () => setPeriod('this'));
  if ($('#fText').value.trim()) add('🔍 ' + $('#fText').value.trim(), () => $('#fText').value = '');
  if ($('#fVeh').value.trim()) add('🚗 ' + $('#fVeh').value.trim(), () => $('#fVeh').value = '');
  if ($('#fUser').value) add('👤 ' + optTxt('fUser'), () => $('#fUser').value = '');
  if (!$('#fStatus').classList.contains('hidden') && $('#fStatus').value !== statusDefault) add(optTxt('fStatus'), () => $('#fStatus').value = statusDefault);
  if ($('#fKind').value) add(optTxt('fKind'), () => $('#fKind').value = '');
  if ($('#fCat').value) add('🏷️ ' + $('#fCat').value, () => $('#fCat').value = '');
  if ($('#fRc').value) add('🧾 ' + optTxt('fRc'), () => $('#fRc').value = '');
  if ($('#fMin').value || $('#fMax').value) add(`💰 ${$('#fMin').value || '0'} – ${$('#fMax').value || '∞'}`, () => { $('#fMin').value = ''; $('#fMax').value = ''; });
  const box = $('#fChips');
  box.innerHTML = ch.map((c, i) => `<button class="fchip" data-i="${i}">${esc(c.label)}<i>✕</i></button>`).join('') + (ch.length > 1 ? '<button class="fchip clr" data-i="all">مسح الكل ✕</button>' : '');
  $$('.fchip', box).forEach(b => b.onclick = () => { (b.dataset.i === 'all' ? ch : [ch[+b.dataset.i]]).forEach(c => c.clear()); loadList(); });
}
/* ---- saved searches (9) ---- */
const savedKey = () => 'saved_' + (me?.id || '');
function renderSaved() {
  const list = ls.get(savedKey(), []), box = $('#savedBox');
  box.innerHTML = list.length ? '<span class="muted" style="flex:none;font-size:12px;align-self:center">⭐</span>' + list.map((x, i) => `<button data-s="${i}">${esc(x.name)} <span data-del="${i}" style="color:var(--muted);margin-right:4px">✕</span></button>`).join('') : '';
  $$('[data-s]', box).forEach(b => b.onclick = e => {
    const i = +b.dataset.s;
    if (e.target.dataset.del !== undefined) { if (confirm(`مسح البحث المحفوظ "${list[i].name}"؟`)) { list.splice(i, 1); ls.set(savedKey(), list); renderSaved(); } return; }
    const f = list[i].f; F_IDS.forEach(id => { if (f[id] !== undefined) $('#' + id).value = f[id]; });
    setPeriod(f.period || 'this'); toast('⭐ ' + list[i].name); loadList();
  });
}
$('#saveSearch').onclick = () => {
  const name = prompt('اسم البحث (مثلًا: عربية 1234 الشهر ده):', [$('#fVeh').value, $('#fCat').value, $('#fText').value].filter(Boolean).join(' • '));
  if (!name || !name.trim()) return;
  const f = { period }; F_IDS.forEach(id => f[id] = $('#' + id).value);
  const list = ls.get(savedKey(), []); list.push({ name: name.trim().slice(0, 40), f }); ls.set(savedKey(), list); renderSaved(); toast('اتحفظ ⭐');
};
$('#moreF').onclick = () => { const h = $('#moreBox').classList.toggle('hidden'); $('#moreF').textContent = h ? '⚙️ فلاتر أكتر ▾' : '⚙️ فلاتر أقل ▴'; };
['#fRc', '#fSort', '#fGroup'].forEach(x => $(x).onchange = () => x === '#fRc' ? loadList() : (renderChips(), renderListBody()));
['#fMin', '#fMax'].forEach(x => $(x).oninput = () => { clearTimeout(searchT); searchT = setTimeout(loadList, 500); });
/* ---- duplicate (5) ---- */
function dupTx(t) {
  closeSheet(); go('add'); resetForm();
  const kb = $(`#kindSeg [data-k="${t.kind}"]`); if (kb && !kb.classList.contains('hidden')) kb.click();
  cat = t.category; renderCats();
  $('#amt').value = t.amount; $('#vehicle').value = t.vehicle || ''; $('#note').value = t.note || '';
  if (t.custody_id && openCustodies().some(c => c.id === t.custody_id)) { $('#payFrom').value = t.custody_id; $('#payFrom').dataset.touched = 1; }
  toast('📋 اتنسخت — عدّل اللي محتاجه واضغط حفظ');
}
/* ---- details page (10) ---- */
function txDetails(t) {
  const who = people[t.created_by] || (t.created_by === me.id ? me.full_name : '—');
  const stTxt = t.status === 'approved' ? `<span style="color:var(--inc)">✓ معتمدة</span>` : t.status === 'pending' ? '<span style="color:var(--warn)">⏳ بانتظار الموافقة</span>' : `<span style="color:var(--exp)">✗ مرفوضة${t.reject_reason ? ' — ' + esc(t.reject_reason) : ''}</span>`;
  const line = (k, v) => v ? `<div><span>${k}</span><span>${v}</span></div>` : '';
  const canDup = t.kind === 'expense' || P('add_income');
  const s = sheet(`<div class="row" style="align-items:center;gap:10px"><div class="ic-tile" style="${catStyle(t.category)}">${catIcon(t.category, t.kind)}</div><h3 style="margin:0;flex:1">${esc(t.category || '')}</h3></div>
    <div class="dt-amt amt ${t.kind}">${t.kind === 'income' ? '+' : '−'}${money(t.amount)} <small style="font-size:16px">ج</small></div>
    <div class="dt-rows">
      ${line('الحالة', stTxt)}
      ${line('التاريخ', fmtDT(t.occurred_at))}
      ${line('🚗 العربية', t.vehicle ? esc(t.vehicle) : '')}
      ${line('البيان', t.note ? esc(t.note) : '')}
      ${line('💼 من عهدة', t.custody_id ? esc(custodyName(t.custody_id)) : '')}
      ${line('👤 سجّلها', `${esc(who)}<br><small class="muted">${fmtDT(t.created_at)}</small>`)}
      ${t.approved_by && people[t.approved_by] ? line(t.status === 'rejected' ? 'رفضها' : '✓ اعتمدها', `${esc(people[t.approved_by])}${t.approved_at ? `<br><small class="muted">${fmtDT(t.approved_at)}</small>` : ''}`) : ''}
      ${t.updated_at ? line('آخر تعديل', fmtDT(t.updated_at)) : ''}
    </div>
    <div class="sec-title">🧾 الفاتورة</div>
    ${t.receipt_path ? `<img class="rc-thumb hidden" data-rc="${t.id}" alt="الفاتورة">` : `<p class="muted" style="margin:0">${t.receipt_removed_at ? 'اتراجعت واتمسحت صورتها ' + fmtDT(t.receipt_removed_at) : 'بدون فاتورة'}</p>`}
    ${can.approve() && t.status === 'pending' ? '<div class="apv" style="margin-top:12px"><button class="ok" id="dOk">✓ موافقة</button><button class="no" id="dNo">✗ رفض</button></div>' : ''}
    <div class="row" style="margin-top:12px">
      ${can.editTx(t) ? '<button class="btn sm" id="dEdit" style="margin:0">✏️ تعديل</button>' : ''}
      ${canDup ? '<button class="btn sec sm" id="dDup" style="margin:0">📋 كرّر</button>' : ''}
      <button class="btn sec sm" id="dPrint" style="margin:0">🖨️ طباعة</button>
    </div>
    ${can.admin() ? '<div class="sec-title">📝 سجل التعديلات</div><div id="dHist"><p class="muted">جارٍ التحميل…</p></div>' : ''}
    <button class="btn sec" id="dClose">إغلاق</button>`);
  $('#dClose', s).onclick = closeSheet;
  $('#dPrint', s).onclick = () => outChooser(() => printVoucher(t));
  if ($('#dEdit', s)) $('#dEdit', s).onclick = () => editTx(t);
  if ($('#dDup', s)) $('#dDup', s).onclick = () => dupTx(t);
  const rej = () => { const why = prompt('سبب الرفض (اختياري):', ''); if (why !== null) setStatus([t.id], 'rejected', why); };
  if ($('#dOk', s)) $('#dOk', s).onclick = () => setStatus([t.id], 'approved');
  if ($('#dNo', s)) $('#dNo', s).onclick = rej;
  const acts = can.approve() && t.status === 'pending' ? { ok: () => setStatus([t.id], 'approved'), no: rej } : null;
  attachThumbs(s, [t]).then(() => $$('[data-rcopen]', s).forEach(b => b.onclick = () => openViewer(t, acts)));
  $$('[data-rc]', s).forEach(img => img.onclick = () => openViewer(t, acts));
  if (can.admin() && navigator.onLine) sb.from('audit_log').select('*').eq('tx_id', t.id).order('changed_at', { ascending: false }).then(({ data }) => {
    const b = $('#dHist', s); if (b) b.innerHTML = (data || []).map(auditRow).join('') || '<p class="muted">مفيش تعديلات</p>';
  });
}
let searchT;
$('#fText').oninput = $('#fVeh').oninput = () => { clearTimeout(searchT); searchT = setTimeout(loadList, 350); };
['#fUser', '#fStatus'].forEach(x => $(x).onchange = loadList);

/* ---------- approvals (admin) ---------- */
let pendingRows = [];
async function loadApprovals() {
  if (!can.approve() || !navigator.onLine) return;
  const { data } = await sb.from('transactions').select('*').eq('deleted', false).eq('status', 'pending').order('created_at').limit(200);
  pendingRows = data || [];
  const b = $('#pendBadge'); b.textContent = pendingRows.length; b.classList.toggle('hidden', !pendingRows.length);
  renderCustodyAlert();
  const tp = $('#tPendRow'); if (tp) { tp.classList.toggle('hidden', !pendingRows.length); $('#tPend').textContent = `${pendingRows.length} — ${money(pendingRows.reduce((s, r) => s + (r.kind === 'expense' ? +r.amount : 0), 0))} ج`; tp.onclick = () => go('list'); }
  const box = $('#approvals');
  if (!pendingRows.length) { box.innerHTML = ''; } else renderApprovalCard(box, pendingRows, pendingRows.length);
  if (view === 'home') { renderHomeApprovals(); renderQuickActions(); }
}
function renderApprovalCard(box, rows, total) {
  const tot = pendingRows.filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0);
  const partial = rows.length < total;
  box.innerHTML = `<div class="card" style="border:2px solid var(--warn)">
    <div class="row" style="justify-content:space-between"><b>⏳ بانتظار موافقتك (${total}) — ${money(tot)} ج</b>
    ${partial ? `<button class="linkbtn" data-ap-all style="flex:none">عرض الكل ›</button>` : rows.length > 1 ? '<button class="btn sm" data-ap-every style="flex:none;background:var(--inc)">موافقة على الكل</button>' : ''}</div>
    ${rows.map(r => txRow(r) + (r.receipt_path ? `<img class="rc-thumb hidden" data-rc="${r.id}" alt="الفاتورة">` : '<div class="muted" style="font-size:12px;margin:-4px 0 6px">بدون فاتورة</div>') + `<div class="apv" data-id="${r.id}"><button class="ok">✓ موافقة</button><button class="no">✗ رفض</button></div>`).join('')}</div>`;
  const rejectOne = id => { const why = prompt('سبب الرفض (اختياري):', ''); if (why !== null) setStatus([id], 'rejected', why); };
  const view1 = r => openViewer(r, { ok: () => setStatus([r.id], 'approved'), no: () => rejectOne(r.id) });
  attachThumbs(box, rows).then(() => $$('[data-rcopen]', box).forEach(b => b.onclick = () => view1(rows.find(x => x.id === b.dataset.rcopen))));
  $$('[data-rc]', box).forEach(img => img.onclick = () => view1(rows.find(x => x.id === img.dataset.rc)));
  $$('.apv', box).forEach(el => {
    $('.ok', el).onclick = () => setStatus([el.dataset.id], 'approved');
    $('.no', el).onclick = () => rejectOne(el.dataset.id);
  });
  $$('.tx', box).forEach(el => el.onclick = () => editTx(rows.find(x => x.id === el.dataset.id)));
  const all = $('[data-ap-all]', box); if (all) all.onclick = () => go('list');
  const every = $('[data-ap-every]', box); if (every) every.onclick = () => { if (confirm(`موافقة على ${rows.length} حركة؟`)) setStatus(rows.map(r => r.id), 'approved'); };
}
async function setStatus(ids, status, reason) {
  if (!navigator.onLine) return toast('يحتاج اتصال بالإنترنت');
  const { error } = await sb.from('transactions').update({ status, reject_reason: status === 'rejected' ? (reason || null) : null }).in('id', ids);
  if (error) return toast('خطأ: ' + error.message);
  toast(status === 'approved' ? 'تمت الموافقة ✓' : 'تم الرفض');
  closeSheet(); await loadCustodies(); refreshCurrent(); loadApprovals();
}

/* ---------- edit sheets ---------- */
function sheet(html) {
  const host = $('#sheetHost');
  host.innerHTML = `<div class="sheet-bg"><div class="sheet">${html}</div></div>`;
  const bg = $('.sheet-bg', host);
  bg.onclick = e => { if (e.target === bg) closeSheet(); };
  return $('.sheet', host);
}
const closeSheet = () => $('#sheetHost').innerHTML = '';
function txForm(t) {
  const opts = [...new Set([...cats.map(c => c.name), t.category].filter(Boolean))].map(n => `<option ${n === t.category ? 'selected' : ''}>${esc(n)}</option>`).join('');
  return `<div class="seg" id="eKind"><button type="button" data-k="expense" class="exp ${t.kind === 'expense' ? 'on' : ''}">مصروف</button><button type="button" data-k="income" class="inc ${t.kind === 'income' ? 'on' : ''}">وارد</button></div>
    <label class="f">المبلغ</label><input class="in amount" id="eAmt" inputmode="decimal" value="${t.amount}">
    <label class="f">البند</label><select class="in" id="eCat">${opts}</select>
    <label class="f">🚗 رقم السيارة</label><input class="in" id="eVeh" list="vehDl" autocomplete="off" value="${esc(t.vehicle || '')}">
    <div id="ePayBox"><label class="f">الدفع من</label><select class="in" id="ePay"></select></div>
    <label class="f">البيان</label><textarea class="in" id="eNote" rows="2">${esc(t.note || '')}</textarea>
    <label class="f">التاريخ والوقت</label><input class="in" id="eWhen" type="datetime-local" value="${toLocalInput(new Date(t.occurred_at))}">`;
}
function readTxForm(s) {
  const k = $('#eKind .on', s).dataset.k;
  const amount = parseAmount($('#eAmt', s).value);
  if (!amount) { toast('المبلغ غير صحيح'); return null; }
  return { kind: k, amount, category: $('#eCat', s).value, note: $('#eNote', s).value.trim() || null, vehicle: normVeh($('#eVeh', s).value) || null, occurred_at: new Date($('#eWhen', s).value).toISOString(),
    custody_id: k === 'expense' && $('#ePay', s).value ? $('#ePay', s).value : null };
}
function bindKindSeg(s, t) {
  const has = renderPayFrom($('#ePay', s), t.custody_id ?? '');
  const sync = () => $('#ePayBox', s).classList.toggle('hidden', !(has && $('#eKind .on', s).dataset.k === 'expense'));
  $$('#eKind button', s).forEach(b => b.onclick = () => { $$('#eKind button', s).forEach(x => x.classList.toggle('on', x === b)); sync(); });
  sync();
}
function editTx(t) {
  const s = sheet(`<h3>تعديل حركة</h3>
    <div class="sec-title" style="margin-top:0">🧾 الفاتورة</div>
    ${t.receipt_path ? `<img class="rc-thumb hidden" data-rc="${t.id}" alt="الفاتورة">` + (can.admin() ? '<button type="button" class="linkbtn" id="eRcDel" style="color:var(--exp);margin-bottom:8px">🗑️ مسح صورة الفاتورة</button>' : '') : `<p class="muted" style="margin:0 0 6px">${t.receipt_removed_at ? 'الفاتورة اتراجعت واتمسحت صورتها ' + fmtDT(t.receipt_removed_at) : 'بدون فاتورة'}</p>`}
    <div class="row"><button type="button" class="btn sec sm" id="eRcCam">📷 ${t.receipt_path ? 'تصوير بديلة' : 'تصوير'}</button><button type="button" class="btn sec sm" id="eRcLib">🖼️ من الموبايل</button></div>
    <input type="file" id="eRcCamIn" accept="image/*" capture="environment" class="hidden"><input type="file" id="eRcLibIn" accept="image/*,application/pdf" class="hidden">
    ${txForm(t)}
    <p class="muted">أضيفت بواسطة ${esc(people[t.created_by] || (t.created_by === me.id ? me.full_name : '—'))} في ${fmtDT(t.created_at)}${t.updated_at ? '<br>آخر تعديل: ' + fmtDT(t.updated_at) : ''}</p>
    ${t.status === 'pending' ? '<p class="st pending">⏳ بانتظار الموافقة</p>' : t.status === 'rejected' ? '<p class="st rejected">✗ مرفوضة' + (t.reject_reason ? ': ' + esc(t.reject_reason) : '') + '</p>' : t.approved_by && people[t.approved_by] ? '<p class="muted">✓ اعتمدها ' + esc(people[t.approved_by]) + ' ' + fmtDT(t.approved_at) + '</p>' : ''}
    ${can.approve() && t.status !== 'approved' ? '<div class="apv"><button class="ok" id="eAp">✓ موافقة</button>' + (t.status === 'pending' ? '<button class="no" id="eRj">✗ رفض</button>' : '') + '</div>' : ''}
    <button class="btn" id="eSave">حفظ التعديل</button>
    ${can.admin() ? '<button class="btn sec" id="eHist">سجل تعديلات هذه الحركة</button><div id="eHistBox"></div>' : ''}
    <button class="btn sec" id="ePrint">🖨️ طباعة / PDF ${t.kind === 'income' ? 'إيصال' : 'إذن صرف'}</button>
    <button class="btn red" id="eDel">حذف الحركة</button>
    <button class="btn sec" id="eClose">إغلاق</button>`);
  bindKindSeg(s, t);
  $('#ePrint', s).onclick = () => outChooser(() => printVoucher(t));
  $('#eClose', s).onclick = closeSheet;
  attachThumbs(s, [t]).then(() => $$('[data-rcopen]', s).forEach(b => b.onclick = () => openViewer(t)));
  $$('[data-rc]', s).forEach(img => img.onclick = () => openViewer(t));
  const eRc = async e => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    if (!navigator.onLine) return toast('رفع الفاتورة يحتاج اتصال بالإنترنت');
    try {
      toast('جارٍ رفع الفاتورة…');
      const path = await uploadReceipt(t.id, await compressImage(f));
      const { error } = await sb.from('transactions').update({ receipt_path: path }).eq('id', t.id);
      if (error) throw error;
      delete signed[path]; toast('تم حفظ الفاتورة ✓'); closeSheet(); refreshCurrent(); loadApprovals();
    } catch (err) { toast('خطأ: ' + err.message); }
  };
  if ($('#eRcDel', s)) $('#eRcDel', s).onclick = async () => {
    if (!confirm('مسح صورة الفاتورة نهائيًا؟')) return;
    try { await removeReceipts([t]); toast('تم مسح الصورة'); closeSheet(); refreshCurrent(); } catch (e) { toast('خطأ: ' + e.message); }
  };
  $('#eRcCam', s).onclick = () => $('#eRcCamIn', s).click(); $('#eRcLib', s).onclick = () => $('#eRcLibIn', s).click();
  $('#eRcCamIn', s).onchange = eRc; $('#eRcLibIn', s).onchange = eRc;
  if ($('#eAp', s)) $('#eAp', s).onclick = () => setStatus([t.id], 'approved');
  if ($('#eRj', s)) $('#eRj', s).onclick = () => { const why = prompt('سبب الرفض (اختياري):', ''); if (why !== null) setStatus([t.id], 'rejected', why); };
  $('#eSave', s).onclick = async () => {
    if (!navigator.onLine) return toast('التعديل يحتاج اتصال بالإنترنت');
    const v = readTxForm(s); if (!v) return;
    const { error } = await sb.from('transactions').update(v).eq('id', t.id);
    if (error) return toast('خطأ: ' + error.message);
    toast(can.approve() || P('auto_approve') ? 'تم التعديل ✓' : 'تم التعديل — بانتظار موافقة المدير'); closeSheet(); await loadCustodies(); refreshCurrent();
  };
  $('#eDel', s).onclick = async () => {
    if (!navigator.onLine) return toast('الحذف يحتاج اتصال بالإنترنت');
    if (!confirm('حذف هذه الحركة؟ (تبقى محفوظة في سجل التعديلات)')) return;
    const { error } = await sb.from('transactions').update({ deleted: true }).eq('id', t.id);
    if (error) return toast('خطأ: ' + error.message);
    toast('تم الحذف'); closeSheet(); refreshCurrent();
  };
  if ($('#eHist', s)) $('#eHist', s).onclick = async () => {
    const { data } = await sb.from('audit_log').select('*').eq('tx_id', t.id).order('changed_at', { ascending: false });
    $('#eHistBox', s).innerHTML = (data || []).map(auditRow).join('') || '<p class="muted">لا يوجد</p>';
  };
}
function editPending(t) {
  const s = sheet(`<h3>حركة لم تُرفع بعد</h3>${txForm(t)}
    <button class="btn" id="eSave">حفظ</button><button class="btn red" id="eDel">إلغاء الحركة</button><button class="btn sec" id="eClose">إغلاق</button>`);
  bindKindSeg(s, t);
  $('#eClose', s).onclick = closeSheet;
  $('#eSave', s).onclick = () => { const v = readTxForm(s); if (!v) return; setQueue(queue().map(x => x.id === t.id ? { ...x, ...v } : x)); closeSheet(); refreshCurrent(); flush(); };
  $('#eDel', s).onclick = () => { if (!confirm('إلغاء هذه الحركة؟')) return; setQueue(queue().filter(x => x.id !== t.id)); closeSheet(); refreshCurrent(); };
}
function auditRow(a) {
  const o = a.old_data || {}, n = a.new_data || {};
  const fields = { kind: 'النوع', amount: 'المبلغ', category: 'البند', note: 'البيان', occurred_at: 'التاريخ' };
  const fv = (k, v) => k === 'occurred_at' && v ? fmtDT(v) : k === 'kind' ? (v === 'income' ? 'وارد' : 'مصروف') : (v ?? '—');
  let det = '';
  if (a.action === 'تعديل') det = Object.keys(fields).filter(k => String(o[k]) !== String(n[k])).map(k => `${fields[k]}: ${esc(fv(k, o[k]))} ← ${esc(fv(k, n[k]))}`).join('<br>');
  else if (/عهدة/.test(a.action)) det = `${esc(n.holder || '')} — ${money(n.amount)} ج${a.action === 'تسوية عهدة' ? ' • مرتجع ' + money(n.returned_amount) : ''}`;
  else det = `${n.kind === 'income' ? 'وارد' : 'مصروف'} ${money(n.amount)} — ${esc(n.category || '')}`;
  return `<div class="audit"><b>${esc(a.action)}</b> • ${esc(people[a.changed_by] || '')} • <span class="muted">${fmtDT(a.changed_at)}</span><div>${det}</div></div>`;
}

/* ---------- printing ---------- */
const ST_AR = { approved: 'معتمدة', pending: 'بانتظار الموافقة', rejected: 'مرفوضة' };
let outMode = 'print';
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const loadScript = src => new Promise((res, rej) => { if ([...document.scripts].some(x => x.src === src && x.dataset.ok)) return res(); const sc = document.createElement('script'); sc.src = src; sc.onload = () => { sc.dataset.ok = 1; res(); }; sc.onerror = () => rej(new Error('تعذّر تحميل أداة PDF — اتأكد من النت')); document.head.appendChild(sc); });
const repHead = (title, sub) => `<div class="p-head"><img src="icon-192.png" alt=""><div><h1>${esc(title)}</h1><div class="meta">${sub ? esc(sub) + ' • ' : ''}حسابات المركبات • طُبع بواسطة ${esc(me?.full_name || '')} • ${fmtDT(new Date())}</div></div></div>`;
async function imgsReady(root) { await Promise.all($$('img', root).map(i => i.complete && i.naturalWidth ? 0 : new Promise(r => { i.onload = i.onerror = r; }))); }
async function printDoc(title, sub, body) {
  // installed app on a phone can't open the print dialog -> build a PDF and open the share sheet (it has Print)
  if (outMode === 'pdf' || isStandalone() || isIOS()) return makePdf(title, sub, body, outMode !== 'pdf');
  let a = $('#printArea'); if (!a) { a = document.createElement('div'); a.id = 'printArea'; a.className = 'rep'; document.body.appendChild(a); }
  a.innerHTML = repHead(title, sub) + body;
  await imgsReady(a);
  setTimeout(() => window.print(), 150);
}
window.addEventListener('afterprint', () => { const a = $('#printArea'); if (a) a.innerHTML = ''; });
async function makePdf(title, sub, body, forPrint) {
  toast('جارٍ تجهيز ملف PDF…');
  await Promise.all([loadScript('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'), loadScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js')]);
  const st = document.createElement('div'); st.id = 'pdfStage'; st.className = 'rep';
  st.innerHTML = repHead(title, sub) + body;
  document.body.appendChild(st);
  try {
    await imgsReady(st);
    const W = st.offsetWidth, pageH = Math.floor(W * 297 / 210);
    const top0 = st.getBoundingClientRect().top;
    // cut pages only between rows / blocks, never through them
    const cuts = [...new Set($$('tr, h2, .kv, .sign, p, .p-head, img', st).map(e => Math.round(e.getBoundingClientRect().top - top0)))].sort((a, b) => a - b);
    const total = st.scrollHeight, pages = [];
    let y = 0;
    const M = 40; // top/bottom margin on continuation pages
    while (y < total - 2) {
      let end = y + pageH - (pages.length ? 2 * M : M);
      if (end < total) { const c = cuts.filter(v => v > y + 80 && v <= end).pop(); if (c) end = c; }
      pages.push([y, Math.min(end, total)]); y = end;
    }
    const canvas = await html2canvas(st, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
    const k = canvas.width / W;
    const pdf = new jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    pages.forEach(([a, b], i) => {
      const c = document.createElement('canvas'); c.width = canvas.width; c.height = Math.round(pageH * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      const dy = i ? Math.round(M * k) : 0;
      g.drawImage(canvas, 0, Math.round(a * k), canvas.width, Math.round((b - a) * k), 0, dy, canvas.width, Math.round((b - a) * k));
      if (i) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297);
      pdf.setFontSize(8); pdf.setTextColor(150); pdf.text(`${i + 1} / ${pages.length}`, 105, 292, { align: 'center' });
    });
    const name = `${title.replace(/[\\/:*?"<>|]/g, '-')} ${toDateInput(new Date())}.pdf`;
    const file = new File([pdf.output('blob')], name, { type: 'application/pdf' });
    window.__lastPdf = file;
    if (navigator.maxTouchPoints > 0 && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const u = URL.createObjectURL(file);
    if (forPrint) { window.open(u, '_blank'); }
    else { const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
    setTimeout(() => URL.revokeObjectURL(u), 120000);
  } catch (e) { toast('خطأ: ' + e.message); }
  finally { st.remove(); }
}
// one button -> choose print or PDF
function outChooser(fn) {
  const mobile = isStandalone() || isIOS();
  const s = sheet(`<h3>طباعة / PDF</h3>
    <button class="btn" id="oPrint">🖨️ طباعة</button>
    <button class="btn sec" id="oPdf">📄 حفظ أو مشاركة PDF</button>
    <button class="btn sec" id="oX">إلغاء</button>
    ${mobile ? '<p class="muted center" style="margin-top:10px">على الموبايل بيتعمل ملف PDF وتفتح شاشة المشاركة — منها تختار "طباعة" أو تحفظه في الملفات أو تبعته واتساب.</p>' : ''}`);
  $('#oX', s).onclick = closeSheet;
  $('#oPrint', s).onclick = () => { closeSheet(); outMode = 'print'; fn(); };
  $('#oPdf', s).onclick = () => { closeSheet(); outMode = 'pdf'; fn(); };
}
const signRow = (...who) => `<div class="sign">${who.map(w => `<div>${w}</div>`).join('')}</div>`;
function periodLabel(from, to) { return `من ${toDateInput(from)} إلى ${toDateInput(new Date(to - 86400000))}`; }

$('#printListBtn').onclick = () => outChooser(printList);
async function printList() {
  const { from, to } = range();
  const rows = srcRows().filter(r => !r._p).slice().sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at));
  if (!rows.length) return toast('مفيش حركات للطباعة');
  const fk = $('#fKind').value, fc = $('#fCat').value, fu = $('#fUser').value, fv = $('#fVeh').value.trim(), ft = $('#fText').value.trim(), fs = $('#fStatus').value;
  const running = !fk && !fc && !fu && !fv && !ft && fs === 'approved' && can.totals() && !partialSel() && !$('#fRc').value && !$('#fMin').value && !$('#fMax').value;
  let opening = 0;
  if (running && navigator.onLine) { const { data: b } = await sb.rpc('balance_summary', { p_to: from.toISOString() }); if (b?.[0]) opening = +b[0].balance; }
  const filters = [fk && (fk === 'income' ? 'وارد فقط' : 'مصروفات فقط'), fc && 'البند: ' + fc, fu && 'الحساب: ' + (people[fu] || ''), fv && 'السيارة: ' + fv, ft && 'بحث: ' + ft, fs !== 'all' && 'الحالة: ' + (ST_AR[fs] || '')].filter(Boolean).join(' • ');
  let bal = opening;
  const ok = rows.filter(r => r.status === 'approved');
  const inc = ok.filter(r => r.kind === 'income').reduce((x, r) => x + +r.amount, 0), exp = ok.filter(r => r.kind === 'expense').reduce((x, r) => x + +r.amount, 0);
  const trs = rows.map((r, i) => {
    if (r.status === 'approved') bal += r.kind === 'income' ? +r.amount : -r.amount;
    return `<tr><td>${i + 1}</td><td class="num">${toDateInput(new Date(r.occurred_at))}</td><td>${esc(r.category || '')}</td><td>${esc(r.vehicle || '')}</td><td>${esc(r.note || '')}${r.custody_id ? '<br><small>من عهدة ' + esc(custodyName(r.custody_id)) + '</small>' : ''}</td><td>${esc(people[r.created_by] || '')}</td><td>${r.status === 'approved' ? '' : ST_AR[r.status]}</td><td class="num">${r.kind === 'income' ? money(r.amount) : ''}</td><td class="num">${r.kind === 'expense' ? money(r.amount) : ''}</td>${running ? `<td class="num">${money(bal)}</td>` : ''}</tr>`;
  }).join('');
  const byCat = {}; ok.filter(r => r.kind === 'expense').forEach(r => { byCat[r.category || '—'] = (byCat[r.category || '—'] || 0) + +r.amount; });
  const byVeh = {}; ok.filter(r => r.kind === 'expense' && r.vehicle).forEach(r => { const k = normVeh(r.vehicle); byVeh[k] = (byVeh[k] || 0) + +r.amount; });
  const sumTable = (obj, h) => Object.keys(obj).length ? `<table><thead><tr><th>${h}</th><th>إجمالي المصروف</th><th>النسبة</th></tr></thead><tbody>${Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${money(v)}</td><td class="num">${exp ? Math.round(v / exp * 100) : 0}%</td></tr>`).join('')}</tbody></table>` : '';
  await printDoc('تقرير الحركات', periodLabel(from, to), `
    ${filters ? `<p class="note" style="margin-top:0">الفلاتر: ${esc(filters)}</p>` : ''}
    ${can.totals() ? `<div class="kv">${running ? `<div><small>رصيد أول المدة</small><b>${money(opening)}</b></div>` : ''}<div><small>إجمالي الوارد (معتمد)</small><b>${money(inc)}</b></div><div><small>إجمالي المصروف (معتمد)</small><b>${money(exp)}</b></div>${running ? `<div><small>رصيد آخر المدة</small><b>${money(opening + inc - exp)}</b></div>` : `<div><small>الصافي</small><b>${money(inc - exp)}</b></div>`}</div>` : ''}
    <h2>تفاصيل الحركات (${rows.length})</h2>
    <table><thead><tr><th>#</th><th>التاريخ</th><th>البند</th><th>السيارة</th><th>البيان</th><th>الحساب</th><th>الحالة</th><th>وارد</th><th>منصرف</th>${running ? '<th>الرصيد</th>' : ''}</tr></thead><tbody>${trs}
    <tr class="tot"><td colspan="7">الإجمالي (المعتمد)</td><td class="num">${money(inc)}</td><td class="num">${money(exp)}</td>${running ? `<td class="num">${money(bal)}</td>` : ''}</tr></tbody></table>
    ${can.totals() && Object.keys(byCat).length ? '<h2>ملخص المصروفات حسب البند</h2>' + sumTable(byCat, 'البند') : ''}
    ${can.totals() && Object.keys(byVeh).length ? '<h2>ملخص المصروفات حسب السيارة</h2>' + sumTable(byVeh, 'رقم السيارة') : ''}
    ${signRow('المُعِد', 'المراجع', 'المدير')}`);
};

$('#printCashBtn').onclick = () => outChooser(printCash);
async function printCash() {
  const c = ls.get('cash', null);
  if (!c) return toast('افتح صفحة الخزنة وهي متصلة الأول');
  const open = openCustodies();
  const ms = c.months || [];
  await printDoc('تقرير الخزنة', 'حتى ' + fmtDT(c.at), `
    <div class="kv"><div><small>النقدية في الخزنة</small><b>${money(c.cash)}</b></div><div><small>مع الأفراد (عهد)</small><b>${money(c.custody_out)}</b></div><div><small>بانتظار الموافقة</small><b>${money(pendingRows.filter(r => r.kind === 'expense').reduce((x, r) => x + +r.amount, 0))}</b></div>
    <div><small>إجمالي الوارد</small><b>${money(c.total_income)}</b></div><div><small>إجمالي المصروفات</small><b>${money(c.total_expense)}</b></div><div><small>رصيد أول الشهر</small><b>${money(c.mOpen)}</b></div></div>
    <h2>الشهر الحالي</h2>
    <table><thead><tr><th>رصيد أول الشهر</th><th>وارد الشهر</th><th>مصروفات الشهر</th><th>الرصيد الحالي</th></tr></thead><tbody><tr><td class="num">${money(c.mOpen)}</td><td class="num">${money(c.mInc)}</td><td class="num">${money(c.mExp)}</td><td class="num">${money(c.cash)}</td></tr></tbody></table>
    <h2>المصروفات آخر 6 شهور</h2>
    <table><thead><tr><th>الشهر</th><th>من الخزنة</th><th>من العهد</th><th>الإجمالي</th></tr></thead><tbody>${ms.map(x => `<tr><td>${MONTHS_AR[x.m]} ${x.y}</td><td class="num">${money(x.t)}</td><td class="num">${money(x.c)}</td><td class="num">${money(x.t + x.c)}</td></tr>`).join('')}</tbody></table>
    <h2>العهد المفتوحة (${open.length})</h2>
    ${open.length ? `<table><thead><tr><th>المستلم</th><th>التاريخ</th><th>المبلغ</th><th>صرف (معتمد)</th><th>بانتظار</th><th>المتبقي</th><th>منذ</th></tr></thead><tbody>${open.map(x => `<tr><td>${esc(x.holder)}</td><td class="num">${toDateInput(new Date(x.given_at))}</td><td class="num">${money(x.amount)}</td><td class="num">${money(x.spent)}</td><td class="num">${money(x.pending)}</td><td class="num">${money(x.remaining)}</td><td>${daysSince(x.given_at)} يوم</td></tr>`).join('')}</tbody></table>` : '<p>لا توجد عهد مفتوحة</p>'}
    ${signRow('أمين الخزنة', 'المراجع', 'المدير')}`);
};

async function printCustody(c, txs) {
  await printDoc('كشف عهدة: ' + c.holder, (c.status === 'open' ? 'مفتوحة' : 'مُسوّاة') + ' • ' + toDateInput(new Date(c.given_at)), `
    <div class="kv"><div><small>المبلغ المستلم</small><b>${money(c.amount)}</b></div><div><small>المصروف (معتمد)</small><b>${money(c.spent)}</b></div><div><small>${c.status === 'open' ? 'المتبقي' : 'الفرق'}</small><b>${money(c.remaining)}</b></div></div>
    ${c.note ? `<p>ملاحظة: ${esc(c.note)}</p>` : ''}${c.status === 'closed' ? `<p>سُوّيت ${fmtDT(c.closed_at)} • المرتجع للخزنة ${money(c.returned_amount)}${c.close_note ? ' • ' + esc(c.close_note) : ''}</p>` : ''}
    <h2>المصروفات من العهدة (${txs.length})</h2>
    <table><thead><tr><th>#</th><th>التاريخ</th><th>البند</th><th>السيارة</th><th>البيان</th><th>الحالة</th><th>المبلغ</th></tr></thead><tbody>
    ${txs.map((r, i) => `<tr><td>${i + 1}</td><td class="num">${toDateInput(new Date(r.occurred_at))}</td><td>${esc(r.category || '')}</td><td>${esc(r.vehicle || '')}</td><td>${esc(r.note || '')}</td><td>${ST_AR[r.status] || ''}</td><td class="num">${money(r.amount)}</td></tr>`).join('')}
    <tr class="tot"><td colspan="6">الإجمالي المعتمد</td><td class="num">${money(c.spent)}</td></tr></tbody></table>
    ${signRow('المستلم: ' + esc(c.holder), 'أمين الخزنة', 'المدير')}`);
}

async function printVoucher(t) {
  let img = '';
  if (t.receipt_path && !t.receipt_path.endsWith('.pdf')) { try { img = `<h2>صورة الفاتورة</h2><img class="rcimg" crossorigin="anonymous" src="${await receiptUrl(t.receipt_path)}" alt="">`; } catch {} }
  await printDoc(t.kind === 'income' ? 'إيصال وارد' : 'إذن صرف', 'رقم ' + t.id.slice(0, 8).toUpperCase(), `
    <table><tbody>
      <tr><th style="width:30%">المبلغ</th><td><b style="font-size:14pt">${money(t.amount)} جنيه</b></td></tr>
      <tr><th>البند</th><td>${esc(t.category || '')}</td></tr>
      <tr><th>رقم السيارة</th><td>${esc(t.vehicle || '—')}</td></tr>
      <tr><th>البيان</th><td>${esc(t.note || '—')}</td></tr>
      <tr><th>التاريخ</th><td>${fmtDT(t.occurred_at)}</td></tr>
      <tr><th>الدفع من</th><td>${t.custody_id ? 'عهدة ' + esc(custodyName(t.custody_id)) : 'الخزنة'}</td></tr>
      <tr><th>سجّلها</th><td>${esc(people[t.created_by] || '')}</td></tr>
      <tr><th>الحالة</th><td>${ST_AR[t.status] || ''}${t.approved_by && people[t.approved_by] ? ' — اعتمدها ' + esc(people[t.approved_by]) + ' ' + fmtDT(t.approved_at) : ''}${t.reject_reason ? ' — ' + esc(t.reject_reason) : ''}</td></tr>
    </tbody></table>
    ${img}
    ${signRow('المستلم', 'المحاسب', 'المدير')}`);
}

/* ---------- export ---------- */
$('#exportBtn').onclick = async () => {
  if (!navigator.onLine) return toast('التصدير يحتاج اتصال');
  if (!window.XLSX) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
  const { from, to } = range();
  const fk = $('#fKind').value, fc = $('#fCat').value;
  const rows = srcRows().filter(r => !r._p).slice().sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at));
  let opening = 0;
  const { data: b } = await sb.rpc('balance_summary', { p_to: from.toISOString() });
  if (b && b[0]) opening = +b[0].balance;
  const fsx = $('#fStatus').value, running = !fk && !fc && !$('#fUser').value && !$('#fText').value.trim() && fsx === 'approved' && !partialSel() && !$('#fVeh').value.trim() && !$('#fRc').value && !$('#fMin').value && !$('#fMax').value;
  let bal = opening;
  const head = ['التاريخ', 'الوقت', 'النوع', 'البند', 'رقم السيارة', 'البيان', 'وارد', 'منصرف'].concat(running ? ['الرصيد'] : []).concat(['من عهدة', 'الحساب (أضيف بواسطة)', 'الحالة', 'اعتمد بواسطة', 'فاتورة']);
  const data = [head];
  if (running) data.push(['', '', '', 'رصيد أول المدة', '', '', '', '', opening, '', '', '', '']);
  rows.forEach(r => {
    const d = new Date(r.occurred_at);
    if (r.status === 'approved') bal += r.kind === 'income' ? +r.amount : -r.amount;
    const line = [toDateInput(d), `${pad(d.getHours())}:${pad(d.getMinutes())}`, r.kind === 'income' ? 'وارد' : 'مصروف', r.category || '', r.vehicle || '', r.note || '',
      r.kind === 'income' ? +r.amount : '', r.kind === 'expense' ? +r.amount : ''];
    if (running) line.push(Math.round(bal * 100) / 100);
    line.push(r.custody_id ? custodyName(r.custody_id) : '', people[r.created_by] || '', { approved: 'معتمدة', pending: 'بانتظار الموافقة', rejected: 'مرفوضة' }[r.status] || '', people[r.approved_by] || '', r.receipt_path ? 'نعم' : r.receipt_removed_at ? 'اتراجعت واتمسحت' : '');
    data.push(line);
  });
  const inc = rows.filter(r => r.kind === 'income' && r.status === 'approved').reduce((s, r) => s + +r.amount, 0);
  const exp = rows.filter(r => r.kind === 'expense' && r.status === 'approved').reduce((s, r) => s + +r.amount, 0);
  data.push([]); data.push(['', '', '', 'الإجمالي', '', '', inc, exp].concat(running ? [Math.round(bal * 100) / 100] : []));
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 12 }, { wch: 7 }, { wch: 8 }, { wch: 16 }, { wch: 14 }, { wch: 40 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 14 }, { wch: 16 }];
  // summary by category
  const byCat = {};
  rows.filter(r => r.status === 'approved').forEach(r => { const k = r.category || '—'; byCat[k] = byCat[k] || { inc: 0, exp: 0, n: 0 }; byCat[k][r.kind === 'income' ? 'inc' : 'exp'] += +r.amount; byCat[k].n++; });
  const sData = [['البند', 'عدد الحركات', 'وارد', 'منصرف']].concat(Object.entries(byCat).sort((a, b) => b[1].exp - a[1].exp).map(([k, v]) => [k, v.n, v.inc || '', v.exp || '']));
  sData.push([]); sData.push(['الفترة', `${toDateInput(from)} → ${toDateInput(new Date(to - 86400000))}`]);
  sData.push(['رصيد أول المدة', opening]); sData.push(['إجمالي الوارد', inc]); sData.push(['إجمالي المنصرف', exp]); sData.push(['رصيد آخر المدة', Math.round((opening + inc - exp) * 100) / 100]);
  const ws2 = XLSX.utils.aoa_to_sheet(sData); ws2['!cols'] = [{ wch: 20 }, { wch: 22 }, { wch: 12 }, { wch: 12 }];
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'الحركات');
  XLSX.utils.book_append_sheet(wb, ws2, 'ملخص البنود');
  const byVeh = {};
  rows.filter(r => r.status === 'approved' && r.kind === 'expense' && r.vehicle).forEach(r => { const k = normVeh(r.vehicle); byVeh[k] = byVeh[k] || { n: 0, exp: 0, cats: {} }; byVeh[k].n++; byVeh[k].exp += +r.amount; byVeh[k].cats[r.category] = (byVeh[k].cats[r.category] || 0) + +r.amount; });
  if (Object.keys(byVeh).length) {
    const vData = [['رقم السيارة', 'عدد الحركات', 'إجمالي المصروف', 'أكبر بند']].concat(Object.entries(byVeh).sort((a, b) => b[1].exp - a[1].exp)
      .map(([k, v]) => { const top = Object.entries(v.cats).sort((a, b) => b[1] - a[1])[0]; return [k, v.n, v.exp, top ? `${top[0]} (${money(top[1])})` : '']; }));
    const ws3 = XLSX.utils.aoa_to_sheet(vData); ws3['!cols'] = [{ wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 26 }];
    XLSX.utils.book_append_sheet(wb, ws3, 'ملخص السيارات');
  }
  const name = `حسابات_المركبات_${toDateInput(from)}_${toDateInput(new Date(to - 86400000))}.xlsx`;
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const file = new File([out], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (navigator.maxTouchPoints > 0 && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
};

/* ---------- SETTINGS ---------- */
async function loadSettings() {
  applyPerms();
  const avail = await bioAvailable();
  $('#bioToggle').checked = !!ls.get('bio', null);
  $('#bioToggle').disabled = !avail;
  $('#bioNote').textContent = avail ? 'عند التفعيل يُطلب Face ID / البصمة عند فتح التطبيق.' : 'هذا الجهاز أو المتصفح لا يدعم البصمة هنا.';
  $('#alertDays').value = alertDays;
  $('#autoLock').value = String(lockMins());
  $('#autoLockRow').classList.toggle('hidden', !avail);
  $('#autoLockNote').textContent = ls.get('bio', null) ? 'يطلب Face ID تاني' : 'فعّل Face ID الأول عشان يشتغل';
  if (can.admin()) { loadTelegram(); loadReceiptStats(); if (navigator.onLine) loadLoginsPreview(); }
  if (can.admin() && navigator.onLine) { loadUsers(); renderCatsAdmin(); }
}
$('#bioToggle').onchange = async e => {
  if (e.target.checked) {
    try { await bioEnable(); toast('تم تفعيل القفل بالبصمة ✓'); loadSettings(); }
    catch (err) { e.target.checked = false; toast('لم يتم التفعيل'); }
  } else { ls.del('bio'); toast('تم إيقاف القفل بالبصمة'); loadSettings(); }
};
$('#logoutBtn').onclick = logout;
const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0);
async function loadReceiptStats() {
  if (!navigator.onLine) return;
  const { data, error } = await sb.rpc('receipt_stats');
  if (error || !data?.[0]) { $('#rcStats').textContent = error ? error.message : ''; return; }
  const st = data[0], pct = Math.min(100, (st.bytes / 1073741824) * 100);
  $('#rcStats').innerHTML = `<b>${st.files}</b> صورة — <b>${mb(st.bytes)} ميجا</b> من 1024 ميجا المجانية (${pct.toFixed(1)}%)<br>منهم ${st.approved_files} صورة لحركات معتمدة (${mb(st.approved_bytes)} ميجا)`;
  $('#rcBar').style.width = Math.max(pct, 0.5) + '%';
  $('#rcBar').style.background = pct > 80 ? 'var(--exp)' : pct > 60 ? 'var(--warn)' : 'var(--brand2)';
}
$('#rcClean').onclick = async () => {
  if (!navigator.onLine) return toast('يحتاج اتصال بالإنترنت');
  const days = +$('#rcAge').value;
  let q = sb.from('transactions').select('id,receipt_path').eq('status', 'approved').not('receipt_path', 'is', null).limit(2000);
  if (days) q = q.lt('occurred_at', new Date(Date.now() - days * 86400000).toISOString());
  const { data, error } = await q;
  if (error) return toast(error.message);
  if (!data.length) return toast('مفيش صور تتمسح بالشرط ده');
  if (!confirm(`هيتم مسح ${data.length} صورة فاتورة نهائيًا (الحركات نفسها هتفضل). متأكد؟`)) return;
  try { const n = await removeReceipts(data); toast(`تم مسح ${n} صورة ✓`); loadReceiptStats(); }
  catch (e) { toast('خطأ: ' + e.message); }
};
$('#alertDays').onchange = async e => {
  const v = Math.max(1, parseInt(e.target.value) || 3);
  const { error } = await sb.from('app_settings').upsert({ k: 'custody_alert_days', v: String(v) });
  if (error) return toast(error.message);
  alertDays = v; ls.set('alertDays', v); renderCustodyAlert(); toast('تم الحفظ ✓');
};
$('#syncNowBtn').onclick = async () => { await flush(); await loadCats(); renderCats(); toast(queue().length ? 'ما زالت هناك حركات معلّقة' : 'تمت المزامنة ✓'); };
$('#chPassBtn').onclick = () => {
  const s = sheet(`<h3>تغيير كلمة المرور</h3><form id="pf"><input type="text" name="username" autocomplete="username" value="${esc(me.username)}" class="hidden">
    <label class="f">كلمة المرور الجديدة</label><input class="in" id="np" type="password" autocomplete="new-password" style="direction:ltr">
    <button class="btn" type="submit">حفظ</button><button class="btn sec" type="button" id="pc">إلغاء</button></form>`);
  $('#pc', s).onclick = closeSheet;
  $('#pf', s).onsubmit = async ev => {
    ev.preventDefault(); const p = cleanPass($('#np', s).value);
    if (p.length < 6) return toast('6 أحرف على الأقل');
    const { error } = await sb.auth.updateUser({ password: p });
    if (error) return toast('خطأ: ' + error.message);
    toast('تم تغيير كلمة المرور ✓'); closeSheet();
  };
};
let usersCache = [];
const PERM_GROUPS = [
  ['📋 الحركات', ['view_own', 'view_own_approved', 'view_all', 'view_totals', 'edit_own', 'edit_all']],
  ['✍️ التسجيل', ['add_income', 'pay_treasury', 'backdate', 'auto_approve']],
  ['🔐 الإدارة', ['approve', 'view_treasury', 'manage_custody']]
];
const ROLES = { 'إدخال فقط': 'إدخال فقط', 'مندوب بعهدة': 'مندوب بعهدة', 'مشرف': 'مشرف', 'admin': 'مدير كامل' };
function roleOf(u) {
  if (u.is_admin) return 'مدير كامل';
  const on = PERMS.map(([k]) => k).filter(k => (u.perms || {})[k]).sort().join();
  const hit = Object.entries(PRESETS).find(([, v]) => [...v].sort().join() === on);
  return hit ? hit[0] : 'صلاحيات مخصّصة';
}
async function loadUsers() {
  $('#usersList').innerHTML = '<p class="muted">جارٍ التحميل…</p>';
  const r = await callAdmin({ action: 'list' });
  if (r.error) { $('#usersList').innerHTML = `<p class="err">${esc(r.error)}</p>`; return; }
  usersCache = r.users;
  $('#usersList').innerHTML = usersCache.map(u => `<div class="list-item" data-id="${u.id}" style="cursor:pointer">
    <div><b>${esc(u.full_name)}${u.id === me.id ? ' (أنت)' : ''}</b><div class="muted" style="direction:ltr;text-align:right">${esc(u.username)}</div></div>
    <div style="text-align:left"><span class="tag">${roleOf(u)}</span>${!u.active ? '<span class="tag" style="background:var(--exp);color:#fff">موقوف</span>' : ''}<div class="muted" style="margin-top:4px">تعديل ›</div></div></div>`).join('');
  $$('#usersList .list-item').forEach(el => el.onclick = () => userSheet(usersCache.find(u => u.id === el.dataset.id)));
}
function permsHtml(u) {
  const pr = u.perms || {};
  const adm = !!u.is_admin;
  return `${adm ? '<div class="alert" style="margin:0 0 10px"><b>👑 مدير كامل</b>كل الصلاحيات مفتوحة له، ومفيش أي حاجة ممنوعة عليه.</div>' : ''}
    <div id="presetRow" class="${adm ? 'hidden' : ''}"><div class="muted" style="margin-bottom:6px">اختيار سريع:</div>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px">${Object.keys(PRESETS).map(n => `<button type="button" class="chip" data-preset="${n}">${n}</button>`).join('')}</div></div>
    ${PERM_GROUPS.map(([g, keys]) => `<div class="sec-title" style="margin-top:12px">${g}</div>` + keys.map(k => {
      const l = PERMS.find(x => x[0] === k)[1];
      return `<label class="switch"><span>${l}</span><input type="checkbox" data-perm="${k}" ${adm || pr[k] ? 'checked' : ''} ${adm ? 'disabled' : ''}></label>`;
    }).join('')).join('')}`;
}
function bindPerms(s) {
  $$('[data-preset]', s).forEach(b => b.onclick = () => {
    const on = PRESETS[b.dataset.preset];
    $$('[data-perm]', s).forEach(i => i.checked = on.includes(i.dataset.perm));
    $$('[data-preset]', s).forEach(x => x.classList.toggle('on', x === b));
  });
}
const readPerms = s => Object.fromEntries($$('[data-perm]', s).map(i => [i.dataset.perm, i.checked]));
function userSheet(u) {
  const self = u.id === me.id;
  const s = sheet(`<h3>${esc(u.full_name)}${self ? ' (أنت)' : ''}</h3><p class="muted" style="direction:ltr;text-align:right;margin-top:0">${esc(u.username)}</p>
    <div class="seg" id="uTabs" style="margin-bottom:12px"><button class="on" data-t="perm">الصلاحيات</button><button data-t="acc">الحساب</button></div>
    <div id="t-perm">
      ${self ? '' : `<label class="switch" style="border:1px solid var(--line);border-radius:12px;padding:10px 12px"><span><b>👑 مدير كامل</b><br><small class="muted">كل الصلاحيات + المستخدمين والإعدادات</small></span><input type="checkbox" id="uAdmin" ${u.is_admin ? 'checked' : ''}></label>`}
      <div id="permBox">${permsHtml(u)}</div>
      ${self ? '' : '<button class="btn" id="uSavePerm">حفظ الصلاحيات</button>'}
    </div>
    <div id="t-acc" class="hidden">
      <label class="f">الاسم</label><input class="in" id="uName" value="${esc(u.full_name)}">
      <button class="btn" id="uSaveName">حفظ الاسم</button>
      <div class="sec-title">كلمة المرور</div>
      <div class="row"><input class="in" id="uPass" type="text" placeholder="كلمة مرور جديدة" style="direction:ltr" autocomplete="off"><button class="btn sec sm" id="uPassBtn">تعيين</button></div>
      ${self ? '' : `<div class="sec-title">حالة الحساب</div>
      <button class="btn ${u.active ? 'sec' : ''}" id="uToggle">${u.active ? '⛔ إيقاف الحساب مؤقتًا' : '✅ تفعيل الحساب'}</button>
      <button class="btn red" id="uDelete">🗑️ حذف المستخدم نهائيًا</button>`}
    </div>
    <button class="btn sec" id="uClose">إغلاق</button>`);
  $('#uClose', s).onclick = closeSheet;
  $$('#uTabs button', s).forEach(b => b.onclick = () => {
    $$('#uTabs button', s).forEach(x => x.classList.toggle('on', x === b));
    $('#t-perm', s).classList.toggle('hidden', b.dataset.t !== 'perm'); $('#t-acc', s).classList.toggle('hidden', b.dataset.t !== 'acc');
  });
  bindPerms(s);
  if ($('#uAdmin', s)) $('#uAdmin', s).onchange = () => { $('#permBox', s).innerHTML = permsHtml({ ...u, is_admin: $('#uAdmin', s).checked, perms: u.is_admin ? Object.fromEntries(PRESETS['إدخال فقط'].map(k => [k, true])) : u.perms }); bindPerms(s); };
  const save = async (patch, msg) => {
    const r = await callAdmin({ action: 'update', id: u.id, full_name: u.full_name, is_admin: u.is_admin, active: u.active, perms: u.perms, ...patch });
    if (r.error) return toast(r.error);
    Object.assign(u, patch); toast(msg); loadUsers();
    if (self) { await loadProfile(me.id); applyPerms(); }
    return true;
  };
  if ($('#uSavePerm', s)) $('#uSavePerm', s).onclick = async () => {
    const isA = $('#uAdmin', s).checked;
    if (await save({ is_admin: isA, perms: isA ? u.perms : readPerms(s) }, 'تم حفظ الصلاحيات ✓')) closeSheet();
  };
  $('#uSaveName', s).onclick = () => save({ full_name: $('#uName', s).value.trim() || u.username }, 'تم حفظ الاسم ✓');
  if ($('#uToggle', s)) $('#uToggle', s).onclick = async () => {
    if (u.active && !confirm(`إيقاف حساب ${u.full_name}؟ مش هيقدر يدخل التطبيق.`)) return;
    if (await save({ active: !u.active }, u.active ? 'تم إيقاف الحساب' : 'تم تفعيل الحساب ✓')) closeSheet();
  };
  if ($('#uDelete', s)) $('#uDelete', s).onclick = async () => {
    if (!confirm(`حذف ${u.full_name} نهائيًا؟\nمش هيقدر يدخل التطبيق تاني. الحركات اللي سجّلها هتفضل محفوظة باسمه.`)) return;
    const r = await callAdmin({ action: 'delete', id: u.id });
    if (r.error) return toast(r.error);
    toast('تم حذف المستخدم'); closeSheet(); loadUsers(); loadPeople();
  };
  $('#uPassBtn', s).onclick = async () => {
    const r = await callAdmin({ action: 'reset_password', id: u.id, password: cleanPass($('#uPass', s).value) });
    if (r.error) return toast(r.error); toast('تم تغيير كلمة المرور ✓'); $('#uPass', s).value = '';
  };
}
$('#addUserBtn').onclick = () => {
  const s = sheet(`<h3>➕ إضافة مستخدم جديد</h3>
    <label class="f">الاسم</label><input class="in" id="nName" placeholder="مثال: سيد محمد">
    <label class="f">اسم المستخدم (إنجليزي صغير بدون مسافات)</label><input class="in" id="nUser" autocapitalize="none" autocomplete="off" style="direction:ltr" placeholder="sayed">
    <label class="f">كلمة المرور</label><input class="in" id="nPass" type="text" autocomplete="off" style="direction:ltr" placeholder="6 حروف على الأقل">
    <label class="f">نوع الحساب</label>
    <select class="in" id="nRole">
      <option value="إدخال فقط">إدخال فقط</option>
      <option value="مندوب بعهدة">مندوب بعهدة</option>
      <option value="مشرف">مشرف</option>
      <option value="admin">مدير كامل</option>
    </select>
    <p class="muted" id="nRoleNote"></p>
    <p class="muted">تقدر تعدّل أي صلاحية بالتفصيل بعد الإضافة من قائمة الصلاحيات.</p>
    <button class="btn" id="nSave">إضافة المستخدم</button><button class="btn sec" id="nClose">إلغاء</button>`);
  const notes = { 'إدخال فقط': 'يسجّل مصروفات من الخزنة، وكل حركة تستنى موافقتك.', 'مندوب بعهدة': 'يسجّل مصروفات من العهدة اللي معاه بس، وتستنى موافقتك.', 'مشرف': 'يشوف كل الحركات ويوافق ويرفض ويعدّل.', admin: 'كل الصلاحيات + المستخدمين والإعدادات.' };
  const rn = () => $('#nRoleNote', s).textContent = notes[$('#nRole', s).value]; $('#nRole', s).onchange = rn; rn();
  $('#nClose', s).onclick = closeSheet;
  $('#nSave', s).onclick = async () => {
    const role = $('#nRole', s).value, isA = role === 'admin';
    const perms = Object.fromEntries(PERMS.map(([k]) => [k, !isA && PRESETS[role].includes(k)]));
    const r = await callAdmin({ action: 'create', full_name: $('#nName', s).value.trim(), username: latinDigits($('#nUser', s).value).replace(/\s+/g, '').toLowerCase(), password: cleanPass($('#nPass', s).value), is_admin: isA, perms });
    if (r.error) return toast(r.error);
    toast('تمت إضافة المستخدم ✓'); closeSheet(); loadUsers();
  };
};
function renderCatsAdmin() {
  const kn = { expense: 'مصروف', income: 'وارد', both: 'الاثنين' };
  $('#catsList').innerHTML = cats.map(c => `<div class="list-item">
    <span class="row" style="flex:1;gap:10px"><span class="ic-tile" style="${catStyle(c.name)}">${catIcon(c.name, c.kind)}</span><span>${esc(c.name)}<br><small class="muted">${kn[c.kind]}${c.active ? '' : ' • مخفي'}</small></span></span>
    <span class="row" style="flex:none;gap:8px"><input type="checkbox" title="ظاهر" data-id="${c.id}" ${c.active ? 'checked' : ''}>
    <button class="icon-btn" data-del="${c.id}" aria-label="حذف">🗑️</button></span></div>`).join('');
  $$('#catsList input').forEach(i => i.onchange = async () => {
    const { error } = await sb.from('categories').update({ active: i.checked }).eq('id', i.dataset.id);
    if (error) return toast(error.message); await loadCats(); renderCats(); renderCatsAdmin();
  });
  $$('#catsList [data-del]').forEach(b => b.onclick = async () => {
    const c = cats.find(x => String(x.id) === b.dataset.del);
    if (!confirm(`حذف بند "${c.name}"؟\nالحركات القديمة اللي عليه هتفضل محفوظة باسمه.`)) return;
    const { error } = await sb.from('categories').delete().eq('id', c.id);
    if (error) return toast(error.message);
    toast('تم حذف البند'); await loadCats(); renderCats(); renderCatsAdmin();
  });
}
$('#addCatBtn').onclick = () => {
  const s = sheet(`<h3>بند جديد</h3><label class="f">اسم البند</label><input class="in" id="cName">
    <label class="f">النوع</label><select class="in" id="cKind"><option value="expense">مصروف</option><option value="income">وارد</option><option value="both">الاثنين</option></select>
    <button class="btn" id="cSave">إضافة</button><button class="btn sec" id="cClose">إلغاء</button>`);
  $('#cClose', s).onclick = closeSheet;
  $('#cSave', s).onclick = async () => {
    const name = $('#cName', s).value.trim(); if (!name) return toast('اكتب اسم البند');
    const { error } = await sb.from('categories').insert({ name, kind: $('#cKind', s).value, sort: 50 });
    if (error) return toast(error.message); toast('تمت الإضافة ✓'); closeSheet(); await loadCats(); renderCats(); renderCatsAdmin();
  };
};
$('#auditBtn').onclick = async () => {
  const { data: ps } = await sb.from('profiles').select('id,full_name,username');
  if (ps) people = Object.fromEntries(ps.map(p => [p.id, p.full_name || p.username]));
  const { data } = await sb.from('audit_log').select('*').order('changed_at', { ascending: false }).limit(100);
  $('#auditList').innerHTML = (data || []).map(auditRow).join('') || '<p class="muted">لا يوجد</p>';
};

/* ---------- Telegram (admin) ---------- */
const callNotify = body => invokeFn('notify', body);
async function loadTelegram() {
  if (!navigator.onLine) { $('#tgStatus').textContent = 'غير متصل'; return; }
  const r = await callNotify({ action: 'tg_status' });
  const btns = $('#tgBtns');
  if (r.error) { $('#tgStatus').textContent = r.error; btns.innerHTML = ''; return; }
  if (!r.configured) { $('#tgStatus').textContent = 'لم يتم إعداد بوت تليجرام بعد.'; btns.innerHTML = ''; return; }
  $('#tgStatus').innerHTML = r.linked ? `✅ مربوط بالبوت <b>@${esc(r.bot)}</b> — هتوصلك الموافقات والملخص اليومي 9 الصبح` : `البوت جاهز <b>@${esc(r.bot)}</b> — اضغط ربط`;
  btns.innerHTML = r.linked
    ? '<button class="btn sec" id="tgTest">إرسال رسالة تجريبية</button><button class="btn sec" id="tgDaily">إرسال ملخص العهد الآن</button><button class="btn sec" id="tgUnlink">فصل تليجرام</button>'
    : '<button class="btn" id="tgLink">ربط تليجرام</button>';
  if ($('#tgLink')) $('#tgLink').onclick = async () => {
    const x = await callNotify({ action: 'tg_prepare' }); if (x.error) return toast(x.error);
    location.href = x.url;
    toast('اضغط Start في تليجرام ثم ارجع للتطبيق');
    setTimeout(loadTelegram, 8000);
  };
  if ($('#tgTest')) $('#tgTest').onclick = async () => { const x = await callNotify({ action: 'tg_test' }); toast(x.error || 'تم الإرسال ✓'); };
  if ($('#tgDaily')) $('#tgDaily').onclick = async () => { const x = await callNotify({ action: 'tg_daily_now' }); toast(x.error || 'تم — لو فيه عهد متأخرة أو موافقات هتوصلك'); };
  if ($('#tgUnlink')) $('#tgUnlink').onclick = async () => { if (!confirm('فصل تنبيهات تليجرام؟')) return; await callNotify({ action: 'tg_unlink' }); loadTelegram(); };
}

/* ---------- TREASURY + CUSTODY (admin) ---------- */
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
let loadingCash = null;
function loadCashData() {
  if (loadingCash) return loadingCash;
  loadingCash = (async () => {
    const now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth(), 1), m6 = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const [{ data: all, error }, { data: open }, { data: mt }] = await Promise.all([
      sb.rpc('treasury_summary'), sb.rpc('treasury_summary', { p_to: m0.toISOString() }),
      sb.from('transactions').select('kind,amount,occurred_at,custody_id,category,vehicle').eq('deleted', false).eq('status', 'approved').gte('occurred_at', m6.toISOString()).limit(20000)
    ]);
    if (error) throw error;
    const months = [];
    for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push({ y: d.getFullYear(), m: d.getMonth(), t: 0, c: 0 }); }
    let mInc = 0, mExp = 0;
    (mt || []).forEach(r => {
      const d = new Date(r.occurred_at), b = months.find(x => x.y === d.getFullYear() && x.m === d.getMonth());
      if (r.kind === 'expense' && b) b[r.custody_id ? 'c' : 't'] += +r.amount;
      if (d >= m0) { if (r.kind === 'income') mInc += +r.amount; else mExp += +r.amount; }
    });
    const d30 = new Date(now - 30 * 86400000), pm0 = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const pmTo = new Date(pm0.getFullYear(), pm0.getMonth(), Math.min(now.getDate(), new Date(pm0.getFullYear(), pm0.getMonth() + 1, 0).getDate()), now.getHours(), now.getMinutes());
    let e30 = 0, prev = 0; const cc = {}, pc = {}, vh = {};
    (mt || []).filter(r => r.kind === 'expense').forEach(r => {
      const d = new Date(r.occurred_at), a = +r.amount;
      if (d >= d30) e30 += a;
      if (d >= m0) { cc[r.category || '—'] = (cc[r.category || '—'] || 0) + a; if (r.vehicle) { const v = normVeh(r.vehicle); vh[v] = (vh[v] || 0) + a; } }
      else if (d >= pm0 && d < pmTo) { prev += a; pc[r.category || '—'] = (pc[r.category || '—'] || 0) + a; }
    });
    const cats = [...new Set([...Object.keys(cc), ...Object.keys(pc)])].map(n => [n, cc[n] || 0, pc[n] || 0]).filter(x => Math.abs(x[1] - x[2]) > 0).sort((a, b) => Math.abs(b[1] - b[2]) - Math.abs(a[1] - a[2])).slice(0, 5);
    const c = { ...all[0], mOpen: open?.[0]?.cash || 0, mInc, mExp, months, avgDay: e30 / 30, cmp: { cur: mExp, prev, cats }, topVeh: Object.entries(vh).sort((a, b) => b[1] - a[1]).slice(0, 5), at: new Date().toISOString() };
    ls.set('cash', c); return c;
  })().finally(() => { loadingCash = null; });
  return loadingCash;
}
function drawDonut(c) {
  const exp = Math.max(+c.total_expense, 0), cus = Math.max(+c.custody_out, 0), cash = Math.max(+c.cash, 0);
  const tot = exp + cus + cash || 1, R = 15.915, segs = [[exp, 'var(--brand)'], [cus, 'var(--yellow)'], [cash, document.documentElement.dataset.theme === 'dark' ? '#2A3A66' : '#D7E3FF']];
  let off = 25, html = `<circle cx="21" cy="21" r="${R}" fill="none" stroke="var(--line)" stroke-width="6"/>`;
  segs.forEach(([v, col]) => { if (!v) return; const p = v / tot * 100; html += `<circle cx="21" cy="21" r="${R}" fill="none" stroke="${col}" stroke-width="6" stroke-dasharray="${p} ${100 - p}" stroke-dashoffset="${off}"/>`; off -= p; });
  const spent = Math.round((exp / ((+c.total_income) || tot)) * 100);
  html += `<text x="21" y="20" text-anchor="middle" font-size="6.5" font-weight="800" fill="var(--ink)">${isFinite(spent) ? spent : 0}%</text><text x="21" y="26" text-anchor="middle" font-size="3" fill="var(--muted)">اتصرف</text>`;
  $('#donut').innerHTML = html;
}
function drawBars(c) {
  const ms = c.months || [];
  const max = Math.max(1, ...ms.map(x => x.t + x.c));
  $('#bars').innerHTML = ms.map(x => `<div class="bar-col" data-y="${x.y}" data-m="${x.m}" title="${money(x.t + x.c)}"><div class="bar-track"><i class="b" style="height:${x.t / max * 100}%"></i><i class="y" style="height:${x.c / max * 100}%"></i></div><small>${MONTHS_AR[x.m].slice(0, 3)}</small></div>`).join('');
  $$('.bar-col', $('#bars')).forEach(b => b.onclick = () => openMonth(+b.dataset.y, +b.dataset.m));
}
async function loadCash() {
  if (!(can.treasury() || can.custody())) return;
  const cached = ls.get('cash', null);
  const paint = c => {
    if (!c) return;
    $('#cashNow').textContent = money(c.cash);
    $('#tInc').textContent = money(c.total_income); $('#tExp').textContent = money(c.total_expense); $('#tCus').textContent = money(c.custody_out);
    $('#mOpen').textContent = money(c.mOpen); $('#mInc').textContent = money(c.mInc); $('#mExp').textContent = money(c.mExp);
    $('#cashAsOf').textContent = (c._offline ? 'آخر تحديث: ' : 'محدّث الآن • ') + fmtDT(c.at);
    $('#monthTitle').textContent = MONTHS_AR[new Date().getMonth()];
    drawDonut(c); drawBars(c); renderCashExtras(c);
  };
  paint(cached && { ...cached, _offline: true });
  renderCustodyLists();
  if (!navigator.onLine) return;
  await loadPeople();
  if (!can.treasury()) { await loadCustodies(); renderCustodyLists(); renderCashExtras({}); return; }
  try { const c = await loadCashData(); await loadCustodies(); paint(c); renderCustodyLists(); renderCustodyAlert(); }
  catch (e) { toast(e.message); }
}
function custodyRow(c) {
  const d = daysSince(c.given_at), late = c.status === 'open' && d >= alertDays;
  const pct = Math.min(100, Math.round(((+c.spent + +c.returned_amount) / +c.amount) * 100));
  return `<div class="cus" data-id="${c.id}">
    <div class="top"><b>${esc(c.holder)}</b>${c.status === 'open' ? `<span class="days ${late ? 'late' : ''}">منذ ${d} يوم</span>` : `<span class="days">سُوّيت ${fmtDT(c.closed_at)}</span>`}</div>
    <div class="muted">استلم ${money(c.amount)} ج • ${fmtDT(c.given_at)}${c.note ? ' • ' + esc(c.note) : ''}</div>
    <div class="top" style="margin-top:4px"><span>صرف ${money(c.spent)}${+c.pending ? ' <span class="from">(+' + money(c.pending) + ' بانتظار الموافقة)</span>' : ''}${+c.returned_amount ? ' • رجّع ' + money(c.returned_amount) : ''}</span><b class="${+c.remaining > 0 ? 'amt expense' : ''}">${c.status === 'open' ? 'متبقي معه ' : 'فرق '}${money(c.remaining)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div></div>`;
}
function renderCustodyLists() {
  const open = openCustodies(), closed = custodies.filter(c => c.status === 'closed').sort((a, b) => new Date(b.closed_at) - new Date(a.closed_at)).slice(0, 30);
  $('#openCustodies').innerHTML = open.length ? open.map(custodyRow).join('') : '<div class="empty" style="padding:14px">لا توجد عهد مفتوحة</div>';
  $('#closedCustodies').innerHTML = closed.length ? closed.map(custodyRow).join('') : '<p class="muted">لا يوجد</p>';
  $$('.cus', $('#v-cash')).forEach(el => el.onclick = () => custodySheet(custodies.find(c => c.id === el.dataset.id)));
}
$('#toggleClosed').onclick = () => {
  const h = $('#closedCustodies').classList.toggle('hidden');
  $('#toggleClosed').textContent = h ? 'عرض العهد المُسوّاة' : 'إخفاء العهد المُسوّاة';
};
function custodyForm(c = {}) {
  const users = Object.entries(people).sort((a, b) => (a[0] === me?.id) - (b[0] === me?.id));
  const isUser = c.holder_user_id || (!c.id && users.length);
  return `<label class="f">المستلم</label>
    <select class="in" id="cUser">${users.map(([id, n]) => `<option value="${id}" ${c.holder_user_id === id ? 'selected' : ''}>👤 ${esc(n)} (حساب في التطبيق)</option>`).join('')}
      <option value="" ${!isUser ? 'selected' : ''}>شخص آخر (بدون حساب)…</option></select>
    <p class="muted" id="cUserNote" style="margin:6px 0 0">لما المستلم يسجّل مصروفات من حسابه، هتتخصم من العهدة دي تلقائيًا.</p>
    <div id="cHolderBox"><label class="f">اسم الفرد</label><input class="in" id="cHolder" value="${esc(c.holder_user_id ? '' : (c.holder || ''))}" placeholder="مثال: محمد — مشتريات"></div>
    <label class="f">المبلغ</label><input class="in amount" id="cAmt" inputmode="decimal" value="${c.amount || ''}" placeholder="0">
    <label class="f">التاريخ والوقت</label><input class="in" id="cWhen" type="datetime-local" value="${toLocalInput(c.given_at ? new Date(c.given_at) : new Date())}">
    <label class="f">ملاحظة (اختياري)</label><input class="in" id="cNote" value="${esc(c.note || '')}" placeholder="مثال: شراء قطع غيار من التوفيقية">`;
}
function bindCustodyForm(s) {
  const sync = () => { const u = !!$('#cUser', s).value; $('#cHolderBox', s).classList.toggle('hidden', u); $('#cUserNote', s).classList.toggle('hidden', !u); };
  $('#cUser', s).onchange = sync; sync();
}
function readCustodyForm(s) {
  const uid = $('#cUser', s).value || null;
  const holder = uid ? people[uid] : $('#cHolder', s).value.trim(), amount = parseAmount($('#cAmt', s).value);
  if (!holder) { toast('اكتب اسم الفرد'); return null; }
  if (!amount) { toast('اكتب المبلغ'); return null; }
  return { holder, holder_user_id: uid, amount, given_at: new Date($('#cWhen', s).value).toISOString(), note: $('#cNote', s).value.trim() || null };
}
$('#addCustodyBtn').onclick = () => {
  const s = sheet(`<h3>صرف عهدة لفرد</h3>${custodyForm()}<button class="btn" id="cSave">حفظ العهدة</button><button class="btn sec" id="cClose">إلغاء</button>`);
  bindCustodyForm(s);
  $('#cClose', s).onclick = closeSheet;
  $('#cSave', s).onclick = async () => {
    if (!navigator.onLine) return toast('تسجيل العهدة يحتاج اتصال بالإنترنت');
    const v = readCustodyForm(s); if (!v) return;
    const { error } = await sb.from('custodies').insert({ id: uuid(), ...v, created_by: me.id });
    if (error) return toast('خطأ: ' + error.message);
    toast('تم تسجيل العهدة ✓'); closeSheet(); loadCash();
  };
};
async function custodySheet(c) {
  const s = sheet(`<h3>عهدة: ${esc(c.holder)}</h3>
    <div class="kpis"><div class="kpi"><small>استلم</small><b>${money(c.amount)}</b></div><div class="kpi"><small>صرف</small><b class="amt expense">${money(c.spent)}</b></div><div class="kpi"><small>${c.status === 'open' ? 'متبقي' : 'فرق'}</small><b>${money(c.remaining)}</b></div></div>
    <p class="muted">${fmtDT(c.given_at)}${c.note ? ' • ' + esc(c.note) : ''}${c.status === 'closed' ? '<br>سُوّيت ' + fmtDT(c.closed_at) + ' • رجّع للخزنة ' + money(c.returned_amount) + (c.close_note ? ' • ' + esc(c.close_note) : '') : ''}</p>
    <div class="sec-title">المصروفات المدفوعة من العهدة</div><div id="cTx" class="muted">جارٍ التحميل…</div>
    ${!can.custody() ? '' : c.status === 'open' ? `<div class="sec-title">تسوية العهدة</div>
      <label class="f">المبلغ المرتجع للخزنة</label><input class="in amount" id="cRet" inputmode="decimal" value="${Math.max(0, +c.remaining)}">
      <label class="f">ملاحظة التسوية (اختياري)</label><input class="in" id="cCloseNote">
      <p class="muted" id="cDiff"></p>
      <button class="btn" id="cSettle">تسوية وإغلاق العهدة</button>` : `<button class="btn sec" id="cReopen">إعادة فتح العهدة</button>`}
    ${can.custody() ? '<button class="btn sec" id="cEdit">تعديل بيانات العهدة</button><button class="btn red" id="cDel">حذف العهدة</button>' : ''}
    <button class="btn sec" id="cPrint">🖨️ طباعة / PDF كشف العهدة</button>
    <button class="btn sec" id="cX">إغلاق</button>`);
  $('#cX', s).onclick = closeSheet;
  const { data: txs } = await sb.from('transactions').select('*').eq('custody_id', c.id).eq('deleted', false).order('occurred_at');
  $('#cPrint', s).onclick = () => { closeSheet(); outChooser(() => printCustody(c, txs || [])); };
  $('#cTx', s).innerHTML = (txs || []).length ? txs.map(txRow).join('') : 'لا توجد مصروفات مسجّلة على هذه العهدة بعد';
  if ($('#cRet', s)) {
    const diff = () => { const r = parseAmount($('#cRet', s).value), d = +c.remaining - r;
      $('#cDiff', s).innerHTML = d > 0.009 ? `<span style="color:var(--exp)">⚠️ عجز ${money(d)} ج غير مبرر بمصروفات</span>` : d < -0.009 ? `<span style="color:var(--exp)">⚠️ المرتجع أكبر من المتبقي بـ ${money(-d)} ج</span>` : '✓ العهدة متزنة'; };
    $('#cRet', s).oninput = diff; diff();
    $('#cSettle', s).onclick = async () => {
      if (!navigator.onLine) return toast('يحتاج اتصال بالإنترنت');
      const r = parseAmount($('#cRet', s).value);
      if (Math.abs(+c.remaining - r) > 0.009 && !confirm('المبلغ المرتجع لا يساوي المتبقي. هل تريد التسوية على هذا الأساس؟')) return;
      const { error } = await sb.from('custodies').update({ status: 'closed', returned_amount: r, closed_at: new Date().toISOString(), close_note: $('#cCloseNote', s).value.trim() || null }).eq('id', c.id);
      if (error) return toast(error.message); toast('تمت تسوية العهدة ✓'); closeSheet(); loadCash();
    };
  }
  if ($('#cReopen', s)) $('#cReopen', s).onclick = async () => {
    const { error } = await sb.from('custodies').update({ status: 'open', returned_amount: 0, closed_at: null }).eq('id', c.id);
    if (error) return toast(error.message); toast('تمت إعادة الفتح'); closeSheet(); loadCash();
  };
  if ($('#cEdit', s)) $('#cEdit', s).onclick = () => {
    const s2 = sheet(`<h3>تعديل العهدة</h3>${custodyForm(c)}<button class="btn" id="cSave">حفظ</button><button class="btn sec" id="cClose">إلغاء</button>`);
    bindCustodyForm(s2);
    $('#cClose', s2).onclick = closeSheet;
    $('#cSave', s2).onclick = async () => {
      const v = readCustodyForm(s2); if (!v) return;
      const { error } = await sb.from('custodies').update(v).eq('id', c.id);
      if (error) return toast(error.message); toast('تم التعديل ✓'); closeSheet(); loadCash();
    };
  };
  if ($('#cDel', s)) $('#cDel', s).onclick = async () => {
    if ((txs || []).length) return toast('لا يمكن حذف عهدة عليها مصروفات — عدّل المصروفات أولًا');
    if (!confirm('حذف هذه العهدة؟')) return;
    const { error } = await sb.from('custodies').update({ deleted: true }).eq('id', c.id);
    if (error) return toast(error.message); toast('تم الحذف'); closeSheet(); loadCash();
  };
}

/* ---------- service worker ---------- */
// self-heal: if the phone is running an older saved copy, clear it and reload the newest version once
async function checkVersion() {
  if (!navigator.onLine) return;
  try {
    const v = (await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json()).version;
    if (!v || v === VERSION) { sessionStorage.removeItem('vfix'); return; }
    if (sessionStorage.getItem('vfix') === v) return;
    sessionStorage.setItem('vfix', v);
    const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
    await Promise.all(regs.filter(r => r.scope === new URL('./', location.href).href).map(r => r.update().catch(() => {})));
    const ks = await caches.keys(); await Promise.all(ks.filter(k => k.startsWith('fleet-')).map(k => caches.delete(k)));
    location.reload();
  } catch {}
}
checkVersion();
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
if ('serviceWorker' in navigator) {
  const hadCtrl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // a new version was installed in the background: reload quietly if the user isn't typing
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadCtrl) return;
    const busy = $('#amt')?.value || $('#note')?.value || $('#sheetHost')?.innerHTML;
    if (!busy) location.reload(); else toast('فيه تحديث جديد — هيتطبق المرة الجاية اللي تفتح فيها التطبيق');
  });
}

boot();
