// Phone version: keeps the data on this phone (IndexedDB) and shares or saves files the phone's way.
{
const opened = new Promise((ok, no) => {
  const q = indexedDB.open('shift-invoices', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('docs');
  q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
});
const listeners = [];
const run = async (mode, work) => {
  const d = await opened;
  return new Promise((ok, no) => {
    const t = d.transaction('docs', mode), q = work(t.objectStore('docs'));
    const bad = () => no({ code: t.error?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable' });
    t.oncomplete = () => ok(q.result); t.onerror = bad; t.onabort = bad;
  });
};
const docOf = (path, data) => ({ id: path.split('/')[1], exists: data !== undefined, data: () => data });
async function list(col) {
  const range = IDBKeyRange.bound(col + '/', col + '0', false, true), d = await opened;
  return new Promise((ok, no) => {
    const t = d.transaction('docs'), s = t.objectStore('docs'), k = s.getAllKeys(range), v = s.getAll(range);
    t.oncomplete = () => ok({ metadata: { fromCache: false }, docs: k.result.map((p, i) => docOf(p, v.result[i])) }); t.onerror = () => no(t.error);
  });
}
const fire = async path => { const col = path.split('/')[0]; for (const [c, f] of listeners) if (c === col) f(await list(col)); };
// When the last backup was saved and when the work last changed, so the app can remind about backups.
const DAY = 864e5, note = { read() { try { return JSON.parse(localStorage.backup || 'null'); } catch { return null; } },
  write(x) { try { localStorage.backup = JSON.stringify({ ...note.read(), ...x }); } catch { /* no reminder then */ } window.dispatchEvent(new Event('backupnote')); } };
const changed = () => { const t = Date.now(); note.write({ since: note.read()?.since ?? t, changed: t }); };
const db = {
  collection: col => ({ onSnapshot(next, fail) { listeners.push([col, next]); list(col).then(next, fail); } }),
  doc: path => ({
    async get() { return docOf(path, await run('readonly', s => s.get(path))); },
    async set(data) { await run('readwrite', s => s.put(data, path)); changed(); await fire(path); },
    async delete() { await run('readwrite', s => s.delete(path)); changed(); await fire(path); },
  }),
};
const downloads = {
  async save({ filename, data }) {
    const type = { pdf: 'application/pdf', json: 'application/json', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }[filename.split('.').pop()];
    const file = new File([data], filename, { type }), at = Date.now(), done = () => { if (filename.endsWith('.json')) note.write({ at, ask: 0 }); };
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      // Some phones never answer after the share sheet closes, so the app does not wait for long.
      try { const sent = navigator.share({ files: [file] }); sent.then(done, () => { if (note.read()?.ask) note.write({ ask: 0 }); });
        const r = await Promise.race([sent, new Promise(r => setTimeout(r, 1500, 'open'))]); if (r === 'open' && filename.endsWith('.json') && !(note.read()?.at >= at)) note.write({ ask: at }); return; }
      catch (e) { if (e.name === 'AbortError') throw { code: 'declined' }; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename; document.body.append(a); a.click(); a.remove(); done();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
};
window.claude = { use: async n => n === 'db' ? (await opened, db) : n === 'downloads' ? downloads : null };
navigator.storage?.persist?.();
// Feedback says which phone and which version of the app, and nothing else.
let version = 'new';
globalThis.caches?.keys().then(l => { version = l.filter(k => k.startsWith('shift-invoices-')).pop()?.slice(15) || version; }).catch(() => {});
window.phoneInfo = () => {
  const u = navigator.userAgent, os = /iphone|ipad/i.test(u) ? 'iPhone' + (/ OS (\d+)/.exec(u) ? ' iOS ' + / OS (\d+)/.exec(u)[1] : '') : /android/i.test(u) ? 'Android ' + (/Android (\d+)/.exec(u)?.[1] || '') : 'Computer';
  return `${os.trim()}, ${matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'installed' : 'in the browser'}, app version ${version}`;
};
document.querySelector('#help').hidden = false;
// Backup reminder on Home: a day after the first work is saved, then once a week, and only if something changed.
{
  const box = document.createElement('div'), last = document.createElement('p'); box.className = 'card'; box.id = 'remind'; box.hidden = true; last.className = 'soft'; last.id = 'lastbackup';
  document.querySelector('#t-shifts').prepend(box); document.querySelector('#t-about-me [data-a=backup]').before(last);
  const ago = t => { const n = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY + .5); return n < 1 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };
  const draw = () => {
    const n = note.read(), now = Date.now(); last.textContent = n?.at ? `Your last backup was ${ago(n.at)}.` : 'You have not saved a backup yet.';
    const due = n && n.changed > (n.at || 0) && now - (n.at || n.since) >= (n.at ? 7 : 1) * DAY && now >= (n.later || 0);
    box.hidden = !(n?.ask || due); if (box.hidden) return;
    box.innerHTML = n.ask ? '<h3>Did the backup save?</h3><p>Tap Yes only if you can see the file where you put it.</p><div class="btns two"><button class="go" data-b="yes">Yes, it saved</button><button data-b="no">No</button></div>'
      : `<h3>Time for a backup</h3><p>${last.textContent} If you lose your phone or delete this app, only a backup brings your work back.</p><p class="soft">Keep the file off this phone, such as in iCloud Drive, Google Drive or your email. It has your bank details, so keep it private.</p><div class="btns two"><button class="go" data-a="backup">Save a backup</button><button data-b="later">Later</button></div>`;
  };
  box.addEventListener('click', e => { const b = e.target.dataset.b; if (b) note.write(b === 'yes' ? { at: note.read().ask, ask: 0 } : b === 'no' ? { ask: 0 } : { later: Date.now() + DAY }); });
  addEventListener('backupnote', draw); addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  // Work saved before the app had reminders: remind now.
  if (note.read()) draw(); else list('shifts').then(l => { if (l.docs.length && !note.read()) note.write({ since: 0, changed: Date.now() }); else draw(); }, draw);
}
// A new version loads by itself, but never while a form is open.
const sw = navigator.serviceWorker, had = sw?.controller; let fresh = false;
const renew = () => { if (fresh && !document.querySelector('dialog[open]')) location.reload(); };
sw?.register('sw.js').then(r => addEventListener('visibilitychange', () => { if (!document.hidden) { renew(); r.update().catch(() => {}); } }));
sw?.addEventListener('controllerchange', () => { if (had) { fresh = true; renew(); } });

// Until it is installed, the first thing on the page says how to install it on this phone.
const help = window.installHelp;
if (!help.installed) {
  const box = document.createElement('div'); box.className = 'card'; box.id = 'install';
  const phone = !help.title.startsWith('Open'), title = phone ? 'Put this app on your phone' : help.title;
  box.innerHTML = `<h3>${title}</h3>${phone ? `<p class="soft">Steps for ${help.title}</p>` : ''}<div id="how">${help.html}</div><button id="doinstall" class="go wide" hidden>Install app</button><p class="soft">Install it first, then open it from your home screen and add your work there.</p>`;
  document.querySelector('#t-shifts').prepend(box);
  let ask;
  const offer = on => { box.querySelector('#how').hidden = on; box.querySelector('#doinstall').hidden = !on; };
  addEventListener('beforeinstallprompt', e => { if (help.kind === 'computer') return; e.preventDefault(); ask = e; offer(true); });
  box.addEventListener('click', async e => { if (e.target.id !== 'doinstall' || !ask) return; ask.prompt(); await ask.userChoice; ask = null; offer(false); });
  addEventListener('appinstalled', () => { box.innerHTML = '<h3>Installed</h3><p>Open Shift invoices from your home screen.</p>'; });
}
}
