/* حسابات المركبات — PWA */
const VERSION = '1.2.0';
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
let alertDays = ls.get('alertDays', 3);
let kind = 'expense', cat = null, customWhen = false;
let period = 'this';
const can = {
  admin: () => !!me?.is_admin,
  viewAll: () => !!(me?.is_admin || me?.can_view_all),
  edit: () => !!(me?.is_admin || me?.can_edit)
};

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
      const { error } = await sb.from('transactions').insert(item);
      if (!error || error.code === '23505') {
        setQueue(queue().filter(x => x.id !== item.id));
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
  const { data } = await sb.rpc('custody_balances');
  if (data) { custodies = data; ls.set('custodies', custodies); }
  const { data: st } = await sb.from('app_settings').select('*');
  const d = (st || []).find(x => x.k === 'custody_alert_days');
  if (d) { alertDays = +d.v || 3; ls.set('alertDays', alertDays); }
  return custodies;
}
const openCustodies = () => custodies.filter(c => c.status === 'open');
const custodyName = id => { const c = custodies.find(x => x.id === id); return c ? c.holder : ''; };
const daysSince = d => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
function renderCustodyAlert() {
  const box = $('#custodyAlert'); if (!box) return;
  const open = openCustodies();
  const late = open.filter(c => daysSince(c.given_at) >= alertDays);
  try { if (navigator.setAppBadge) { late.length && can.admin() ? navigator.setAppBadge(late.length) : navigator.clearAppBadge(); } } catch {}
  const pendLine = can.admin() && pendingRows.length ? `<div class="alert" id="pendAlert" style="cursor:pointer"><b>⏳ ${pendingRows.length} حركة بانتظار موافقتك</b>اضغط للمراجعة</div>` : '';
  if (!can.admin() || !open.length) { box.innerHTML = pendLine; if ($('#pendAlert')) $('#pendAlert').onclick = () => go('list'); return; }
  const total = open.reduce((s, c) => s + +c.remaining, 0);
  box.innerHTML = `<div class="alert ${late.length ? 'red' : ''}" id="alertBox">
    <b>${late.length ? '⚠️ عهد متأخرة لم تُسوَّ' : '💼 عهد مفتوحة'}: ${open.length} — متبقي ${money(total)} ج</b>
    ${open.map(c => `${esc(c.holder)}: ${money(c.remaining)} ج — منذ ${daysSince(c.given_at)} يوم${daysSince(c.given_at) >= alertDays ? ' ⚠️' : ''}`).join('<br>')}
  </div>` + pendLine;
  $('#alertBox').onclick = () => go('cash');
  if ($('#pendAlert')) $('#pendAlert').onclick = () => go('list');
}
function renderPayFrom(sel, current) {
  const open = openCustodies();
  const opts = [...open];
  if (current && !opts.some(c => c.id === current)) { const c = custodies.find(x => x.id === current); if (c) opts.push(c); }
  sel.innerHTML = '<option value="">الخزنة</option>' + opts.map(c => `<option value="${c.id}">عهدة: ${esc(c.holder)} (متبقي ${money(c.remaining)})</option>`).join('');
  sel.value = current || '';
  return opts.length > 0;
}
function updatePayFrom() {
  const has = renderPayFrom($('#payFrom'), $('#payFrom').value);
  $('#payFromBox').classList.toggle('hidden', !(kind === 'expense' && has));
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
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#loginBtn'); btn.disabled = true; $('#loginErr').textContent = '';
  const username = $('#lgUser').value.trim().toLowerCase();
  const password = $('#lgPass').value;
  try {
    if (!navigator.onLine) throw new Error('يلزم اتصال بالإنترنت لتسجيل الدخول أول مرة');
    if ($('#loginForm').dataset.setup) {
      const r = await callAdmin({ action: 'bootstrap', setup_code: $('#setupCode').value, username, password, full_name: $('#setupName').value.trim() });
      if (r.error) throw new Error(r.error);
    }
    const { data, error } = await sb.auth.signInWithPassword({ email: `${username}@${DOMAIN}`, password });
    if (error) throw new Error(/invalid/i.test(error.message) ? 'اسم المستخدم أو كلمة المرور غير صحيحة' : /banned/i.test(error.message) ? 'هذا الحساب موقوف' : error.message);
    await loadProfile(data.user.id);
    if (!me.active) { await sb.auth.signOut(); throw new Error('هذا الحساب موقوف'); }
    sessionStorage.setItem('unlocked', '1');
    await startApp();
  } catch (err) { $('#loginErr').textContent = err.message; }
  finally { btn.disabled = false; }
});
async function logout() {
  if (queue().length && !confirm(`يوجد ${queue().length} حركة لم تُرفع بعد. لو خرجت الآن ستُحذف من هذا الجهاز. متابعة؟`)) return;
  await sb.auth.signOut().catch(() => {});
  ['me', 'queue', 'bio', 'cats'].forEach(ls.del);
  me = null; location.reload();
}

