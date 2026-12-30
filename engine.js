// Invoice engine: calculations, reading Word/PDF templates, and filling them in.
const LIBS = {
  zip: ['lib/jszip.min.js'],
  pdflib: ['lib/pdf-lib.min.js'],
  // The worker is loaded as a plain script, so pdf.js runs without a cross-origin worker.
  pdfjs: ['lib/pdf.min.js', 'lib/pdf.worker.min.js'],
  docx: ['lib/jszip.min.js', 'lib/docx-preview.min.js', 'lib/html2canvas.min.js'],
};
const loaded = {};
const script = u => loaded[u] ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = u; s.onload = ok;
  s.onerror = () => { delete loaded[u]; s.remove(); no(new Error('Could not load a needed file. Check your internet and try again.')); };
  document.head.append(s);
});
const need = async (...names) => { for (const n of names) for (const u of LIBS[n]) await script(u); };

/* ---------- calculations ---------- */
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
// Worked minutes. A finish time earlier than the start means the shift ended the next day.
function workedMins(s) {
  let d = mins(s.end) - mins(s.start);
  if (d < 0) d += 1440;
  return d - (Number(s.brk) || 0);
}
const cents = s => Math.round(workedMins(s) * Number(s.rate) * 100 / 60);
const money = c => (c / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// The money every total and invoice is shown in. Chosen in My details.
const MONEY = { AUD: ['Australian dollars', '$'], NZD: ['New Zealand dollars', '$'], GBP: ['British pounds', '£'], EUR: ['Euros', '€'], USD: ['US dollars', '$'], CAD: ['Canadian dollars', '$'], SGD: ['Singapore dollars', '$'], LKR: ['Sri Lankan rupees', 'Rs '], INR: ['Indian rupees', 'Rs '] };
const curOf = me => MONEY[me?.cur] ? me.cur : 'AUD', sym = me => MONEY[curOf(me)][1];
// "Rate (LKR)", "$" or "£" in a company's file, changed to the chosen money.
const swapMoney = (t, me) => {
  const code = curOf(me), s = sym(me);
  return t.replace(/\b(?:AUD|NZD|GBP|EUR|USD|CAD|SGD|LKR|INR)\b/g, code).replace(/(?:\b(?:AU|US|NZ|A|S|C))?\$|£|€|₨|₹|\bRs\b\.?(?:\s*(?=[\d{\[])|(?=\s*(?:\)|$)))/g, () => s).replace(/Rs {2,}/g, 'Rs ').replace(/Rs (?=\)|$)/g, 'Rs');
};
// 13 hours 30 minutes, for reading; 13h 30m where there is little room.
const longHrs = m => { const h = Math.floor(m / 60), q = m % 60, n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`; return [h || !q ? n(h, 'hour') : '', q ? n(q, 'minute') : ''].filter(Boolean).join(' '); };
const shortHrs = m => [m >= 60 || !m ? Math.floor(m / 60) + 'h' : '', m % 60 ? m % 60 + 'm' : ''].filter(Boolean).join(' ');
const hrs = m => String(Math.round(m / 60 * 100) / 100);
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => iso(new Date());
const local = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = local(s); d.setDate(d.getDate() + n); return iso(d); };
const dmy = s => s ? s.split('-').reverse().join('/') : '';
const dayName = s => local(s).toLocaleDateString('en-AU', { weekday: 'short' });
const t12 = t => { const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + ':' + pad(m) + (h < 12 ? ' am' : ' pm'); };
function rateFor(c, date) {
  const d = date ? local(date).getDay() : 1;
  return (d === 6 && c.sat) || (d === 0 && c.sun) || c.rate || 0;
}
const nextNo = last => /\d+$/.test(last) ? last.replace(/\d+$/, n => String(Number(n) + 1).padStart(n.length, '0')) : last + '-2';
function totals(shifts, gst) {
  const sub = shifts.reduce((a, s) => a + cents(s), 0), tax = gst ? Math.round(sub / 10) : 0;
  return { mins: shifts.reduce((a, s) => a + workedMins(s), 0), sub, tax, total: sub + tax };
}

/* ---------- fields ---------- */
const FIELDS = {
  'This invoice': { invoice_no: 'Invoice no.', invoice_date: 'Invoice date', due_date: 'Due date', period_start: 'First shift date', period_end: 'Last shift date', total_hours: 'Total hours', subtotal: 'Subtotal', gst: 'GST', total: 'Total' },
  'Each shift (the line repeats)': { date: 'Date', day: 'Day', start: 'Start', end: 'Finish', break: 'Interval (min)', hours: 'Hours', rate: 'Rate', amount: 'Amount', note: 'Note' },
  'Company': { company_name: 'Company name', company_address: 'Company address', company_abn: 'Company ABN', company_contact: 'Contact person', company_email: 'Company email', position: 'My job title' },
  'Me': { my_name: 'My name', my_abn: 'My ABN', my_address: 'My address', my_phone: 'My phone', my_email: 'My email', bank_name: 'Bank', bsb: 'BSB', account_no: 'Account no.' },
};
const SHIFT = Object.keys(FIELDS['Each shift (the line repeats)']);
const TOKEN = /\{\{?\s*(\w+)\s*\}?\}/g;
const tokens = t => [...t.matchAll(TOKEN)].map(m => m[1]);
const isShift = t => tokens(t).some(k => SHIFT.includes(k));
const fill = (t, v) => { if ('my_phone' in v && !(v.my_phone && v.my_email)) t = t.replace('{my_phone} / {my_email}', '{my_phone}{my_email}'); const s = t.replace(TOKEN, (m, k) => k in v ? String(v[k] ?? '') : m); return t.includes('{note}') && !v.note ? s.replace(/ {2,}/g, ' ').trim() : s; };

function invoiceValues(inv, shifts, c, me) {
  const t = totals(shifts, inv.gst), ds = shifts.map(s => s.date).sort();
  return {
    invoice_no: inv.no, invoice_date: dmy(inv.date), due_date: dmy(inv.due), period_start: dmy(ds[0]), period_end: dmy(ds.at(-1)),
    total_hours: shortHrs(t.mins), subtotal: money(t.sub), gst: money(t.tax), total: money(t.total),
    company_name: c.name, company_address: c.address, company_abn: c.abn, company_contact: c.contact, company_email: c.email, position: c.position,
    my_name: me.name, my_abn: me.abn, my_address: me.address, my_phone: me.phone, my_email: me.email, bank_name: me.bank, bsb: me.bsb, account_no: me.acc,
  };
}
const shiftValues = s => ({ date: dmy(s.date), day: dayName(s.date), start: t12(s.start), end: t12(s.end), break: Number(s.brk) || 0, hours: shortHrs(workedMins(s)), rate: money(Math.round(s.rate * 100)), amount: money(cents(s)), note: s.note || '' });

/* ---------- finding the changing parts of a sample invoice ----------
   rows: [{id, y?, page?, tid?, cells:[{id, text, col, x?, w?, size?}]}] */
const DATE = /[Dd]{1,2}[\/\-. ][Mm]{1,2}[\/\-. ][Yy]{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?[\/\-. ]+(?:\d{1,2}|[A-Za-z]{3,9})[\/\-., ]+\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4}/;
const NUM = /\d[\d,]*(?:\.\d+)?(?![\d.]*\s*%)|\bX+(?:[.,]X+)*\b/;
const INVNO = /[A-Za-z]{0,6}[-\/]?\d[\w\-\/]*/;
// A template can mark its places with brackets: "[Due Date]", "LKR [0.00]", "[0.0 hrs]". The brackets go away with the sample.
const inSlot = (t, re) => !what(t) && (!t.trim() || re.test(t) || (re === NUM ? /^\s*(?:sub\s*-?\s*)?(?:total|amount|hours|hrs|rate|gst)\s*$/i : re === DATE ? /\bdate\b|\bd{1,2}\b/i : /\binv|\bno\b|number|#/i).test(t));
const spot = (t, re) => { const m = /\[([^\[\]]*)\]/.exec(t); return m && inSlot(m[1], re) ? m : re.exec(t); };
const putIn = (t, re, k) => { const m = spot(t, re); return !m ? t : t.slice(0, m.index) + (m[0][0] === '[' && re === NUM && NUM.test(m[1]) ? m[1].replace(NUM, k) : k) + t.slice(m.index + m[0].length); };
const LABELS = [
  ['invoice_no', /\binv(?:oice)?\s*(?:no\b|num(?:ber)?\b|#|id\b)[\s.:#]*|^(?:tax\s+)?invoice\s+(?=[A-Z]{0,5}-?\d)/i, INVNO],
  ['due_date', /^(?:payment\s+|invoice\s+)?due\b(?:\s+(?:date|by|on)\b)?|\b(?:payment\s+due|due\s+(?:date|by|on))\b/i, DATE],
  ['invoice_date', /^date\b|\b(?:invoice|issued?|billing)\s+date\b|\bdate\s+(?:of\s+)?(?:issued?|invoice)\b|^issued\b/i, DATE],
  ['period_end', /\b(?:week|period|fortnight)\s+end(?:ing|ed)?\b/i, DATE],
  ['total_hours', /\btotal\s+(?:hours|hrs)\b/i, NUM],
  ['subtotal', /^sub\s*-?\s*total\b/i, NUM],
  ['gst', /^(?:total\s+)?gst\b(?!.*\brate\b)|^total\s+tax\b/i, NUM],
  ['total', /^(?:grand\s+|invoice\s+)?total\b(?!\s*(?:hours|hrs|gst|tax|less))|^(?:amount|balance)\s+(?:due|payable|owing)\b/i, NUM],
];
const COLS = [
  ['date', /date|period/i], ['day', /^day/i], ['start', /start|^from$|time in|^in$/i], ['end', /finish|^end|^to$|time out|^out$/i],
  ['break', /break|interval|lunch/i], ['rate', /rate|price|cost/i], ['hours', /hour|hrs|qty|quantity|units/i], ['amount', /amount|total/i],
  ['desc', /desc|detail|service|item|work|shift|task|particular/i], ['time', /time/i],
];
const SLOT = /^\s*\[([^\[\]]*)\]\s*$/; // a cell that is only a place to fill
const colOf = t => /desc|detail/i.test(t) && /date|period/i.test(t) ? 'desc' : COLS.find(x => x[1].test(t))?.[0];
const STOP = /\b(?:sub\s*-?\s*total|total|gst|tax|bank|bsb|account|abn|due|payment|balance|thank)/i;
const near = (cells, h) => {
  if (h.x == null) return cells.find(c => c.col === h.col);
  const d = c => Math.min(Math.abs(c.x - h.x), Math.abs(c.x + c.w - h.x - h.w), Math.abs(c.x + c.w / 2 - h.x - h.w / 2));
  const best = [...cells].sort((a, b) => d(a) - d(b))[0];
  return best && d(best) < 45 ? best : undefined;
};

// Empty places for personal details ("ABN: ____", "[Your name]"). Filled-in sample details stay as they are.
const MINE = [
  ['name', /^(?:(?:your|my|full|contractor(?:'?s)?|employee|worker|supplier|company|business|client|customer|account(?:\s+holder)?|acc)\s+)*name\b/i], ['abn', /^(?:my\s+|your\s+|company\s+)?a\.?b\.?n\b\.?/i],
  ['address', /^(?:my\s+|your\s+|street\s+|postal\s+|home\s+|company\s+)?address\b/i], ['phone', /^(?:phone|mobile|tel(?:ephone)?|contact(?!\s+(?:person|name)))\b(?:\s*(?:no\b|number\b))?\.?/i], ['email', /^e-?mail\b(?:\s+address\b)?/i],
  ['position', /^(?:position|job\s+title|role)\b/i], ['contact', /^contact\s+(?:person|name)\b/i],
  ['bsb', /^bsb\b(?:\s*(?:no\b|number\b))?\.?/i], ['acc', /^(?:bank\s+)?(?:account|acc|a\/c)\b\.?(?:\s*(?:no\b|number\b|num\b|#))?\.?/i], ['bank', /^bank\b(?:\s+name\b)?/i],
];
const MY = { name: 'my_name', abn: 'my_abn', address: 'my_address', phone: 'my_phone', email: 'my_email', bsb: 'bsb', acc: 'account_no', bank: 'bank_name', position: 'position', contact: 'company_contact' };
const THEIRS = { name: 'company_name', abn: 'company_abn', address: 'company_address', email: 'company_email', position: 'position', contact: 'company_contact' };
// Sample words that stand for something: "[Your phone number]", "Cleaner ABN", "your name".
const ROLE = /^(?:your|my|cleaner|contractor|sub-?contractor|employee|worker|staff|freelancer|supplier)(?:'s)?(?:\s+(?:full|first|last|contact|bank|acc|account|a\/c|bsb|abn|name|mobile|phone|tel|e-?mail|home|street|address|number|no\.?|num|holder|details|and|&|branch))+\s*$/i;
const HOLDER = /[\[<]\s*([^\[\]<>]{3,60}?)\s*[\]>]/g;
const WHAT = [['contact', /\bcontact\s+(?:person|name)\b/i], ['position', /\b(?:job\s+title|position|role)\b/i], ['bsb', /\bbsb\b/i], ['acc', /\b(?:acc|account|a\/c)\b.*\b(?:no|num|number)\b/i], ['name', /\b(?:acc|account)\b.*\b(?:name|holder)\b|\bname on\b/i], ['bank', /\bbank\b/i], ['abn', /\babn\b/i], ['email', /\be-?mail\b/i], ['address', /\baddress\b/i], ['phone', /\b(?:phone|mobile|tel)\b/i], ['name', /\bname\b/i]];
const what = t => WHAT.find(q => q[1].test(t))?.[0];
const LEFT = /\[[A-Za-z][^\[\]]{2,60}\]|\b[Dd]{1,2}[\/\-.][Mm]{1,2}[\/\-.][Yy]{2,4}\b|\bX{2,}(?:[.,]X+)*\b/;
// Fill sample words that this version understands, also in templates saved earlier.
const upgrade = (rows, map, kind) => {
  const more = findMine(rows, map.edits, map.del, kind), at = new Map(rows.flatMap(r => r.cells).map(c => [c.id, c.text]));
  return { ...map, edits: { ...Object.fromEntries(Object.entries(more).filter(([id]) => LEFT.test(at.get(id)))), ...map.edits } };
};
const EMAIL = /[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/;
// Companies saved with the email inside the address.
function splitEmail(c) {
  const m = !c.email && EMAIL.exec(c.address || '');
  return m ? { ...c, email: m[0], address: c.address.replace(m[0], '').split('\n').map(s => s.replace(/[\s,;]+$/, '').trim()).filter(Boolean).join('\n') } : c;
}
const oneLine = t => t.split('\n').map(s => s.trim().replace(/[,;]+$/, '')).filter(Boolean).join(', ');
// Sample text that would still be printed on the invoice.
// Saved with an earlier version that missed something: the app finds the parts again and asks for a check.
const stale = map => (map.v || 1) < 3 || Object.values(map.edits).some(t => /\[[^\[\]]*\{\w+\}/.test(t));
const leftovers = (rows, map) => rows.filter(r => !map.del[r.id]).flatMap(r => r.cells).filter(c => { const t = (map.edits[c.id] ?? c.text).trim(); return LEFT.test(t) || ROLE.test(t) || ROLE.test(t.split(/:\s*/).slice(1).join(':')); });
function findMine(rows, edits, del, kind) {
  const out = {}, heads = [], hasBsb = rows.some(r => r.cells.some(c => /\bbsb\b/i.test(edits[c.id] ?? c.text))), empty = t => !t.replace(/\[[\dXx\s-]+\]/g, '').replace(/[\s:._\-–—#…]/g, '');
  const free = c => c && !(c.id in edits) && !(c.id in out);
  for (const r of rows) {
    if (r.blank || del[r.id] || r.cells.some(c => edits[c.id] && isShift(edits[c.id]))) continue;
    const here = r.cells.flatMap(c => {
      const t = c.text.trim().replace(/\s*\([^()]*\)\s*:?$/, '');
      return /^(?:bill(?:ed)?\s*to|invoice\s*to|to|client|customer|company)(?:\s+details)?\s*:?$/i.test(t) ? [{ c, k: THEIRS }] : /^(?:from|contractor|supplier|payee|my\s+details|pay\s*to|(?:payment|bank(?:ing)?|account)\s+(?:details|info(?:rmation)?))\s*:?$/i.test(t) ? [{ c, k: MY }] : [];
    });
    if (here.length) { heads.push(here); continue; }
    r.cells.forEach((c, i) => {
      if (!free(c)) return;
      const text = c.text.trim(), group = heads.at(-1), side = group && (group.length === 1 ? group[0] : group.find(h => near([c], h.c)));
      const word = /\b(?:client|customer)\b/i.test(text) ? THEIRS : /\b(?:your|my|contractor|employee)\b/i.test(text) ? MY : side?.k || MY;
      const key = k => word[k] || (word === THEIRS && /^(?:bsb|acc|bank)$/.test(k) ? MY[k] : null);
      const swapped = c.text.replace(HOLDER, (m, t) => {
        // In Australia the BSB is the branch.
        if (/\bbranch\b/i.test(t)) { if (hasBsb) return m; const l = r.cells[i - 1]; if (free(l)) out[l.id] = l.text.replace(/branch(?:\s+name)?/i, 'BSB'); return '{bsb}'; }
        const k = what(t), set = /\b(?:company|employer|client|customer|business)\b/i.test(t) ? THEIRS : /\b(?:your|my|cleaner|contractor|employee)\b/i.test(t) || /^(?:bsb|acc|bank)$/.test(k) ? MY : side?.k || MY;
        if (set === MY && k === 'email' && /\b(?:phone|mobile)\b/i.test(t)) return '{my_phone} / {my_email}';
        return k && set[k] ? `{${set[k]}}` : m;
      });
      if (swapped !== c.text) { out[c.id] = swapped.includes('{bsb}') ? swapped.replace(/^(\s*)branch(?:\s+name)?/i, '$1BSB') : swapped; return; }
      const colon = c.text.indexOf(':'), val = c.text.slice(colon + 1).trim();
      if (ROLE.test(val) && what(val)) { out[c.id] = (colon < 0 ? '' : c.text.slice(0, colon + 1) + ' ') + `{${MY[what(val)]}}`; return; }
      const hit = MINE.map(([k, re]) => [k, re.exec(text)]).find(q => q[1]); if (!hit) return;
      const k = key(hit[0]), rest = text.slice(hit[1][0].length); if (!k || !empty(rest)) return;
      const next = r.cells[i + 1];
      if (free(next) && empty(next.text) && (kind === 'xlsx' || next.text.trim() || kind === 'docx')) out[next.id] = `{${k}}`;
      else if (/[:_]/.test(rest) && !(next && !empty(next.text) && !MINE.some(q => q[1].test(next.text.trim())))) out[c.id] = `${hit[1][0]}: {${k}}`;
    });
  }
  return out;
}

/* ---------- what could still be wrong: someone else's details, or old hours and totals ---------- */
const digits = t => String(t ?? '').replace(/\D/g, '').replace(/^0+/, '');
const PAID_TO = [
  ['my_abn', 'ABN', 'abn', /\ba\.?b\.?n\b[^\d{]{0,12}/, /(\d(?:[\s-]?\d){10})(?!\d)/],
  ['bsb', 'BSB', 'bsb', /\bbsb\b[^\d{]{0,15}/, /(\d{2,3}[\s–-]?\d{3})(?!\d)/],
  ['account_no', 'Account no.', 'acc', /\b(?:account|acct|acc|a\/c)\b\.?(?:\s*(?:no|number|num)\b|\s*#)?\.?\s*[:#–-]?\s*/, /(?:\d{3}[\s–-]\d{3}[\s\/]+)?(\d[\d\s-]{2,14}\d)/],
  ['bank_name', 'Bank', 'bank', /^\s*bank(?:\s+name)?\s*[:–-]\s*/, /([^\s\d{][^{\n]*)/],
  ['my_name', 'Account name', 'name', /^\s*(?:(?:bank\s+)?(?:account|acct|acc)\s+(?:holder|name)|payee)(?:\s+name)?\s*[:–-]\s*/, /([^\s\d{][^{\n]*)/],
];
const TO = /^\s*(?:bill(?:ed)?\s*to|invoice\s*to|to|client|customer)\b/i, FROM = /^\s*(?:from|contractor|supplier|payee|my\s+details|pay\s*to)\b/i;
// Places in the file that hold a fixed ABN, BSB, account number, bank or account name.
function payPlaces(rows, map) {
  const text = c => map.edits[c.id] ?? c.text, out = [], live = rows.filter(r => !map.del[r.id]);
  live.forEach((r, ri) => r.cells.forEach((c, ci) => {
    for (const [key, label, my, lab, val] of PAID_TO) {
      const t = text(c), m = new RegExp(lab.source + val.source, 'i').exec(t);
      let at = m && { c, a: m.index + m[0].lastIndexOf(m[1]), v: m[1] };
      if (!at && new RegExp(lab.source + '$', 'i').test(t.trim() + (/name|bank_/.test(key) && !/[:–-]\s*$/.test(t) ? ':' : ''))) {
        const under = live[ri + 1], near1 = [r.cells.slice(ci + 1).find(x => text(x).trim()), under && under.page === r.page && under.tid === r.tid && near(under.cells, c)];
        for (const x of near1) { const q = !at && x && new RegExp('^\\s*' + val.source + '\\s*$').exec(text(x)); if (q) at = { c: x, a: q[0].lastIndexOf(q[1]), v: q[1] }; }
      }
      if (!at) continue;
      if (key === 'my_abn') { // the company's own ABN, under "Bill to"
        const heads = live.slice(Math.max(0, ri - 5), ri + 1).flatMap(q => q.cells.filter(x => (q !== r || x === c) && (x === c || near([x], c)) && (TO.test(text(x)) || FROM.test(text(x)))));
        if (heads.length && TO.test(text(heads.at(-1)))) continue;
      }
      if (!out.some(o => o.key === key && o.id === at.c.id)) out.push({ key, label, my, id: at.c.id, a: at.a, v: at.v.trim() });
    }
  }));
  return out;
}
// The name, address, phone and email of whoever sent the old invoice, when that was not this person.
// Only looked for when the file's own ABN or account name is someone else's, so a person's own invoice gives no false alarm.
const PHONE = /(?:\+?61[\s-]?|\(?0)\d(?:[\s()-]*\d){7,8}(?!\d)/, STATE = '(?:NSW|VIC|QLD|SA|WA|TAS|ACT|NT)';
const STREET = new RegExp('(?:(?:unit|shop|level|suite|lot|p\\.?\\s?o\\.?\\s*box)\\s*)?\\d+[A-Za-z]?(?:\\s*[/,-]\\s*\\d+[A-Za-z]?)*\\s+[A-Za-z][^\\n]*?(?:\\b(?:st|street|rd|road|ave|avenue|dr|drive|ln|lane|ct|court|cres|crescent|pl|place|pde|parade|hwy|highway|way|tce|terrace|cl|close|blvd|boulevard|cct|circuit|gr|grove)\\b|\\b' + STATE + '\\s+\\d{4})[^\\n]*|p\\.?\\s?o\\.?\\s*box\\s*\\d+[^\\n]*', 'i');
const SUBURB = new RegExp("[A-Za-z][A-Za-z .'-]*,?\\s+" + STATE + ',?\\s+\\d{4}\\b', 'i');
const words = t => String(t || '').toLowerCase().match(/[\p{L}\d]+/gu) || [], numbers = t => (String(t || '').match(/\d+/g) || []).join();
// "N Perera" and "Nimal Perera" are one person; "Kasun Perera" is not.
const samePerson = (a, b) => { const x = words(a), y = words(b); return !!x.length && !!y.length && (x.join(' ') === y.join(' ') || x.at(-1) === y.at(-1) && x[0][0] === y[0][0] && (x[0].length === 1 || y[0].length === 1 || x[0] === y[0])); };
function strangers(rows, map, me, co) {
  const live = rows.filter(r => !map.del[r.id]), was = payPlaces(rows, { ...map, edits: {} }), text = c => map.edits[c.id] ?? c.text, out = [];
  const abns = was.filter(p => p.key === 'my_abn' && digits(p.v) !== digits(co?.abn)), acc = was.find(p => p.key === 'my_name')?.v;
  const badName = me.name && acc && !samePerson(acc, me.name) ? acc : '', badAbn = digits(me.abn) && abns.length === 1 && digits(abns[0].v) !== digits(me.abn);
  if (!badName && !badAbn) return out;
  const add = (key, label, my, c, a, v, blank) => { if (!out.some(o => o.id === c.id && a < o.a + o.v.length && o.a < a + v.length)) out.push({ key, label, my, id: c.id, a, v, blank }); };
  const cells = live.flatMap(r => r.cells);
  if (badName) for (const c of cells) for (const m of text(c).matchAll(new RegExp('(?<![\\p{L}\\d])' + badName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '(?![\\p{L}\\d])', 'giu'))) add('my_name', 'Name', 'name', c, m.index, m[0]);
  // The lines around their ABN or name, up to the invoice number, the table or the company's own part.
  const theirs = v => [co?.address, co?.phone].some(x => x && numbers(x) && numbers(x) === numbers(v)) || (co?.email && v.toLowerCase() === co.email.toLowerCase());
  const start = badAbn ? abns[0].id : out.find(o => { const r = live.find(r => r.cells.some(c => c.id === o.id)); return r && !r.cells.some(c => /\b(?:account|acct|acc|payee)\b/i.test(c.text)); })?.id, at = live.findIndex(r => r.cells.some(c => c.id === start));
  if (at < 0) return out;
  const home = live[at], anchors = [home.cells.find(c => c.id === start), home.cells.find(c => /\babn\b/i.test(c.text))].filter(Boolean), found = {};
  const look = (r, up) => {
    if (r.page !== home.page || r.tid !== home.tid) return false;
    const list = r.cells.filter(c => anchors.some(h => c === h || near([c], h)));
    if (list.some(c => TO.test(c.text)) || list.some(c => tokens(text(c)).some(k => !Object.values(MY).includes(k)))) return false;
    for (const c of list) {
      let from = 0;
      for (const l of text(c).split('\n')) {
        const put = (key, label, my, m, blank) => add(key, label, my, c, from + m.index, m[0].trimEnd(), blank);
        const mail = EMAIL.exec(l), tel = PHONE.exec(l), road = STREET.exec(l), town = SUBURB.exec(l), bare = l.replace(/^\s*(?:(?:full|your|my|contractor)\s+)*name\s*:\s*/i, '');
        if (mail && !theirs(mail[0]) && mail[0].toLowerCase() !== (me.email || '').toLowerCase()) put('my_email', 'Email', 'email', mail);
        if (tel && !/\b(?:abn|bsb|account|acc)\b/i.test(l) && !theirs(tel[0]) && digits(tel[0]).slice(-9) !== digits(me.phone).slice(-9)) put('my_phone', 'Phone', 'phone', tel);
        const place = !mail && !tel && !/\b(?:abn|bsb|account)\b/i.test(l) && (road || town);
        if (place && !theirs(place[0]) && !(numbers(place[0]) && ('|' + numbers(me.address).replace(/,/g, '|') + '|').includes('|' + numbers(place[0]).replace(/,/g, '|') + '|'))) put('my_address', 'Address', 'address', place, !!found.address || (found.address = true, false));
        // A business name above their ABN.
        if (up && badAbn && !found.name && !out.some(o => o.key === 'my_name' && o.id === c.id) && /^[\p{L}][\p{L}'’.& -]{3,50}$/u.test(bare.trim()) && words(bare).length > 1 && !/\b(?:invoice|tax|statement|bill|date|from|bank|details|payment|receipt)\b/i.test(bare) && !samePerson(bare, me.name) && words(bare).join(' ') !== words(co?.name).join(' ')) { found.name = true; const i = l.indexOf(bare.trim()); put('my_name', 'Name', 'name', { index: i, 0: bare.trim() }); }
        from += l.length + 1;
      }
    }
    return true;
  };
  look(home, true);
  let first = at; while (first > 0 && at - first < 5 && live[first - 1].page === home.page) first--;
  const ups = []; for (let i = at - 1; i >= first; i--) ups.push(live[i]);
  for (const r of ups) if (!look(r, true)) break;
  for (const r of live.slice(at + 1, at + 7)) if (!look(r, false)) break;
  // Of a street line and a suburb line, the upper one gets the address and the other goes away.
  const order = new Map(cells.map((c, i) => [c.id, i])), roads = out.filter(o => o.key === 'my_address').sort((x, y) => order.get(x.id) - order.get(y.id) || x.a - y.a);
  roads.forEach((o, i) => { o.blank = i > 0; });
  return out;
}
function concerns(rows, map, me, co) {
  const live = rows.filter(r => !map.del[r.id]), texts = live.flatMap(r => r.cells).map(c => map.edits[c.id] ?? c.text).concat((map.added || []).map(a => a.text)), all = texts.join('\n'), used = tokens(all), ok = map.ok || [];
  const has = used.includes('my_abn') || (digits(me.abn) && texts.some(t => digits(t).includes(digits(me.abn))));
  const pay = payPlaces(rows, map).filter(p => {
    if (/_name$/.test(p.key) || ok.includes(p.key + ':' + digits(p.v))) return false;
    if (p.key === 'my_abn') return !has && digits(p.v) !== digits(co?.abn);
    return digits(p.v) !== digits(me[p.my]);
  });
  const low = all.toLowerCase(), name = (me.name || '').trim().toLowerCase();
  const noName = !!name && !used.includes('my_name') && !name.split(/\s+/).filter(w => w.length > 1).every(w => low.includes(w)) && !ok.includes('name:' + name);
  const noLine = !texts.some(isShift), hours = noLine ? [...new Set(texts.flatMap(t => [...t.matchAll(/(\bwithin\s+)?\b(\d+(?:\.\d+)?\s*(?:hours|hrs?)\b)/gi)].filter(m => !m[1]).map(m => m[2])))] : [];
  const who = strangers(rows, map, me, co).filter(p => !ok.includes(p.key + ':' + words(p.v).join(' ')));
  return { pay, who, noName, noLine: noLine && (hours.length > 0 || !used.includes('total_hours')) && !ok.includes('lines'), hours, noTotal: !used.includes('total') && !ok.includes('total') };
}
// Swap the found details for the user's own. Two ABNs can be two people, so those stay for the user to choose.
function useMine(rows, map, me, co) {
  const bad = concerns(rows, map, me, co).pay, all = payPlaces(rows, map), abns = bad.filter(p => p.key === 'my_abn').length;
  const list = [...bad.filter(p => p.key !== 'my_abn' || abns === 1), ...all.filter(p => /_name$/.test(p.key))].filter(p => me[p.my]);
  const text = new Map(rows.flatMap(r => r.cells).map(c => [c.id, c.text]));
  for (const p of list.sort((x, y) => y.a - x.a)) { const t = map.edits[p.id] ?? text.get(p.id); map.edits[p.id] = t.slice(0, p.a) + `{${p.key}}` + t.slice(p.a + p.v.length); }
  const rest = concerns(rows, map, me, co).who.filter(p => me[p.my]);
  for (const p of rest.sort((x, y) => y.a - x.a)) { const t = map.edits[p.id] ?? text.get(p.id); map.edits[p.id] = t.slice(0, p.a) + (p.blank ? '' : `{${p.key}}`) + t.slice(p.a + p.v.length); }
  return list.length + rest.length;
}
const readable = rows => rows.flatMap(r => r.cells).map(c => c.text).join('').replace(/[^\p{L}\d]/gu, '').length >= 20;

// "Invoice No: ______   Date: ______" on one line.
const inline = text => {
  const n = (text.match(/_{3,}|\.{5,}/g) || []).length;
  return text.replace(/([^_:]*?)(\s*[:#]?\s*)(?:_{3,}|\.{5,})/g, (m, l, sep) => {
    const t = l.trim(), k = LABELS.find(q => q[1].test(t))?.[0] || (n > 1 && MY[MINE.find(q => q[1].test(t))?.[0]]);
    return k ? l + (sep.trim() ? sep : ': ') + `{${k}}` : m;
  });
};
const SPAN = /\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?\s*(?:-|–|to)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}\s*(?:-|–|to)\s*\d{1,2}:\d{2}/i;

// ruled: for a PDF, the heights of the horizontal lines on each page.
function autoMap(rows, kind, ruled) {
  if (kind !== 'xlsx') rows = rows.filter(r => !r.blank);
  const edits = {}, del = {}, opt = {}, added = [], used = new Set(), left = new Set();
  let rowH = 0, maxRows = 0, cols = {};
  const hi = rows.findIndex(r => {
    const k = r.cells.filter(c => c.text.trim() && !/\d/.test(c.text)).map(c => colOf(c.text.trim()));
    return ['date', 'day', 'start', 'time', 'desc'].some(x => k.includes(x)) && ['hours', 'rate', 'amount'].some(x => k.includes(x));
  });
  if (hi >= 0) {
    const head = rows[hi];
    used.add(head.id);
    for (const c of head.cells) { const k = colOf(c.text.trim()); if (k && !cols[k]) cols[k] = c; }
    const body = [];
    let stop = null;
    for (const r of rows.slice(hi + 1)) {
      if (kind !== 'pdf' ? r.tid !== head.tid : r.page !== head.page) break;
      if (r.cells.some(c => STOP.test(c.text))) { stop = r; break; }
      if (kind === 'pdf' && body.length && r.y - body.at(-1).y > 90) { stop = r; break; }
      // In a sheet, a line with text but nothing under the shift columns is no longer part of the table.
      if (kind === 'xlsx' && body.length && r.cells.some(c => c.text.trim()) && !Object.values(cols).some(h => near(r.cells, h)?.text.trim())) { stop = r; break; }
      body.push(r);
    }
    if (kind === 'xlsx') {
      const blank = r => !r.cells.some(c => c.text.trim()), look = r => r?.cells.map(c => c.col + '.' + c.s).join();
      if (!stop) while (body.length > 1 && blank(body.at(-1))) body.pop();
      // The empty spacer line before the totals looks different from the lines above it.
      while (body.length > 2 && blank(body.at(-1)) && look(body.at(-1)) !== look(body.at(-2)) && look(body.at(-1)) !== look(body.at(-3))) body.pop();
    }
    const first = body.find(r => kind !== 'pdf' || r.cells.length > 1);
    const dayCell = cols.day && first && near(first.cells, cols.day), dated = cols.date || /\d/.test(dayCell?.text || '');
    const grid = !first && kind === 'pdf' && gridBelow(head, stop, ruled?.[head.page]);
    const want = {
      date: () => '{date}', day: t => /\d/.test(t) && !cols.date ? '{day} {date}' : '{day}', start: () => '{start}', end: () => '{end}', time: () => '{start} - {end}',
      break: t => !t.includes(':') && spot(t, NUM) ? putIn(t, NUM, '{break}') : '{break}', hours: t => !t.includes(':') && spot(t, NUM) ? putIn(t, NUM, '{hours}') : '{hours}',
      rate: t => spot(t, NUM) ? putIn(t, NUM, '{rate}') : '${rate}', amount: t => spot(t, NUM) ? putIn(t, NUM, '{amount}') : '${amount}',
      desc: t => {
        if (SLOT.test(t)) return (dated ? '{note}' : '{date} {note}') + (cols.start || cols.time ? '' : ' ({start} - {end})');
        t = t.replace(/[,\s-]*\b(?:week|shift|day)\s*\d+\s*$/i, '');
        let s = DATE.test(t) ? t.replace(DATE, '{date}') : /^(?:site|location|job|client|service|item)\s*(?:[A-Z]|\d+)$/i.test(t.trim()) ? (dated ? '{note}' : '{date} {note}') : dated ? t : ('{date} ' + t).trim();
        if (SPAN.test(s)) s = s.replace(SPAN, '{start} - {end}');
        else if (!cols.start && !cols.time) s += (s ? ' ' : '') + '({start} - {end})';
        return s;
      },
    };
    for (const r of body) {
      used.add(r.id);
      // A heading can take two lines; its second line stays.
      if (r !== first && !(kind === 'pdf' && first && r.y < first.y && !r.cells.some(c => /\d/.test(c.text)))) del[r.id] = 1;
    }
    for (const [k, h] of Object.entries(cols)) {
      const c = first && near(first.cells, h);
      if (c && !(c.id in edits)) { edits[c.id] = want[k](c.text); if (h.x != null && Math.abs(c.x - h.x) <= Math.abs(c.x + c.w - h.x - h.w)) left.add(c.id); }
      else if (!c && kind === 'pdf') added.push({ id: 'a' + added.length, page: head.page, x: h.x, y: grid ? grid.y : first?.y ?? head.y + h.size * 2, w: h.w, size: h.size, text: want[k]('') });
    }
    if (kind === 'pdf') {
      const y0 = first?.y ?? head.y + head.cells[0].size * 2, sz = (first || head).cells[0].size;
      const second = body.find(r => first && r.y > first.y && r.cells.length > 1);
      rowH = Math.round((second ? second.y - y0 : sz * 1.8) * 10) / 10;
      stop ||= rows.find(r => r.page === head.page && r.y > y0 && !used.has(r.id));
      maxRows = Math.max(1, Math.floor(((stop ? stop.y : y0 + 300) - y0 - 2) / rowH));
      if (grid) { rowH = grid.rowH; maxRows = grid.n; }
    }
  }
  rows.forEach((r, ri) => {
    if (used.has(r.id)) return;
    r.cells.forEach((c, ci) => {
      if (c.id in edits) return;
      const only = SLOT.exec(c.text), own = only && LABELS.find(l => l[1].test(only[1].trim()));
      if (only) { if (own && !what(only[1])) edits[c.id] = c.text.replace(only[0].trim(), `{${own[0]}}`); return; }
      const lead = /^\s*/.exec(c.text)[0];
      let text = inline(c.text.slice(lead.length)), hit = null;
      for (const [k, label, val] of LABELS) {
        const m = label.exec(text);
        if (!m) continue;
        const at = m.index + m[0].length, v = spot(text.slice(at), val);
        if (v && v.index < 25) text = text.slice(0, at) + putIn(text.slice(at), val, `{${k}}`);
        else hit ||= [k, val, m, at];
      }
      if (lead + text !== c.text) { edits[c.id] = lead + text; return; }
      if (!hit) return;
      const [k, val, , at] = hit;
      if (text.slice(at).replace(/\(.*?\)/g, '').replace(/[^A-Za-z]/g, '').length > 12) return; // a sentence, not a label
      const cash = ['subtotal', 'gst', 'total'].includes(k), rest = r.cells.slice(ci + 1), stopAt = rest.findIndex(x => !SLOT.test(x.text) && LABELS.some(l => l[1].test(x.text.trim())));
      const open = (stopAt < 0 ? rest : rest.slice(0, stopAt)).filter(x => !(x.id in edits)), found = open.filter(x => spot(x.text, val));
      // A totals line can hold the hours as well as the money.
      const under = h => h && found.find(x => near([x], h) && !x.text.includes('$')), hoursCell = /total$/.test(k) && cols.amount ? under(cols.hours) : null;
      if (hoursCell) edits[hoursCell.id] = putIn(hoursCell.text, NUM, '{total_hours}');
      const none = x => cash && /^\s*n\/?a\s*$/i.test(x.text), left = found.filter(x => x !== hoursCell);
      const after = (cash ? left.find(x => x.text.includes('$')) || left.at(-1) || open.find(none) : left[0]) || (kind !== 'xlsx' && ((cash && cols.amount && open.find(x => !x.text.replace(/[\s$:_-]/g, '') && near([x], cols.amount))) || open.find(x => !x.text.replace(cash ? /[\s$:_-]/g : /[\s:_-]/g, '')))) || null;
      // Some layouts put the value under its label, sometimes with another line in between.
      const below = rows.slice(ri + 1, ri + 4).filter(x => !used.has(x.id) && x.page === r.page && (kind !== 'pdf' || x.y - r.y < 45))
        .map(x => near(x.cells, c)).find(x => x && !(x.id in edits) && spot(x.text, val) && putIn(x.text.trim(), val, '').length < 4 && (SLOT.test(x.text) || !LABELS.some(l => l[1].test(x.text))));
      const blankNext = kind === 'xlsx' && r.cells.slice(ci + 1).find(x => !(x.id in edits) && !x.text.trim() && x.col - c.col < 4);
      const t = after || below || blankNext;
      if (t) edits[t.id] = none(t) ? `\${${k}}` : spot(t.text, val) ? putIn(t.text, val, `{${k}}`) : (val === NUM && k !== 'total_hours' ? '$' : '') + `{${k}}`;
      else if (/:\s*$/.test(text)) edits[c.id] = text.trimEnd() + ` {${k}}`;
    });
  });
  // The sample's own invoice number, repeated somewhere else such as a payment reference.
  const cells = rows.flatMap(r => r.cells), no = cells.find(c => (edits[c.id] || '').includes('{invoice_no}') && /\d/.test(c.text));
  const was = no && INVNO.exec(no.text.replace(/^.*?inv(?:oice)?\s*(?:no|num(?:ber)?|#|id)?\b[\s.:#]*/i, '') || no.text)?.[0];
  if (was?.length > 3) for (const c of cells) if (!(c.id in edits) && c.text.trim() === (/^inv/i.test(no.text.trim()) && !/:/.test(no.text) ? no.text.trim() : was)) edits[c.id] = '{invoice_no}';
  // Extra charges in the sample, such as an allowance, are not part of a total made from shifts.
  const row = k => rows.findIndex(r => r.cells.some(c => (edits[c.id] || '').includes(`{${k}}`))), s0 = row('subtotal'), s1 = row('total');
  if (s0 >= 0 && s1 > s0) rows.slice(s0 + 1, s1).forEach((r, i, l) => {
    const extra = r.cells.length > 1 && !r.cells.some(c => edits[c.id] || /%|\brate\b/i.test(c.text)) && r.cells.slice(1).some(c => Number(NUM.exec(c.text)?.[0].replace(/,/g, '')) > 0);
    if (extra || (i && del[l[i - 1].id] && r.cells.length === 1 && kind === 'pdf')) del[r.id] = 1;
  });
  Object.assign(edits, findMine(rows, edits, del, kind));
  // "[0.00]" for something this app does not count, and "[UNPAID / PAID]".
  for (const r of rows) for (const c of r.cells) if (!(c.id in edits) && !del[r.id]) { const t = c.text.replace(/\[\s*([0.,]+)\s*\]/g, '$1').replace(/\[\s*(?:unpaid\s*[\/|]\s*paid|paid\s*[\/|]\s*unpaid)\s*\]/i, 'UNPAID'); if (t !== c.text) edits[c.id] = t; }
  for (const r of rows) for (const c of r.cells) if (edits[c.id] && !left.has(c.id) && /^\W*\{(?:hours|rate|amount|total_hours|subtotal|gst|total)\}\W*$/.test(edits[c.id]) && /\d/.test(c.text)) opt[c.id] = { right: true };
  // Keep each shift value inside its own column.
  if (kind === 'pdf' && hi >= 0) for (const c of [...(rows.find(r => r.cells.some(q => isShift(edits[q.id] || '')))?.cells || []), ...added]) {
    const next = rows[hi].cells.filter(h => h.x > c.x + 12).sort((a, b) => a.x - b.x)[0];
    if (next && !opt[c.id]?.right) opt[c.id] = { ...opt[c.id], max: next.x - c.x - 4 };
  }
  // Text that lines up with its neighbours on the right only stays lined up on the right.
  if (kind === 'pdf') for (const r of rows) for (const c of r.cells) {
    if (!edits[c.id] || opt[c.id] || left.has(c.id) || isShift(edits[c.id])) continue;
    const near = rows.filter(q => q !== r && q.page === r.page && Math.abs(q.y - r.y) < 60).flatMap(q => q.cells);
    if (near.some(q => Math.abs(q.x + q.w - c.x - c.w) < 1.5 && Math.abs(q.x - c.x) > 3) && near.filter(q => Math.abs(q.x + q.w - c.x - c.w) < 1.5).length >= near.filter(q => Math.abs(q.x - c.x) < 1.5).length) opt[c.id] = { right: true };
  }
  return { edits, del, opt, added, rowH, maxRows, v: 3 };
}

// First writing line, line height and number of lines of an empty table drawn under its headings.
function gridBelow(head, stop, ruled = []) {
  const y = ruled.filter(q => q > head.y && (!stop || q < stop.y)), rowH = y[1] - y[0], size = head.cells[0].size;
  if (!(rowH > size)) return null;
  let n = 1; while (y[n + 1] && Math.abs(y[n + 1] - y[n] - rowH) < 2) n++;
  return { y: y[0] + rowH / 2 + size * .35, rowH: (y[n] - y[0]) / n, n };
}
function ruledLines(pg) {
  const { width: w, height: h } = pg.canvas, d = pg.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, out = [];
  for (let y = 0; y < h; y++) {
    let run = 0, best = 0;
    for (let x = 0; x < w; x += 2) { const i = (y * w + x) * 4; if (d[i] + d[i + 1] + d[i + 2] < 660) { if (++run > best) best = run; } else run = 0; }
    if (best * 2 > w * .4 && !(out.length && y / pg.scale - out.at(-1) < 3)) out.push(y / pg.scale);
  }
  return out;
}

/* ---------- Word ---------- */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const els = (n, t) => [...n.getElementsByTagNameNS(W, t)];
const up = (n, t) => { while ((n = n.parentNode)) if (n.localName === t && n.namespaceURI === W) return n; return null; };
const wel = (d, t) => d.createElementNS(W, 'w:' + t);

function segs(p) {
  const out = []; let at = 0;
  for (const n of p.getElementsByTagNameNS(W, '*')) {
    if (n.parentNode.localName !== 'r' || !['t', 'tab', 'br', 'cr'].includes(n.localName) || up(n, 'p') !== p) continue;
    const s = n.localName === 't' ? n.textContent : n.localName === 'tab' ? '\t' : '\n';
    out.push({ n, s: at, e: at += s.length, t: n.localName === 't', text: s });
  }
  return out;
}
const ptext = p => segs(p).map(s => s.text).join('');

// Replace characters a..b of a paragraph, keeping the formatting of the text around them.
function replaceRange(p, a, b, str) {
  const d = p.ownerDocument, S = segs(p);
  let host = S.find(s => s.t && s.s < b && s.e > a) || S.find(s => s.t && (s.e === a || s.s === a));
  for (const s of S) if (s.s < b && s.e > a) {
    if (s.t) { if (s !== host) s.n.textContent = s.text.slice(0, Math.max(0, a - s.s)) + s.text.slice(Math.max(0, b - s.s)); }
    else s.n.remove();
  }
  let pre = '', post = '', run, ref;
  if (host) {
    pre = host.text.slice(0, Math.max(0, a - host.s)); post = host.text.slice(Math.max(0, Math.min(host.text.length, b - host.s)));
    run = host.n.parentNode; ref = host.n;
  } else {
    run = wel(d, 'r');
    const rp = els(p, 'rPr').find(x => x.parentNode.localName === 'pPr');
    if (rp) { const c = wel(d, 'rPr'); [...rp.childNodes].forEach(x => !/^(ins|del|rPrChange)$/.test(x.localName) && c.append(x.cloneNode(true))); run.append(c); }
    p.append(run);
  }
  for (const part of (pre + str + post).split(/(\n|\t)/)) {
    if (!part) continue;
    const n = part === '\n' ? wel(d, 'br') : part === '\t' ? wel(d, 'tab') : wel(d, 't');
    if (n.localName === 't') { n.textContent = part; n.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve'); }
    run.insertBefore(n, ref || null);
  }
  ref?.remove();
}
function setText(p, to) {
  const from = ptext(p); let a = 0, z = 0;
  while (a < from.length && a < to.length && from[a] === to[a]) a++;
  while (z < from.length - a && z < to.length - a && from.at(-1 - z) === to.at(-1 - z)) z++;
  if (from !== to) replaceRange(p, a, from.length - z, to.slice(a, to.length - z));
}
function fillPara(p, v) {
  for (const m of [...ptext(p).matchAll(TOKEN)].reverse()) if (m[1] in v) replaceRange(p, m.index, m.index + m[0].length, String(v[m[1]] ?? ''));
}
async function openDocx(bytes) {
  await need('zip');
  let zip;
  try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error('This Word file could not be read. Save it again as .docx and retry.'); }
  if (!zip.file('word/document.xml')) throw new Error('This is not a Word .docx file.');
  const names = ['word/document.xml', ...Object.keys(zip.files).filter(n => /^word\/(header|footer)\d*\.xml$/.test(n)).sort()];
  const parts = [], rows = [];
  for (const [pi, name] of names.entries()) {
    const doc = new DOMParser().parseFromString(await zip.file(name).async('string'), 'application/xml');
    // Old-Word duplicates of text boxes would otherwise keep the sample values.
    [...doc.getElementsByTagName('mc:Fallback')].forEach(n => n.remove());
    const trs = els(doc, 'tr'), tbls = els(doc, 'tbl'), ps = els(doc, 'p'), byRow = new Map();
    ps.forEach((p, i) => {
      const tc = up(p, 'tc'), tr = tc && up(tc, 'tr'), cell = { id: pi + '-' + i, text: ptext(p) };
      if (!tr) return rows.push({ id: 'p' + cell.id, blank: !cell.text.trim(), cells: [cell] });
      // Count merged cells by their width, so columns still line up under the headings.
      cell.col = 0;
      for (const q of els(tr, 'tc')) { if (q === tc) break; if (up(q, 'tr') === tr) cell.col += Number(els(q, 'gridSpan').find(g => up(g, 'tc') === q)?.getAttributeNS(W, 'val')) || 1; }
      if (!byRow.has(tr)) { const r = { id: 'r' + pi + '-' + trs.indexOf(tr), tid: pi + '-' + tbls.indexOf(up(tr, 'tbl')), cells: [] }; byRow.set(tr, r); rows.push(r); }
      byRow.get(tr).cells.push(cell);
    });
    parts.push({ name, doc, ps, trs });
  }
  return { zip, parts, rows };
}
async function fillDocx(bytes, map, inv, shifts, c, me) {
  const { zip, parts } = await openDocx(bytes), v = invoiceValues(inv, shifts, c, me);
  parts.forEach(({ name, doc, ps, trs }, pi) => {
    // Lines and text frames with a fixed height would cut off longer details, so let the filled ones grow.
    for (const p of ps.filter((p, i) => tokens(map.edits[pi + '-' + i] ?? ptext(p)).length)) {
      const tr = up(p, 'tr'), h = tr && els(tr, 'trHeight').find(q => up(q, 'tr') === tr), fr = els(p, 'framePr')[0];
      for (const q of [h, fr]) if (q?.getAttributeNS(W, 'hRule') === 'exact') q.setAttributeNS(W, 'w:hRule', 'atLeast');
    }
    ps.forEach((p, i) => { const t = map.edits[pi + '-' + i]; if (t != null) setText(p, t); });
    trs.forEach((tr, i) => map.del['r' + pi + '-' + i] && tr.remove());
    ps.forEach((p, i) => map.del['p' + pi + '-' + i] && setText(p, ''));
    const live = els(doc, 'p').filter(p => isShift(ptext(p)));
    for (const u of new Set(live.map(p => up(p, 'tr') || p))) {
      for (const s of shifts) {
        const n = u.cloneNode(true);
        u.parentNode.insertBefore(n, u);
        for (const p of n.localName === 'p' ? [n] : els(n, 'p')) fillPara(p, { ...v, ...shiftValues(s) });
      }
      u.remove();
    }
    els(doc, 'p').forEach(p => fillPara(p, v));
    zip.file(name, new XMLSerializer().serializeToString(doc));
  });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
// Draw a Word file as page pictures, for the preview and the PDF copy.
// Web pages inside a Word file (altChunk) stay out: their scripts would run in this app and could read the saved data.
async function docxPages(bytes) {
  await need('docx');
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:-10000px;top:0;width:1000px;background:#fff;color:#000;color-scheme:light;font:11pt/1.2 Calibri,Carlito,Arial,sans-serif';
  document.body.append(box);
  try {
    await docx.renderAsync(new Blob([bytes]), box, box, { inWrapper: false, useBase64URL: true, renderAltChunks: false });
    await document.fonts.ready;
    const out = [];
    for (const s of box.querySelectorAll('section.docx')) {
      const w = s.offsetWidth, ph = Math.round(parseFloat(getComputedStyle(s).minHeight) || w * 1.414);
      const full = await html2canvas(s, { scale: 2, backgroundColor: '#ffffff', logging: false });
      // Long invoices: end each page between two lines, and keep the page margins.
      const cs = getComputedStyle(s), pt = parseFloat(cs.paddingTop) || 40, pb = Math.min(parseFloat(cs.paddingBottom) || 40, 60), H = s.offsetHeight, top0 = s.getBoundingClientRect().top;
      const ends = [...s.querySelectorAll('tr,p,h1,h2,h3')].filter(e => e.tagName === 'TR' || !e.closest('tr')).map(e => e.getBoundingClientRect().bottom - top0);
      for (let y = 0, i = 0; i === 0 || y < H - pb - 4; i++) {
        const off = i ? pt : 0, lim = y + ph - off - pb, stop = H - y <= ph - off + 4 ? H : Math.max(...ends.filter(e => e > y + 10 && e <= lim), 0) || lim;
        const cv = document.createElement('canvas'); cv.width = full.width; cv.height = ph * 2;
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(full, 0, y * 2, full.width, (stop - y) * 2, 0, off * 2, full.width, (stop - y) * 2);
        out.push({ canvas: cv, w: w * .75, h: ph * .75 }); y = stop;
      }
    }
    return out;
  } finally { box.remove(); }
}
const jpeg = cv => new Promise(ok => cv.toBlob(async b => ok(new Uint8Array(await b.arrayBuffer())), 'image/jpeg', .93));
async function pagesToPdf(pages) {
  await need('pdflib');
  const pdf = await PDFLib.PDFDocument.create();
  for (const p of pages) pdf.addPage([p.w, p.h]).drawImage(await pdf.embedJpg(await jpeg(p.canvas)), { x: 0, y: 0, width: p.w, height: p.h });
  return pdf.save();
}

/* ---------- PDF ---------- */
async function openPdf(bytes, scale = 2) {
  await need('pdfjs');
  let pdf;
  try { pdf = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise; }
  catch (e) { throw new Error(e.name === 'PasswordException' ? 'This PDF has a password. Remove it first.' : 'This PDF could not be read.'); }
  const pages = [], rows = [];
  for (let i = 0; i < Math.min(pdf.numPages, 5); i++) {
    const page = await pdf.getPage(i + 1), vp = page.getViewport({ scale: 1 }), big = page.getViewport({ scale });
    const canvas = document.createElement('canvas'); canvas.width = Math.round(big.width); canvas.height = Math.round(big.height);
    await page.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport: big }).promise;
    pages.push({ canvas, w: vp.width, h: vp.height, scale });
    const tc = await page.getTextContent(), items = [];
    for (const it of tc.items) {
      if (!it.str.trim()) continue;
      const m = pdfjsLib.Util.transform(vp.transform, it.transform), size = Math.hypot(m[2], m[3]);
      let name = ''; try { name = page.commonObjs.get(it.fontName).name || ''; } catch {}
      const fam = name + ' ' + (tc.styles[it.fontName]?.fontFamily || '');
      items.push({ text: it.str, x: m[4], y: m[5], w: it.width, size, bold: /bold|black|heavy/i.test(name), serif: /times|georgia|garamond|cambria/i.test(fam) || /(^|\s)serif/.test(fam) });
    }
    items.sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    for (const it of items) { const l = lines.at(-1); l && Math.abs(l.y - it.y) < 2.5 ? l.items.push(it) : lines.push({ y: it.y, items: [it] }); }
    lines.forEach((l, li) => {
      const cells = [];
      for (const it of l.items.sort((a, b) => a.x - b.x)) {
        const p = cells.at(-1), gap = p ? it.x - p.x - p.w : 0;
        if (p && gap < it.size * .8) { p.text += (gap > it.size * .15 && !/\s$/.test(p.text) && !/^\s/.test(it.text) ? ' ' : '') + it.text; p.w = it.x + it.w - p.x; }
        else cells.push({ ...it, page: i, id: `${i}-${li}-${cells.length}`, col: cells.length });
      }
      rows.push({ id: `r${i}-${li}`, page: i, y: l.y, cells });
    });
  }
  return { pages, rows };
}
function boxOf(c, o = {}) {
  const size = o.size || c.size;
  return { x: c.x + (o.dx || 0), y: c.y + (o.dy || 0), w: c.w, size, bold: o.bold ?? c.bold, serif: c.serif, right: !!o.right, max: o.max && o.max - (o.dx || 0) };
}
// Paint over old text with the colour around it. Returns whether that colour is dark.
function cover(pg, c) {
  const g = pg.canvas.getContext('2d', { willReadFrequently: true }), k = pg.scale;
  const x = Math.max(0, Math.floor((c.x - 1) * k)), y = Math.max(0, Math.floor((c.y - c.size * .92) * k)), w = Math.ceil((c.w + 2) * k), h = Math.ceil(c.size * 1.2 * k);
  const d = g.getImageData(x, y, w, h).data, n = {};
  for (let i = 0; i < d.length; i += 4) { const q = d[i] + ',' + d[i + 1] + ',' + d[i + 2]; n[q] = (n[q] || 0) + 1; }
  const top = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  g.fillStyle = `rgb(${top})`; g.fillRect(x, y, w, h);
  const [r, gg, b] = top.split(',').map(Number);
  return r * .3 + gg * .59 + b * .11 < 110;
}
// Where the next upright line to the right of this text stands, such as the side of a box.
function wallAt(pg, c) {
  const k = pg.scale, x0 = Math.round((c.x + 2) * k), y0 = Math.max(0, Math.round((c.y - c.size * 1.1) * k)), w = pg.canvas.width - x0, h = Math.round(c.size * 1.4 * k);
  if (w < 1) return Infinity;
  const d = pg.canvas.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, w, h).data, at = (x, y) => (y * w + x) * 4;
  for (let x = 0; x < w; x++) { let y = 0; while (y < h && Math.abs(d[at(x, y)] - d[0]) + Math.abs(d[at(x, y) + 1] - d[1]) + Math.abs(d[at(x, y) + 2] - d[2]) > 24) y++; if (y === h) return (x0 + x) / k; }
  return Infinity;
}
async function fillPdf(bytes, map, inv, shifts, c, me) {
  await need('pdflib');
  const { pages, rows } = await openPdf(bytes, 2.5), v = invoiceValues(inv, shifts, c, me), fields = [];
  for (const r of rows) for (const cell of r.cells) {
    const gone = map.del[r.id], t = map.edits[cell.id];
    if (!gone && (t == null || t === cell.text)) continue;
    // The page becomes a picture, so the old invoice's values are really gone, not just hidden.
    const dark = cover(pages[cell.page], cell);
    if (!gone && t.trim()) fields.push({ ...boxOf(cell, map.opt[cell.id]), wall: wallAt(pages[cell.page], cell), page: cell.page, text: t, dark });
  }
  for (const a of map.added) if (a.text.trim()) fields.push({ ...boxOf(a, map.opt[a.id]), page: a.page, text: a.text });
  const pdf = await PDFLib.PDFDocument.create(), F = PDFLib.StandardFonts, fonts = {};
  for (const [k, n] of Object.entries({ s: F.Helvetica, sb: F.HelveticaBold, t: F.TimesRoman, tb: F.TimesRomanBold })) fonts[k] = await pdf.embedFont(n);
  // More shifts than the sample had: move what is under the table down, as far as the page has room.
  const lead = fields.filter(f => isShift(f.text)), rowH = Number(map.rowH) || (lead[0]?.size || 10) * 1.8, fit = Math.max(1, Number(map.maxRows) || 1);
  let grow = 0, cut = 0;
  if (lead.length && shifts.length > fit) {
    const pi = lead[0].page, p = pages[pi], y0 = Math.min(...lead.map(f => f.y)), k = p.scale, cv = p.canvas, g = cv.getContext('2d', { willReadFrequently: true });
    const below = rows.filter(r => r.page === pi && r.y > y0 && !map.del[r.id] && !r.cells.some(q => isShift(map.edits[q.id] || ''))).map(r => r.y - Math.max(...r.cells.map(q => q.size)));
    cut = Math.min(y0 + fit * rowH - rowH / 2 - lead[0].size * .35, ...below);
    const d = g.getImageData(0, 0, cv.width, cv.height).data, base = d.slice(0, 3); let end = cv.height;
    scan: while (end > cut * k) { for (let x = 0; x < cv.width; x += 3) { const i = ((end - 1) * cv.width + x) * 4; if (Math.abs(d[i] - base[0]) + Math.abs(d[i + 1] - base[1]) + Math.abs(d[i + 2] - base[2]) > 40) break scan; } end--; }
    const bottom = Math.max(end / k, ...fields.filter(f => f.page === pi).map(f => f.y + 3)), room = Math.max(0, Math.floor((p.h - 28 - bottom) / rowH));
    grow = Math.min(room, shifts.length - fit);
    if (grow) {
      const from = Math.round(cut * k), step = grow * rowH * k, copy = document.createElement('canvas'); copy.width = cv.width; copy.height = cv.height; copy.getContext('2d').drawImage(cv, 0, 0);
      const strip = Math.round(rowH * k), top = from - strip;
      g.drawImage(copy, 0, from, cv.width, cv.height - from - Math.round(step), 0, from + Math.round(step), cv.width, cv.height - from - Math.round(step));
      for (let i = 0; i < grow; i++) g.drawImage(copy, 0, top, cv.width, strip, 0, Math.round(from + i * rowH * k), cv.width, strip + 1);
      for (const f of fields) if (f.page === pi && !isShift(f.text) && f.y > cut) f.y += grow * rowH;
    }
  }
  const imgs = []; for (const p of pages) imgs.push(await pdf.embedJpg(await jpeg(p.canvas)));
  const per = lead.length ? fit + grow : shifts.length;
  const sheets = Math.max(1, Math.ceil(shifts.length / per));
  for (let n = 0; n < sheets; n++) pages.forEach((p, pi) => {
    const pg = pdf.addPage([p.w, p.h]);
    pg.drawImage(imgs[pi], { x: 0, y: 0, width: p.w, height: p.h });
    const fontOf = f => fonts[(f.serif ? 't' : 's') + (f.bold ? 'b' : '')], wide = (f, t, size = f.size) => { try { return Math.max(...t.split('\n').map(q => fontOf(f).widthOfTextAtSize(q, size))); } catch { return 0; } };
    // Long text gets a little smaller instead of running into the next column. line: what stands beside it.
    const squeeze = (f, text, line) => {
      if (f.right && text.length < 13) return f;
      const w = wide(f, text), starts = line.filter(q => !(q.x === f.x && q.w === f.w) && Math.abs(q.y - f.y) < 3).map(q => ({ l: q.right ? q.x + q.w - wide(q, q.now) : q.x, r: q.right ? q.x + q.w : q.x + wide(q, q.now) }));
      const free = f.right ? f.x + f.w - Math.max(18, ...starts.filter(q => q.l < f.x).map(q => q.r + 5)) : Math.min(p.w - 18, (f.wall || Infinity) - 4, ...starts.filter(q => q.l > f.x || q.r > f.x + f.w + 20).map(q => q.l - 5)) - f.x;
      const room = f.max > 0 ? Math.min(free, f.max - 6) : free;
      return w > room && room > 0 ? { ...f, size: Math.max(f.size * .6, f.size * room / w) } : f;
    };
    const still = rows.flatMap(r => r.page === pi && !map.del[r.id] ? r.cells.filter(q => (map.edits[q.id] ?? q.text) === q.text).map(q => ({ ...q, y: q.y + (grow && lead[0].page === pi && q.y > cut ? grow * rowH : 0), now: q.text })) : []);
    const edge = Math.max(...rows.filter(r => r.page === pi).flatMap(r => r.cells.map(q => q.x + q.w)));
    const put = (f, text, dy, line = []) => {
      // Several lines where the template has room for one: write them on one line.
      if (text.includes('\n')) {
        const w = wide(f, text), under = line.filter(q => q.y > f.y + 3 && q.x < f.x + w && q.x + (q.right ? q.w : Math.max(q.w || 0, wide(q, q.now || ''))) > f.x).map(q => q.y - q.size);
        if (Math.min(p.h - 20, ...under) < f.y + (text.split('\n').length - 1) * f.size * 1.2 + 2) { text = oneLine(text); f = { ...f, max: f.max || Math.max(edge, f.x + 120) - f.x + 6 }; }
      }
      f = squeeze(f, text, line);
      const font = fonts[(f.serif ? 't' : 's') + (f.bold ? 'b' : '')], ok = new Set(font.getCharacterSet());
      text.split('\n').forEach((line, i) => {
        line = [...line.replace(/\t/g, '  ')].map(ch => ok.has(ch.codePointAt(0)) ? ch : '?').join('');
        const x = f.right ? f.x + f.w - font.widthOfTextAtSize(line, f.size) : f.x;
        pg.drawText(line, { x, y: p.h - f.y - dy - i * f.size * 1.2, size: f.size, font, color: f.dark ? PDFLib.rgb(1, 1, 1) : PDFLib.rgb(0, 0, 0) });
      });
    };
    const vv = n < sheets - 1 ? { ...v, total_hours: '', subtotal: '', gst: '', total: 'next page' } : v;
    const mine = fields.filter(f => f.page === pi), part = shifts.slice(n * per, (n + 1) * per), lines = part.map(s => ({ ...vv, ...shiftValues(s) }));
    lines.forEach((q, i) => { const set = mine.filter(f => isShift(f.text)).map(f => ({ ...f, now: fill(f.text, q) })); for (const f of set) put(f, f.now, i * rowH, [...set, ...still]); });
    const once = mine.filter(f => !isShift(f.text)).map(f => ({ ...f, now: fill(n < sheets - 1 ? f.text.replace(/(?:\b[A-Z]{3}\b\s*)?(?:\$|£|€|Rs)?\s*(?=\{(?:subtotal|gst|total)\})/g, '').replace(/(\{total_hours\})\s*(?:hours|hrs)\b/gi, '$1') : f.text, vv) }));
    for (const f of once) put(f, f.now, 0, [...once, ...still]);
  });
  return pdf.save();
}

/* ---------- built-in layout, for companies without their own template ---------- */
async function simplePdf(inv, shifts, c, me) {
  await need('pdflib');
  const pdf = await PDFLib.PDFDocument.create(), R = await pdf.embedFont('Helvetica'), B = await pdf.embedFont('Helvetica-Bold');
  const v = invoiceValues(inv, shifts, c, me), ok = new Set(R.getCharacterSet()), L = 48, RT = 547;
  let pg, y;
  const T = (s, x, yy, o = {}) => {
    const f = o.b ? B : R, z = o.z || 10; s = [...String(s ?? '')].map(ch => ok.has(ch.codePointAt(0)) ? ch : '?').join('');
    while (o.max && s && f.widthOfTextAtSize(s, z) > o.max) s = s.slice(0, -1);
    pg.drawText(s, { x: o.r ? x - f.widthOfTextAtSize(s, z) : x, y: yy, size: z, font: f, color: PDFLib.rgb(.07, .14, .18) });
  };
  const rule = (yy, t = .7) => pg.drawLine({ start: { x: L, y: yy }, end: { x: RT, y: yy }, thickness: t, color: PDFLib.rgb(.07, .14, .18) });
  const X = [L, 128, 196, 264, 330, 392, 462, RT];
  const head = () => { ['Date', 'Start', 'Finish', 'Interval'].forEach((s, i) => T(s, X[i], y, { b: 1 })); T('Hours', X[5], y, { b: 1, r: 1 }); T('Rate', X[6], y, { b: 1, r: 1 }); T('Amount', RT, y, { b: 1, r: 1 }); rule(y - 7); y -= 24; };
  pg = pdf.addPage([595, 842]);
  T(inv.gst ? 'Tax invoice' : 'Invoice', L, 772, { b: 1, z: 28 });
  [['Invoice no.', v.invoice_no], ['Date', v.invoice_date], ['Due', v.due_date]].forEach(([a, b], i) => { T(a, 400, 784 - i * 16); T(b, RT, 784 - i * 16, { r: 1, b: 1 }); });
  const block = (title, x, list) => { T(title, x, 712, { b: 1 }); list.filter(Boolean).flatMap(s => String(s).split('\n')).slice(0, 7).forEach((s, i) => T(s, x, 696 - i * 14, { max: 235 })); };
  block('From', L, [me.name, me.abn && 'ABN ' + me.abn, me.address, me.phone, me.email]);
  block('To', 310, [c.name, c.contact, c.abn && 'ABN ' + c.abn, c.address, c.email]);
  y = 575; head();
  for (const s of shifts) {
    if (y < 90) { pg = pdf.addPage([595, 842]); y = 780; head(); }
    const q = shiftValues(s);
    [q.date, q.start, q.end, q.break + ' min'].forEach((t, i) => T(t, X[i], y)); T(q.hours, X[5], y, { r: 1 }); T(sym(me) + q.rate, X[6], y, { r: 1 }); T(sym(me) + q.amount, RT, y, { r: 1 });
    if (q.note) { y -= 13; T(q.note, L, y, { z: 9, max: 480 }); }
    y -= 20;
  }
  if (y < 210) { pg = pdf.addPage([595, 842]); y = 780; }
  rule(y + 8); y -= 10;
  const line = (a, b, o) => { T(a, 380, y, o); T(b, RT, y, { ...o, r: 1 }); y -= 18; };
  line('Total hours', v.total_hours);
  if (inv.gst) { line('Subtotal', sym(me) + v.subtotal); line('GST (10%)', sym(me) + v.gst); }
  y -= 4; line('Total', sym(me) + v.total, { b: 1, z: 15 });
  if (me.acc) { y -= 16; T('Pay to', L, y, { b: 1 }); [me.name, me.bank, me.bsb && 'BSB ' + me.bsb, 'Account ' + me.acc].filter(Boolean).forEach((s, i) => T(s, L, y - 16 - i * 14)); }
  return pdf.save();
}

// A list of paid invoices with their shifts. list: [{no, name, paid, gst, shifts}]
async function paidPdf(title, list, me) {
  await need('pdflib');
  const pdf = await PDFLib.PDFDocument.create(), R = await pdf.embedFont('Helvetica'), B = await pdf.embedFont('Helvetica-Bold'), ok = new Set(R.getCharacterSet()), ink = PDFLib.rgb(.07, .14, .18);
  let pg, y;
  const T = (s, x, o = {}) => {
    const f = o.b ? B : R, z = o.z || 10; s = [...String(s ?? '')].map(ch => ok.has(ch.codePointAt(0)) ? ch : '?').join('');
    if (o.max && f.widthOfTextAtSize(s, z) > o.max) { while (s && f.widthOfTextAtSize(s + '...', z) > o.max) s = s.slice(0, -1); s += '...'; }
    pg.drawText(s, { x: o.r ? x - f.widthOfTextAtSize(s, z) : x, y, size: z, font: f, color: ink });
  };
  const room = n => { if (!pg || y < 50 + n) { pg = pdf.addPage([595, 842]); y = 780; } };
  const rule = () => pg.drawLine({ start: { x: 48, y: y - 6 }, end: { x: 547, y: y - 6 }, thickness: .7, color: ink });
  room(0); T(title, 48, { b: 1, z: 22, max: 499 }); y -= 18; if (me.name) T(me.name, 48); y -= 30;
  let sum = 0, all = 0;
  for (const i of list) {
    const t = totals(i.shifts, i.gst); sum += t.total; all += t.mins;
    room(70); T(i.name, 48, { b: 1, z: 13, max: 380 }); T(sym(me) + money(t.total), 547, { b: 1, z: 13, r: 1 }); y -= 15;
    T(`${i.no}, paid ${dmy(i.paid)}${i.gst ? ', includes GST ' + sym(me) + money(t.tax) : ''}`, 48); rule(); y -= 22;
    for (const s of i.shifts) {
      room(16); const q = shiftValues(s);
      T(`${q.day} ${q.date}`, 48); T(`${q.start} - ${q.end}`, 140); T(q.note, 262, { max: 130 }); T(q.hours, 440, { r: 1 }); T(sym(me) + q.amount, 547, { r: 1 }); y -= 16;
    }
    y -= 16;
  }
  room(40); rule(); y -= 26; T(`Total, ${longHrs(all)}`, 48, { b: 1, z: 15 }); T(sym(me) + money(sum), 547, { b: 1, z: 15, r: 1 });
  return pdf.save();
}

// Build an invoice file. tpl: {kind, map, bytes} or null for the built-in layout.
// The chosen money, and hours without a second "hrs" after them. Excel cells that hold numbers keep their number.
function dress(rows, map, kind, me) {
  const fix = t => { t = swapMoney(t, me); return kind === 'xlsx' ? t : t.replace(/(\{(?:total_)?hours\})\s*(?:hours|hrs|hr|h)\b\.?/gi, '$1'); }, edits = { ...map.edits };
  for (const c of rows.flatMap(r => r.cells)) { const was = edits[c.id]; if (was == null && kind === 'xlsx' && /\d/.test(c.text)) continue; const t = fix(was ?? c.text); if (t !== (was ?? c.text)) edits[c.id] = t; }
  return { ...map, edits, added: (map.added || []).map(a => ({ ...a, text: fix(a.text) })) };
}
async function build(tpl, inv, shifts, c, me) {
  if (tpl) {
    const { rows } = await ({ docx: openDocx, xlsx: openXlsx, pdf: b => openPdf(b, 1) })[tpl.kind](tpl.bytes), map = dress(rows, upgrade(rows, tpl.map, tpl.kind), tpl.kind, me);
    const used = tokens(rows.filter(r => !map.del[r.id]).flatMap(r => r.cells).map(q => map.edits[q.id] ?? q.text).concat(map.added.map(a => a.text)).join(' '));
    if (used.includes('company_email')) c = splitEmail(c);
    const v = invoiceValues(inv, shifts, c, me), names = { ...FIELDS.Company, ...FIELDS.Me };
    const r = await make({ ...tpl, map }, inv, shifts, c, me);
    return { ...r, gaps: [...new Set(used)].filter(k => names[k] && !v[k]).map(k => names[k]), rest: [...new Set(leftovers(rows, map).map(q => q.text.trim()))], gst: used.includes('gst'), check: concerns(rows, map, me, c) };
  }
  return { ...await make(null, inv, shifts, c, me), gaps: [['My name', me.name], ['My ABN', me.abn], ['Account no.', me.acc]].filter(q => !q[1]).map(q => q[0]), rest: [], gst: true };
}
async function make(tpl, inv, shifts, c, me) {
  shifts = [...shifts].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  if (tpl?.kind === 'docx') {
    const word = await fillDocx(tpl.bytes, tpl.map, inv, shifts, c, me);
    const pages = await docxPages(word);
    return { word, pages, pdf: await pagesToPdf(pages) };
  }
  if (tpl?.kind === 'xlsx') {
    const { file, blanks } = await fillXlsx(tpl.bytes, tpl.map, inv, shifts, c, me), pages = await xlsxPages(file);
    return { excel: file, blanks, pages, pdf: await pagesToPdf(pages) };
  }
  const pdf = tpl ? await fillPdf(tpl.bytes, tpl.map, inv, shifts, c, me) : await simplePdf(inv, shifts, c, me);
  return { pdf, pages: (await openAll(pdf)) };
}
async function openAll(bytes) {
  await need('pdfjs');
  const pdf = await pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise, out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i), vp = p.getViewport({ scale: 2 }), canvas = document.createElement('canvas');
    canvas.width = vp.width; canvas.height = vp.height;
    await p.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    out.push({ canvas, w: vp.width / 2, h: vp.height / 2 });
  }
  return out;
}
