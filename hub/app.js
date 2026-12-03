'use strict';
const SB_URL = 'https://knetfcjvjskxnuphlpqq.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtuZXRmY2p2anNreG51cGhscHFxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyNTQwNDgsImV4cCI6MjExMTgzMDA0OH0.KS4xXoYRizkI4WuLZ1hLGm8CoRjKv0Ci9_KBXxblvPE';
const VAPID = 'BF3fyZur46y5Ufmvu9ajPIdtWHm3046T5PeKxeSRx1cbA7CPjZNLZQDUcRlvf_PKF15dc0XXsquwrcXlEHtEGVE';
const sb = supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const $ = (id) => document.getElementById(id);
const S = { user: null, tasks: [], renewals: [], links: [], captures: [], fleet: [], filter: 'all', editing: null, armed: null, signup: false };
const CAT = { car: 'السيارات', me: 'شخصي', work: 'الأعمال' };
const KIND = {
  task: ['مهمة', 'b-blue'], renewal: ['تجديد', 'b-amber'], expense: ['مصروف', 'b-red'],
  opportunity: ['فرصة', 'b-green'], note: ['ملاحظة', 'b-gray']
};

// ---------- helpers ----------
function el(tag, attrs, kids) {
  const n = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null) continue;
    if (k === 'text') n.textContent = v;
    else if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  (kids || []).forEach((c) => c && n.appendChild(c));
  return n;
}
function msg(text, ok) {
  const m = $('msg');
  if (!text) { m.classList.add('hidden'); return; }
  m.textContent = text; m.classList.toggle('ok', !!ok); m.classList.remove('hidden');
  if (ok) setTimeout(() => { if (m.textContent === text) m.classList.add('hidden'); }, 3000);
}
function cairoToday() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()); }
function daysLeft(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return null;
  return Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(cairoToday() + 'T00:00:00Z')) / 86400000);
}
function fmtDate(s) {
  try { return new Date(s + 'T12:00:00Z').toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (_) { return s; }
}
function badgeClass(d) { return d < 0 ? 'b-red' : d <= 7 ? 'b-amber' : d <= 30 ? 'b-blue' : 'b-gray'; }
function checkSvg() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'M5 12l5 5L20 7'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', '#fff');
  p.setAttribute('stroke-width', '3'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  s.appendChild(p); return s;
}
function delBtn(key, onDelete) {
  const armed = S.armed === key;
  return el('button', {
    type: 'button', class: 'iconbtn' + (armed ? ' confirm' : ''), 'aria-label': armed ? 'تأكيد الحذف' : 'حذف', text: armed ? 'تأكيد' : '✕',
    onclick: () => {
      if (S.armed === key) { S.armed = null; onDelete(); }
      else { S.armed = key; render(); setTimeout(() => { if (S.armed === key) { S.armed = null; render(); } }, 3000); }
    }
  });
}
async function run(p, okText) {
  const { error } = await p;
  if (error) { msg('تعذّر الحفظ: تحقّق من الاتصال وحاول مرة أخرى.'); console.error(error); return false; }
  if (okText) msg(okText, true);
  await loadAll();
  return true;
}

// ---------- data ----------
async function loadAll() {
  const [t, r, l, c] = await Promise.all([
    sb.from('tasks').select('*').order('done').order('due_date', { nullsFirst: false }).order('created_at').limit(300),
    sb.from('renewals').select('*').order('expires_on').limit(300),
    sb.from('links').select('*').order('sort').order('created_at').limit(60),
    sb.from('captures').select('*').order('created_at', { ascending: false }).limit(30)
  ]);
  if (t.error || r.error || l.error || c.error) { msg('تعذّر تحميل البيانات. تحقّق من الاتصال.'); return; }
  S.tasks = t.data; S.renewals = r.data; S.links = l.data; S.captures = c.data;
  render();
}
async function loadFleet() {
  const { data, error } = await sb.functions.invoke('notify', { body: { mode: 'fleet' } });
  if (!error && data && Array.isArray(data.alerts)) { S.fleet = data.alerts; render(); }
}

// ---------- render ----------
function render() {
  const today = cairoToday();
  // tasks
  const open = S.tasks.filter((t) => !t.done);
  const doneToday = S.tasks.filter((t) => t.done && t.done_at && new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(t.done_at)) === today);
  const tb = $('tasks'); tb.replaceChildren();
  if (!S.tasks.length) tb.appendChild(el('div', { class: 'empty', text: 'لا مهام بعد. أضف أول مهمة.' }));
  S.tasks.forEach((t) => {
    const d = daysLeft(t.due_date);
    const due = t.due_date ? (d < 0 ? 'متأخرة ' + Math.abs(d) + ' يومًا' : d === 0 ? 'اليوم' : d === 1 ? 'غدًا' : fmtDate(t.due_date)) : null;
    const sub = [due, t.source === 'capture' ? 'من الالتقاط' : null].filter(Boolean).join(' · ');
    tb.appendChild(el('div', { class: 'row' + (t.done ? ' done' : '') }, [
      el('button', {
        type: 'button', class: 'check' + (t.done ? ' on' : ''), 'aria-label': t.done ? 'إلغاء الإنجاز' : 'تم',
        onclick: () => run(sb.from('tasks').update({ done: !t.done, done_at: t.done ? null : new Date().toISOString() }).eq('id', t.id))
      }, t.done ? [checkSvg()] : []),
      el('div', { class: 'grow' }, [el('span', { class: 'title', text: t.text }), sub ? el('span', { class: 'sub', text: sub, style: (!t.done && d !== null && d < 0) ? 'color:var(--danger)' : null }) : null]),
      delBtn('t' + t.id, () => run(sb.from('tasks').delete().eq('id', t.id)))
    ]));
  });
  $('clearDone').classList.toggle('hidden', !S.tasks.some((t) => t.done));

  // renewals
  const ren = S.renewals.map((r) => ({ ...r, d: daysLeft(r.expires_on) }));
  const soon = ren.filter((r) => r.d <= 30);
  const overdueTasks = open.filter((t) => t.due_date && daysLeft(t.due_date) <= 0);
  $('s-open').textContent = open.length;
  $('s-alerts').textContent = soon.length + S.fleet.length + (overdueTasks.length ? 1 : 0);
  $('s-done').textContent = doneToday.length;

  const ab = $('alerts'); ab.replaceChildren();
  const alertRow = (color, title, sub) => el('div', { class: 'row' }, [el('span', { class: 'dot', style: 'background:' + color }), el('div', { class: 'grow' }, [el('span', { class: 'title', text: title }), el('span', { class: 'sub', text: sub })])]);
  soon.forEach((r) => {
    const label = r.d < 0 ? 'انتهى منذ ' + Math.abs(r.d) + ' يومًا' : r.d === 0 ? 'ينتهي اليوم' : 'ينتهي خلال ' + r.d + ' يومًا';
    ab.appendChild(alertRow(r.d <= 7 ? 'var(--warn)' : 'var(--accent)', r.title + ' — ' + label, 'التجديدات · ' + (CAT[r.cat] || '')));
  });
  if (overdueTasks.length) ab.appendChild(alertRow('var(--danger)', overdueTasks.length + ' مهمة مستحقة اليوم أو متأخرة', 'المهام'));
  S.fleet.forEach((f) => ab.appendChild(alertRow('var(--warn)', f, 'مصروفات الأسطول')));
  if (!ab.childNodes.length) ab.appendChild(el('div', { class: 'empty', text: 'لا تنبيهات اليوم.' }));

  const fb = $('filters'); fb.replaceChildren();
  [['all', 'الكل'], ['car', 'السيارات'], ['me', 'شخصي'], ['work', 'الأعمال']].forEach(([k, l]) =>
    fb.appendChild(el('button', { type: 'button', class: 'pill' + (S.filter === k ? ' on' : ''), text: l, onclick: () => { S.filter = k; render(); } })));
  const rb = $('renewals'); rb.replaceChildren();
  const list = ren.filter((r) => S.filter === 'all' || r.cat === S.filter);
  if (!list.length) rb.appendChild(el('div', { class: 'empty', text: 'لا تجديدات هنا. أضف رخصة أو تأمينًا أو اشتراكًا.' }));
  list.forEach((r) => {
    rb.appendChild(el('div', { class: 'row', style: 'flex-wrap:wrap' }, [
      el('div', { class: 'badge ' + badgeClass(r.d) }, [el('b', { text: String(Math.abs(r.d)) }), el('span', { text: r.d < 0 ? 'يومًا متأخر' : 'يومًا' })]),
      el('div', { class: 'grow' }, [el('span', { class: 'title', text: r.title }), el('span', { class: 'sub', text: [CAT[r.cat], fmtDate(r.expires_on), r.note].filter(Boolean).join(' · ') })]),
      el('div', { style: 'display:flex' }, [
        el('button', { type: 'button', class: 'iconbtn', text: 'تقويم', onclick: () => downloadIcs(r) }),
        el('button', { type: 'button', class: 'iconbtn', text: 'تعديل', onclick: () => openRenew(r) }),
        delBtn('r' + r.id, () => run(sb.from('renewals').delete().eq('id', r.id)))
      ])
    ]));
  });

  // captures
  const cb = $('captures'); cb.replaceChildren();
  if (!S.captures.length) cb.appendChild(el('div', { class: 'empty', text: 'لم تلتقط شيئًا بعد.' }));
  S.captures.forEach((c) => {
    const [kl, kc] = KIND[c.kind] || KIND.note;
    const extra = [c.amount != null ? c.amount + ' ج' : null, c.due_date ? fmtDate(c.due_date) : null, c.routed_id ? 'أُضيفت تلقائيًا' : null].filter(Boolean).join(' · ');
    const actions = [];
    if (!c.routed_id && (c.kind === 'note' || c.kind === 'opportunity' || c.kind === 'expense')) {
      actions.push(el('button', { type: 'button', class: 'iconbtn', text: 'اجعلها مهمة', onclick: () => run(sb.from('tasks').insert({ text: c.title || c.raw, source: 'capture' }), 'أُضيفت إلى المهام') }));
    }
    actions.push(el('button', { type: 'button', class: 'iconbtn', text: 'نسخ', onclick: () => navigator.clipboard && navigator.clipboard.writeText(c.raw).then(() => msg('نُسخ النص', true)) }));
    actions.push(delBtn('c' + c.id, () => run(sb.from('captures').delete().eq('id', c.id))));
    cb.appendChild(el('div', { class: 'row', style: 'flex-direction:column;align-items:stretch;gap:6px' }, [
      el('span', { class: 'title', text: c.title || c.raw }),
      c.title && c.title !== c.raw ? el('span', { class: 'sub', text: '«' + c.raw + '»' }) : null,
      el('div', { class: 'between', style: 'flex-wrap:wrap' }, [
        el('span', { class: 'tag ' + kc, text: kl + (extra ? ' · ' + extra : '') }),
        el('div', { style: 'display:flex;flex-wrap:wrap' }, actions)
      ])
    ]));
  });

  // links
  const lb = $('links'); lb.replaceChildren();
  if (!S.links.length) lb.appendChild(el('div', { class: 'card empty', style: 'grid-column:1/-1', text: 'أضف روابط تطبيقاتك لتفتحها بضغطة.' }));
  S.links.forEach((l) => {
    const a = /^https:\/\//i.test(l.url) ? el('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.name }) : el('span', { class: 'title', text: l.name });
    lb.appendChild(el('div', { class: 'card link' }, [a, delBtn('l' + l.id, () => run(sb.from('links').delete().eq('id', l.id)))]));
  });
}

