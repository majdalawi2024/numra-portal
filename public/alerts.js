// Installing Numra on a phone, and alerts for news while it is closed.
const onPhoneScreen = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const alertsWork = () => !window.NoorApi.demo && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const alertsOn = (as) => alertsWork() && Notification.permission === 'granted' && keep.get(`numra-alerts-${as}`) === '1';
if (!window.NoorApi.demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

let installer = null; // Set when the browser offers to install the shop as an app.
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; paintAlerts(); });
addEventListener('appinstalled', () => { installer = null; paintAlerts(); });

const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function sendDevice(as, hello) {
  const [reg, { key }] = await Promise.all([navigator.serviceWorker.ready, api('GET', '/api/push/key')]);
  let sub = await reg.pushManager.getSubscription();
  // A key from an older copy of the shop's data no longer works.
  if (sub && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))) !== btoa(String.fromCharCode(...fromB64(key)))) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64(key) });
  const { endpoint, keys } = sub.toJSON();
  return api('POST', '/api/push', { endpoint, ...keys, lang, as, hello });
}
async function turnOnAlerts(as) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Alerts are blocked. Allow notifications for this site in your browser’s settings, then try again.');
  let sent;
  try { sent = await sendDevice(as, true); } catch (e) { throw e.status ? e : new Error('This browser couldn’t turn on alerts. Try Chrome, or add Numra to your Home Screen first.'); }
  keep.set(`numra-alerts-${as}`, '1');
  toast(t(sent.ok ? 'Alerts are on. A test alert is on its way.' : 'Alerts are on, but the test alert didn’t go out.'));
}
// After signing out the choice is remembered, so alerts come back at the next sign-in.
async function turnOffAlerts(as, remember = false) {
  if (!remember) keep.set(`numra-alerts-${as}`, null);
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) await api('POST', '/api/push/off', { endpoint: sub.endpoint, as });
}
// Phones change their address now and then, and a new admin password clears them, so it is sent again on each visit.
const renewAlerts = (as) => { if (alertsOn(as)) sendDevice(as, false).catch(() => {}); };

// The box with the alert switch, for the admin and for buyers.
const alertBox = (as) => `<div class="alerts" data-alerts="${as}">${alertInner(as)}</div>`;
function alertInner(as) {
  const on = alertsOn(as), button = (act, name, cls = '') => `<button type="button" class="btn ${cls}" data-alert="${act}">${t(name)}</button>`;
  const install = installer && !onPhoneScreen() ? button('install', 'Install Numra', 'quiet') : '';
  const icon = line('<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/>');
  const say = window.NoorApi.demo ? 'Alerts work in the real shop, not in this preview.'
    : on ? 'Alerts are on for this device.'
      : isApple && !onPhoneScreen() ? 'On iPhone, press Share, then Add to Home Screen. Open Numra from there and turn on alerts.'
        : !alertsWork() ? 'This browser can’t show alerts. Open the shop in Chrome or Safari.'
          : as === 'admin' ? 'Get an alert for every new chat, offer, request, bid and member, even when Numra is closed.' : 'Get an alert when we reply, a price drops or an auction starts.';
  return `<i>${icon}</i><p>${t(say)}</p><div class="row">${alertsWork() && !(isApple && !onPhoneScreen()) ? on ? button('test', 'Send a test', 'quiet') + button('off', 'Turn off', 'quiet') : button('on', 'Turn on alerts', 'dark') : ''}${install}</div>`;
}
function paintAlerts() { $$('[data-alerts]').forEach((b) => { b.innerHTML = alertInner(b.dataset.alerts); }); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-alert]');
  if (!b) return;
  const { as } = b.dataset, who = b.closest('[data-alerts]')?.dataset.alerts ?? as;
  busy(b, async () => {
    if (b.dataset.alert === 'install') { const offer = installer; installer = null; await offer?.prompt(); } else if (b.dataset.alert === 'off') { await turnOffAlerts(who); toast(t('Alerts are off for this device.')); } else await turnOnAlerts(who);
    paintAlerts();
  });
});