async function callAdmin(body) {
  const { data, error } = await sb.functions.invoke('admin-users', { body });
  if (error) {
    try { const j = await error.context.json(); return { error: j.error || error.message }; } catch { return { error: error.message }; }
  }
  return data;
}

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
async function showLock() {
  show('lock');
  $('#unlockBtn').onclick = async () => {
    try { await bioVerify(); sessionStorage.setItem('unlocked', '1'); show('app'); flush(); refreshCurrent(); }
    catch { toast('لم يتم التحقق — حاول مرة أخرى'); }
  };
  $('#lockLogout').onclick = logout;
  setTimeout(() => $('#unlockBtn').click(), 300);
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (me && ls.get('bio', null) && hiddenAt && Date.now() - hiddenAt > 60000) { sessionStorage.removeItem('unlocked'); showLock(); return; }
  if (me) { flush(); }
});

/* ---------- app start ---------- */
async function boot() {
  $('#ver').textContent = VERSION;
  const { data: { session } } = await sb.auth.getSession();
  if (!session && !me) return initLoginScreen();
  if (!session && navigator.onLine) { me = null; ls.del('me'); return initLoginScreen(); }
  if (ls.get('bio', null) && !sessionStorage.getItem('unlocked')) { await prepApp(); return showLock(); }
  await startApp();
}
async function prepApp() {
  if (navigator.onLine && me) {
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (session) { await loadProfile(session.user.id); await loadCats(); await loadCustodies(); }
      if (!me.active) { alert('هذا الحساب موقوف'); return logout(); }
    } catch (e) { console.warn(e); }
  }
  applyPerms(); renderCats(); updateBadge(); updatePayFrom(); renderCustodyAlert();
}
async function startApp() {
  await prepApp();
  show('app'); go('add'); resetForm(); flush();
}
function applyPerms() {
  $('#meName').textContent = me?.full_name || '';
  $('#meUser').textContent = me?.username || '';
  $('#meRole').textContent = can.admin() ? 'مدير' : can.viewAll() ? 'إدخال + عرض' : 'إدخال فقط';
  $('#adminArea').classList.toggle('hidden', !can.admin());
  $('#cashTab').classList.toggle('hidden', !can.admin());
  $('#fUser').classList.toggle('hidden', !can.viewAll());
  if (me) people[me.id] = me.full_name || me.username;
  $('#exportBtn').classList.toggle('hidden', !can.viewAll());
  $('.tabs [data-v="list"]').lastChild.textContent = can.viewAll() ? 'الحركات' : 'حركاتي';
}

