/* حسابات المركبات — PWA */
const VERSION = '1.0.0';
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
      if (session) { await loadProfile(session.user.id); await loadCats(); }
      if (!me.active) { alert('هذا الحساب موقوف'); return logout(); }
    } catch (e) { console.warn(e); }
  }
  applyPerms(); renderCats(); updateBadge();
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
  $('#balCard').classList.toggle('hidden', !can.viewAll());
  $('#exportBtn').classList.toggle('hidden', !can.viewAll());
  $('.tabs [data-v="list"]').lastChild.textContent = can.viewAll() ? 'الحركات' : 'حركاتي';
}

/* ---------- navigation ---------- */
let view = 'add';
const titles = { add: 'إضافة حركة', list: 'الحركات والتقارير', set: 'الإعدادات' };
function go(v) {
  view = v;
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  ['add', 'list', 'set'].forEach(x => $('#v-' + x).classList.toggle('hidden', x !== v));
  $('#title').textContent = v === 'list' && !can.viewAll() ? 'حركاتي' : titles[v];
  window.scrollTo(0, 0);
  refreshCurrent();
}
$$('.tabs button').forEach(b => b.onclick = () => go(b.dataset.v));
function refreshCurrent() {
  if (!me || $('#app').classList.contains('hidden')) return;
  if (view === 'add') loadRecent();
  if (view === 'list') loadList();
  if (view === 'set') loadSettings();
}

