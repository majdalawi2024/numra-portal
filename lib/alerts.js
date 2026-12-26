// Decides who gets an alert on their phone, and what it says. Every chat message and step passes through here.
import { getSetting, setSetting } from './db.js';
import { goodAddress, goodKeys, newKeys, sendPush } from './push.js';

const AR = {
  'New offer: {a}': 'عرض جديد: {a}', 'Offer accepted: {a}': 'تم قبول العرض: {a}', 'Offer refused: {a}': 'تم رفض العرض: {a}',
  'Looking for {n}': 'مطلوب رقم {n}', 'New bid: {a}': 'مزايدة جديدة: {a}', 'A member is waiting for your approval': 'عضو بانتظار موافقتك',
  'A member forgot their sign-in details': 'عضو نسي بيانات الدخول', 'Open Members to help.': 'افتح صفحة الأعضاء للمساعدة.',
  'The shop offers {a}': 'عرض المتجر: {a}', 'Someone bid more than you': 'في حدا زايد أكثر منك', 'You won the auction!': 'مبروك، فزت بالمزاد!',
  'Price drop: {a}': 'نزل السعر: {a}', 'Auction soon': 'مزاد قريبًا', 'The auction is open': 'المزاد مفتوح الآن', 'We found a number for you': 'لقينا لك رقم',
  'There is news in your chat': 'في خبر جديد في محادثتك', 'Alerts are on': 'التنبيهات شغّالة', 'You will hear about news from Numra here.': 'رح توصلك أخبار نمرة هون.',
};