/* ---------- navigation ---------- */
let view = 'add';
const titles = { add: 'إضافة حركة', list: 'الحركات والتقارير', cash: 'الخزنة والعُهد', set: 'الإعدادات' };
function go(v) {
  if (v === 'cash' && !can.admin()) v = 'add';
  view = v;
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  ['add', 'list', 'cash', 'set'].forEach(x => $('#v-' + x).classList.toggle('hidden', x !== v));
  $('#title').textContent = v === 'list' && !can.viewAll() ? 'حركاتي' : titles[v];
  window.scrollTo(0, 0);
  refreshCurrent();
}
$$('.tabs button').forEach(b => b.onclick = () => go(b.dataset.v));
function refreshCurrent() {
  if (!me || $('#app').classList.contains('hidden')) return;
  if (view === 'add') { loadRecent(); loadCustodies().then(() => { updatePayFrom(); renderCustodyAlert(); }); }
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
  box.innerHTML = catsFor(kind).map(c => `<button type="button" class="chip ${cat === c.name ? 'on' : ''}" data-c="${esc(c.name)}">${esc(c.name)}</button>`).join('')
    || '<span class="muted">لا توجد بنود</span>';
  $$('.chip', box).forEach(ch => ch.onclick = () => { cat = cat === ch.dataset.c ? null : ch.dataset.c; renderCats(); });
  // filter select in list
  const sel = $('#fCat'); const cur = sel.value;
  sel.innerHTML = '<option value="">كل البنود</option>' + [...new Set(cats.map(c => c.name))].map(n => `<option>${esc(n)}</option>`).join('');
  sel.value = cur;
}
let whenTimer;
function resetForm() {
  $('#amt').value = ''; $('#note').value = ''; cat = null; customWhen = false; $('#payFrom').value = ''; updatePayFrom();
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
$('#saveBtn').onclick = () => {
  const amount = parseAmount($('#amt').value);
  if (!amount) { toast('اكتب المبلغ'); $('#amt').focus(); return; }
  if (!cat) { toast('اختر البند'); return; }
  let when = new Date();
  if (customWhen) { const v = $('#whenInput').value; if (!v) { toast('اختر التاريخ'); return; } when = new Date(v); }
  const item = { id: uuid(), kind, amount, category: cat, note: $('#note').value.trim() || null, occurred_at: when.toISOString(), created_by: me.id,
    custody_id: kind === 'expense' && $('#payFrom').value ? $('#payFrom').value : null };
  setQueue([...queue(), item]);
  toast(!navigator.onLine ? 'تم الحفظ على الجهاز — سيُرفع عند الاتصال' : can.admin() ? 'تم الحفظ ✓' : 'تم الإرسال ✓ — بانتظار موافقة المدير');
  resetForm(); loadRecent(); flush();
};
async function loadRecent() {
  const pend = queue().slice().reverse();
  let rows = ls.get('recent', []);
  if (navigator.onLine) {
    const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
    const { data } = await sb.from('transactions').select('*').eq('created_by', me.id).eq('deleted', false).gte('occurred_at', m0.toISOString()).order('created_at', { ascending: false }).limit(5);
    if (data) { rows = data; ls.set('recent', rows); }
  }
  const all = [...pend.map(x => ({ ...x, _p: 1 })), ...rows.filter(r => !pend.some(p => p.id === r.id))].slice(0, 6);
  $('#recentList').innerHTML = all.length ? all.map(txRow).join('') : '<div class="empty">لا توجد حركات بعد</div>';
  bindRows($('#recentList'), all);
}
function txRow(t) {
  const who = t._who || people[t.created_by] || (t.created_by === me?.id ? me.full_name : '');
  const st = t._p ? '<div class="pend">⏳ لم تُرفع بعد</div>'
    : t.status === 'pending' ? '<span class="st pending">⏳ بانتظار موافقة المدير</span>'
    : t.status === 'rejected' ? `<span class="st rejected">✗ مرفوضة${t.reject_reason ? ': ' + esc(t.reject_reason) : ''}</span>` : '';
  return `<div class="tx ${t.status === 'rejected' ? 'rej' : ''}" data-id="${t.id}">
    <div class="ic ${t.kind}">${t.kind === 'income' ? '+' : '−'}</div>
    <div class="mid"><div>${esc(t.category || '')}${t.note ? ' — ' + esc(t.note) : ''}</div>
      <small>${fmtDT(t.occurred_at)}${who ? ' • 👤 ' + esc(who) : ''}${t.custody_id ? ' • <span class="from">من عهدة ' + esc(custodyName(t.custody_id)) + '</span>' : ''}</small>${st}</div>
    <div class="amt ${t.kind}">${t.kind === 'income' ? '+' : '−'}${money(t.amount)}</div></div>`;
}
function bindRows(box, list) {
  $$('.tx', box).forEach(el => el.onclick = () => {
    const t = list.find(x => x.id === el.dataset.id); if (!t) return;
    if (t._p) return editPending(t);
    if (can.edit()) editTx(t); else toast('ليس لديك صلاحية التعديل');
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
  const ft = $('#fText').value.trim().toLowerCase();
  let rows = null;
  if (navigator.onLine) {
    let q = sb.from('transactions').select('*').eq('deleted', false).gte('occurred_at', from.toISOString()).lt('occurred_at', to.toISOString()).order('occurred_at', { ascending: false }).limit(5000);
    if (fk) q = q.eq('kind', fk); if (fc) q = q.eq('category', fc); if (fu) q = q.eq('created_by', fu);
    if (fs !== 'all') q = q.eq('status', fs);
    const { data, error } = await q;
    if (!error) rows = data;
    if (can.viewAll()) await loadPeople();
    if (can.admin()) loadApprovals();
  }
  const match = r => new Date(r.occurred_at) >= from && new Date(r.occurred_at) < to && (!fk || r.kind === fk) && (!fc || r.category === fc) && (!fu || r.created_by === fu);
  if (!rows) rows = ls.get('listCache', []).filter(r => match(r) && (fs === 'all' || r.status === fs));
  else if (period === 'this' && !fk && !fc && !fu && fs === 'all') ls.set('listCache', rows);
  const pend = (fs === 'all' || fs === 'pending') ? queue().filter(match).map(x => ({ ...x, _p: 1 })) : [];
  let all = [...pend, ...rows.filter(r => !pend.some(p => p.id === r.id))]
    .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));
  if (ft) all = all.filter(r => `${r.note || ''} ${r.category || ''} ${people[r.created_by] || ''} ${r.custody_id ? custodyName(r.custody_id) : ''}`.toLowerCase().includes(ft));
  lastRows = all;
  const ok = all.filter(r => r.status === 'approved');
  const inc = ok.filter(r => r.kind === 'income').reduce((s, r) => s + +r.amount, 0);
  const exp = ok.filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0);
  $('#kInc').textContent = money(inc); $('#kExp').textContent = money(exp);
  $('#kNet').textContent = money(inc - exp); $('#kNet').className = 'amt ' + (inc - exp >= 0 ? 'income' : 'expense');
  const np = all.filter(r => r.status !== 'approved').length;
  $('#kNote').textContent = `${all.length} حركة` + (np ? ` — الإجماليات للمعتمدة فقط (${np} غير معتمدة)` : '');
  const groups = {};
  all.forEach(r => { const k = toDateInput(new Date(r.occurred_at)); (groups[k] = groups[k] || []).push(r); });
  const box = $('#txList');
  box.innerHTML = all.length ? Object.keys(groups).map(k => {
    const g = groups[k]; const dExp = g.filter(r => r.kind === 'expense' && r.status === 'approved').reduce((s, r) => s + +r.amount, 0);
    return `<div class="day"><span>${fmtDate(g[0].occurred_at)}</span><span>${dExp ? 'منصرف ' + money(dExp) : ''}</span></div><div class="card" style="padding:0 14px">${g.map(txRow).join('')}</div>`;
  }).join('') : '<div class="card empty">لا توجد نتائج</div>';
  bindRows(box, all);
}
let searchT;
$('#fText').oninput = () => { clearTimeout(searchT); searchT = setTimeout(loadList, 350); };
['#fUser', '#fStatus'].forEach(x => $(x).onchange = loadList);

