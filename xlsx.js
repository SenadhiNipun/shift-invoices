// Excel templates: read a sheet, fill it in without losing its styling, and draw it as pages.
const kids = (n, t) => n ? [...n.children].filter(x => x.localName === t) : [];
const kid = (n, t) => kids(n, t)[0];
const deep = (n, t) => [...n.getElementsByTagNameNS('*', t)];
const colNo = s => [...s].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
const colName = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const cellAt = ref => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref); return { c: colNo(m[1]), r: Number(m[2]) }; };
const rangeOf = ref => { const [a, b] = ref.split(':'), p = cellAt(a), q = b ? cellAt(b) : p; return { r1: p.r, c1: p.c, r2: q.r, c2: q.c }; };
const rangeStr = g => colName(g.c1) + g.r1 + (g.r1 === g.r2 && g.c1 === g.c2 ? '' : ':' + colName(g.c2) + g.r2);
const xmlOf = async (zip, name) => zip.file(name) ? new DOMParser().parseFromString(await zip.file(name).async('string'), 'application/xml') : null;
const relPath = (from, to) => { if (to[0] === '/') return to.slice(1); const p = from.split('/').slice(0, -1); for (const s of to.split('/')) s === '..' ? p.pop() : s !== '.' && p.push(s); return p.join('/'); };
async function relsOf(zip, name) {
  const d = await xmlOf(zip, name.replace(/([^/]+)$/, '_rels/$1.rels')), out = {};
  for (const r of d ? deep(d, 'Relationship') : []) out[r.getAttribute('Id')] = { type: r.getAttribute('Type').split('/').pop(), path: r.getAttribute('TargetMode') === 'External' ? '' : relPath(name, r.getAttribute('Target')) };
  return out;
}

/* ---------- number formats ---------- */
const BUILTIN = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '$#,##0', 6: '$#,##0', 7: '$#,##0.00', 8: '$#,##0.00', 9: '0%', 10: '0.00%', 14: 'd/m/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'd/m/yyyy h:mm', 37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00', 41: '#,##0', 42: '$#,##0', 43: '#,##0.00', 44: '$#,##0.00', 45: 'mm:ss', 46: '[h]:mm:ss', 49: '@' };
function fmtKind(f) {
  if (!f || /^general$/i.test(f)) return 'general';
  if (f === '@') return 'text';
  if (/\[h+\]/i.test(f)) return 'dur';
  const s = f.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, '');
  if (/[yd]/i.test(s) || /mmm/i.test(s)) return 'date';
  if (/h|ss/i.test(s)) return 'time';
  return /[0#?]/.test(s) ? 'num' : 'general';
}
function showNum(n, f, d1904) {
  const k = fmtKind(f);
  if (k === 'date') { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n + (d1904 ? 1462 : 0)) * 864e5); return pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear(); }
  if (k === 'time') { const m = Math.round((n % 1) * 1440) % 1440, t = Math.floor(m / 60) + ':' + pad(m % 60); return /am\/pm/i.test(f) ? t12(t) : t; }
  if (k === 'dur') { const m = Math.round(n * 1440); return Math.floor(m / 60) + ':' + pad(m % 60); }
  if (k !== 'num') return String(Math.round(n * 1e10) / 1e10);
  const parts = f.split(';'), p = (n < 0 && parts[1]) || (n === 0 && parts[2]) || parts[0];
  const lit = p.replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\[[^\]]*\]|_.|\*./g, '');
  const pct = lit.replace(/"[^"]*"/g, '').includes('%'), v = Math.abs(n) * (pct ? 100 : 1);
  const bare = lit.replace(/"[^"]*"|\\./g, ''), core = /[#0?][#0?,.]*/.exec(bare)?.[0];
  const text = s => s.replace(/"([^"]*)"/g, '$1').replace(/\\(.)/g, '$1');
  if (!core) return text(lit).trim();
  const dp = (core.split('.')[1] || ''), num = v.toLocaleString('en-AU', { useGrouping: core.includes(','), minimumFractionDigits: (dp.match(/0/g) || []).length, maximumFractionDigits: dp.replace(/,/g, '').length });
  const at = lit.indexOf(core);
  return ((n < 0 && !parts[1] ? '-' : '') + text(lit.slice(0, at)) + num + text(lit.slice(at + core.length))).trim();
}

