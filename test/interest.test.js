import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, randomBytes } from 'node:crypto';
import { start, PNG } from './helper.js';
import { encrypt } from '../lib/push.js';

const who = (name) => ({ name, phone: '0591234567', city: 'Ramallah' });
const wait = () => new Promise((r) => { setTimeout(r, 60); });
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);

test('favorites bring news of lower prices and auctions, each once', async (t) => {
  const { admin, client } = await start(t);
  const plate = (await admin('POST', '/api/admin/plates', { number: '90999', code: 'H', price: 20000 })).body;
  const buyer = client(), stranger = client();
  assert.equal((await stranger('PUT', `/api/favs/${plate.id}`)).status, 403);
  await buyer('POST', '/api/chat/start', who('Lina'));
  await buyer('PUT', `/api/favs/${plate.id}`);
  assert.deepEqual((await buyer('GET', '/api/favs')).body, [plate.id]);
  assert.deepEqual((await stranger('GET', '/api/favs')).body, []);
  const price = (p, extra) => admin('PATCH', `/api/admin/plates/${plate.id}`, { price: p, ...extra });
  const news = async () => (await buyer('GET', '/api/chat')).body.messages.map((m) => [m.event?.type, m.event?.amount]);
  await price(21000); assert.deepEqual(await news(), []);
  await price(18000); await price(20000); await price(18000);
  assert.deepEqual(await news(), [['newsDrop', 18000]]);
  await price(9000, { showPrice: false });
  assert.equal((await news()).length, 1, 'a hidden price is never told');
  await price(17000, { showPrice: true });
  assert.deepEqual((await news()).at(-1), ['newsDrop', 17000]);
  // News doesn't push the chat to the top of the admin's list as if the buyer had written.
  assert.equal((await admin('GET', '/api/admin/chats')).body[0].last, null);
  const now = Date.now();
  await admin('POST', '/api/admin/auctions', { plateId: plate.id, startPrice: 100, step: 10, startsAt: now + 86_400_000, endsAt: now + 2 * 86_400_000, terms: '' });
  assert.equal((await news()).at(-1)[0], 'newsSoon');
  const other = (await admin('POST', '/api/admin/plates', { number: '777', code: 'H', price: 5 })).body;
  await buyer('PUT', `/api/favs/${other.id}`);
  await admin('POST', '/api/admin/auctions', { plateId: other.id, startPrice: 100, step: 10, endsAt: now + 86_400_000, terms: '' });
  await news(); await news();
  assert.equal((await news()).filter(([type]) => type === 'newsOpen').length, 1);
  await buyer('DELETE', `/api/favs/${other.id}`);
  assert.deepEqual((await buyer('GET', '/api/favs')).body, [plate.id]);
});

test('visits and searches are counted once per visitor, without the admin', async (t) => {
  const { admin, client } = await start(t);
  const p = (await admin('POST', '/api/admin/plates', { number: '90999', code: 'H', price: 1 })).body;
  const hidden = (await admin('POST', '/api/admin/plates', { number: '111', code: 'H', price: 1, visible: false })).body;
  const v = client();
  for (const id of [p.id, p.id, hidden.id, 999]) assert.equal((await v('POST', '/api/seen', { plateId: id })).status, 200);
  await admin('POST', '/api/seen', { plateId: p.id });
  for (const q of ['٩٠٩', '909', '1995', '7', '<b>', 'x'.repeat(50)]) assert.equal((await v('POST', '/api/searched', { q })).status, 200);
  const w = (await admin('GET', '/api/admin/insights')).body;
  assert.deepEqual(w.views, [{ plateId: p.id, n: 1, saves: 0 }]);
  assert.deepEqual(w.searches, [{ q: '1995', n: 1, listed: false }, { q: '909', n: 1, listed: true }]);
  assert.equal((await v('GET', '/api/admin/insights')).status, 401);
});

