// Screens, saved data and buttons.
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const D = { companies: [], templates: [], shifts: [], invoices: [], me: {} };
const dlg = $('#dlg'), cellDlg = $('#cell'), addDlg = $('#add');
// Focus the screen itself, not its back button, so no ring is drawn around the button.
for (const d of [dlg, cellDlg, addDlg]) { const show = d.showModal; d.showModal = () => { show.call(d); d.focus({ preventScroll: true }); }; }
let db, downloads, ready = false, view = null, draft = null, out = null, saving = false, seg = 'wait', used = false, ret = null, clean = '', forCo = null, only = '';
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const by = (k, id) => D[k].find(x => x.id === id);
const $$$ = c => sym(D.me) + money(c);
const toast = m => {
  $('#toast')?.remove(); const t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); t.textContent = m;
  (cellDlg.open ? cellDlg : dlg.open ? dlg : addDlg.open ? addDlg : document.body).append(t); setTimeout(() => t.remove(), 4500);
};
const oops = e => toast(e?.code === 'quota_exceeded' ? 'Storage is full. Delete an old template and try again.' : e?.code ? 'Not saved. Check your internet and try again.' : e?.message || 'Something went wrong. Try again.');
const save = (col, { id, ...body }) => db.doc(col + '/' + id).set(JSON.parse(JSON.stringify(body)));

/* ---------- derived ---------- */
const svg = d => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = { next: svg('M9 5l7 7-7 7'), tick: svg('M5 12.5l5 5L19.5 7'), back: svg('M15 5l-7 7 7 7'), up: svg('M12 16V4M7 9l5-5 5 5M4 15v5h16v-5') };
const billed = () => new Map(D.invoices.flatMap(i => i.shiftIds.map(s => [s, i])));
const unbilled = cid => { const b = billed(); return D.shifts.filter(s => !b.has(s.id) && (!cid || s.companyId === cid)).sort((a, z) => (a.date + a.start).localeCompare(z.date + z.start)); };
const invShifts = i => i.shiftIds.map(id => by('shifts', id)).filter(Boolean);
const nextFor = c => { const l = D.invoices.filter(i => i.companyId === c.id).sort((a, b) => b.at - a.at)[0]; return l ? nextNo(l.no) : c.first || 'INV-001'; };