// ---------- calendar (.ics) ----------
function downloadIcs(r) {
  const d = r.expires_on.replace(/-/g, '');
  const next = new Date(r.expires_on + 'T00:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
  const d2 = next.toISOString().slice(0, 10).replace(/-/g, '');
  const esc = (s) => String(s || '').replace(/[\\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daily Hub//AR', 'BEGIN:VEVENT',
    'UID:' + r.id + '@dailyhub', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + d2, 'SUMMARY:' + esc('انتهاء: ' + r.title), 'DESCRIPTION:' + esc(r.note),
    'BEGIN:VALARM', 'TRIGGER:-P7D', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(r.title), 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = el('a', { href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: 'renewal.ics' });
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- forms ----------
function openRenew(r) {
  S.editing = r ? r.id : null;
  $('rTitle').value = r ? r.title : ''; $('rCat').value = r ? r.cat : 'car';
  $('rDate').value = r ? r.expires_on : ''; $('rNote').value = r ? (r.note || '') : '';
  $('renewForm').classList.remove('hidden'); $('rTitle').focus();
}
function closeRenew() { S.editing = null; $('renewForm').classList.add('hidden'); }
$('newRenew').addEventListener('click', () => openRenew(null));
$('rCancel').addEventListener('click', closeRenew);
$('renewForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { title: $('rTitle').value.trim(), cat: $('rCat').value, expires_on: $('rDate').value, note: $('rNote').value.trim() || null };
  if (!body.title || !body.expires_on) return;
  const id = S.editing; closeRenew();
  await run(id ? sb.from('renewals').update(body).eq('id', id) : sb.from('renewals').insert(body), 'حُفظ التجديد');
});
$('taskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('taskInput').value.trim(); if (!text) return;
  const due = $('taskDue').value || null;
  $('taskInput').value = ''; $('taskDue').value = '';
  await run(sb.from('tasks').insert({ text, due_date: due }));
});
$('clearDone').addEventListener('click', () => run(sb.from('tasks').delete().eq('done', true)));
$('linkForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('lName').value.trim(), url = $('lUrl').value.trim();
  if (!/^https:\/\//i.test(url)) { msg('الرابط يجب أن يبدأ بـ https://'); return; }
  $('lName').value = ''; $('lUrl').value = '';
  await run(sb.from('links').insert({ name, url }), 'أُضيف الرابط');
});

// ---------- capture ----------
$('capSend').addEventListener('click', async () => {
  const text = $('capText').value.trim(); if (!text) { $('capText').focus(); return; }
  const b = $('capSend'); b.disabled = true; b.textContent = 'جارٍ التصنيف…';
  const { data, error } = await sb.functions.invoke('capture', { body: { text } });
  b.disabled = false; b.textContent = 'حفظ وتصنيف';
  if (error || !data || data.error) { msg('تعذّر الحفظ. حاول مرة أخرى.'); return; }
  $('capText').value = '';
  const k = (KIND[data.capture.kind] || KIND.note)[0];
  if (!data.ai_configured) msg('حُفظت كملاحظة. التصنيف الذكي يعمل بعد إضافة مفتاح Claude في Supabase.');
  else msg('حُفظت: ' + k + (data.routed_to === 'tasks' ? ' — وأُضيفت إلى المهام' : data.routed_to === 'renewals' ? ' — وأُضيفت إلى التجديدات' : ''), true);
  await loadAll();
});
(function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('micBtn'), hint = $('micHint');
  if (!SR) {
    hint.textContent = 'التسجيل المباشر غير متاح هنا. اضغط في الخانة واستخدم زر الميكروفون في لوحة المفاتيح.';
    btn.addEventListener('click', () => $('capText').focus());
    return;
  }
  let rec = null, base = '';
  btn.addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = 'ar-EG'; rec.interimResults = true; rec.continuous = false;
    base = $('capText').value ? $('capText').value + ' ' : '';
    rec.onresult = (ev) => { let t = ''; for (const r of ev.results) t += r[0].transcript; $('capText').value = base + t; };
    rec.onerror = () => { hint.textContent = 'تعذّر التسجيل. اسمح بالميكروفون أو اكتب بدلًا من ذلك.'; };
    rec.onend = () => { rec = null; btn.classList.remove('rec'); if (hint.textContent.startsWith('جارٍ')) hint.textContent = 'راجع النص ثم اضغط «حفظ وتصنيف»'; };
    btn.classList.add('rec'); hint.textContent = 'جارٍ الاستماع… اضغط للإيقاف';
    try { rec.start(); } catch (_) { rec = null; btn.classList.remove('rec'); }
  });
})();

