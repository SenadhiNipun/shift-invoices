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
const db = {
  collection: col => ({ onSnapshot(next, fail) { listeners.push([col, next]); list(col).then(next, fail); } }),
  doc: path => ({
    async get() { return docOf(path, await run('readonly', s => s.get(path))); },
    async set(data) { await run('readwrite', s => s.put(data, path)); await fire(path); },
    async delete() { await run('readwrite', s => s.delete(path)); await fire(path); },
  }),
};
const downloads = {
  async save({ filename, data }) {
    const type = { pdf: 'application/pdf', json: 'application/json', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }[filename.split('.').pop()];
    const file = new File([data], filename, { type });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      // Some phones never answer after the share sheet closes, so the app does not wait for long.
      try { const sent = navigator.share({ files: [file] }); sent.catch(() => {}); return await Promise.race([sent, new Promise(r => setTimeout(r, 1500))]); }
      catch (e) { if (e.name === 'AbortError') throw { code: 'declined' }; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = filename; document.body.append(a); a.click(); a.remove();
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
// A new version loads by itself, but never while a form is open.
const sw = navigator.serviceWorker, had = sw?.controller; let fresh = false;
const renew = () => { if (fresh && !document.querySelector('dialog[open]')) location.reload(); };
sw?.register('sw.js').then(r => addEventListener('visibilitychange', () => { if (!document.hidden) { renew(); r.update().catch(() => {}); } }));
sw?.addEventListener('controllerchange', () => { if (had) { fresh = true; renew(); } });

// Until it is installed, the first thing on the page says how to install it.
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (!installed) {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && /mac/i.test(navigator.platform), box = document.createElement('div');
  box.className = 'card'; box.id = 'install';
  box.innerHTML = '<h3>Put this app on your phone</h3>' + (ios ? '<ol><li>Open this page in Safari.</li><li>Tap the Share button, the square with an arrow going up. If you cannot see it, tap the three dots first.</li><li>Tap Add to Home Screen, then Add.</li></ol>'
    : '<p id="how">Open the browser menu (three dots), then tap Install app or Add to Home screen.</p><button id="doinstall" class="go wide" hidden>Install app</button>') + '<p class="soft">Install it first, then open it from your home screen and add your work there.</p>';
  document.querySelector('#t-shifts').prepend(box);
  let ask;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; if (!ios) { box.querySelector('#how').hidden = true; box.querySelector('#doinstall').hidden = false; } });
  box.addEventListener('click', async e => { if (e.target.id !== 'doinstall' || !ask) return; ask.prompt(); await ask.userChoice; ask = null; box.querySelector('#doinstall').hidden = true; box.querySelector('#how').hidden = false; });
  addEventListener('appinstalled', () => { box.innerHTML = '<h3>Installed</h3><p>Open Shift invoices from your home screen.</p>'; });
}
}