/* ---------- weeks (Monday to Sunday) ---------- */
const weekOf = d => addDays(d, -((local(d).getDay() + 6) % 7));
const short = d => local(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
const range = w => { const e = addDays(w, 6); return (w.slice(0, 7) === e.slice(0, 7) ? local(w).getDate() : short(w)) + ' – ' + short(e) + (e.slice(0, 4) === today().slice(0, 4) ? '' : ' ' + e.slice(0, 4)); };
const weekName = w => w === weekOf(today()) ? 'This week' : w === addDays(weekOf(today()), -7) ? 'Last week' : range(w);
const paidOn = i => i.paidDate || i.date;

/* ---------- lists ---------- */
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const line = s => `<span class="day">${dayName(s.date)}<b>${local(s.date).getDate()}</b>${short(s.date).split(' ')[1]}</span><span class="grow">${t12(s.start)} – ${t12(s.end)}<br><span class="soft">${longHrs(workedMins(s))}${Number(s.brk) ? `<br>${Number(s.brk)} min interval` : ''}${s.note ? '<br>' + esc(s.note) : ''}</span></span><span class="num">${$$$(cents(s))}</span>`;
const sumOf = l => l.reduce((a, i) => a + totals(invShifts(i), i.gst).total, 0);
// Money page: show one company, or all of them when only is empty.
const coKey = i => by('companies', i.companyId) ? i.companyId : 'gone', shown = i => !only || coKey(i) === only;
const coName = i => by('companies', i.companyId)?.name || 'Deleted company';
// Money still to come: a card with the button to press when it arrives.
function card(i) {
  const l = invShifts(i), t = totals(l, i.gst), more = unbilled(i.companyId), late = i.due < today();
  return `<div class="card"><div class="top"><h3>${esc(coName(i))}</h3><span class="num big">${$$$(t.total)}</span></div>
    <p class="soft">${esc(i.no)}, ${many(l.length, 'shift')}, ${longHrs(t.mins)}</p><p class="tag ${late ? 'late' : ''}">${esc(late ? 'Late. It was due ' + dmy(i.due) : 'Should be paid by ' + dmy(i.due))}</p>
    <div class="btns two"><button class="go" data-a="open:pay:${i.id}">I got paid</button><button data-a="open:view:${i.id}">Open invoice</button></div>
    ${more.length ? `<button class="wide" data-a="addto:${i.id}">Add ${many(more.length, 'new shift')} to it</button>` : ''}<details><summary>Shifts and changes</summary>${l.map(s => `<button class="row" data-a="open:shift:${s.id}">${line(s)}</button>`).join('')}<div class="btns two"><button data-a="open:editinv:${i.id}">Edit invoice</button><button class="del" data-a="delinv:${i.id}" data-sure="Delete? Tap again">Delete invoice</button></div></details></div>`;
}
// Money received: one line, like a bank statement. It opens to show the shifts.
function got(i) {
  const l = invShifts(i), d = paidOn(i);
  return `<details class="got"><summary><span class="day">${dayName(d)}<b>${local(d).getDate()}</b>${short(d).split(' ')[1]}</span><span class="grow"><b>${esc(coName(i))}</b><br><span class="soft">${esc(i.no)}, ${many(l.length, 'shift')}</span></span><span class="num">${$$$(sumOf([i]))}</span></summary>
    ${l.map(s => `<div class="row">${line(s)}</div>`).join('')}<div class="btns two"><button data-a="open:view:${i.id}">Open invoice</button><button data-a="unpaid:${i.id}">Undo paid</button></div></details>`;
}
function render() {
  if (!ready) return;
  const un = unbilled(), wait = D.invoices.filter(i => i.status !== 'paid').sort((a, z) => a.due.localeCompare(z.due)), paid = D.invoices.filter(i => i.status === 'paid').sort((a, z) => paidOn(z).localeCompare(paidOn(a)) || z.at - a.at);
  $('#s1').textContent = $$$(un.reduce((a, s) => a + cents(s), 0)); $('#s2').textContent = $$$(sumOf(wait)); $('#s3').textContent = $$$(sumOf(paid));
  const steps = [[D.companies.length, 'open:company', 'Add a company', 'Who you work for, and your pay per hour'], [D.me.name, 'open:me', 'Add my details', 'Your name, ABN and bank account'], [D.templates.length, 'file', 'Add their invoice file', 'Word, Excel or PDF. You can skip this one'], [D.shifts.length, 'add', 'Add your first shift', 'Start, end and interval']];
  $('#noco').hidden = steps.every((q, i) => q[0] || i === 2); 
  $('#steps').innerHTML = steps.map(([ok, a, t, d], i) => ok ? `<div class="step ok"><i>${ICON.tick}</i><span class="grow"><b>${t}</b><br><span class="soft">Done</span></span></div>` : `<button class="step" data-a="${a}" ${i && !D.companies.length ? 'disabled' : ''}><i>${i + 1}</i><span class="grow"><b>${t}</b><br><span class="soft">${d}</span></span>${ICON.next}</button>`).join('');
  const sel = $('#m-companyId'), was = sel.value, opts = D.companies.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  if (sel.dataset.o !== opts) { sel.innerHTML = opts; sel.dataset.o = opts; $('#m-cos').innerHTML = coBtns('m'); if (by('companies', was)) sel.value = was; else prefill('m'); marks('m'); }
  $('#l-shifts').innerHTML = D.companies.length && (un.length || $('#noco').hidden) ? '<h2 id="ready">Ready to invoice</h2>' + (D.companies.map(c => {
    const l = unbilled(c.id); if (!l.length) return '';
    return `<div class="card"><div class="top"><h3>${esc(c.name)}</h3><span class="num big">${$$$(l.reduce((a, s) => a + cents(s), 0))}</span></div><button class="bill" data-a="open:make:${c.id}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6zM9 12h6M9 16h6"/></svg>Create invoice</button>${l.map(s => `<button class="row" data-a="open:shift:${s.id}">${line(s)}</button>`).join('')}</div>`;
  }).join('') || '<p>Nothing waiting. After your next shift, tap Add shift below.</p>') : '';
  const cos = [...new Map(D.invoices.map(i => [coKey(i), coName(i)]))].sort((a, z) => a[1].localeCompare(z[1]));
  if (only && !cos.some(([k]) => k === only)) only = '';
  moneyList(un.filter(s => !only || s.companyId === only), wait.filter(shown), paid.filter(shown), cos);
  $('#l-companies').innerHTML = D.companies.map(c => `<button class="row" data-a="open:co:${c.id}"><span class="dot" aria-hidden="true">${esc([...c.name][0] || '')}</span><span class="grow"><b>${esc(c.name)}</b><br><span class="soft">${$$$(Math.round(c.rate * 100))} an hour, ${by('templates', c.tpl) ? 'own invoice file' : 'simple invoice'}</span></span>${ICON.next}</button>`).join('');
  const loose = D.templates.filter(t => !D.companies.some(c => c.tpl === t.id)); $('#t-loose').hidden = !loose.length; $('#co-none').hidden = D.companies.length > 0;
  $('#l-templates').innerHTML = loose.map(t => `<button class="row" data-a="open:template:${t.id}"><span class="grow"><b>${esc(t.name)}</b><br><span class="soft">${KIND[t.kind]}, no company uses it</span>${stale(t.map) ? '<br><span class="tag">Check and save</span>' : ''}</span>${ICON.next}</button>`).join('');
  const m = D.me, info = [['Currency', `${MONEY[curOf(m)][0]} (${sym(m).trim()})`], ['ABN', m.abn], ['Address', m.address], ['Phone', m.phone], ['Email', m.email], ['Bank', m.bank], ['BSB', m.bsb], ['Account number', m.acc]];
  $('#l-me').innerHTML = m.name ? `<h3 class="who">${esc(m.name)}</h3><dl>${info.map(([k, v]) => `<div><dt>${k}</dt><dd class="${v ? '' : 'soft'}">${v ? esc(v) : 'Not added'}</dd></div>`).join('')}</dl>` : '<p>Add your name, ABN and bank account once. The app puts them on every invoice.</p>';
  $('#mebtn').textContent = m.name ? 'Edit my details' : 'Add my details'; $('#mebtn').className = m.name ? 'wide' : 'go wide';
  if (!$('#route').hidden) $('h1').textContent = hello();
  if (view?.name === 'co' && dlg.open) { const y = dlg.scrollTop; open('co', view.id); dlg.scrollTop = y; }
}
// The Money page: company buttons, the Waiting and Paid totals, then the invoices.
function moneyList(un, wait, paid, cos) {
  const weeks = [...new Set(paid.map(i => weekOf(paidOn(i))))];
  const late = wait.filter(i => i.due < today()), open1 = new Set([...document.querySelectorAll('#l-invoices details[open]')].map(e => e.dataset.i)), ready$ = un.reduce((a, s) => a + cents(s), 0);
  $('#l-invoices').innerHTML = (cos.length > 1 ? `<div class="chips cos pick" role="group" aria-label="Choose a company">${[['', 'All'], ...cos].map(([k, n]) => `<button data-a="only:${k}" aria-pressed="${k === only}">${esc(n)}</button>`).join('')}</div>` : '') + `<div class="seg"><button data-a="seg:wait" aria-pressed="${seg === 'wait'}">Waiting<b>${$$$(sumOf(wait))}</b><span>${many(wait.length, 'invoice')}</span></button><button data-a="seg:paid" aria-pressed="${seg === 'paid'}">Paid<b>${$$$(sumOf(paid))}</b><span>${many(paid.length, 'invoice')}</span></button></div>`
    + (seg === 'wait' ? (late.length ? `<p class="tag late">${$$$(sumOf(late))} is late. Ask the company about it.</p>` : '') + (wait.map(card).join('') || `<p class="none">${only ? `No unpaid invoices for ${esc(cos.find(([k]) => k === only)[1])}.` : D.invoices.length ? 'Nothing to wait for. Everyone has paid you.' : 'No invoices yet. Make one from your shifts on Home, and the money you are owed shows here.'}</p>`) + (ready$ ? `<div class="card list"><a class="row" href="#shifts"><span class="grow"><b>Not on an invoice yet</b><br><span class="soft">${many(un.length, 'shift')} on Home</span></span><span class="num">${$$$(ready$)}</span>${ICON.next}</a></div>` : '')
      : weeks.map(w => { const l = paid.filter(i => weekOf(paidOn(i)) === w); return `<div class="week"><div class="top"><h2>${weekName(w)}</h2><span class="num big">${$$$(sumOf(l))}</span></div>${weekName(w) === range(w) ? '' : `<p class="soft">${range(w)}</p>`}<div class="card list">${l.map(got).join('')}</div>${downloads ? `<button class="wide" data-a="paidpdf:${w}">Save this week as PDF</button>` : ''}</div>`; }).join('') + (weeks.length > 1 && downloads ? '<button class="wide" data-a="paidpdf:all">Save everything paid as one PDF</button>' : '') || (only ? `<p class="none">No paid invoices for ${esc(cos.find(([k]) => k === only)[1])} yet.</p>` : '') || '<p class="none">Nothing here yet. When money arrives, tap I got paid on the invoice. It moves here with its shifts.</p>');
  $('#l-invoices').querySelectorAll('details').forEach(e => { e.dataset.i = e.querySelector('[data-a^="open:view"],[data-a^="open:editinv"]').dataset.a; if (open1.has(e.dataset.i)) e.open = true; });
}
const hello = () => D.me.name ? `G’day, ${D.me.name.trim().split(/\s+/)[0]}` : 'G’day';
function tab() {
  const t = ['shifts', 'invoices', 'setup', 'about-me'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'shifts';
  for (const k of ['shifts', 'invoices', 'setup', 'about-me']) $('#t-' + k).hidden = !ready || k !== t;
  $('#route').hidden = t !== 'shifts'; $('h1').textContent = { shifts: hello(), invoices: 'Money', setup: 'Companies', 'about-me': 'My details' }[t];
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + t ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}
addEventListener('hashchange', () => { tab(); scrollTo(0, 0); });

/* ---------- forms ---------- */
const inp = (p, k, label, v = '', x = '') => `<label>${label}<input id="${p}-${k}" name="${k}" value="${esc(v)}" ${x}></label>`;
const area = (p, k, label, v = '') => `<label>${label}<textarea id="${p}-${k}" name="${k}" rows="3">${esc(v)}</textarea></label>`;
const NUMF = 'type="number" inputmode="decimal" step="0.01" min="0"';
const coBtns = p => D.companies.map(c => `<button type="button" data-a="co:${p}:${c.id}">${esc(c.name)}</button>`).join('');
const shiftForm = (p, s = {}) => `<b class="q">Where did you work?</b><div class="chips cos" id="${p}-cos">${coBtns(p)}</div><select id="${p}-companyId" name="companyId" aria-label="Company" hidden>${D.companies.map(c => `<option value="${esc(c.id)}" ${c.id === s.companyId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
  <b class="q">Which day?</b><div class="days" id="${p}-days"></div>${inp(p, 'date', 'Another date', s.date || today(), 'type="date" required')}
  <b class="q">What time?</b><div class="g2 times">${inp(p, 'start', 'Start', s.start, 'type="time" required')}${inp(p, 'end', 'End', s.end, 'type="time" required')}</div>
  <b class="q">Interval minutes, not paid</b><div class="chips brk">${[0, 15, 30, 45, 60].map(n => `<button type="button" data-a="brk:${p}:${n}">${n || 'None'}</button>`).join('')}</div>${inp(p, 'brk', 'Other minutes', s.brk ?? 0, 'type="number" inputmode="numeric" min="0" step="1"')}
  <div class="g2">${inp(p, 'rate', 'Pay per hour', s.rate, NUMF + ' required')}${inp(p, 'note', 'Site or note', s.note)}</div>`;
// Show which company, day and interval buttons match the fields.
function marks(p) {
  if (!$(`#${p}-days`)) return;
  const v = k => $(`#${p}-${k}`).value, days = $(`#${p}-days`);
  if (days.dataset.d !== today()) { days.dataset.d = today(); days.innerHTML = [6, 5, 4, 3, 2, 1, 0].map(n => { const d = addDays(today(), -n); return `<button type="button" data-a="day:${p}:${d}" aria-label="${n ? dayName(d) + ' ' + short(d) : 'Today'}">${n ? dayName(d) : 'Today'}<b>${local(d).getDate()}</b></button>`; }).join(''); }
  for (const [a, k] of [['co', 'companyId'], ['day', 'date'], ['brk', 'brk']]) document.querySelectorAll(`[data-a^="${a}:${p}:"]`).forEach(b => b.setAttribute('aria-pressed', b.dataset.a === `${a}:${p}:${v(k)}`));
}
const poke = (id, v) => { const e = $('#' + id); e.value = v; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); };
const data = f => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
function prefill(p, times = true) {
  const c = by('companies', $(`#${p}-companyId`).value); if (!c) return;
  $(`#${p}-rate`).value = rateFor(c, $(`#${p}-date`).value) || '';
  if (times && p === 'm') { const l = D.shifts.filter(s => s.companyId === c.id).sort((a, b) => b.date.localeCompare(a.date))[0]; if (l) { $('#m-start').value = l.start; $('#m-end').value = l.end; $('#m-brk').value = l.brk; } }
  calc(); marks(p);
}
function calc(p = 'm') {
  const f = $(p === 'm' ? '#addshift' : '#df'), s = data(f), good = s.start && s.end, m = good ? workedMins(s) : 0, long = m > 840;
  $(p === 'm' ? '#calc' : '#e-calc').innerHTML = good && m <= 0 ? '<span>The interval is longer than the shift</span>' : good ? `<span>${longHrs(m)}${long ? '<br><b>That is a long shift. Is the end time right?</b>' : mins(s.end) < mins(s.start) ? ', ends next day' : ''}</span><span class="num big">${$$$(cents(s))}</span>` : '<span>Choose the times to see your pay</span>';
}
function shiftBody(f, self) {
  const s = data(f); s.brk = Number(s.brk) || 0; s.rate = Number(s.rate);
  if (!s.rate) throw new Error('Enter your pay per hour.');
  if (workedMins(s) <= 0) throw new Error('Check the times: the interval is longer than the shift.');
  const span = q => { const a = mins(q.start), b = mins(q.end); return [a, b <= a ? b + 1440 : b]; }, [a, b] = span(s);
  if (D.shifts.some(q => { if (q.id === self || q.companyId !== s.companyId || q.date !== s.date) return false; const [x, y] = span(q); return a < y && x < b; })) throw new Error(`You already saved a shift on ${dmy(s.date)} at this time.`);
  return s;
}

const meForm = m => `<label>Currency<select id="me-cur" name="cur">${Object.entries(MONEY).map(([k, [n, s]]) => `<option value="${k}" ${k === curOf(m) ? 'selected' : ''}>${n} (${s.trim()})</option>`).join('')}</select></label>` + inp('me', 'name', 'Full name', m.name, 'autocomplete="name"') + inp('me', 'abn', 'ABN', m.abn, 'inputmode="numeric"') + area('me', 'address', 'Address', m.address) + `<div class="g2">${inp('me', 'phone', 'Phone', m.phone, 'type="tel"')}${inp('me', 'email', 'Email', m.email, 'type="email"')}</div>` + inp('me', 'bank', 'Bank', m.bank) + `<div class="g2">${inp('me', 'bsb', 'BSB', m.bsb, 'inputmode="numeric"')}${inp('me', 'acc', 'Account number', m.acc, 'inputmode="numeric"')}</div>`;
/* ---------- backup: every record in one file ---------- */
const PLACE = /^(companies|templates|tplfiles|shifts|invoices|settings)\/[\w-]+$/;
async function backup() {
  const docs = {}, put = (col, l) => l.forEach(({ id, ...d }) => { docs[col + '/' + id] = d; });
  for (const k of ['companies', 'templates', 'shifts', 'invoices']) put(k, D[k]);
  if (D.me.id) put('settings', [D.me]);
  for (const t of D.templates) for (let i = 0; i < t.n; i++) { const p = `tplfiles/${t.id}-${i}`, d = await db.doc(p).get(); if (!d.exists) throw new Error(`The file “${t.name}” did not load, so no backup was made. Try again.`); docs[p] = d.data(); }
  out = { json: JSON.stringify({ app: 'shift-invoices', v: 1, at: today(), docs }), name: 'Shift invoices backup ' + today() };
  await ACT.dl('json');
}
let restoring = null;
// Every record in a backup must look like one this app saves. A broken or changed file could stop the app from opening, or run code in it.
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x), isNum = x => x == null || typeof x === 'boolean' || (typeof x === 'number' || typeof x === 'string') && Number.isFinite(Number(x)), isText = x => x == null || typeof x === 'string';
const isId = x => typeof x === 'string' && /^[\w-]+$/.test(x), isDay = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x), isTime = x => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const all = (o, f) => o == null || isObj(o) && Object.values(o).every(f), texts = (d, ...l) => l.every(k => isText(d[k])), nums = (d, ...l) => l.every(k => isNum(d[k]));
const GOOD = {
  companies: d => typeof d.name === 'string' && !!d.name.trim() && Number(d.rate) > 0 && nums(d, 'rate', 'sat', 'sun', 'terms', 'at') && texts(d, 'first', 'address', 'email', 'contact', 'abn', 'position') && (!d.tpl || isId(d.tpl)),
  shifts: d => isId(d.companyId) && isDay(d.date) && isTime(d.start) && isTime(d.end) && Number(d.rate) > 0 && nums(d, 'rate', 'brk') && isText(d.note),
  invoices: d => isId(d.companyId) && typeof d.no === 'string' && isDay(d.date) && isDay(d.due) && (!d.paidDate || isDay(d.paidDate)) && Array.isArray(d.shiftIds) && d.shiftIds.every(isId) && nums(d, 'at'),
  settings: d => Object.values(d).every(isText),
  tplfiles: d => typeof d.d === 'string',
  templates: d => typeof d.name === 'string' && ['docx', 'xlsx', 'pdf'].includes(d.kind) && Number.isInteger(d.n) && d.n > 0 && d.n < 1000 && isObj(d.map) && isObj(d.map.edits) && all(d.map.edits, isText) && isObj(d.map.del) && isObj(d.map.opt) && all(d.map.opt, o => all(o, isNum)) && nums(d.map, 'rowH', 'maxRows', 'v') && (d.map.ok == null || Array.isArray(d.map.ok) && d.map.ok.every(isText))
    && Array.isArray(d.map.added) && d.map.added.every(a => isObj(a) && isId(a.id) && typeof a.text === 'string' && nums(a, 'page', 'x', 'y', 'w', 'size')),
};
async function readBackup(f) {
  if (!f) return;
  let b; try { b = JSON.parse(await f.text()); } catch { /* not a backup */ }
  if (b?.app !== 'shift-invoices' || !b.docs || !Object.entries(b.docs).every(([p, d]) => PLACE.test(p) && d && typeof d === 'object')) throw new Error('This is not a backup from this app. Choose the file named Shift invoices backup.');
  if (!Object.entries(b.docs).every(([p, d]) => isObj(d) && GOOD[p.split('/')[0]](d))) throw new Error('This backup is damaged or was changed, so nothing was brought back. Try an older backup.');
  restoring = b; await open('restore');
}
const VIEWS = {
  restore() {
    const b = restoring; if (!b) return;
    const n = k => Object.keys(b.docs).filter(p => p.startsWith(k + '/')).length;
    return { title: 'Bring back my data', go: 'Yes, bring it back', form: `<div class="card"><h3>Backup from ${esc(dmy(String(b.at || '')))}</h3><p>${many(n('companies'), 'company').replace('companys', 'companies')}, ${many(n('shifts'), 'shift')}, ${many(n('invoices'), 'invoice')}, ${many(n('templates'), 'invoice file')}</p></div><p>These are added to this app. If something is in both places, the one from the backup is kept.</p>`,
      submit: async () => {
        const l = Object.entries(b.docs).sort((a, z) => z[0].startsWith('tplfiles') - a[0].startsWith('tplfiles')); files.clear();
        for (const [p, d] of l) await db.doc(p).set(d);
        restoring = null; return () => { closeAll(); location.hash = 'shifts'; toast('Done. Your data is here.'); };
      } };
  },
  shift(id) {
    const s = by('shifts', id); if (!s) return;
    const i = billed().get(id); if (i?.status === 'paid') { toast('This shift is paid, so it cannot be changed.'); return; }
    return { title: 'Edit shift', go: 'Save shift', foot: '<div id="e-calc" class="calc"></div>', form: (i ? `<p>This shift is on invoice ${esc(i.no)}. If you change it, send that invoice again.</p>` : '') + shiftForm('e', s), extra: i ? '' : `<button type="button" class="wide del" data-a="delshift:${id}" data-sure="Delete? Tap again">Delete shift</button>`,
      submit: async f => { const v = shiftBody(f, id); if (i && v.companyId !== s.companyId) throw new Error(`This shift is on invoice ${i.no}, so the company cannot change.`); await save('shifts', { ...s, ...v }); } };
  },
  company(id) {
    const c = splitEmail(by('companies', id) || { terms: 14, first: 'INV-001' });
    return {
      title: id ? 'Edit company' : 'Add company',
      form: inp('c', 'name', 'Company name', c.name, 'required') + `<div class="g3">${inp('c', 'rate', 'Pay per hour', c.rate, NUMF + ' required')}${inp('c', 'sat', 'Saturday', c.sat || '', NUMF)}${inp('c', 'sun', 'Sunday', c.sun || '', NUMF)}</div><p class="soft">Leave Saturday and Sunday empty if the pay is the same.${id ? '' : ' After you save, you can add their invoice file.'}</p>
        <details ${id ? 'open' : ''}><summary>Address, invoice number and more</summary><div class="g2">${inp('c', 'first', 'First invoice no.', c.first)}${inp('c', 'terms', 'Days to pay', c.terms, 'type="number" inputmode="numeric" min="0"')}</div>
        <label class="check"><input type="checkbox" id="c-gst" name="gst" ${c.gst ? 'checked' : ''}>Add 10% GST (only if you are registered for GST)</label>` + area('c', 'address', 'Address', c.address) + `<div class="g2">${inp('c', 'email', 'Company email', c.email, 'type="email"')}${inp('c', 'contact', 'Contact person', c.contact)}${inp('c', 'abn', 'Company ABN', c.abn)}${inp('c', 'position', 'My job title', c.position)}</div></details>`,
      extra: id && !D.shifts.some(s => s.companyId === id) ? `<button type="button" class="wide del" data-a="delco:${id}" data-sure="Delete? Tap again">Delete company</button>` : id ? '<p class="soft">This company has shifts, so it cannot be deleted.</p>' : '',
      submit: async f => {
        const v = data(f); if (!Number(v.rate)) throw new Error('Enter your pay per hour.');
        const k = { ...by('companies', id), id: id || newId(), ...v, rate: Number(v.rate), sat: Number(v.sat) || 0, sun: Number(v.sun) || 0, terms: Number(v.terms) || 0, gst: !!v.gst, at: c.at || Date.now() };
        await save('companies', k); if (!by('companies', k.id)) D.companies.push(k);
        return () => { ret = null; open('co', k.id); render(); toast(id ? 'Saved.' : 'Company saved.'); };
      },
    };
  },
  me() {
    const m = D.me;
    return { title: 'My details', form: meForm(m), submit: f => save('settings', { id: 'me', ...data(f) }) };
  },
  feedback() {
    const info = window.phoneInfo?.() || '';
    return { title: 'Send feedback', go: 'Send', form: `<p>What went wrong, or what was hard? Every note helps.</p><b class="q">What is it about?</b>${['Something is broken', 'Something is hard to understand', 'I have an idea'].map((t, i) => `<label class="check"><input type="radio" name="kind" id="f-${i}" value="${t}" ${i ? '' : 'checked'}><span class="grow">${t}</span></label>`).join('')}
      <label>Tell us what happened<textarea id="f-text" name="text" rows="6" required></textarea></label><p>${window.support ? 'Tap Send to put this in an email to us.' : 'Tap Send, then choose WhatsApp or Messages and pick the person who gave you this app.'}</p><p class="soft">Your note also says: ${esc(info)}. Nothing from your shifts, invoices or bank details is added.</p>`,
      submit: async f => {
        const v = data(f); if (!v.text.trim()) throw new Error('Write a few words first.');
        const text = `Shift invoices feedback\n${v.kind}\n\n${v.text.trim()}\n\n${info}`, done = () => { if (view?.name === 'feedback') { closeAll(); toast('Thank you.'); } };
        if (window.support) { location.href = `mailto:${support}?subject=${encodeURIComponent('Shift invoices feedback')}&body=${encodeURIComponent(text)}`; return () => {}; }
        if (navigator.share) {
          // Closing the share sheet keeps the note, so nothing typed is lost.
          const sent = navigator.share({ text }).then(() => 'sent', e => e.name === 'AbortError' ? 'kept' : 'failed');
          const r = await Promise.race([sent, new Promise(ok => setTimeout(ok, 1500, 'open'))]);
          if (r === 'open') sent.then(x => x === 'sent' && done());
          if (r === 'sent') return done;
          if (r !== 'failed') return () => {};
        }
        try { await navigator.clipboard.writeText(text); } catch { throw new Error('Could not open sharing. Copy your note and send it yourself.'); }
        return () => toast('Copied. Paste it in a message to the person who gave you this app.');
      } };
  },
  pay(id) {
    const i = by('invoices', id), c = by('companies', i?.companyId); if (!i) return;
    return {
      title: 'Money received', go: 'Yes, I got paid', form: `<div class="card"><h3>${esc(c?.name || 'Deleted company')}</h3><p class="num huge">${$$$(sumOf([i]))}</p><p class="soft">${esc(i.no)}, ${many(i.shiftIds.length, 'shift')}</p></div>
        <b class="q">When did the money arrive?</b><div class="chips">${[['Today', 0], ['Yesterday', -1]].map(([t, n]) => `<button type="button" data-a="got:${addDays(today(), n)}">${t}</button>`).join('')}</div>${inp('p', 'paidDate', 'Date', today(), `type="date" max="${today()}" required`)}<p>These shifts are then finished. They move to Paid, and new shifts go on your next invoice.</p>`,
      submit: async f => { await save('invoices', { ...by('invoices', id), status: 'paid', paidDate: data(f).paidDate }); seg = 'paid'; if (!shown(by('invoices', id))) only = ''; location.hash = 'invoices'; return () => { closeAll(); render(); toast('Paid. You can find it here any time.'); }; },
    };
  },
  editinv(id) { const i = by('invoices', id); return i && VIEWS.make(i.companyId, i); },
  make(cid, inv) {
    const c = by('companies', cid); if (!c) return;
    const list = [...(inv ? invShifts(inv) : []), ...unbilled(cid)].sort((a, z) => (a.date + a.start).localeCompare(z.date + z.start));
    return {
      cid, title: inv ? 'Edit invoice' : 'New invoice', go: inv ? 'Save invoice' : 'Create invoice',
      form: `<h2>${esc(c.name)}</h2>${(w => w.length > 1 ? `<div class="chips"><button type="button" data-a="wk:all">All</button>${w.map(d => `<button type="button" data-a="wk:${d}">${weekName(d)}</button>`).join('')}</div>` : '')([...new Set(list.map(s => weekOf(s.date)))])}${list.map(s => `<label class="check row"><input type="checkbox" id="k-${s.id}" name="s" value="${s.id}" data-w="${weekOf(s.date)}" ${!inv || inv.shiftIds.includes(s.id) ? 'checked' : ''}>${line(s)}</label>`).join('')}
        <div class="top total"><b>Total</b><span class="num huge" id="k-sum"></span></div><details id="k-more" ${inv ? 'open' : ''}><summary>Invoice number, dates and GST</summary><label class="check"><input type="checkbox" id="k-gst" name="gst" ${(inv ? inv.gst : c.gst) ? 'checked' : ''}>Add 10% GST</label>${inp('k', 'no', 'Invoice no.', inv?.no || nextFor(c), 'required')}<div class="g2">${inp('k', 'date', 'Invoice date', inv?.date || today(), 'type="date" required')}${inp('k', 'due', 'Due date', inv?.due || addDays(today(), c.terms || 0), 'type="date" required')}</div></details>`,
      submit: async f => {
        const v = data(f), shiftIds = new FormData(f).getAll('s'), b = billed();
        if (v.due < v.date) { $('#k-more').open = true; throw new Error('The due date is before the invoice date.'); }
        if (!shiftIds.length) throw new Error('Choose at least one shift.');
        if (shiftIds.some(s => b.has(s) && b.get(s).id !== inv?.id)) throw new Error('One of these shifts is already on an invoice.');
        if (D.invoices.some(i => i.id !== inv?.id && i.companyId === cid && i.no === v.no)) { $('#k-more').open = true; throw new Error('You already used that invoice number for this company.'); }
        const i = { id: inv?.id || newId(), companyId: cid, no: v.no, date: v.date, due: v.due, gst: !!v.gst, status: 'sent', shiftIds, at: inv?.at || Date.now() };
        await save('invoices', i);
        if (!by('invoices', i.id)) D.invoices.push(i);
        seg = 'wait'; only = ''; location.hash = 'invoices'; render();
        return () => open('view', i.id).catch(oops);
      },
    };
  },
};
const upBtn = (id, t, d) => `<label class="up"><input type="file" id="co-file" data-co="${id}" accept="${$('#upload').accept}">${ICON.up}<span>${t}<br><span class="soft">${d}</span></span></label>`;
function coPage(id) {
  const c = by('companies', id); if (!c) return closeAll();
  const t = by('templates', c.tpl), inv = D.invoices.filter(i => i.companyId === id).sort((a, z) => z.date.localeCompare(a.date) || z.at - a.at), un = unbilled(id), sum = p => $$$(sumOf(inv.filter(i => (i.status === 'paid') === p))), other = D.templates.filter(x => x.id !== c.tpl);
  dlg.innerHTML = bar(c.name) + `<div class="card tri"><div><b>${$$$(un.reduce((a, s) => a + cents(s), 0))}</b>To invoice</div><div><b>${sum(false)}</b>Waiting</div><div><b>${sum(true)}</b>Paid</div></div>${un.length ? `<button class="go wide" data-a="open:make:${id}">Create invoice</button>` : ''}
    <h2>Invoice file</h2>${t ? `<div class="card"><div class="file"><span class="dot" aria-hidden="true">${KIND[t.kind]}</span><span class="grow"><b>${esc(t.name)}</b><br><span class="soft">${stale(t.map) ? 'Check it and save it once' : 'Every invoice for this company uses it'}</span></span></div><button class="wide" data-a="open:template:${t.id}">See or fix it</button></div>${upBtn(id, 'Use a different file', 'Word, Excel or PDF')}`
      : `<p>Does this company have its own invoice? Add it and the app fills it in for you.</p>${upBtn(id, 'Add their invoice file', 'Word, Excel or PDF')}<button class="wide" data-a="open:sample:${id}">No file? See the simple invoice</button>`}
    ${other.length ? `<label>Or choose a file you already added<select id="co-tpl"><option value="">${t ? 'Keep this one' : 'Simple invoice'}</option>${other.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}${t ? '<option value="none">Simple invoice</option>' : ''}</select></label>` : t ? `<button class="wide" data-a="plain:${id}" data-sure="Stop using this file? Tap again">Use the simple invoice instead</button>` : ''}
    <h2>Company details</h2><div class="card list"><button class="row" data-a="open:company:${id}"><span class="grow"><b>${$$$(Math.round(c.rate * 100))} an hour</b><br><span class="soft">${[c.sat && `Saturday ${$$$(Math.round(c.sat * 100))}`, c.sun && `Sunday ${$$$(Math.round(c.sun * 100))}`, `${Number(c.terms) || 0} days to pay`, c.address ? '' : 'no address yet'].filter(Boolean).join(', ')}</span></span>${ICON.next}</button></div>
    <h2>Invoices</h2>${inv.length ? `<div class="card list">${inv.map(i => `<button class="row" data-a="open:view:${i.id}"><span class="grow"><b>${esc(i.no)}</b><br><span class="soft">${esc(i.status === 'paid' ? 'Paid on ' + dmy(i.paidDate) : i.due < today() ? 'Late, was due ' + dmy(i.due) : 'Waiting, due ' + dmy(i.due))}</span></span><span class="num">${$$$(sumOf([i]))}</span>${ICON.next}</button>`).join('')}</div>` : '<p>No invoices yet.</p>'}`;
  if (!dlg.open) dlg.showModal();
}
async function samplePage(id) {
  const c = by('companies', id); if (!c) return;
  dlg.innerHTML = bar('Simple invoice') + '<p>This is how it looks with three example shifts.</p><div id="prev" class="pages"><p role="status">Making the invoice…</p></div>'; dlg.scrollTop = 0; if (!dlg.open) dlg.showModal();
  const r = await sample(null, c, D.me); if (view?.name === 'sample') show($('#prev'), r.pages);
}
const sample = (t, c, me) => { const d = today(); return build(t, { no: c.first || 'INV-001', date: d, due: addDays(d, c.terms || 14), gst: !!c.gst }, [0, 1, 2].map(i => ({ date: addDays(d, i - 3), start: '09:00', end: '15:30', brk: 30, rate: c.rate, note: '' })), c, me); };
function closeAll() { cellDlg.close(); dlg.close(); addDlg.close(); dlg.innerHTML = ''; view = draft = out = ret = null; clean = ''; }
// Close what is open. A screen that was opened from a company goes back to that company.
function leave() { const to = ret; if (!to) return closeAll(); cellDlg.close(); draft = out = ret = null; open('co', to); }
// What is typed on the open screen, to notice changes that are not saved yet.
const typed = () => draft ? JSON.stringify([draft.map.edits, draft.map.del, draft.map.added, draft.map.opt, draft.map.ok, readMe(), $('#t-co')?.value]) : /^(shift|company|me|editinv|feedback)$/.test(view?.name) && $('#df') ? JSON.stringify([...new FormData($('#df'))]) : '';
let warned = 0;
function tryLeave() {
  if (dlg.open && clean !== typed() && Date.now() - warned > 4500) { warned = Date.now(); return toast('Not saved yet. Tap back again to leave without saving.'); }
  warned = 0; leave();
}
dlg.addEventListener('cancel', e => { e.preventDefault(); tryLeave(); });
const bar = t => `<div class="bar"><button type="button" data-a="close" aria-label="Back">${ICON.back}</button><h3>${esc(t)}</h3></div>`;
function open(name, id) {
  if (name === 'make' && window.account && !account.ok()) return account.ask(id);
  if (view?.name === 'co' && name !== 'co' && dlg.open) ret = view.id;
  view = { name, id }; draft = null; clean = '';
  if (name === 'co') { ret = null; dlg.scrollTop = 0; return coPage(id); }
  if (name === 'sample') return samplePage(id);
  if (name === 'view') return viewInvoice(id);
  if (name === 'template') return editTemplate(id);
  const v = VIEWS[name](id); if (!v) { if (!dlg.open) view = null; return; }
  view.submit = v.submit; view.cid = v.cid;
  dlg.innerHTML = bar(v.title) + `<form id="df">${v.form}${v.extra || ''}<div class="foot">${v.foot || ''}<button class="go wide">${v.go || 'Save'}</button></div></form>`;
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  if (v.cid) makeSum(); marks('e'); if (name === 'shift') calc('e');
  clean = typed();
}
const makeSum = () => { const ids = new FormData($('#df')).getAll('s'); $('#k-sum').textContent = $$$(totals(ids.map(i => by('shifts', i)).filter(Boolean), $('#k-gst').checked).total);
  const box = [...document.querySelectorAll('#df [name=s]')]; document.querySelectorAll('[data-a^="wk:"]').forEach(b => { const w = b.dataset.a.slice(3); b.setAttribute('aria-pressed', box.every(e => e.checked === (w === 'all' || e.dataset.w === w))); }); };