test('a shared link shows the plate, its price and its picture', async (t) => {
  const { admin, client } = await start(t);
  const v = client(), page = async (id) => (await v('GET', `/?plate=${id}`)).body;
  const p = (await admin('POST', '/api/admin/plates', { number: '90999', code: 'H', price: 24000 })).body;
  assert.equal(p.noCard, true);
  assert.match(await page(p.id), /og:title" content="90999 H · 24,000 ILS"/);
  assert.match(await page(p.id), /og:image" content="http:\/\/localhost:\d+\/share\.jpg"/);
  assert.equal((await v('POST', `/api/admin/plates/${p.id}/card`, JPG)).status, 401);
  assert.equal((await admin('POST', `/api/admin/plates/${p.id}/card`, JPG)).status, 200);
  const image = (await page(p.id)).match(/og:image" content="http:\/\/localhost:\d+(\/uploads\/[^"]+)"/)[1];
  assert.deepEqual((await v('GET', image)).bytes, JPG);
  assert.equal((await admin('GET', '/api/admin/plates')).body[0].noCard, false);
  assert.ok(!('noCard' in (await v('GET', '/api/plates')).body[0]));
  // Another number needs another picture, and the old one goes.
  await admin('PATCH', `/api/admin/plates/${p.id}`, { number: '80888' });
  assert.match(await page(p.id), /share\.jpg/);
  await admin('POST', `/api/admin/plates/${p.id}/card`, PNG);
  assert.equal((await v('GET', image)).status, 404);
  await admin('PATCH', `/api/admin/plates/${p.id}`, { showPrice: false });
  assert.ok(!(await page(p.id)).includes('24,000'));
  await admin('PATCH', `/api/admin/plates/${p.id}`, { visible: false });
  assert.ok(!(await page(p.id)).includes('80888'), 'a hidden plate stays hidden');
  assert.match(await page('"><script>'), /og:title" content="Numra/);
});

test('alerts reach the right phones, encrypted so only they can read them', async (t) => {
  const sent = [];
  let status = 201;
  const { admin, client, db } = await start(t, { deliver: async (device, payload) => { sent.push([device.endpoint.slice(-1), payload.title, payload.body, payload.url]); return status; } });
  const phone = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, p256dh: createECDH('prime256v1').generateKeys('base64url'), auth: randomBytes(16).toString('base64url') });
  const buyer = client(), other = client();
  assert.equal((await buyer('POST', '/api/push', { ...phone('b'), as: 'admin' })).status, 401);
  assert.equal((await buyer('POST', '/api/push', { ...phone('b'), as: 'buyer' })).status, 403);
  await buyer('POST', '/api/chat/start', who('Lina'));
  await other('POST', '/api/chat/start', who('Omar'));
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/x', 'https://evilgoogleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://fcm.googleapis.com@10.0.0.1/']) {
    assert.equal((await buyer('POST', '/api/push', { ...phone('b'), endpoint, as: 'buyer' })).status, 400, endpoint);
  }
  assert.equal((await admin('POST', '/api/push', { ...phone('a'), as: 'admin', lang: 'ar', hello: true })).body.ok, true);
  assert.equal(sent.pop()[1], 'التنبيهات شغّالة');
  await buyer('POST', '/api/push', { ...phone('b'), as: 'buyer' });
  await other('POST', '/api/push', { ...phone('c'), as: 'buyer' });
  const p = (await admin('POST', '/api/admin/plates', { number: '90999', code: 'H', price: 20000 })).body;
  await buyer('POST', '/api/chat', { body: 'Hello', plateId: p.id });
  await buyer('POST', '/api/offers', { plateId: p.id, amount: 15000 });
  await wait();
  assert.deepEqual(sent.splice(0), [['a', 'Lina · 90999 H', 'Hello', '/#admin-chats'], ['a', 'عرض جديد: 15,000 ILS', 'Lina · 90999 H', '/#admin-chats']]);
  const [chat] = (await admin('GET', '/api/admin/chats')).body.filter((c) => c.name === 'Lina');
  await admin('POST', `/api/admin/chats/${chat.id}`, { body: 'Welcome' });
  await wait();
  assert.deepEqual(sent.splice(0), [['b', 'Numra نمرة', 'Welcome', '/#chat']]);
  // A phone that turned alerts off is forgotten, and so are admin phones after a new password.
  status = 410;
  await admin('POST', `/api/admin/chats/${chat.id}`, { body: 'Again' });
  await wait();
  status = 201;
  assert.deepEqual(db.prepare('SELECT endpoint FROM devices ORDER BY endpoint').all().map((d) => d.endpoint.slice(-1)), ['a', 'c']);
  await admin('POST', '/api/admin/password', { current: 'correct-horse', username: 'admin', next: 'a-new-long-password' });
  assert.equal(db.prepare('SELECT count(*) AS n FROM devices WHERE admin = 1').get().n, 0);

  // Undo the encryption the way a phone does.
  const mine = createECDH('prime256v1'), auth = randomBytes(16), box = encrypt('سلام', mine.generateKeys('base64url'), auth.toString('base64url'));
  const mac = (k, ...x) => createHmac('sha256', k).update(Buffer.concat(x.map((y) => Buffer.from(y)))).digest();
  const salt = box.subarray(0, 16), theirs = box.subarray(21, 86);
  const prk = mac(salt, mac(mac(auth, mine.computeSecret(theirs)), 'WebPush: info\0', mine.getPublicKey(), theirs, [1]));
  const d = createDecipheriv('aes-128-gcm', mac(prk, 'Content-Encoding: aes128gcm\0', [1]).subarray(0, 16), mac(prk, 'Content-Encoding: nonce\0', [1]).subarray(0, 12));
  d.setAuthTag(box.subarray(-16));
  assert.equal(Buffer.concat([d.update(box.subarray(86, -16)), d.final()]).toString(), 'سلام\u0002');
});
