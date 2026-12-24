// Which phone and browser this is, and the steps to put the app on its home screen. Used by the app and the guide.
{
const pic = d => `<svg class="pic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const share = pic('<path d="M12 15V3M8 7l4-4 4 4M8 10H5v11h14V10h-3"/>'), plus = pic('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/>');
const dots = pic('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="4"/>'), updots = pic('<path d="M12 5v.01M12 12v.01M12 19v.01" stroke-width="4"/>'), lines = pic('<path d="M4 6h16M4 12h16M4 18h16"/>');
const add = `Scroll down and tap <b>Add to Home Screen</b> ${plus}, then <b>Add</b>. If you see Open as Web App, keep it on.`;
const HELP = {
  safari: ['iPhone', [`Tap the Share button ${share}. If you cannot see it, tap the three dots ${dots} first, then <b>Share</b>.`, add]],
  ioschrome: ['iPhone with Chrome', [`Tap the Share button ${share} next to the address at the top.`, add, 'If you cannot find it, copy the link and open it in Safari.'], 1],
  iosother: ['iPhone', ['Copy the link below.', 'Open Safari, tap the address bar and paste the link.', 'Safari then shows you the next steps.'], 1],
  iosinside: ['Open this in Safari first', ['Copy the link below.', 'Open Safari, tap the address bar and paste the link.'], 1],
  android: ['Android', [`Tap the three dots ${updots} in the corner of the browser.`, 'Tap <b>Install app</b> or <b>Add to Home screen</b>.', 'Tap <b>Install</b> or <b>Add</b>.']],
  samsung: ['Samsung', [`Tap the menu ${lines} in the bottom corner.`, 'Tap <b>Add page to</b> or <b>Add to</b>, then <b>Home screen</b>.', 'Tap <b>Add</b>.']],
  androidinside: ['Open this in Chrome first', ['Copy the link below.', 'Open Chrome, tap the address bar and paste the link.'], 1],
  computer: ['Open this on your phone', ['Copy the link below and send it to your phone.', 'Open it there. The steps for your phone will show.'], 1],
};
const u = navigator.userAgent, ios = /iphone|ipad|ipod/i.test(u) || navigator.maxTouchPoints > 1 && /mac/i.test(navigator.platform);
const inside = /FBAN|FBAV|FB_IAB|Instagram|Messenger|WhatsApp|Snapchat|TikTok|musical_ly|Bytedance|LinkedInApp|MicroMessenger|\bLine\/|; wv\)/i.test(u);
const kind = ios ? inside ? 'iosinside' : /CriOS/.test(u) ? 'ioschrome' : /FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(u) || /iphone|ipad|ipod/i.test(u) && !/Safari\//.test(u) ? 'iosother' : 'safari'
  : /android/i.test(u) ? inside ? 'androidinside' : /SamsungBrowser/.test(u) ? 'samsung' : 'android' : 'computer';
const [title, steps, copy] = HELP[kind], link = new URL('./', location.href).href.split(/[?#]/)[0];
window.installHelp = { kind, title, installed: !!(matchMedia('(display-mode: standalone)').matches || navigator.standalone),
  html: `${inside && kind.endsWith('inside') ? '<p>This page opened inside another app, and it cannot be installed from here.</p>' : ''}<ol>${steps.map(s => `<li>${s}</li>`).join('')}</ol>${copy ? `<button type="button" class="copylink go wide">Copy link</button>` : ''}` };
document.addEventListener('click', async e => {
  const b = e.target.closest?.('.copylink'); if (!b) return;
  let ok = true;
  try { await navigator.clipboard.writeText(link); } catch {
    const t = document.createElement('textarea'); t.value = link; t.readOnly = true; t.style.cssText = 'position:fixed;top:0;opacity:0'; b.after(t); t.select(); t.setSelectionRange(0, 999);
    try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove();
  }
  if (ok) b.textContent = 'Link copied';
  else { const p = document.createElement('p'); p.textContent = link; p.style.cssText = 'user-select:all;-webkit-user-select:all;overflow-wrap:anywhere'; b.replaceWith(p); }
});
}