/* ---------- template files (saved in pieces, because one record holds 256 KB) ---------- */
const files = new Map();
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
async function tplFor(t) {
  if (!t) return null;
  if (!files.has(t.id)) {
    const parts = await Promise.all([...Array(t.n)].map((_, i) => db.doc(`tplfiles/${t.id}-${i}`).get()));
    if (parts.some(p => !p.exists)) throw new Error('The template file did not load. Check your internet and try again.');
    files.set(t.id, Uint8Array.from(atob(parts.map(p => p.data().d).join('')), c => c.charCodeAt(0)));
  }
  return { ...t, bytes: files.get(t.id) };
}
const parse = t => ({ docx: openDocx, xlsx: openXlsx, pdf: openPdf })[t.kind](t.bytes);
const SCAN = 'This is a photo or a scan, so the app cannot change the words in it. Ask for the Word, Excel or original PDF file.';
async function upload(f, co) {
  if (!f) return;
  const kind = /\.docx$/i.test(f.name) ? 'docx' : /\.xlsx$/i.test(f.name) ? 'xlsx' : /\.pdf$/i.test(f.name) ? 'pdf' : null;
  if (/\.(jpe?g|png|heic|heif|webp|gif|tiff?)$/i.test(f.name)) throw new Error(SCAN);
  if (!kind) throw new Error(/\.doc$/i.test(f.name) ? 'This is an old Word file. Save it as .docx first.' : /\.(xls|xlsm|xlsb|csv|numbers)$/i.test(f.name) ? 'Save this sheet as .xlsx first, then upload it.' : 'Choose a .docx, .xlsx or .pdf file.');
  if (f.size > 6e6) throw new Error('This file is over 6 MB. Choose a smaller one.');
  toast('Reading your file…');
  const bytes = new Uint8Array(await f.arrayBuffer()), p = await parse({ kind, bytes });
  if (!readable(p.rows)) throw new Error(kind === 'pdf' ? SCAN : 'The app found almost no words in this file. Choose an invoice with typed words in it.');
  const s = b64(bytes), n = Math.ceil(s.length / 180000), t = { id: newId(), name: f.name.replace(/\.\w+$/, ''), kind, n, map: autoMap(p.rows, kind, kind === 'pdf' && p.pages.map(ruledLines)), at: Date.now() };
  for (let i = 0; i < n; i++) await db.doc(`tplfiles/${t.id}-${i}`).set({ d: s.slice(i * 180000, (i + 1) * 180000) });
  await save('templates', t);
  files.set(t.id, bytes); if (!by('templates', t.id)) D.templates.push(t);
  const c = by('companies', co); if (c && !by('templates', c.tpl)) { c.tpl = t.id; await save('companies', c); }
  forCo = co; await open('template', t.id);
}

