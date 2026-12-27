// Keeps the whole app on the phone, so it opens without internet.
const V = 'shift-invoices-0cf625415e', FILES = ["./","app.js","engine.js","font/figtree.woff2","font/gabarito.woff2","guide.html","guide/company.webp","guide/invoice.webp","guide/shift.webp","icon/koala-180.png","icon/koala-192.png","icon/koala-512.png","install.js","lib/docx-preview.min.js","lib/html2canvas.min.js","lib/jszip.min.js","lib/pdf-lib.min.js","lib/pdf.min.js","lib/pdf.worker.min.js","local.js","manifest.webmanifest","xlsx.js"];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('shift-invoices-') && k !== V).map(k => caches.delete(k)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(V).then(c => c.match(e.request.mode === 'navigate' && !/\/(guide|terms|privacy)\.html$/.test(new URL(e.request.url).pathname) ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