/* ---------- formulas ---------- */
const REF = /(?<![\w.$])(?:('(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?::(\$?)([A-Z]{1,3})(\$?)(\d{1,7}))?(?![\w(!])/g;
const outsideStrings = (f, fn) => f.split(/("(?:[^"]|"")*")/).map((s, i) => i % 2 ? s : fn(s)).join('');
const moveRefs = (f, dr, dc) => outsideStrings(f, s => s.replace(REF, (m, sh, a, c, b, r, a2, c2, b2, r2) => {
  const one = (a, c, b, r) => a + (a ? c : colName(Math.max(1, colNo(c) + dc))) + b + (b ? r : Math.max(1, Number(r) + dr));
  return (sh ? sh + '!' : '') + one(a, c, b, r) + (c2 ? ':' + one(a2, c2, b2, r2) : '');
}));
const insertInRefs = (f, at, k, home, name) => outsideStrings(f, s => s.replace(REF, (m, sh, a, c, b, r, a2, c2, b2, r2) => {
  if (sh ? sh.replace(/^'|'$/g, '').replace(/''/g, "'") !== name : !home) return m;
  const up = r => Number(r) >= at ? Number(r) + k : r;
  return (sh ? sh + '!' : '') + a + c + b + up(r) + (c2 ? ':' + a2 + c2 + b2 + up(r2) : '');
}));

/* ---------- reading ---------- */
async function openXlsx(bytes) {
  await need('zip');
  let zip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error('This Excel file could not be read. If it has a password, remove it. Then save it as .xlsx and try again.'); }
  const wbName = 'xl/workbook.xml', wb = await xmlOf(zip, wbName);
  if (!wb) throw new Error('This is not an Excel .xlsx file.');
  const rels = await relsOf(zip, wbName), sheets = deep(wb, 'sheet').map(s => ({ el: s, name: s.getAttribute('name'), hidden: /hidden/i.test(s.getAttribute('state') || ''), path: rels[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id')]?.path })).filter(s => s.path?.includes('worksheets/'));
  const active = Number(deep(wb, 'workbookView')[0]?.getAttribute('activeTab')) || 0, all = deep(wb, 'sheet');
  const sheet = sheets.find(s => s.el === all[active] && !s.hidden) || sheets.find(s => !s.hidden);
  if (!sheet) throw new Error('This Excel file has no visible sheet.');
  const doc = await xmlOf(zip, sheet.path), NS = doc.documentElement.namespaceURI;
  const plain = n => deep(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const sst = await xmlOf(zip, 'xl/sharedStrings.xml'), strings = sst ? kids(sst.documentElement, 'si').map(plain) : [];
  const st = await xmlOf(zip, 'xl/styles.xml'), custom = {};
  for (const n of st ? deep(st, 'numFmt') : []) custom[n.getAttribute('numFmtId')] = n.getAttribute('formatCode');
  const xfs = st ? kids(kid(st.documentElement, 'cellXfs'), 'xf') : [];
  const d1904 = /^(1|true)$/.test(deep(wb, 'workbookPr')[0]?.getAttribute('date1904') || '');
  const data = kid(doc.documentElement, 'sheetData');
  // Files from some apps leave out cell addresses.
  let rr = 0;
  for (const r of kids(data, 'row')) {
    rr = Number(r.getAttribute('r')) || rr + 1; r.setAttribute('r', rr); r.removeAttribute('spans');
    let cc = 0; for (const c of kids(r, 'c')) { cc = c.getAttribute('r') ? cellAt(c.getAttribute('r')).c : cc + 1; c.setAttribute('r', colName(cc) + rr); }
  }
  // Write shared formulas out in full, so each cell can be changed on its own.
  const shared = {};
  for (const f of deep(data, 'f').filter(f => f.getAttribute('t') === 'shared')) {
    const p = cellAt(f.parentNode.getAttribute('r')), si = f.getAttribute('si');
    if (f.textContent) shared[si] = { ...p, f: f.textContent }; else if (shared[si]) f.textContent = moveRefs(shared[si].f, p.r - shared[si].r, p.c - shared[si].c);
    ['t', 'si', 'ref'].forEach(a => f.removeAttribute(a));
  }
  const x = {
    zip, wb, wbName, sheet, sheets, doc, NS, data, st, xfs, d1904,
    row: r => kids(data, 'row').find(n => Number(n.getAttribute('r')) === r),
    fmt: c => { const id = xfs[Number(c.getAttribute('s')) || 0]?.getAttribute('numFmtId') || 0; return custom[id] || BUILTIN[id] || 'General'; },
    num: c => { const t = c.getAttribute('t'), v = kid(c, 'v'); return (!t || t === 'n') && v?.textContent !== '' && v ? Number(v.textContent) : null; },
    text(c) {
      const t = c.getAttribute('t'), v = kid(c, 'v')?.textContent ?? '';
      if (t === 'inlineStr') return plain(c);
      if (t === 's') return strings[Number(v)] ?? '';
      if (t === 'b') return v === '1' ? 'TRUE' : 'FALSE';
      return v === '' || t === 'str' || t === 'e' || t === 'd' ? v : showNum(Number(v), x.fmt(c), d1904);
    },
    merges: () => deep(doc, 'mergeCell').map(m => ({ el: m, ...rangeOf(m.getAttribute('ref')) })),
  };
  const mg = x.merges(), covered = (r, c) => mg.some(m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2 && !(r === m.r1 && c === m.c1));
  const src = kids(data, 'row').map(r => ({ n: Number(r.getAttribute('r')), cs: kids(r, 'c').map(c => ({ el: c, c: cellAt(c.getAttribute('r')).c, text: x.text(c) })) }));
  // Empty cells are listed too, so something can be put into them.
  const lastRow = Math.min(400, Math.max(0, ...src.filter(r => r.cs.some(c => c.text.trim())).map(r => r.n)) + 8);
  const last = Math.max(0, ...src.flatMap(r => r.cs.filter(c => c.text.trim()).map(c => c.c)));
  const byN = new Map(src.map(r => [r.n, r]));
  for (let n = 1; n <= lastRow; n++) if (!byN.has(n)) src.push({ n, cs: [], blank: true });
  x.rows = src.sort((a, b) => a.n - b.n).map(r => {
    const has = new Map(r.cs.map(c => [c.c, c])), cells = [];
    for (let c = 1; c <= last; c++) if (!covered(r.n, c)) cells.push({ id: r.n + '-' + c, text: has.get(c)?.text || '', col: c, s: has.get(c)?.el.getAttribute('s') || '0' });
    return { id: 'r' + r.n, n: r.n, tid: 0, blank: !!r.blank, cells };
  }).filter(r => r.cells.length);
  if (!last) throw new Error('The first sheet of this Excel file is empty.');
  return x;
}

/* ---------- writing ---------- */
function setCell(x, c, v) {
  for (const t of ['f', 'v', 'is']) kids(c, t).forEach(n => n.remove());
  c.removeAttribute('t'); c.removeAttribute('cm'); c.removeAttribute('vm');
  if (v == null || v === '') return;
  const el = t => x.doc.createElementNS(x.NS, t);
  if (typeof v === 'number') { const n = el('v'); n.textContent = String(v); c.append(n); return; }
  const is = el('is'), t = el('t'); t.textContent = v; t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
  is.append(t); c.setAttribute('t', 'inlineStr'); c.append(is);
}
function getCell(x, row, col, style) {
  const cs = kids(row, 'c'), hit = cs.find(c => cellAt(c.getAttribute('r')).c === col);
  if (hit) return hit;
  const n = x.doc.createElementNS(x.NS, 'c'); n.setAttribute('r', colName(col) + row.getAttribute('r')); if (style) n.setAttribute('s', style);
  row.insertBefore(n, cs.find(c => cellAt(c.getAttribute('r')).c > col) || null);
  return n;
}
function getRow(x, n) {
  const hit = x.row(n); if (hit) return hit;
  const e = x.doc.createElementNS(x.NS, 'row'); e.setAttribute('r', n);
  x.data.insertBefore(e, kids(x.data, 'row').find(q => Number(q.getAttribute('r')) > n) || null);
  return e;
}
async function insertRows(x, at, k) {
  const { zip, doc, data, sheet } = x, up = ref => ref.split(' ').map(s => { const g = rangeOf(s); if (g.r1 >= at) g.r1 += k; if (g.r2 >= at) g.r2 += k; return rangeStr(g); }).join(' ');
  for (const r of kids(data, 'row')) {
    const n = Number(r.getAttribute('r')); if (n < at) continue;
    r.setAttribute('r', n + k); for (const c of kids(r, 'c')) c.setAttribute('r', colName(cellAt(c.getAttribute('r')).c) + (n + k));
  }
  for (const n of [...deep(doc, 'mergeCell'), ...deep(doc, 'hyperlink'), ...deep(doc, 'autoFilter'), ...deep(doc, 'dimension')]) if (n.getAttribute('ref')) n.setAttribute('ref', up(n.getAttribute('ref')));
  for (const n of [...deep(doc, 'conditionalFormatting'), ...deep(doc, 'dataValidation')]) if (n.getAttribute('sqref')) n.setAttribute('sqref', up(n.getAttribute('sqref')));
  for (const n of [...deep(doc, 'f'), ...deep(doc, 'formula'), ...deep(doc, 'formula1')]) n.textContent = insertInRefs(n.textContent, at, k, true, sheet.name);
  for (const n of deep(x.wb, 'definedName')) n.textContent = insertInRefs(n.textContent, at, k, false, sheet.name);
  for (const s of x.sheets) if (s !== sheet) {
    const d = await xmlOf(zip, s.path); if (!d) continue;
    deep(d, 'f').forEach(n => { n.textContent = insertInRefs(n.textContent, at, k, false, sheet.name); });
    zip.file(s.path, new XMLSerializer().serializeToString(d));
  }
  for (const r of Object.values(await relsOf(zip, sheet.path))) {
    if (r.type !== 'table' && r.type !== 'drawing') continue;
    const d = await xmlOf(zip, r.path); if (!d) continue;
    if (r.type === 'table') [d.documentElement, ...deep(d, 'autoFilter')].forEach(n => n.getAttribute('ref') && n.setAttribute('ref', up(n.getAttribute('ref'))));
    else for (const a of deep(d, 'row')) if (/^(from|to)$/.test(a.parentNode.localName) && Number(a.textContent) >= at - 1) a.textContent = Number(a.textContent) + k;
    zip.file(r.path, new XMLSerializer().serializeToString(d));
  }
}
// Number formats such as $#,##0.00 carry the money sign, so they change with the chosen money.
function moneyFormats(st, me) {
  const s = sym(me), q = t => '"' + t + '"', fix = f => f.replace(/[_*\\][^$]|[_*]\$|\[\$([^\]-]+)[^\]]*\]|"([^"]*)"|\[[^\]]*\]|\\\$|[$£€]/g, (m, a, lit) => a ? (a === s ? m : q(swapMoney(a, me) === a ? a : /^[A-Z]{3}$/.test(a.trim()) ? curOf(me) + ' ' : s)) : lit != null ? (swapMoney(lit, me) === lit ? m : q(swapMoney(lit, me).trimEnd() + (/\s$/.test(lit) || /Rs$/.test(swapMoney(lit, me)) ? ' ' : ''))) : /^\\?[$£€]$/.test(m) ? (s === m ? m : q(s)) : m);
  for (const n of deep(st, 'numFmt')) { const f = n.getAttribute('formatCode'), t = fix(f); if (t !== f) n.setAttribute('formatCode', t); }
  if (s === '$') return;
  const root = st.documentElement, ns = root.namespaceURI, made = {}; let list = kid(root, 'numFmts');
  for (const xf of kids(kid(root, 'cellXfs'), 'xf')) {
    const id = xf.getAttribute('numFmtId'); if (!['5', '6', '7', '8', '42', '44'].includes(id)) continue;
    if (!list) { list = st.createElementNS(ns, 'numFmts'); root.prepend(list); }
    if (!made[id]) { made[id] = String(Math.max(200, ...kids(list, 'numFmt').map(n => Number(n.getAttribute('numFmtId')) + 1))); const n = st.createElementNS(ns, 'numFmt'); n.setAttribute('numFmtId', made[id]); n.setAttribute('formatCode', fix(BUILTIN[id])); list.append(n); list.setAttribute('count', kids(list, 'numFmt').length); }
    xf.setAttribute('numFmtId', made[id]); xf.setAttribute('applyNumberFormat', '1');
  }
}
async function fillXlsx(bytes, map, inv, shifts, c, me) {
  const x = await openXlsx(bytes), t = totals(shifts, inv.gst), v = { ...invoiceValues(inv, shifts, c, me), total_hours: hrs(t.mins) }, ds = shifts.map(s => s.date).sort();
  const day = iso => { const [y, m, d] = iso.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5 - (x.d1904 ? 1462 : 0); };
  const raw = { invoice_date: { d: inv.date }, due_date: { d: inv.due }, period_start: { d: ds[0] }, period_end: { d: ds.at(-1) }, total_hours: { m: t.mins }, subtotal: { n: t.sub / 100 }, gst: { n: t.tax / 100 }, total: { n: t.total / 100 } };
  const rawShift = s => ({ date: { d: s.date }, start: { t: mins(s.start) }, end: { t: mins(s.end) }, hours: { m: workedMins(s) }, break: { b: Number(s.brk) || 0 }, rate: { n: Number(s.rate) }, amount: { n: cents(s) / 100 } });
  // Put real numbers and dates into cells made for them, so Excel sums and formats still work.
  const value = (text, from, k, vals, raws) => {
    const m = /^(?:[^\w{]|Rs\b|[A-Z]{3}\b)*\{\{?\s*(\w+)\s*\}?\}[^\w]*$/.exec(text), r = m && raws[m[1]], typed = from.num != null || from.formula;
    if (r) {
      if (r.d && k === 'date') return day(r.d);
      if (r.t != null && (k === 'time' || k === 'dur')) return r.t / 1440;
      if (r.m != null || r.b != null) {
        const q = r.m ?? r.b;
        if (k === 'time' || k === 'dur') return q / 1440;
        if (typed || k === 'num') return r.m != null || (from.num > 0 && from.num <= 3) ? Math.round(q / 60 * 100) / 100 : q;
      }
      if (r.n != null && (typed || k === 'num')) return r.n;
    }
    const s = fill(text, vals);
    return m?.[1] === 'invoice_no' && from.num != null && /^[1-9]\d{0,14}$/.test(s) ? Number(s) : s;
  };
  // A cell that does not wrap its text shows one line only.
  const flat = (el, val) => typeof val !== 'string' || /^(1|true)$/.test(kid(x.xfs[Number(el.getAttribute('s')) || 0], 'alignment')?.getAttribute('wrapText') || '') ? val : oneLine(val);
  const info = el => ({ num: x.num(el), formula: !!kid(el, 'f'), kind: fmtKind(x.fmt(el)) });
  const plan = x.rows.map(r => ({ r, cells: r.cells.map(k => ({ col: k.col, was: k.text, text: map.edits[k.id] ?? k.text })) }));
  const touched = [], touch = (el, val) => { setCell(x, el, val); touched.push(el); };
  for (const { r } of plan) if (map.del[r.id] && x.row(r.n)) kids(x.row(r.n), 'c').forEach(el => (kid(el, 'v') || kid(el, 'f') || kid(el, 'is')) && touch(el, null));
  for (const { r, cells } of plan.reverse()) {
    if (map.del[r.id]) continue;
    if (cells.every(k => k.text === k.was && !tokens(k.text).length)) continue;
    const rowEl = getRow(x, r.n);
    if (!cells.some(k => isShift(k.text))) {
      for (const k of cells) if (k.text !== k.was || tokens(k.text).length) { const el = getCell(x, rowEl, k.col), from = info(el); touch(el, flat(el, value(k.text, from, from.kind, v, raw))); }
      continue;
    }
    let cap = 0; while (map.del['r' + (r.n + cap + 1)]) getRow(x, r.n + ++cap);
    const extra = shifts.length - 1 - cap, at = cap ? r.n + cap : r.n + 1;
    const base = rowEl.cloneNode(true), src = cells.map(k => { const el = getCell(x, rowEl, k.col); return { ...k, from: info(el), f: kid(el, 'f')?.textContent, s: el.getAttribute('s') }; });
    if (extra > 0) {
      const own = x.merges().filter(m => m.r1 === r.n && m.r2 === r.n), next = kids(x.data, 'row').find(n => Number(n.getAttribute('r')) >= at) || null;
      await insertRows(x, at, extra);
      for (let i = 0; i < extra; i++) {
        const n = base.cloneNode(true); n.setAttribute('r', at + i);
        for (const el of kids(n, 'c')) { el.setAttribute('r', colName(cellAt(el.getAttribute('r')).c) + (at + i)); setCell(x, el, null); }
        x.data.insertBefore(n, next);
        for (const m of own) { const e = m.el.cloneNode(); e.setAttribute('ref', rangeStr({ ...m, r1: at + i, r2: at + i })); m.el.parentNode.append(e); m.el.parentNode.setAttribute('count', deep(x.doc, 'mergeCell').length); }
      }
    }
    shifts.forEach((s, i) => {
      const row = x.row(r.n + i), sv = { ...shiftValues(s), hours: hrs(workedMins(s)) }; // a number, so the sheet's own sums still work
      for (const k of src) {
        if (!k.text && !k.f) continue;
        const el = getCell(x, row, k.col, k.s);
        if (fmtKind(x.fmt(el)) !== k.from.kind && k.s) el.setAttribute('s', k.s);
        const live = k.text !== k.was || tokens(k.text).length;
        if (live) touch(el, flat(el, value(k.text, k.from, k.from.kind, { ...v, ...sv }, { ...raw, ...rawShift(s) })));
        else if (i) {
          touch(el, k.f ? null : k.from.num ?? k.text);
          if (k.f) { const f = x.doc.createElementNS(x.NS, 'f'); f.textContent = moveRefs(k.f, i, 0); el.append(f); }
        }
      }
    });
  }
  // A formula that uses a changed cell has an old saved answer. Drop that answer; Excel works it out again on opening.
  const dirty = new Set(touched.map(el => el.getAttribute('r'))), fs = deep(x.data, 'f').map(f => ({ el: f.parentNode, f: f.textContent }));
  const pts = [...dirty].map(cellAt); let more = true, blanks = 0;
  while (more) {
    more = false;
    for (const q of fs) {
      if (q.old) continue;
      const bare = q.f.replace(/"[^"]*"/g, ''), hits = [...bare.matchAll(REF)].some(m => { if (m[1]) return false; const g = rangeOf(m[0]); return pts.some(p => p.r >= g.r1 && p.r <= g.r2 && p.c >= g.c1 && p.c <= g.c2); });
      if (!hits && !/\[|\b(?:TODAY|NOW|OFFSET|INDIRECT)\(/i.test(bare)) continue;
      q.old = more = true; pts.push(cellAt(q.el.getAttribute('r'))); kids(q.el, 'v').forEach(n => n.remove()); q.el.removeAttribute('t'); blanks++;
    }
  }
  if (x.st) moneyFormats(x.st, me);
  fitCells(x, touched);
  const ser = new XMLSerializer(), { zip, wb } = x;
  if (x.st) zip.file('xl/styles.xml', ser.serializeToString(x.st));
  let calc = deep(wb, 'calcPr')[0];
  if (!calc) { calc = wb.createElementNS(wb.documentElement.namespaceURI, 'calcPr'); const after = ['definedNames', 'externalReferences', 'functionGroups', 'sheets'].map(n => kid(wb.documentElement, n)).find(Boolean); after.after(calc); }
  calc.setAttribute('fullCalcOnLoad', '1');
  if (zip.file('xl/calcChain.xml')) {
    zip.remove('xl/calcChain.xml');
    for (const [name, tag, at] of [['[Content_Types].xml', 'Override', 'PartName'], ['xl/_rels/workbook.xml.rels', 'Relationship', 'Target']]) {
      const d = await xmlOf(zip, name); deep(d, tag).filter(n => /calcChain\.xml$/.test(n.getAttribute(at))).forEach(n => n.remove()); zip.file(name, ser.serializeToString(d));
    }
  }
  zip.file(x.wbName, ser.serializeToString(wb)); zip.file(x.sheet.path, ser.serializeToString(x.doc));
  return { file: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), blanks };
}

// Make filled text fit its cell in the Excel file itself: a little too long gets smaller, much too long goes onto more lines.
const colWidth = (x, c) => {
  const fp = deep(x.doc, 'sheetFormatPr')[0], e = deep(x.doc, 'col').find(e => c >= Number(e.getAttribute('min')) && c <= Number(e.getAttribute('max')));
  return e && /^(1|true)$/.test(e.getAttribute('hidden') || '') ? 0 : Math.round((Number(e?.getAttribute('width')) || Number(fp?.getAttribute('defaultColWidth')) || 8.43) * 7 + 5);
};
function fitCells(x, touched) {
  const xfBox = x.st && kid(x.st.documentElement, 'cellXfs'); if (!xfBox) return;
  const fonts = kids(kid(x.st.documentElement, 'fonts'), 'font'), g = document.createElement('canvas').getContext('2d'), made = {}, mg = x.merges();
  const dh = Number(deep(x.doc, 'sheetFormatPr')[0]?.getAttribute('defaultRowHeight')) || 15, at = c => cellAt(c.getAttribute('r'));
  const style = (s, mode) => made[s + mode] ??= (() => {
    const n = x.xfs[Number(s) || 0].cloneNode(true); let a = kid(n, 'alignment');
    if (!a) { a = x.st.createElementNS(n.namespaceURI, 'alignment'); n.insertBefore(a, n.firstChild); }
    a.removeAttribute(mode === 'wrapText' ? 'shrinkToFit' : 'wrapText'); a.setAttribute(mode, '1'); n.setAttribute('applyAlignment', '1');
    xfBox.append(n); x.xfs.push(n); xfBox.setAttribute('count', x.xfs.length);
    return String(x.xfs.length - 1);
  })();
  const rows = [...new Set(touched.map(c => c.parentNode))].filter(r => r?.parentNode), all = kids(x.data, 'row').flatMap(r => kids(r, 'c')).filter(c => x.text(c).trim()).map(at);
  const lastCol = Math.max(...all.map(p => p.c), ...mg.filter(m => all.some(p => p.r === m.r1 && p.c === m.c1)).map(m => m.c2));
  for (const row of rows) for (const c of kids(row, 'c')) {
    const text = x.text(c); if (!text.trim()) continue;
    const p = at(c), m = mg.find(m => m.r1 === p.r && m.c1 === p.c), xf = x.xfs[Number(c.getAttribute('s')) || 0], al = kid(xf, 'alignment'), f = fonts[Number(xf?.getAttribute('fontId')) || 0], numeric = x.num(c) != null;
    const wrap = /^(1|true)$/.test(al?.getAttribute('wrapText') || ''), size = Number(kid(f, 'sz')?.getAttribute('val')) || 11, bold = kid(f, 'b') && !/^(0|false)$/.test(kid(f, 'b').getAttribute('val') || '');
    g.font = `${bold ? 700 : 400} ${size * 4 / 3}px "${(kid(f, 'name')?.getAttribute('val') || 'Calibri').replace(/[^\w \-]/g, '')}",Carlito,Arial,sans-serif`;
    const wide = t => g.measureText(t).width * 1.03;
    let own = 0; for (let q = p.c; q <= (m ? m.c2 : p.c); q++) own += colWidth(x, q);
    // Text may run over empty cells beside it, as Excel lets it.
    const run = d => { let w = 0; for (let q = p.c + d; q >= 1 && q <= lastCol; q += d) { const e = kids(row, 'c').find(z => at(z).c === q); if ((e && x.text(e).trim()) || mg.some(z => p.r >= z.r1 && p.r <= z.r2 && q >= z.c1 && q <= z.c2)) break; w += colWidth(x, q); } return w; };
    const h = al?.getAttribute('horizontal') || (numeric ? 'right' : 'left'), room = Math.max(12, own - 8 + (m || wrap || numeric ? 0 : /^center/.test(h) ? 2 * Math.min(run(1), run(-1)) : h === 'right' ? run(-1) : run(1)));
    const need = Math.max(...text.split('\n').map(wide));
    if (!wrap && need <= room) continue;
    // Excel shrinks to the cell itself, not to the empty cells beside it, so only a small step is allowed.
    if (!wrap && (numeric || need <= (own - 8) * 1.3)) { c.setAttribute('s', style(c.getAttribute('s') || '0', 'shrinkToFit')); continue; }
    if (!wrap) c.setAttribute('s', style(c.getAttribute('s') || '0', 'wrapText'));
    const box = own - 8; let lines = 0;
    for (const part of text.split('\n')) {
      let cur = ''; lines++;
      for (const word of part.split(' ')) {
        const next = cur ? cur + ' ' + word : word;
        if (wide(next) <= box) { cur = next; continue; }
        if (cur) lines++;
        lines += Math.max(0, Math.ceil(wide(word) / box) - 1); cur = word;
      }
    }
    const pts = lines * size * 1.3 + 2, ht = r => Number(r?.getAttribute('ht')) || dh; let have = 0;
    for (let q = p.r; q <= (m ? m.r2 : p.r); q++) have += ht(x.row(q));
    if (pts > have) { row.setAttribute('ht', Math.min(409, Math.ceil(ht(row) + pts - have))); row.setAttribute('customHeight', '1'); }
  }
}

/* ---------- drawing the sheet as pages ---------- */
const INDEXED = '000000FFFFFFFF000000FF000000FFFFFF00FF00FF00FFFF000000FFFFFFFF000000FF000000FFFFFF00FF00FF00FFFF800000008000000080808000800080008080C0C0C08080809999FF993366FFFFCCCCFFFF660066FF80800066CCCCCCFF000080FF00FFFFFF0000FFFF8000808000000080800000FF00CCFFCCFFFFCCFFCCFFFF9999CCFFFF99CCCC99FFFFCC993366FF33CCCC99CC00FFCC00FF9900FF6600666699969696003366339966003300333300993300993366333399333333';
async function xlsxPages(bytes) {
  await need('docx');
  const x = await openXlsx(bytes), { doc, st, xfs, zip } = x;
  const th = await xmlOf(zip, 'xl/theme/theme1.xml'), sch = th && deep(th, 'clrScheme')[0];
  const theme = sch ? [...sch.children].map(n => n.firstElementChild).map(n => n.getAttribute('lastClr') || n.getAttribute('val')) : [];
  [theme[0], theme[1], theme[2], theme[3]] = [theme[1], theme[0], theme[3], theme[2]];
  const color = n => {
    if (!n) return null;
    let h = n.getAttribute('rgb')?.slice(-6); const i = n.getAttribute('indexed'), t = n.getAttribute('theme'), tint = Number(n.getAttribute('tint')) || 0;
    if (!h && t != null) h = theme[Number(t)];
    if (!h && i != null) h = Number(i) < 64 ? INDEXED.substr(Number(i) * 6, 6) : Number(i) === 65 ? 'FFFFFF' : '000000';
    if (!/^[0-9a-f]{6}$/i.test(h || '')) return null;
    return `rgb(${[0, 2, 4].map(k => { const q = parseInt(h.substr(k, 2), 16); return Math.round(tint < 0 ? q * (1 + tint) : q + (255 - q) * tint); }).join(',')})`;
  };
  const part = t => st ? kids(kid(st.documentElement, t), { fonts: 'font', fills: 'fill', borders: 'border' }[t]) : [], F = part('fonts'), L = part('fills'), B = part('borders');
  const W = { thin: '1px solid', hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', medium: '2px solid', thick: '3px solid', double: '3px double' };
  const styles = {}, on = n => n && !/^(0|false|none)$/.test(n.getAttribute('val') || '');
  const css = (s, numeric) => styles[s + numeric] ??= (() => {
    const xf = xfs[Number(s) || 0], o = []; if (!xf) return '';
    const f = F[Number(xf.getAttribute('fontId')) || 0], l = kid(L[Number(xf.getAttribute('fillId')) || 0], 'patternFill'), b = B[Number(xf.getAttribute('borderId')) || 0], a = kid(xf, 'alignment');
    if (f) o.push(`font:${on(kid(f, 'i')) ? 'italic ' : ''}${on(kid(f, 'b')) ? 700 : 400} ${(Number(kid(f, 'sz')?.getAttribute('val')) || 11) * 4 / 3}px/1.2 "${(kid(f, 'name')?.getAttribute('val') || 'Calibri').replace(/[^\w \-]/g, '')}",Carlito,Arial,sans-serif`, 'color:' + (color(kid(f, 'color')) || '#000'), on(kid(f, 'u')) ? 'text-decoration:underline' : '');
    if (l && l.getAttribute('patternType') !== 'none') { const q = color(kid(l, 'fgColor')); if (q) o.push('background:' + q); }
    for (const k of ['left', 'right', 'top', 'bottom']) { const e = kid(b, k), q = e?.getAttribute('style'); if (q && q !== 'none') o.push(`border-${k}:${W[q] || '1px solid'} ${color(kid(e, 'color')) || '#000'}`); }
    const h = a?.getAttribute('horizontal'), ind = Number(a?.getAttribute('indent')) || 0;
    o.push('text-align:' + ({ left: 'left', right: 'right', center: 'center', centerContinuous: 'center' }[h] || (numeric ? 'right' : 'left')), 'vertical-align:' + ({ top: 'top', center: 'middle' }[a?.getAttribute('vertical')] || 'bottom'), 'white-space:' + (/^(1|true)$/.test(a?.getAttribute('wrapText') || '') ? 'pre-wrap;overflow-wrap:break-word' : 'pre'));
    if (ind) o.push(`padding-${h === 'right' ? 'right' : 'left'}:${ind * 9 + 3}px`);
    return o.join(';');
  })();
  // Pictures such as a logo.
  const pics = [], rels = await relsOf(zip, x.sheet.path), dr = Object.values(rels).find(r => r.type === 'drawing');
  if (dr) {
    const d = await xmlOf(zip, dr.path), rr = await relsOf(zip, dr.path), pos = n => n && Object.fromEntries([...n.children].map(q => [q.localName, Number(q.textContent)]));
    for (const a of d ? [...d.documentElement.children] : []) {
      const blip = deep(a, 'blip')[0], file = blip && rr[blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed')]?.path, ext = kid(a, 'ext') || deep(a, 'ext').find(e => e.getAttribute('cx'));
      const type = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif' }[file?.split('.').pop().toLowerCase()];
      if (type && zip.file(file) && kid(a, 'from')) pics.push({ url: `data:image/${type};base64,` + await zip.file(file).async('base64'), from: pos(kid(a, 'from')), to: pos(kid(a, 'to')), w: Number(ext?.getAttribute('cx')) / 9525, h: Number(ext?.getAttribute('cy')) / 9525 });
    }
  }
  // What to draw: the print area if there is one, otherwise everything that holds something.
  const sheetNo = String(deep(x.wb, 'sheet').indexOf(x.sheet.el)), pa = deep(x.wb, 'definedName').find(n => n.getAttribute('name') === '_xlnm.Print_Area' && n.getAttribute('localSheetId') === sheetNo)?.textContent.split('!').pop().replace(/\$/g, '');
  const mg = x.merges(), rowEls = new Map(kids(x.data, 'row').map(r => [Number(r.getAttribute('r')), r])), cells = new Map();
  for (const r of rowEls.values()) for (const c of kids(r, 'c')) cells.set(c.getAttribute('r'), c);
  const full = [...cells.values()].filter(c => x.text(c).trim()).map(c => cellAt(c.getAttribute('r')));
  for (const m of mg) if (full.some(p => p.r === m.r1 && p.c === m.c1)) full.push({ r: m.r2, c: m.c2 });
  for (const p of pics) { full.push({ r: p.from.row + 1, c: p.from.col + 1 }); if (p.to) full.push({ r: p.to.row + 1, c: p.to.col + 1 }); }
  const lo = k => Math.min(...full.map(p => p[k])), hi = k => Math.max(...full.map(p => p[k]));
  const area = /^[A-Z]+\d+:[A-Z]+\d+$/.test(pa || '') ? rangeOf(pa) : { r1: lo('r'), c1: lo('c'), r2: hi('r'), c2: hi('c') };
  const fp = deep(doc, 'sheetFormatPr')[0], dw = Number(fp?.getAttribute('defaultColWidth')) || 8.43, dh = Number(fp?.getAttribute('defaultRowHeight')) || 15;
  const colEls = deep(doc, 'col'), yes = n => /^(1|true)$/.test(n || '');
  const wide = {}, cw = c => { if (wide[c]) return wide[c]; const e = colEls.find(e => c >= Number(e.getAttribute('min')) && c <= Number(e.getAttribute('max'))); return e && yes(e.getAttribute('hidden')) ? 0 : Math.round((Number(e?.getAttribute('width')) || dw) * 7 + 5); };
  const cols = []; for (let c = area.c1; c <= area.c2; c++) if (cw(c)) cols.push(c);
  const rows = []; for (let r = area.r1; r <= area.r2; r++) if (!yes(rowEls.get(r)?.getAttribute('hidden'))) rows.push(r);
  let width = cols.reduce((a, c) => a + cw(c), 0);
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:-10000px;top:0;width:${width + 4}px;background:#fff;color:#000;color-scheme:light;font:400 14.6px/1.2 Calibri,Carlito,Arial,sans-serif`;
  const tb = document.createElement('table'); tb.style.cssText = `border-collapse:collapse;table-layout:fixed;width:${width}px;font:inherit`;
  const cg = document.createElement('colgroup'); cols.forEach(c => { const e = document.createElement('col'); e.style.width = cw(c) + 'px'; cg.append(e); }); tb.append(cg);
  for (const r of rows) {
    const tr = document.createElement('tr'); tr.dataset.r = r; tr.style.height = (Number(rowEls.get(r)?.getAttribute('ht')) || dh) * 4 / 3 + 'px';
    for (const c of cols) {
      const m = mg.find(m => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
      if (m && (r !== rows.find(q => q >= m.r1) || c !== cols.find(q => q >= m.c1))) continue;
      const el = cells.get(colName(m ? m.c1 : c) + (m ? m.r1 : r)), td = document.createElement('td'), n = el && x.num(el);
      td.style.cssText = 'padding:0 3px;' + (el ? css(el.getAttribute('s') || '0', n != null) : '');
      if (m) {
        td.colSpan = cols.filter(q => q >= m.c1 && q <= m.c2).length; td.rowSpan = rows.filter(q => q >= m.r1 && q <= m.r2).length;
        const end = cells.get(colName(m.c2) + m.r2); if (end) { const q = document.createElement('i'); q.style.cssText = css(end.getAttribute('s') || '0', false); td.style.borderRight = q.style.borderRight; td.style.borderBottom = q.style.borderBottom; }
      }
      if (el && /^(1|true)$/.test(kid(xfs[Number(el.getAttribute('s')) || 0], 'alignment')?.getAttribute('shrinkToFit') || '')) td.dataset.fit = 1;
      td.dataset.c = c; if (n != null) td.dataset.n = 1;
      td.textContent = el ? x.text(el) : ''; tr.append(td);
    }
    tb.append(tr);
  }
  box.append(tb); document.body.append(box);
  // Widen a column when its text would run into a filled cell beside it.
  for (const tr of tb.rows) for (const td of tr.cells) {
    const c = Number(td.dataset.c), next = td.nextElementSibling;
    if (!td.textContent || td.dataset.fit || td.colSpan > 1 || td.style.whiteSpace !== 'pre' && td.style.whiteSpace || !(next?.textContent || td.dataset.n)) continue;
    const g = document.createRange(); g.selectNodeContents(td); const w = Math.ceil(g.getBoundingClientRect().width) + 9;
    if (w > cw(c)) wide[c] = w;
  }
  if (Object.keys(wide).length) { width = cols.reduce((a, c) => a + cw(c), 0); cols.forEach((c, i) => { cg.children[i].style.width = cw(c) + 'px'; }); tb.style.width = width + 'px'; box.style.width = width + 4 + 'px'; }
  for (const td of tb.querySelectorAll('td[data-fit]')) {
    const g = document.createRange(); g.selectNodeContents(td); const w = g.getBoundingClientRect().width, room = td.getBoundingClientRect().width - 7;
    if (w > room && room > 0) td.style.fontSize = parseFloat(getComputedStyle(td).fontSize) * room / w * .99 + 'px';
  }
  try {
    const X = c => cols.filter(q => q < c).reduce((a, q) => a + cw(q), 0), Y = r => [...tb.rows].find(t => Number(t.dataset.r) >= r)?.offsetTop ?? tb.offsetHeight;
    await Promise.all(pics.map(p => {
      const i = new Image(), l = X(p.from.col + 1) + p.from.colOff / 9525, t = Y(p.from.row + 1) + p.from.rowOff / 9525;
      const w = p.to ? X(p.to.col + 1) + p.to.colOff / 9525 - l : p.w, h = p.to ? Y(p.to.row + 1) + p.to.rowOff / 9525 - t : p.h;
      i.style.cssText = `position:absolute;left:${l}px;top:${t}px;width:${w}px;height:${h}px`; box.append(i); i.src = p.url; return i.decode().catch(() => i.remove());
    }));
    await document.fonts.ready;
    const land = deep(doc, 'pageSetup')[0]?.getAttribute('orientation') === 'landscape', pw = land ? 842 : 595, ph = land ? 595 : 842, M = 36, H = Math.max(box.offsetHeight, ...[...box.querySelectorAll('img')].map(i => i.offsetTop + i.offsetHeight)), Wd = width + 4;
    box.style.height = H + 'px';
    const shot = await html2canvas(box, { scale: 2, backgroundColor: '#ffffff', logging: false });
    let k = Math.min(.75, (pw - M * 2) / Wd); const room = ph - M * 2;
    if (H * k > room && H * k < room * 1.35) k = room / H;
    const ends = [...tb.rows].map(t => t.offsetTop + t.offsetHeight), out = [];
    for (let y = 0; y < H - 1;) {
      const lim = y + room / k, e = H <= lim + 1 ? H : Math.max(...ends.filter(q => q <= lim && q > y), y) || lim, end = e > y ? e : lim;
      const cv = document.createElement('canvas'); cv.width = pw * 2.5; cv.height = ph * 2.5;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.imageSmoothingQuality = 'high';
      g.drawImage(shot, 0, y * 2, Wd * 2, (end - y) * 2, (pw - Wd * k) / 2 * 2.5, M * 2.5, Wd * k * 2.5, (end - y) * k * 2.5);
      out.push({ canvas: cv, w: pw, h: ph }); y = end;
    }
    return out;
  } finally { box.remove(); }
}