// ---------- push ----------
function b64ToBytes(s) { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)); }
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
async function pushStatus() {
  const st = $('pushState');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    st.textContent = standalone ? 'هذا الجهاز لا يدعم الإشعارات.' : 'على iPhone: افتح الصفحة في Safari، ثم «مشاركة» ← «إضافة إلى الشاشة الرئيسية»، وافتح التطبيق من الأيقونة ثم فعّل الإشعارات.';
    $('pushOn').disabled = true; $('pushTest').disabled = true; return;
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  st.textContent = sub ? 'الإشعارات مفعّلة على هذا الجهاز. تصلك صباحًا (8 تقريبًا) عند وجود تنبيه، وملخص كل جمعة.' : 'الإشعارات غير مفعّلة على هذا الجهاز.';
  $('pushOn').textContent = sub ? 'إعادة التفعيل' : 'تفعيل الإشعارات';
  $('pushTest').disabled = !sub;
}
$('pushOn').addEventListener('click', async () => {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { msg('لم تُمنح الإذن. فعّله من إعدادات iPhone ← الإشعارات ← Daily Hub.'); return; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) });
    const j = sub.toJSON();
    const { error } = await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_id: S.user.id }, { onConflict: 'endpoint' });
    if (error) throw error;
    msg('فُعّلت الإشعارات', true);
  } catch (e) { console.error(e); msg('تعذّر تفعيل الإشعارات على هذا الجهاز.'); }
  pushStatus();
});
$('pushTest').addEventListener('click', async () => {
  const { data, error } = await sb.functions.invoke('notify', { body: { mode: 'test' } });
  msg(!error && data && data.sent ? 'أُرسل إشعار تجريبي' : 'لم يُرسل. فعّل الإشعارات أولًا.', !error && data && data.sent);
});
$('weeklyBtn').addEventListener('click', async () => {
  const { data, error } = await sb.functions.invoke('notify', { body: { mode: 'weekly' } });
  $('weekly').textContent = error || !data ? 'تعذّر جلب الملخص.' : data.body;
  $('weekly').style.whiteSpace = 'pre-line';
});