/* ---------- ADD ---------- */
$$('#kindSeg button').forEach(b => b.onclick = () => {
  kind = b.dataset.k; cat = null;
  $$('#kindSeg button').forEach(x => x.classList.toggle('on', x === b));
  renderCats();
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
  $('#amt').value = ''; $('#note').value = ''; cat = null; customWhen = false;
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
  const item = { id: uuid(), kind, amount, category: cat, note: $('#note').value.trim() || null, occurred_at: when.toISOString(), created_by: me.id };
  setQueue([...queue(), item]);
  toast(navigator.onLine ? 'تم الحفظ ✓' : 'تم الحفظ على الجهاز — سيُرفع عند الاتصال');
  resetForm(); loadRecent(); flush();
};
async function loadRecent() {
  const pend = queue().slice().reverse();
  let rows = ls.get('recent', []);
  if (navigator.onLine) {
    const { data } = await sb.from('transactions').select('*').eq('created_by', me.id).eq('deleted', false).order('created_at', { ascending: false }).limit(5);
    if (data) { rows = data; ls.set('recent', rows); }
  }
  const all = [...pend.map(x => ({ ...x, _p: 1 })), ...rows.filter(r => !pend.some(p => p.id === r.id))].slice(0, 6);
  $('#recentList').innerHTML = all.length ? all.map(txRow).join('') : '<div class="empty">لا توجد حركات بعد</div>';
  bindRows($('#recentList'), all);
}
function txRow(t) {
  return `<div class="tx" data-id="${t.id}">
    <div class="ic ${t.kind}">${t.kind === 'income' ? '+' : '−'}</div>
    <div class="mid"><div>${esc(t.category || '')}${t.note ? ' — ' + esc(t.note) : ''}</div>
      <small>${fmtDT(t.occurred_at)}${t._who ? ' • ' + esc(t._who) : ''}</small>${t._p ? '<div class="pend">⏳ لم تُرفع بعد</div>' : ''}</div>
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
async function loadList() {
  const { from, to } = range();
  const fk = $('#fKind').value, fc = $('#fCat').value;
  let rows = null;
  if (navigator.onLine) {
    let q = sb.from('transactions').select('*').eq('deleted', false).gte('occurred_at', from.toISOString()).lt('occurred_at', to.toISOString()).order('occurred_at', { ascending: false }).limit(5000);
    if (fk) q = q.eq('kind', fk); if (fc) q = q.eq('category', fc);
    const { data, error } = await q;
    if (!error) rows = data;
    if (can.viewAll()) {
      const { data: ps } = await sb.from('profiles').select('id,full_name,username');
      if (ps) { people = Object.fromEntries(ps.map(p => [p.id, p.full_name || p.username])); ls.set('people', people); }
      const { data: b } = await sb.rpc('balance_summary');
      if (b && b[0]) { $('#balAll').textContent = money(b[0].balance); ls.set('bal', b[0].balance); }
    }
  }
  if (!rows) { rows = (ls.get('listCache', [])).filter(r => new Date(r.occurred_at) >= from && new Date(r.occurred_at) < to && (!fk || r.kind === fk) && (!fc || r.category === fc)); $('#balAll').textContent = money(ls.get('bal', 0)) + ' *'; }
  else if (period === 'this' && !fk && !fc) ls.set('listCache', rows);
  const pend = queue().filter(r => new Date(r.occurred_at) >= from && new Date(r.occurred_at) < to && (!fk || r.kind === fk) && (!fc || r.category === fc)).map(x => ({ ...x, _p: 1 }));
  const all = [...pend, ...rows.filter(r => !pend.some(p => p.id === r.id))]
    .map(r => ({ ...r, _who: can.viewAll() ? people[r.created_by] : '' }))
    .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));
  lastRows = all;
  const inc = all.filter(r => r.kind === 'income').reduce((s, r) => s + +r.amount, 0);
  const exp = all.filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0);
  $('#kInc').textContent = money(inc); $('#kExp').textContent = money(exp);
  $('#kNet').textContent = money(inc - exp); $('#kNet').className = 'amt ' + (inc - exp >= 0 ? 'income' : 'expense');
  // group by day
  const groups = {};
  all.forEach(r => { const k = toDateInput(new Date(r.occurred_at)); (groups[k] = groups[k] || []).push(r); });
  const box = $('#txList');
  box.innerHTML = all.length ? Object.keys(groups).map(k => {
    const g = groups[k]; const dExp = g.filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0);
    return `<div class="day"><span>${fmtDate(g[0].occurred_at)}</span><span>${dExp ? 'منصرف ' + money(dExp) : ''}</span></div><div class="card" style="padding:0 14px">${g.map(txRow).join('')}</div>`;
  }).join('') : '<div class="card empty">لا توجد حركات في هذه الفترة</div>';
  bindRows(box, all);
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
    <label class="f">البيان</label><textarea class="in" id="eNote" rows="2">${esc(t.note || '')}</textarea>
    <label class="f">التاريخ والوقت</label><input class="in" id="eWhen" type="datetime-local" value="${toLocalInput(new Date(t.occurred_at))}">`;
}
function readTxForm(s) {
  const k = $('#eKind .on', s).dataset.k;
  const amount = parseAmount($('#eAmt', s).value);
  if (!amount) { toast('المبلغ غير صحيح'); return null; }
  return { kind: k, amount, category: $('#eCat', s).value, note: $('#eNote', s).value.trim() || null, occurred_at: new Date($('#eWhen', s).value).toISOString() };
}
function bindKindSeg(s) { $$('#eKind button', s).forEach(b => b.onclick = () => $$('#eKind button', s).forEach(x => x.classList.toggle('on', x === b))); }
function editTx(t) {
  const s = sheet(`<h3>تعديل حركة</h3>${txForm(t)}
    <p class="muted">أضيفت بواسطة ${esc(people[t.created_by] || (t.created_by === me.id ? me.full_name : '—'))} في ${fmtDT(t.created_at)}${t.updated_at ? '<br>آخر تعديل: ' + fmtDT(t.updated_at) : ''}</p>
    <button class="btn" id="eSave">حفظ التعديل</button>
    ${can.admin() ? '<button class="btn sec" id="eHist">سجل تعديلات هذه الحركة</button><div id="eHistBox"></div>' : ''}
    <button class="btn red" id="eDel">حذف الحركة</button>
    <button class="btn sec" id="eClose">إغلاق</button>`);
  bindKindSeg(s);
  $('#eClose', s).onclick = closeSheet;
  $('#eSave', s).onclick = async () => {
    if (!navigator.onLine) return toast('التعديل يحتاج اتصال بالإنترنت');
    const v = readTxForm(s); if (!v) return;
    const { error } = await sb.from('transactions').update(v).eq('id', t.id);
    if (error) return toast('خطأ: ' + error.message);
    toast('تم التعديل ✓'); closeSheet(); refreshCurrent();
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
  bindKindSeg(s);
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
  const running = !fk && !fc;
  let bal = opening;
  const head = ['التاريخ', 'الوقت', 'النوع', 'البند', 'البيان', 'وارد', 'منصرف'].concat(running ? ['الرصيد'] : []).concat(['أضيف بواسطة']);
  const data = [head];
  if (running) data.push(['', '', '', 'رصيد أول المدة', '', '', '', opening, '']);
  rows.forEach(r => {
    const d = new Date(r.occurred_at);
    bal += r.kind === 'income' ? +r.amount : -r.amount;
    const line = [toDateInput(d), `${pad(d.getHours())}:${pad(d.getMinutes())}`, r.kind === 'income' ? 'وارد' : 'مصروف', r.category || '', r.note || '',
      r.kind === 'income' ? +r.amount : '', r.kind === 'expense' ? +r.amount : ''];
    if (running) line.push(Math.round(bal * 100) / 100);
    line.push(people[r.created_by] || '');
    data.push(line);
  });
  const inc = rows.filter(r => r.kind === 'income').reduce((s, r) => s + +r.amount, 0);
  const exp = rows.filter(r => r.kind === 'expense').reduce((s, r) => s + +r.amount, 0);
  data.push([]); data.push(['', '', '', 'الإجمالي', '', inc, exp].concat(running ? [Math.round(bal * 100) / 100] : []));
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 12 }, { wch: 7 }, { wch: 8 }, { wch: 16 }, { wch: 40 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 16 }];
  // summary by category
  const byCat = {};
  rows.forEach(r => { const k = r.category || '—'; byCat[k] = byCat[k] || { inc: 0, exp: 0, n: 0 }; byCat[k][r.kind === 'income' ? 'inc' : 'exp'] += +r.amount; byCat[k].n++; });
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
  if (can.admin() && navigator.onLine) { loadUsers(); renderCatsAdmin(); }
}
$('#bioToggle').onchange = async e => {
  if (e.target.checked) {
    try { await bioEnable(); toast('تم تفعيل القفل بالبصمة ✓'); }
    catch (err) { e.target.checked = false; toast('لم يتم التفعيل'); }
  } else { ls.del('bio'); toast('تم إيقاف القفل بالبصمة'); }
};
$('#logoutBtn').onclick = logout;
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

/* ---------- service worker ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

boot();