/* ---------- approvals (admin) ---------- */
let pendingRows = [];
async function loadApprovals() {
  if (!can.admin() || !navigator.onLine) return;
  const { data } = await sb.from('transactions').select('*').eq('deleted', false).eq('status', 'pending').order('created_at').limit(200);
  pendingRows = data || [];
  const b = $('#pendBadge'); b.textContent = pendingRows.length; b.classList.toggle('hidden', !pendingRows.length);
  try { if (navigator.setAppBadge && pendingRows.length) navigator.setAppBadge(pendingRows.length); } catch {}
  renderCustodyAlert();
  const tp = $('#tPendRow'); if (tp) { tp.classList.toggle('hidden', !pendingRows.length); $('#tPend').textContent = `${pendingRows.length} — ${money(pendingRows.reduce((s, r) => s + (r.kind === 'expense' ? +r.amount : 0), 0))} ج`; tp.onclick = () => go('list'); }
  const box = $('#approvals');
  if (!pendingRows.length) { box.innerHTML = ''; return; }
  const tot = pendingRows.filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0);
  box.innerHTML = `<div class="card" style="border:2px solid var(--warn)">
    <div class="row" style="justify-content:space-between"><b>⏳ بانتظار موافقتك (${pendingRows.length}) — ${money(tot)} ج</b>
    ${pendingRows.length > 1 ? '<button class="btn sm" id="apAll" style="flex:none;background:var(--inc)">موافقة على الكل</button>' : ''}</div>
    ${pendingRows.map(r => txRow(r) + `<div class="apv" data-id="${r.id}"><button class="ok">✓ موافقة</button><button class="no">✗ رفض</button></div>`).join('')}</div>`;
  $$('.apv', box).forEach(el => {
    $('.ok', el).onclick = () => setStatus([el.dataset.id], 'approved');
    $('.no', el).onclick = () => { const why = prompt('سبب الرفض (اختياري):', '') ; if (why === null) return; setStatus([el.dataset.id], 'rejected', why); };
  });
  $$('.tx', box).forEach(el => el.onclick = () => editTx(pendingRows.find(x => x.id === el.dataset.id)));
  if ($('#apAll')) $('#apAll').onclick = () => { if (confirm(`موافقة على ${pendingRows.length} حركة؟`)) setStatus(pendingRows.map(r => r.id), 'approved'); };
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
    <div id="ePayBox"><label class="f">الدفع من</label><select class="in" id="ePay"></select></div>
    <label class="f">البيان</label><textarea class="in" id="eNote" rows="2">${esc(t.note || '')}</textarea>
    <label class="f">التاريخ والوقت</label><input class="in" id="eWhen" type="datetime-local" value="${toLocalInput(new Date(t.occurred_at))}">`;
}
function readTxForm(s) {
  const k = $('#eKind .on', s).dataset.k;
  const amount = parseAmount($('#eAmt', s).value);
  if (!amount) { toast('المبلغ غير صحيح'); return null; }
  return { kind: k, amount, category: $('#eCat', s).value, note: $('#eNote', s).value.trim() || null, occurred_at: new Date($('#eWhen', s).value).toISOString(),
    custody_id: k === 'expense' && $('#ePay', s).value ? $('#ePay', s).value : null };
}
function bindKindSeg(s, t) {
  const has = renderPayFrom($('#ePay', s), t.custody_id);
  const sync = () => $('#ePayBox', s).classList.toggle('hidden', !(has && $('#eKind .on', s).dataset.k === 'expense'));
  $$('#eKind button', s).forEach(b => b.onclick = () => { $$('#eKind button', s).forEach(x => x.classList.toggle('on', x === b)); sync(); });
  sync();
}
function editTx(t) {
  const s = sheet(`<h3>تعديل حركة</h3>${txForm(t)}
    <p class="muted">أضيفت بواسطة ${esc(people[t.created_by] || (t.created_by === me.id ? me.full_name : '—'))} في ${fmtDT(t.created_at)}${t.updated_at ? '<br>آخر تعديل: ' + fmtDT(t.updated_at) : ''}</p>
    ${t.status === 'pending' ? '<p class="st pending">⏳ بانتظار الموافقة</p>' : t.status === 'rejected' ? '<p class="st rejected">✗ مرفوضة' + (t.reject_reason ? ': ' + esc(t.reject_reason) : '') + '</p>' : t.approved_by && people[t.approved_by] ? '<p class="muted">✓ اعتمدها ' + esc(people[t.approved_by]) + ' ' + fmtDT(t.approved_at) + '</p>' : ''}
    ${can.admin() && t.status !== 'approved' ? '<div class="apv"><button class="ok" id="eAp">✓ موافقة</button>' + (t.status === 'pending' ? '<button class="no" id="eRj">✗ رفض</button>' : '') + '</div>' : ''}
    <button class="btn" id="eSave">حفظ التعديل</button>
    ${can.admin() ? '<button class="btn sec" id="eHist">سجل تعديلات هذه الحركة</button><div id="eHistBox"></div>' : ''}
    <button class="btn red" id="eDel">حذف الحركة</button>
    <button class="btn sec" id="eClose">إغلاق</button>`);
  bindKindSeg(s, t);
  $('#eClose', s).onclick = closeSheet;
  if ($('#eAp', s)) $('#eAp', s).onclick = () => setStatus([t.id], 'approved');
  if ($('#eRj', s)) $('#eRj', s).onclick = () => { const why = prompt('سبب الرفض (اختياري):', ''); if (why !== null) setStatus([t.id], 'rejected', why); };
  $('#eSave', s).onclick = async () => {
    if (!navigator.onLine) return toast('التعديل يحتاج اتصال بالإنترنت');
    const v = readTxForm(s); if (!v) return;
    const { error } = await sb.from('transactions').update(v).eq('id', t.id);
    if (error) return toast('خطأ: ' + error.message);
    toast(can.admin() ? 'تم التعديل ✓' : 'تم التعديل — بانتظار موافقة المدير'); closeSheet(); await loadCustodies(); refreshCurrent();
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

/* ---------- export ---------- */
$('#exportBtn').onclick = async () => {
  if (!navigator.onLine) return toast('التصدير يحتاج اتصال');
  if (!window.XLSX) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
  const { from, to } = range();
  const fk = $('#fKind').value, fc = $('#fCat').value;
  const rows = lastRows.filter(r => !r._p).slice().sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at));
  let opening = 0;
  const { data: b } = await sb.rpc('balance_summary', { p_to: from.toISOString() });
  if (b && b[0]) opening = +b[0].balance;
  const fsx = $('#fStatus').value, running = !fk && !fc && !$('#fUser').value && !$('#fText').value.trim() && fsx === 'approved';
  let bal = opening;
  const head = ['التاريخ', 'الوقت', 'النوع', 'البند', 'البيان', 'وارد', 'منصرف'].concat(running ? ['الرصيد'] : []).concat(['من عهدة', 'الحساب (أضيف بواسطة)', 'الحالة', 'اعتمد بواسطة']);
  const data = [head];
  if (running) data.push(['', '', '', 'رصيد أول المدة', '', '', '', opening, '', '', '', '']);
  rows.forEach(r => {
    const d = new Date(r.occurred_at);
    if (r.status === 'approved') bal += r.kind === 'income' ? +r.amount : -r.amount;
    const line = [toDateInput(d), `${pad(d.getHours())}:${pad(d.getMinutes())}`, r.kind === 'income' ? 'وارد' : 'مصروف', r.category || '', r.note || '',
      r.kind === 'income' ? +r.amount : '', r.kind === 'expense' ? +r.amount : ''];
    if (running) line.push(Math.round(bal * 100) / 100);
    line.push(r.custody_id ? custodyName(r.custody_id) : '', people[r.created_by] || '', { approved: 'معتمدة', pending: 'بانتظار الموافقة', rejected: 'مرفوضة' }[r.status] || '', people[r.approved_by] || '');
    data.push(line);
  });
  const inc = rows.filter(r => r.kind === 'income' && r.status === 'approved').reduce((s, r) => s + +r.amount, 0);
  const exp = rows.filter(r => r.kind === 'expense' && r.status === 'approved').reduce((s, r) => s + +r.amount, 0);
  data.push([]); data.push(['', '', '', 'الإجمالي', '', inc, exp].concat(running ? [Math.round(bal * 100) / 100] : []));
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 12 }, { wch: 7 }, { wch: 8 }, { wch: 16 }, { wch: 40 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 14 }, { wch: 16 }];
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
  if (can.admin()) loadTelegram();
  if (can.admin() && navigator.onLine) { loadUsers(); renderCatsAdmin(); }
}
$('#bioToggle').onchange = async e => {
  if (e.target.checked) {
    try { await bioEnable(); toast('تم تفعيل القفل بالبصمة ✓'); }
    catch (err) { e.target.checked = false; toast('لم يتم التفعيل'); }
  } else { ls.del('bio'); toast('تم إيقاف القفل بالبصمة'); }
};
$('#logoutBtn').onclick = logout;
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
    ev.preventDefault(); const p = $('#np', s).value;
    if (p.length < 6) return toast('6 أحرف على الأقل');
    const { error } = await sb.auth.updateUser({ password: p });
    if (error) return toast('خطأ: ' + error.message);
    toast('تم تغيير كلمة المرور ✓'); closeSheet();
  };
};
let usersCache = [];
async function loadUsers() {
  const r = await callAdmin({ action: 'list' });
  if (r.error) { $('#usersList').innerHTML = `<p class="err">${esc(r.error)}</p>`; return; }
  usersCache = r.users;
  $('#usersList').innerHTML = usersCache.map(u => `<div class="list-item" data-id="${u.id}" style="cursor:pointer">
    <div><b>${esc(u.full_name)}</b><div class="muted" style="direction:ltr;text-align:right">${esc(u.username)}</div></div>
    <div>${u.is_admin ? '<span class="tag">مدير</span>' : ''}${!u.is_admin && u.can_view_all ? '<span class="tag">عرض الكل</span>' : ''}${!u.is_admin && u.can_edit ? '<span class="tag">تعديل</span>' : ''}${!u.is_admin && !u.can_view_all && !u.can_edit ? '<span class="tag">إدخال فقط</span>' : ''}${!u.active ? '<span class="tag" style="background:var(--exp);color:#fff">موقوف</span>' : ''}</div></div>`).join('');
  $$('#usersList .list-item').forEach(el => el.onclick = () => userSheet(usersCache.find(u => u.id === el.dataset.id)));
}
function permsHtml(u) {
  const sw = (id, label, on) => `<label class="switch"><span>${label}</span><input type="checkbox" id="${id}" ${on ? 'checked' : ''}></label>`;
  return sw('uAdmin', 'مدير (كل الصلاحيات + إدارة المستخدمين)', u.is_admin) +
    sw('uView', 'عرض كل الحركات والتقارير والتصدير', u.can_view_all) +
    sw('uEdit', 'تعديل وحذف الحركات', u.can_edit);
}
function userSheet(u) {
  const s = sheet(`<h3>${esc(u.full_name)}</h3><p class="muted" style="direction:ltr;text-align:right">${esc(u.username)}</p>
    <label class="f">الاسم</label><input class="in" id="uName" value="${esc(u.full_name)}">
    <div class="sec-title">الصلاحيات</div>${permsHtml(u)}
    <label class="switch"><span>الحساب نشط</span><input type="checkbox" id="uActive" ${u.active ? 'checked' : ''}></label>
    <button class="btn" id="uSave">حفظ</button>
    <div class="sec-title">تغيير كلمة مرور المستخدم</div>
    <div class="row"><input class="in" id="uPass" type="text" placeholder="كلمة مرور جديدة" style="direction:ltr" autocomplete="off"><button class="btn sec sm" id="uPassBtn">تعيين</button></div>
    <button class="btn sec" id="uClose">إغلاق</button>`);
  $('#uClose', s).onclick = closeSheet;
  $('#uSave', s).onclick = async () => {
    const r = await callAdmin({ action: 'update', id: u.id, full_name: $('#uName', s).value.trim() || u.username,
      is_admin: $('#uAdmin', s).checked, can_view_all: $('#uView', s).checked, can_edit: $('#uEdit', s).checked, active: $('#uActive', s).checked });
    if (r.error) return toast(r.error);
    toast('تم الحفظ ✓'); closeSheet(); loadUsers();
    if (u.id === me.id) { await loadProfile(me.id); applyPerms(); }
  };
  $('#uPassBtn', s).onclick = async () => {
    const r = await callAdmin({ action: 'reset_password', id: u.id, password: $('#uPass', s).value });
    if (r.error) return toast(r.error); toast('تم تغيير كلمة المرور ✓'); $('#uPass', s).value = '';
  };
}
$('#addUserBtn').onclick = () => {
  const s = sheet(`<h3>مستخدم جديد</h3>
    <label class="f">الاسم</label><input class="in" id="nName">
    <label class="f">اسم المستخدم (إنجليزي صغير بدون مسافات)</label><input class="in" id="nUser" autocapitalize="none" autocomplete="off" style="direction:ltr">
    <label class="f">كلمة المرور</label><input class="in" id="nPass" type="text" autocomplete="off" style="direction:ltr">
    <div class="sec-title">الصلاحيات (الافتراضي: إدخال فقط)</div>${permsHtml({})}
    <button class="btn" id="nSave">إضافة</button><button class="btn sec" id="nClose">إلغاء</button>`);
  $('#nClose', s).onclick = closeSheet;
  $('#nSave', s).onclick = async () => {
    const r = await callAdmin({ action: 'create', full_name: $('#nName', s).value.trim(), username: $('#nUser', s).value.trim().toLowerCase(), password: $('#nPass', s).value,
      is_admin: $('#uAdmin', s).checked, can_view_all: $('#uView', s).checked, can_edit: $('#uEdit', s).checked });
    if (r.error) return toast(r.error);
    toast('تمت إضافة المستخدم ✓'); closeSheet(); loadUsers();
  };
};
function renderCatsAdmin() {
  const kn = { expense: 'مصروف', income: 'وارد', both: 'الاثنين' };
  $('#catsList').innerHTML = cats.map(c => `<div class="list-item"><span>${esc(c.name)} <span class="tag">${kn[c.kind]}</span></span>
    <label class="row" style="flex:none;gap:6px"><span class="muted">${c.active ? 'ظاهر' : 'مخفي'}</span><input type="checkbox" data-id="${c.id}" ${c.active ? 'checked' : ''}></label></div>`).join('');
  $$('#catsList input').forEach(i => i.onchange = async () => {
    const { error } = await sb.from('categories').update({ active: i.checked }).eq('id', i.dataset.id);
    if (error) return toast(error.message); await loadCats(); renderCats(); renderCatsAdmin();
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
async function callNotify(body) {
  const { data, error } = await sb.functions.invoke('notify', { body });
  if (error) { try { const j = await error.context.json(); return { error: j.error || error.message }; } catch { return { error: error.message }; } }
  return data;
}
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
async function loadCash() {
  if (!can.admin()) return;
  const cached = ls.get('cash', null);
  const paint = c => {
    if (!c) return;
    $('#cashNow').textContent = money(c.cash);
    $('#tInc').textContent = money(c.total_income); $('#tExp').textContent = money(c.total_expense); $('#tCus').textContent = money(c.custody_out);
    $('#mOpen').textContent = money(c.mOpen); $('#mInc').textContent = money(c.mInc); $('#mExp').textContent = money(c.mExp);
    $('#cashAsOf').textContent = (c._offline ? 'آخر تحديث: ' : 'محدّث الآن • ') + fmtDT(c.at);
  };
  paint(cached && { ...cached, _offline: true });
  renderCustodyLists();
  if (!navigator.onLine) return;
  const now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth(), 1);
  $('#monthTitle').textContent = 'شهر ' + m0.toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
  const [{ data: all, error }, { data: open }, { data: mt }] = await Promise.all([
    sb.rpc('treasury_summary'), sb.rpc('treasury_summary', { p_to: m0.toISOString() }),
    sb.from('transactions').select('kind,amount').eq('deleted', false).gte('occurred_at', m0.toISOString())
  ]);
  if (error) return toast(error.message);
  await loadCustodies();
  const c = { ...all[0], mOpen: open?.[0]?.cash || 0,
    mInc: (mt || []).filter(r => r.kind === 'income').reduce((s, r) => s + +r.amount, 0),
    mExp: (mt || []).filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0), at: new Date().toISOString() };
  ls.set('cash', c); paint(c); renderCustodyLists(); renderCustodyAlert();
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
  const holders = [...new Set(custodies.map(x => x.holder))];
  return `<label class="f">اسم الفرد</label><input class="in" id="cHolder" list="holdersDl" value="${esc(c.holder || '')}" placeholder="مثال: محمد — مشتريات">
    <datalist id="holdersDl">${holders.map(h => `<option value="${esc(h)}">`).join('')}</datalist>
    <label class="f">المبلغ</label><input class="in amount" id="cAmt" inputmode="decimal" value="${c.amount || ''}" placeholder="0">
    <label class="f">التاريخ والوقت</label><input class="in" id="cWhen" type="datetime-local" value="${toLocalInput(c.given_at ? new Date(c.given_at) : new Date())}">
    <label class="f">ملاحظة (اختياري)</label><input class="in" id="cNote" value="${esc(c.note || '')}" placeholder="مثال: شراء قطع غيار من التوفيقية">`;
}
function readCustodyForm(s) {
  const holder = $('#cHolder', s).value.trim(), amount = parseAmount($('#cAmt', s).value);
  if (!holder) { toast('اكتب اسم الفرد'); return null; }
  if (!amount) { toast('اكتب المبلغ'); return null; }
  return { holder, amount, given_at: new Date($('#cWhen', s).value).toISOString(), note: $('#cNote', s).value.trim() || null };
}
$('#addCustodyBtn').onclick = () => {
  const s = sheet(`<h3>صرف عهدة لفرد</h3>${custodyForm()}<button class="btn" id="cSave">حفظ العهدة</button><button class="btn sec" id="cClose">إلغاء</button>`);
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
    ${c.status === 'open' ? `<div class="sec-title">تسوية العهدة</div>
      <label class="f">المبلغ المرتجع للخزنة</label><input class="in amount" id="cRet" inputmode="decimal" value="${Math.max(0, +c.remaining)}">
      <label class="f">ملاحظة التسوية (اختياري)</label><input class="in" id="cCloseNote">
      <p class="muted" id="cDiff"></p>
      <button class="btn" id="cSettle">تسوية وإغلاق العهدة</button>` : `<button class="btn sec" id="cReopen">إعادة فتح العهدة</button>`}
    <button class="btn sec" id="cEdit">تعديل بيانات العهدة</button>
    <button class="btn red" id="cDel">حذف العهدة</button>
    <button class="btn sec" id="cX">إغلاق</button>`);
  $('#cX', s).onclick = closeSheet;
  const { data: txs } = await sb.from('transactions').select('*').eq('custody_id', c.id).eq('deleted', false).order('occurred_at');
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
  $('#cEdit', s).onclick = () => {
    const s2 = sheet(`<h3>تعديل العهدة</h3>${custodyForm(c)}<button class="btn" id="cSave">حفظ</button><button class="btn sec" id="cClose">إلغاء</button>`);
    $('#cClose', s2).onclick = closeSheet;
    $('#cSave', s2).onclick = async () => {
      const v = readCustodyForm(s2); if (!v) return;
      const { error } = await sb.from('custodies').update(v).eq('id', c.id);
      if (error) return toast(error.message); toast('تم التعديل ✓'); closeSheet(); loadCash();
    };
  };
  $('#cDel', s).onclick = async () => {
    if ((txs || []).length) return toast('لا يمكن حذف عهدة عليها مصروفات — عدّل المصروفات أولًا');
    if (!confirm('حذف هذه العهدة؟')) return;
    const { error } = await sb.from('custodies').update({ deleted: true }).eq('id', c.id);
    if (error) return toast(error.message); toast('تم الحذف'); closeSheet(); loadCash();
  };
}

/* ---------- service worker ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

boot();