// ---------- nav ----------
function show(v) {
  document.querySelectorAll('#nav button').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
  ['today', 'renew', 'capture', 'more'].forEach((k) => $('v-' + k).classList.toggle('hidden', k !== v));
  window.scrollTo(0, 0);
}
document.querySelectorAll('#nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.v)));

// ---------- auth ----------
$('aSwitch').addEventListener('click', () => {
  S.signup = !S.signup;
  $('aBtn').textContent = S.signup ? 'إنشاء حساب' : 'دخول';
  $('aSwitch').textContent = S.signup ? 'لديك حساب؟ تسجيل الدخول' : 'ليس لديك حساب؟ إنشاء حساب';
  $('aPass').setAttribute('autocomplete', S.signup ? 'new-password' : 'current-password');
});
$('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('aEmail').value.trim(), password = $('aPass').value;
  $('aBtn').disabled = true;
  const res = S.signup ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + '/hub/' } }) : await sb.auth.signInWithPassword({ email, password });
  $('aBtn').disabled = false;
  if (res.error) { msg(S.signup ? 'تعذّر إنشاء الحساب: ' + res.error.message : 'البريد أو كلمة المرور غير صحيحة.'); return; }
  if (S.signup && !res.data.session) msg('أرسلنا رابط تأكيد إلى بريدك. افتحه ثم سجّل الدخول.', true);
});
$('signOut').addEventListener('click', () => sb.auth.signOut());

function setUser(user) {
  S.user = user;
  const inApp = !!user;
  $('v-auth').classList.toggle('hidden', inApp);
  ['hdr', 'nav'].forEach((id) => $(id).classList.toggle('hidden', !inApp));
  if (!inApp) { ['today', 'renew', 'capture', 'more'].forEach((k) => $('v-' + k).classList.add('hidden')); return; }
  const now = new Date();
  $('today').textContent = now.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' });
  const h = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'Africa/Cairo' }).format(now));
  $('greet').textContent = (h < 12 ? 'صباح الخير' : 'مساء الخير') + '، أحمد';
  $('who').textContent = user.email || '';
  show('today'); msg('');
  loadAll(); loadFleet(); pushStatus();
}
let lastUid = undefined;
sb.auth.onAuthStateChange((_ev, session) => {
  const u = session ? session.user : null;
  const uid = u ? u.id : null;
  if (uid === lastUid) return;
  lastUid = uid; setTimeout(() => setUser(u), 0);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.user) loadAll(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: '/hub/' }).catch(() => {});