/* ---------- template editor ---------- */
async function editTemplate(id, kept) {
  const t = by('templates', id); if (!t) return;
  dlg.innerHTML = bar('Check your invoice') + '<p role="status">Opening the file…</p>'; if (!dlg.open) dlg.showModal();
  const full = await tplFor(t), p = await parse(full);
  if (view?.id !== id) return;
  const mineCo = by('companies', forCo) || D.companies.find(c => c.tpl === id) || (D.companies.length === 1 && !D.companies[0].tpl ? D.companies[0] : null);
  forCo = null;
  draft = { t: full, p, ruled: t.kind === 'pdf' && p.pages.map(ruledLines), map: kept?.map || structuredClone(t.map), name: kept?.name ?? t.name, zoom: false, fix: !!kept?.fix };
  // Templates saved before the app could spot empty name, ABN and bank places get them now.
  if (stale(draft.map)) {
    const old = draft.map, fresh = autoMap(p.rows, t.kind, draft.ruled), have = tokens(Object.values(fresh.edits).join(' '));
    // Keep what was added by hand, except details the app now finds a proper place for.
    for (const [id, x] of Object.entries(old.edits)) { const c = p.rows.flatMap(r => r.cells).find(c => c.id === id), q = tokens(x); if (!(id in fresh.edits) && c && !c.text.trim() && !(q.length && q.every(k => have.includes(k)))) fresh.edits[id] = x; }
    fresh.added = [...old.added.filter(a => !fresh.added.some(b => b.text === a.text)), ...fresh.added];
    draft.map = fresh; draft.fresh = true;
  }
  draft.map = upgrade(p.rows, draft.map, t.kind);
  dlg.innerHTML = bar('Check your invoice') + `<label>Which company is this for?<select id="t-co"><option value="">${D.companies.length ? 'Choose later' : 'Add a company first'}</option>${D.companies.map(c => `<option value="${esc(c.id)}" ${mineCo?.id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <details id="mine" ${tokens(Object.values(draft.map.edits).join(' ')).some(k => FIELDS.Me[k] && !invoiceValues({}, [], {}, D.me)[k]) ? 'open' : ''}><summary>My details</summary>${meForm({ ...D.me, ...kept?.me })}</details>
    <div id="check"></div>
    <div id="look"><p>This is your invoice with three example shifts. Does it look right?</p><p id="left2"></p><div id="prev" class="pages"></div></div>
    <div id="fix"><p>The coloured parts change on every invoice. Tap any part to fix it. ${t.kind === 'pdf' ? 'Tap an empty spot to add a new part.' : ''}</p>
    <b class="q">Put my details on it</b><p class="soft" id="has"></p>
    <div class="chips">${Object.entries(PUT).map(([k, q]) => `<button data-a="place:${k}">${q[0]}</button>`).join('')}</div>
    <div id="placing" hidden><span></span><button data-a="noplace">Cancel</button></div>
    ${p.sheets?.length > 1 ? `<p>This file has ${p.sheets.length} sheets. The invoice uses “${esc(p.sheet.name)}”. If you send the Excel copy, the other sheets go with it.</p>` : ''}${t.kind === 'pdf' ? '<div class="btns"><button type="button" data-a="zoom">Zoom</button></div>' : ''}<div id="ed"></div><p id="left"></p>
    <details><summary>More settings</summary>${inp('t', 'name', 'Name of this file', draft.name)}
    ${t.kind === 'pdf' ? `<div class="g2">${inp('t', 'rowH', 'Height of a shift line', draft.map.rowH || 18, 'type="number" inputmode="decimal" min="6" step="0.5"')}${inp('t', 'maxRows', 'Shift lines above the total', draft.map.maxRows || 5, 'type="number" inputmode="numeric" min="1"')}</div>` : ''}
    <div class="btns"><button data-a="again" data-sure="This undoes your changes. Tap again">Find the parts again</button><button class="del" data-a="deltpl:${id}" data-sure="Delete? Tap again">Delete this file</button></div></details></div>
    <div class="foot btns two"><button class="go" data-a="savetpl">Looks right, save</button><button id="t-mode" data-a="mode"></button></div>`;
  mode(draft.fix); clean = kept ? '' : typed(); if (!draft.fix) ACT.trytpl().catch(oops);
  if (draft.fresh) toast('The app now finds more parts. Check them, then save.');
}
const PUT = {
  all: ['Name, ABN and contact', ['name', '{my_name}'], ['abn', 'ABN {my_abn}'], ['address', '{my_address}'], ['phone', '{my_phone}'], ['email', '{my_email}']],
  pay: ['Bank details', ['bank', 'Bank: {bank_name}'], ['bsb', 'BSB: {bsb}'], ['acc', 'Account no.: {account_no}']],
  name: ['Name', ['name', '{my_name}']], abn: ['ABN', ['abn', 'ABN {my_abn}']], address: ['Address', ['address', '{my_address}']], phone: ['Phone', ['phone', '{my_phone}']], email: ['Email', ['email', '{my_email}']],
};
// Put the chosen details at the tapped place, then open that place so the text can be adjusted.
function placeAt(id) {
  const { c, a, r } = findCell(id), m = draft.map, lines = draft.place, now = a ? a.text : m.edits[id] ?? c.text;
  if (draft.t.kind === 'xlsx' && lines.length > 1) {
    const at = draft.p.rows.indexOf(r), spots = lines.map((_, i) => { const q = draft.p.rows[at + i]; return q?.n === r.n + i && !m.del[q.id] ? q.cells.find(z => z.col === c.col) : null; });
    if (spots.some(z => !z || (m.edits[z.id] ?? z.text).trim())) return toast(`Tap an empty cell with ${lines.length - 1} more empty cells under it.`);
    spots.forEach((z, i) => { m.edits[z.id] = lines[i]; });
    draft.place = null; drawEd(); return toast('Added. Tap See the invoice to check it.');
  }
  const bare = lines.length === 1 && /:\s*$/.test(now), add = bare ? lines[0].replace(/^[^{]*/, '') : lines.join('\n');
  const text = now.trim() ? now.trimEnd() + (bare ? ' ' : '\n') + add : add;
  if (a) a.text = text; else m.edits[id] = text;
  draft.place = null; drawEd(); editCell(id);
}
const nice = t => t.replace(TOKEN, (m, k) => { for (const g of Object.values(FIELDS)) if (g[k]) return '[' + g[k] + ']'; return m; });
function mode(fix) { draft.fix = fix; draft.place = null; $('#look').hidden = fix; $('#fix').hidden = !fix; $('#t-mode').textContent = fix ? 'See the invoice' : 'Fix something'; drawEd(); }
function drawEd() {
  const { p, map, t } = draft, ed = $('#ed'), gone = new Set(p.rows.filter(r => map.del[r.id]).flatMap(r => r.cells.map(c => c.id)));
  const has = tokens(Object.entries(map.edits).filter(([id]) => !gone.has(id)).map(e => e[1]).concat(map.added.map(a => a.text)).join(' '));
  const on = Object.entries(FIELDS.Me).filter(([k]) => has.includes(k)).map(e => e[1]);
  $('#has').textContent = on.length ? 'Already on it: ' + on.join(', ') + '.' : 'Choose what to add, then tap the place below.';
  const rest = leftovers(p.rows, map), warn = new Set([...rest.map(c => c.id), ...(k => [...k.pay, ...k.who])(drawCheck()).map(q => q.id)]);
  $('#left').textContent = rest.length ? `Still sample text: ${[...new Set(rest.map(c => c.text.trim()))].join(', ')}. Tap ${rest.length === 1 ? 'it' : 'each one'} above to change or remove it.` : '';
  $('#left2').textContent = rest.length ? `Some words from your old invoice are still here: ${[...new Set(rest.map(c => c.text.trim()))].join(', ')}. Tap Fix something to change them.` : '';
  $('#placing').hidden = !draft.place;
  $('#placing span').textContent = t.kind === 'xlsx' ? 'Now tap an empty cell below' : t.kind === 'pdf' ? 'Now tap the place on the page' : 'Now tap the line where it goes';
  if (t.kind !== 'pdf') {
    ed.innerHTML = p.rows.filter(r => draft.place || r.cells.some(c => c.text.trim() || map.edits[c.id])).map(r => `<div class="line ${map.del[r.id] ? 'del' : ''}">${r.cells.map(c => { const e = map.edits[c.id]; return `<button data-a="cell:${c.id}" class="${warn.has(c.id) ? 'warn' : e != null && e !== c.text ? 'on' : ''}">${esc(nice(e ?? c.text)) || '&nbsp;'}</button>`; }).join('')}</div>`).join('');
    return;
  }
  const old = $('.zoom'), pos = old && [old.scrollLeft, old.scrollTop];
  ed.innerHTML = `<div class="zoom ${draft.zoom ? 'in' : ''}">${p.pages.map((g, i) => `<div class="pg" data-p="${i}"></div>`).join('')}</div>`;
  p.pages.forEach((g, i) => {
    const el = ed.querySelector(`[data-p="${i}"]`); el.append(g.canvas);
    const k = Math.max(1, ed.clientWidth - 2) * (draft.zoom ? 2.1 : 1) / g.w;
    const box = (c, txt, cls) => { const o = boxOf(c, map.opt[c.id]); return `<button data-a="cell:${c.id}" class="${cls}" aria-label="${esc(txt || c.text)}" style="left:${(o.x - 1) / g.w * 100}%;top:${(o.y - o.size) / g.h * 100}%;width:${(o.w + 2) / g.w * 100}%;height:${o.size * 1.3 / g.h * 100}%;font-size:${o.size * k * .8}px">${esc(txt)}</button>`; };
    el.insertAdjacentHTML('beforeend', p.rows.filter(r => r.page === i).flatMap(r => r.cells.map(c => { const e = map.edits[c.id], on = e != null && e !== c.text; return box(c, on ? nice(e) : '', map.del[r.id] ? 'del' : warn.has(c.id) ? 'warn' : on ? 'on' : ''); })).join('') + map.added.filter(a => a.page === i).map(a => box(a, nice(a.text) || '…', 'on')).join(''));
  });
  if (pos) $('.zoom').scrollTo(...pos);
}
const listed = pay => [...new Set(pay.map(p => `${p.label} ${p.v}`))].join(', ');
const OLD_WORK = k => [k.noLine ? `The app did not find the lines for your shifts${k.hours.length ? `, so “${k.hours.join('”, “')}” will stay the same on every invoice` : ''}.` : '', k.noTotal ? 'The app did not find the total, so an old amount may stay on every invoice.' : ''].filter(Boolean).join(' ');
function drawCheck() {
  const k = concerns(draft.p.rows, draft.map, readMe(), by('companies', $('#t-co').value)), work = OLD_WORK(k), all = [...k.pay, ...k.who];
  const html = (all.length || k.noName ? `<div class="alert"><b>Is this your invoice?</b>${all.length ? `<p>These are in the file, but not in My details: <b>${esc(listed(all))}</b>. ${k.pay.length ? 'If they belong to someone else, that person could get your money.' : 'If they belong to someone else, tap Use my details.'}</p>` : ''}${k.noName ? `<p>Your name, ${esc(readMe().name)}, is not on it. If you see another name, tap Fix something, tap that name and choose My name. Check the address and phone too.</p>` : ''}<div class="btns">${all.length ? '<button data-a="usemine">Use my details</button>' : ''}<button data-a="okcheck:pay">${all.length ? 'They are mine' : 'It is right'}</button></div></div>` : '')
    + (work ? `<div class="alert"><b>Old hours or money can stay</b><p>${esc(work)} Tap Fix something, tap the old number and choose ${[k.noLine && 'Total hours', k.noTotal && 'Total'].filter(Boolean).join(' or ')}.</p><div class="btns"><button data-a="okcheck:work">It is right</button></div></div>` : '');
  if ($('#check').innerHTML !== html) $('#check').innerHTML = html;
  const go = $('[data-a=savetpl]'); if (html) go.dataset.sure = 'Not checked. Save anyway?'; else delete go.dataset.sure;
  return k;
}
const findCell = id => { for (const r of draft.p.rows) { const c = r.cells.find(c => c.id === id); if (c) return { r, c }; } const a = draft.map.added.find(a => a.id === id); return a && { a, c: a }; };
function editCell(id) {
  const { r, c, a } = findCell(id), m = draft.map, pdf = draft.t.kind === 'pdf';
  draft.cell = id;
  cellDlg.innerHTML = `<div class="bar"><h3>${a ? 'Added part' : 'Edit part'}</h3><button class="go" data-a="donecell">Done</button></div>
    ${a ? '' : `<p class="soft">In your file: ${esc(c.text) || '(empty)'}</p>`}
    <label>Shown on the invoice<textarea id="x-text" rows="2">${esc(a ? a.text : m.edits[id] ?? c.text)}</textarea></label>
    <p class="soft">Tap a field to put it in. To swap only some words, select them first.</p>
    ${Object.entries(FIELDS).map(([g, f]) => `<b class="soft">${g}</b><div class="chips" style="margin-bottom:10px">${Object.entries(f).map(([k, l]) => `<button data-a="put:${k}">${l}</button>`).join('')}</div>`).join('')}
    ${pdf ? `<div class="btns">${[['Left', 'dx', -2], ['Right', 'dx', 2], ['Up', 'dy', -2], ['Down', 'dy', 2], ['Smaller', 'size', -.5], ['Bigger', 'size', .5]].map(([l, k, n]) => `<button data-a="move:${k}:${n}">${l}</button>`).join('')}</div><label class="check"><input type="checkbox" id="x-right" ${m.opt[id]?.right ? 'checked' : ''}>Line up on the right side</label>` : ''}
    <div class="btns">${a ? '<button data-a="rmadd">Remove this part</button>' : `<button data-a="reset">Keep as in my file</button><button data-a="delrow">${m.del[r.id] ? 'Bring this line back' : 'Remove this whole line'}</button>`}</div>`;
  if (!cellDlg.open) cellDlg.showModal();
}
function storeCell() {
  if (!draft?.cell || !$('#x-text')) return;
  const id = draft.cell, { c, a } = findCell(id), v = $('#x-text').value, m = draft.map;
  if (a) a.text = v; else if (v === c.text) delete m.edits[id]; else m.edits[id] = v;
  if ($('#x-right')) m.opt[id] = { ...m.opt[id], right: $('#x-right').checked };
}
const doneCell = () => { storeCell(); draft.cell = null; cellDlg.close(); drawEd(); };
cellDlg.addEventListener('cancel', e => { e.preventDefault(); doneCell(); });
const readMe = () => Object.fromEntries([...document.querySelectorAll('#mine [name]')].map(e => [e.name, e.value.trim()]));
const readTpl = () => { const m = draft.map; if ($('#t-rowH')) { m.rowH = Number($('#t-rowH').value) || 18; m.maxRows = Math.max(1, Math.floor(Number($('#t-maxRows').value)) || 1); } draft.name = $('#t-name').value.trim() || draft.t.name; };

/* ---------- invoice preview ---------- */
const KIND = { docx: 'Word', xlsx: 'Excel', pdf: 'PDF' }, EXT = { pdf: '.pdf', word: '.docx', excel: '.xlsx', json: '.json' };
const note = r => r.blanks ? `<p><b>Check this invoice:</b> ${r.blanks} Excel formula${r.blanks === 1 ? ' is' : 's are'} empty in the PDF. Open the company, tap See or fix it, then tap that part and choose a field for it.</p>` : '';
const show = (el, pages) => el.replaceChildren(...pages.map(p => p.canvas));
async function viewInvoice(id) {
  const i = by('invoices', id), c = by('companies', i?.companyId); if (!i || !c) return;
  dlg.innerHTML = bar(i.no) + '<p id="busy" role="status">Making the invoice…</p><div id="acts"></div><div id="prev" class="pages"></div>'; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  let r;
  const tp = by('templates', c.tpl);
  try { r = await build(await tplFor(tp), i, invShifts(i), c, D.me); }
  catch (e) { if (view?.id === id) $('#busy').textContent = e.message || 'The invoice could not be made. Try again.'; throw e; }
  if (view?.id !== id) return;
  out = { ...r, name: `${i.no} ${c.name}`.replace(/[^\w\- ]+/g, '-') };
  $('#busy').remove();
  const bad = r.check, work = bad && OLD_WORK(bad);
  $('#acts').innerHTML = downloads ? `${i.status === 'paid' ? '' : '<p>Send this to the company. When the money arrives, tap I got paid.</p>'}<button class="go wide" data-a="dl:pdf">Save or send PDF</button><div class="btns two">${r.word ? '<button data-a="dl:word">Save or send Word</button>' : ''}${r.excel ? '<button data-a="dl:excel">Save or send Excel</button>' : ''}${i.status === 'paid' ? '' : `<button data-a="open:pay:${id}">I got paid</button>`}</div>${note(r)}` : '<p>Saving files is not available in this view. Open the page in your browser or update the Claude app.</p>';
  if (tp && stale(tp.map)) $('#acts').insertAdjacentHTML('beforeend', '<p><b>Check this template first:</b> the app now finds more parts of it. Open the company, check the file and save.</p>');
  if (i.gst && !r.gst) $('#acts').insertAdjacentHTML('beforeend', '<p><b>No GST line:</b> the total includes GST, but this template does not show it. Open the company, tap See or fix it, and add the GST field.</p>');
  if (r.gaps.length) $('#acts').insertAdjacentHTML('beforeend', `<p><b>Empty on this invoice:</b> ${r.gaps.map(esc).join(', ')}. Add ${r.gaps.length === 1 ? 'it' : 'them'} under Companies or My details.</p>`);
  if (r.rest.length) $('#acts').insertAdjacentHTML('beforeend', `<p><b>Still sample text:</b> ${r.rest.map(esc).join(', ')}. Open the company, tap See or fix it, then tap those words.</p>`);
  if (work) $('#acts').insertAdjacentHTML('afterbegin', `<div class="alert"><b>Check the hours and total</b><p>${esc(work)} Open the company and tap See or fix it.</p></div>`);
  const wrong = bad ? [...bad.pay, ...bad.who] : [];
  if (bad && (wrong.length || bad.noName)) $('#acts').insertAdjacentHTML('afterbegin', `<div class="alert"><b>Check who gets paid</b><p>${wrong.length ? `${esc(listed(wrong))} ${wrong.length === 1 ? 'is' : 'are'} on this invoice, but not in My details. ` : ''}${bad.noName ? `Your name, ${esc(D.me.name)}, is not on it. ` : ''}Do not send it until you check. Open the company and tap See or fix it.</p></div>`);
  show($('#prev'), r.pages);
}

/* ---------- buttons ---------- */
let again = false;
const ACT = {
  open, backup, plain: async id => { const { tpl, ...c } = by('companies', id); await save('companies', c); toast('This company now gets the simple invoice.'); }, more: () => { again = true; $('#addshift').requestSubmit(); },
  add() {
    if (!D.companies.length) return open('company');
    if (used) { used = false; $('#m-date').value = today(); $('#m-note').value = ''; prefill('m'); }
    marks('m'); addDlg.showModal(); addDlg.scrollTop = 0;
  },
  file: () => $('#upload').click(),
  brk: (p, n) => poke(p + '-brk', n), co: (p, id) => poke(p + '-companyId', id), day: (p, d) => poke(p + '-date', d), got: d => poke('p-paidDate', d),
  wk(w) { document.querySelectorAll('#df [name=s]').forEach(e => { e.checked = w === 'all' || e.dataset.w === w; }); makeSum(); },
  seg(s) { seg = s; render(); },
  only(k = '') { only = k; render(); },
  go(s) { if (s === 'ready') return $('#ready')?.scrollIntoView({ block: 'start' }); seg = s; only = ''; location.hash = 'invoices'; render(); },
  async paidpdf(w) {
    const l = D.invoices.filter(i => i.status === 'paid' && shown(i) && (w === 'all' || weekOf(paidOn(i)) === w)).sort((a, z) => paidOn(a).localeCompare(paidOn(z)));
    const co = only && l[0] ? coName(l[0]) : '', pdf = await paidPdf((w === 'all' ? 'All paid invoices' : 'Paid ' + range(w)) + (co && ', ' + co), l.map(i => ({ no: i.no, name: by('companies', i.companyId)?.name || 'Deleted company', paid: paidOn(i), gst: i.gst, shifts: invShifts(i) })), D.me);
    out = { pdf, name: (w === 'all' ? 'Paid invoices' : 'Paid week ' + w) + (co && ' ' + co.replace(/[^\p{L}\p{N} _-]/gu, '').trim()) }; await ACT.dl('pdf');
  },
  mode() { readTpl(); if (draft.fix) return ACT.trytpl(); mode(true); $('#fix').scrollIntoView(); },
  async unpaid(id) { const { paidDate, ...i } = by('invoices', id); await save('invoices', { ...i, status: 'sent' }); toast('Moved back to Waiting.'); },
  async addto(id) { const i = by('invoices', id), n = unbilled(i.companyId); await save('invoices', { ...i, shiftIds: [...i.shiftIds, ...n.map(s => s.id)] }); toast('Added. Send the updated invoice again.'); },
  async delinv(id) { await db.doc('invoices/' + id).delete(); toast('Deleted. Its shifts are ready to invoice again.'); },
  async delshift(id) { await db.doc('shifts/' + id).delete(); closeAll(); },
  async delco(id) { await db.doc('companies/' + id).delete(); closeAll(); },
  async deltpl(id) {
    const t = by('templates', id); await db.doc('templates/' + id).delete(); D.templates = D.templates.filter(x => x.id !== id); leave(); render();
    for (let i = 0; i < t.n; i++) await db.doc(`tplfiles/${id}-${i}`).delete();
  },
  zoom() { draft.zoom = !draft.zoom; drawEd(); },
  place(k) {
    const l = PUT[k].slice(1).filter(([f]) => $('#me-' + f).value.trim()).map(q => q[1]);
    if (!l.length) { $('#mine').open = true; $('#me-' + PUT[k][1][0]).focus(); return toast('Type this in My details first.'); }
    draft.place = l; drawEd(); $('#placing').scrollIntoView();
  },
  noplace() { draft.place = null; drawEd(); },
  cell: id => draft.place ? placeAt(id) : editCell(id), donecell: doneCell,
  put(k) { const x = $('#x-text'), s = `{${k}}`; x.setRangeText(s, x.selectionStart, x.selectionEnd, 'end'); },
  move(k, n) { storeCell(); const id = draft.cell, { c } = findCell(id), o = draft.map.opt[id] ||= {}; o[k] = k === 'size' ? Math.max(4, (o.size || c.size) + Number(n)) : (o[k] || 0) + Number(n); drawEd(); },
  reset() { const { c } = findCell(draft.cell); $('#x-text').value = c.text; doneCell(); },
  delrow() { const { r } = findCell(draft.cell); storeCell(); draft.map.del[r.id] ? delete draft.map.del[r.id] : draft.map.del[r.id] = 1; draft.cell = null; cellDlg.close(); drawEd(); },
  rmadd() { draft.map.added = draft.map.added.filter(a => a.id !== draft.cell); draft.cell = null; cellDlg.close(); drawEd(); },
  usemine() {
    const me = readMe(), co = by('companies', $('#t-co').value), miss = (k => [...k.pay, ...k.who])(concerns(draft.p.rows, draft.map, me, co)).filter(p => !me[p.my]);
    const n = useMine(draft.p.rows, draft.map, me, co); drawEd(); if (!draft.fix && n) ACT.trytpl().catch(oops);
    if (miss.length) { $('#mine').open = true; $('#me-' + miss[0].my).focus(); return toast(`Type your ${miss[0].label} in My details, then tap Use my details again.`); }
    toast(n ? 'Your details are on it now. Check the invoice.' : 'Tap Fix something to change them.');
  },
  okcheck(what) {
    const me = readMe(), k = concerns(draft.p.rows, draft.map, me, by('companies', $('#t-co').value));
    draft.map.ok = [...new Set([...(draft.map.ok || []), ...(what === 'pay' ? [...k.pay.map(p => p.key + ':' + digits(p.v)), ...k.who.map(p => p.key + ':' + words(p.v).join(' ')), ...(k.noName ? ['name:' + me.name.trim().toLowerCase()] : [])] : [k.noLine && 'lines', k.noTotal && 'total'].filter(Boolean))])];
    drawCheck(); drawEd();
  },
  again() { readTpl(); draft.map = autoMap(draft.p.rows, draft.t.kind, draft.ruled); if ($('#t-rowH')) { $('#t-rowH').value = draft.map.rowH || 18; $('#t-maxRows').value = draft.map.maxRows || 5; } drawEd(); toast('Done. Check the coloured parts.'); },
  async trytpl() {
    readTpl(); if (draft.fix) { mode(false); dlg.scrollTop = 0; } const turn = draft.turn = (draft.turn || 0) + 1;
    $('#prev').innerHTML = '<p role="status">Making your invoice…</p>';
    const c = by('companies', $('#t-co').value) || { name: 'Sample company', address: '', rate: 28 };
    try { const r = await sample({ ...draft.t, map: structuredClone(draft.map) }, c, readMe()); if (!$('#prev') || draft?.turn !== turn) return; show($('#prev'), r.pages); $('#prev').insertAdjacentHTML('afterbegin', note(r)); }
    catch (e) { if ($('#prev')) $('#prev').textContent = ''; throw e; }
  },
  async savetpl() {
    readTpl(); const { bytes, id, ...t } = draft.t, co = by('companies', $('#t-co').value);
    const me = readMe(); if (Object.keys(me).some(k => me[k] !== (D.me[k] || ''))) await save('settings', { id: 'me', ...D.me, ...me });
    await save('templates', { ...t, id, name: draft.name, map: draft.map });
    if (co && co.tpl !== id) await save('companies', { ...co, tpl: id });
    const had = co || D.companies.some(c => c.tpl === id); leave(); toast(!had ? 'Saved. Open a company and choose this file to use it.' : 'Saved. Invoices for this company now use it.');
  },
  async dl(k) {
    try { await downloads.save({ filename: out.name + EXT[k], data: new Blob([out[k]]) }); }
    catch (e) { if (e.code !== 'declined') toast(e.code === 'host_unavailable' ? 'This app cannot save files. Open the page in your browser instead.' : 'The file was not saved. Try again.'); }
  },
};
// Only the paid version has accounts.
window.account?.start({ VIEWS, ACT, open, closeAll, toast, inp, esc, made: since => D.invoices.filter(i => i.at >= since).length });
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]');
  if (!b) {
    const pg = e.target.closest?.('.pg'); if (!pg || !draft) return;
    const q = pg.getBoundingClientRect(), g = draft.p.pages[pg.dataset.p], id = 'a' + newId();
    draft.map.added.push({ id, page: Number(pg.dataset.p), x: Math.round((e.clientX - q.left) / q.width * g.w), y: Math.round((e.clientY - q.top) / q.height * g.h), w: 80, size: 10, text: '' });
    if (draft.place) return placeAt(id);
    drawEd(); return editCell(id);
  }
  if (b.dataset.sure && !b.dataset.armed) { const w = b.textContent; b.dataset.armed = 1; b.textContent = b.dataset.sure; setTimeout(() => { delete b.dataset.armed; b.textContent = w; }, 3000); return; }
  const go = b.dataset.a.split(':');
  if (go[0] === 'close') return addDlg.open && !dlg.open ? closeAll() : tryLeave();
  if (go[0] === 'open') { try { await open(...go.slice(1)); } catch (x) { console.error(x); oops(x); } return; }
  if (go[0] === 'more') return ACT.more();
  if (saving) return;
  saving = true; const [a, ...args] = b.dataset.a.split(':');
  try { await ACT[a](...args); } catch (x) { console.error(x); oops(x); } finally { saving = false; }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const more = again; again = false; if (saving) return;
  saving = true;
  try {
    if (e.target.id === 'addshift') {
      const s = { id: newId(), ...shiftBody(e.target) }; await save('shifts', s);
      used = true; if (more) { $('#m-note').value = ''; used = false; } else { addDlg.close(); location.hash = 'shifts'; }
      toast(`Saved ${longHrs(workedMins(s))}, ${$$$(cents(s))}.`);
    } else if (e.target.id === 'df') { const then = await view.submit(e.target); if (typeof then === 'function') then(); else leave(); }
  } catch (x) { console.error(x); oops(x); } finally { saving = false; }
});
document.addEventListener('change', async e => {
  const id = e.target.id;
  if (id === 'm-companyId') prefill('m'); else if (id === 'm-date') prefill('m', false);
  else if (id === 'e-companyId' || id === 'e-date') { const c = by('companies', $('#e-companyId').value); $('#e-rate').value = rateFor(c, $('#e-date').value) || ''; calc('e'); }
  else if (id === 'k-date') $('#k-due').value = addDays(e.target.value || today(), by('companies', view.cid)?.terms || 0);
  else if (id === 'co-tpl') { const c = by('companies', view.id), { tpl, ...rest } = c; try { await save('companies', e.target.value === 'none' ? rest : { ...rest, tpl: e.target.value || tpl }); toast('Saved.'); } catch (x) { oops(x); } }
  else if (e.target.type === 'file' && !saving) { saving = true; try { await (id === 'restore' ? readBackup(e.target.files[0]) : upload(e.target.files[0], e.target.dataset.co)); } catch (x) { console.error(x); oops(x); } finally { saving = false; e.target.value = ''; } }
  if (e.target.name === 's' || id === 'k-gst') makeSum();
  if (/^[me]-/.test(id)) marks(id[0]);
  if (id === 't-co' || /^me-/.test(id) && draft && !draft.fix) ACT.trytpl().catch(oops);
});
$('#addshift').addEventListener('input', () => calc());
dlg.addEventListener('input', () => { if (view?.name === 'shift') calc('e'); });
dlg.addEventListener('change', e => { if (draft && $('#check') && e.target.closest('#mine, #t-co')) drawEd(); });
// A field the browser refuses may sit in a closed part of the form: open it.
document.addEventListener('invalid', e => { const d = e.target.closest('details'); if (d) d.open = true; again = false; }, true);

// Left open overnight: move an untouched date on to today.
let day0 = today();
addEventListener('visibilitychange', () => { const d = $('#m-date'); if (!document.hidden && day0 !== today()) { if (d.value === day0) { d.value = today(); prefill('m', false); } marks('m'); day0 = today(); render(); } });

/* ---------- start ---------- */
$('#sf').innerHTML = shiftForm('m'); calc(); marks('m');
const hot = window.claude?.hot;
hot?.snapshot(() => {
  storeCell();
  const vals = r => [...document.querySelectorAll(r + ' :is(input,textarea,select)')].filter(e => e.id && !/me-(acc|bsb)/.test(e.id)).map(e => [e.id, e.type === 'checkbox' ? e.checked : e.value]);
  if (draft) readTpl();
  return { seg, ret, add: addDlg.open, main: vals('#addshift'), view: view && { name: view.name, id: view.id }, dlg: vals('#dlg'), tpl: draft && { map: draft.map, name: draft.name, fix: draft.fix, me: Object.fromEntries(Object.entries(readMe()).filter(([k]) => !/^(acc|bsb)$/.test(k))) } };
});
const back = l => l?.forEach(([id, v]) => { const e = document.getElementById(id); if (e) e.type === 'checkbox' ? e.checked = v : e.value = v; });
async function start(kept) {
  tab();
  if (!window.claude?.use) { $('#load').textContent = 'Open this page from its claude.ai link, so your data can be saved.'; return; }
  [db, downloads] = await Promise.all([claude.use('db'), claude.use('downloads').catch(() => null)]);
  if (!db) { $('#load').textContent = 'Your saved data is not available here. Sign in to Claude and open the page again.'; return; }
  const slow = setTimeout(() => { $('#load').hidden = false; $('#load').textContent = 'Still trying to reach your data. Check your internet.'; }, 10000), got = new Set(), cols = ['companies', 'templates', 'shifts', 'invoices', 'settings'];
  for (const k of cols) db.collection(k).onSnapshot(q => {
    const l = q.docs.map(d => ({ ...d.data(), id: d.id }));
    if (k === 'settings') { D.me = l.find(x => x.id === 'me') || {}; } else D[k] = k === 'companies' ? l.map(c => ({ ...c, name: String(c.name || 'No name') })).sort((a, b) => a.name.localeCompare(b.name)) : l;
    if (!q.metadata.fromCache) got.add(k);
    if (!ready && got.size === cols.length) {
      clearTimeout(slow); $('#load').hidden = true; ready = true; seg = kept.seg || seg; ret = kept.ret || null; render(); tab(); back(kept.main); calc(); marks('m'); if (kept.add) addDlg.showModal(); window.account?.ready();
      if (kept.view?.name === 'template') editTemplate((view = kept.view).id, kept.tpl).catch(oops);
      else if (kept.view) { open(kept.view.name, kept.view.id); if (!/^(view|co|sample|restore)$/.test(kept.view.name)) { back(kept.dlg); marks('e'); if (view.cid) makeSum(); } }
    } else render();
  }, () => { clearTimeout(slow); $('#load').hidden = false; $('#load').textContent = 'The connection to your data was lost. Close this page and open it again.'; });
}
hot?.ready ? hot.ready(d => start(d || {})) : start(hot?.data || {});
}