export function addAlerts({ db, route, get, all, run, fail, limit, deliver = sendPush }) {
  function keys() {
    const saved = getSetting(db, 'pushKeys');
    if (saved) return JSON.parse(saved);
    const made = newKeys();
    setSetting(db, 'pushKeys', JSON.stringify(made));
    return made;
  }
  const money = (n) => `${Number(n).toLocaleString('en')} ${getSetting(db, 'currency')}`;
  // `make(say)` writes the alert in the language of each device.
  function send(devices, make) {
    return Promise.all(devices.map(async (d) => {
      const say = (en, vars = {}) => ((d.lang === 'ar' && AR[en]) || en).replace(/\{(\w)\}/g, (_, k) => vars[k]);
      try {
        const status = await deliver(d, make(say), keys(), getSetting(db, 'pushContact'));
        if (status === 404 || status === 410) run('DELETE FROM devices WHERE endpoint = ?', d.endpoint);
        return status < 300;
      } catch (e) { console.error(`Alert not sent: ${e.message}`); return false; }
    }));
  }
  const later = (work) => setImmediate(() => { try { if (db.isOpen) work(); } catch (e) { console.error(e); } });
  const admins = () => all('SELECT * FROM devices WHERE admin = 1');
  const tellAdmin = (make) => later(() => send(admins(), make));

  const FOR_ADMIN = {
    offer: (e, say) => say('New offer: {a}', { a: money(e.amount) }), accepted: (e, say) => say('Offer accepted: {a}', { a: money(e.amount) }),
    refused: (e, say) => say('Offer refused: {a}', { a: money(e.amount) }), want: (e, say) => say('Looking for {n}', { n: e.number }),
  };
  const FOR_BUYER = {
    offer: (e, say) => say('The shop offers {a}', { a: money(e.amount) }), accepted: FOR_ADMIN.accepted, refused: FOR_ADMIN.refused,
    outbid: (e, say) => say('Someone bid more than you'), won: (e, say) => say('You won the auction!'), match: (e, say) => say('We found a number for you'),
    newsDrop: (e, say) => say('Price drop: {a}', { a: money(e.amount) }), newsSoon: (e, say) => say('Auction soon'), newsOpen: (e, say) => say('The auction is open'),
  };
  // Runs after the step is saved, and looks again so nothing is announced that was undone.
  const message = (id) => later(() => {
    const m = get('SELECT m.*, b.name FROM messages m JOIN buyers b ON b.id = m.buyer_id WHERE m.id = ?', id);
    if (!m) return;
    const e = m.event ? JSON.parse(m.event) : null;
    if (m.sender === 'buyer') {
      const line = [m.name, m.plate_label].filter(Boolean).join(' · ');
      return send(admins(), (say) => (e && FOR_ADMIN[e.type] ? { title: FOR_ADMIN[e.type](e, say), body: line, url: '/#admin-chats' } : { title: line, body: m.body.slice(0, 200), url: '/#admin-chats' }));
    }
    const plate = m.plate_id && get('SELECT 1 FROM plates WHERE id = ? AND visible = 1', m.plate_id) ? `/#plate-${m.plate_id}` : '/#chat';
    return send(all('SELECT * FROM devices WHERE buyer_id = ?', m.buyer_id), (say) => (!e ? { title: 'Numra نمرة', body: m.body.slice(0, 200), url: '/#chat' }
      : { title: FOR_BUYER[e.type]?.(e, say) ?? say('There is news in your chat'), body: m.plate_label ?? 'Numra نمرة', url: ['outbid', 'match'].includes(e.type) || e.type.startsWith('news') ? plate : '/#chat' }));
  });

  route('GET', '/api/push/key', () => ({ key: keys().publicKey }));
  route('POST', '/api/push', async ({ body, buyer, admin, ip, origin }) => {
    limit(`push:${ip}`, 30, 3_600_000, 'Slow down a little, then try again.');
    const { endpoint, p256dh, auth } = body, lang = body.lang === 'ar' ? 'ar' : 'en', forAdmin = body.as === 'admin';
    if (forAdmin && !admin) fail(401, 'Please sign in.');
    if (!forAdmin && !buyer) fail(403, 'Enter your name, phone and city first.');
    if (typeof endpoint !== 'string' || !goodAddress(endpoint) || !goodKeys(p256dh, auth)) fail(400, 'This browser can’t get alerts.');
    // Push services want a web address they can write to about the sender.
    setSetting(db, 'pushContact', origin);
    run(`INSERT INTO devices (endpoint, p256dh, auth, lang, admin, buyer_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, admin = max(admin, excluded.admin), buyer_id = coalesce(excluded.buyer_id, buyer_id)`,
    endpoint, p256dh, auth, lang, +forAdmin, forAdmin ? null : buyer.id, Date.now());
    // The ten newest devices of each buyer, and of the admin.
    run(forAdmin ? 'UPDATE devices SET admin = 0 WHERE admin = 1 AND endpoint NOT IN (SELECT endpoint FROM devices WHERE admin = 1 ORDER BY created_at DESC LIMIT 10)'
      : 'UPDATE devices SET buyer_id = NULL WHERE buyer_id = ?1 AND endpoint NOT IN (SELECT endpoint FROM devices WHERE buyer_id = ?1 ORDER BY created_at DESC LIMIT 10)', ...(forAdmin ? [] : [buyer.id]));
    run('DELETE FROM devices WHERE admin = 0 AND buyer_id IS NULL');
    if (!body.hello) return { ok: true };
    const [ok] = await send([get('SELECT * FROM devices WHERE endpoint = ?', endpoint)], (say) => ({ title: say('Alerts are on'), body: say('You will hear about news from Numra here.'), url: forAdmin ? '/#admin' : '/' }));
    return { ok };
  });
  route('POST', '/api/push/off', ({ body }) => {
    const endpoint = String(body.endpoint ?? '');
    run(body.as === 'admin' ? 'UPDATE devices SET admin = 0 WHERE endpoint = ?' : 'UPDATE devices SET buyer_id = NULL WHERE endpoint = ?', endpoint);
    run('DELETE FROM devices WHERE admin = 0 AND buyer_id IS NULL');
    return { ok: true };
  });

  return {
    message,
    bid: (plate, amount) => tellAdmin((say) => ({ title: say('New bid: {a}', { a: money(amount) }), body: plate, url: '/#admin-auction' })),
    memberReady: (name) => tellAdmin((say) => ({ title: say('A member is waiting for your approval'), body: name, url: '/#admin-members' })),
    memberStuck: () => tellAdmin((say) => ({ title: say('A member forgot their sign-in details'), body: say('Open Members to help.'), url: '/#admin-members' })),
    // After a new admin password, each phone has to sign in again before it gets alerts.
    forgetAdmins: () => { run('UPDATE devices SET admin = 0'); run('DELETE FROM devices WHERE buyer_id IS NULL'); },
  };
}
