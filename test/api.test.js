import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.js';
import { setLogin } from '../lib/db.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function start(t, options) {
  const dataDir = mkdtempSync(join(tmpdir(), 'noor-'));
  const { server, db } = createApp({ dataDir, ...options });
  setLogin(db, 'admin', 'correct-horse');
  await new Promise((r) => server.listen(0, r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://localhost:${server.address().port}`;
  const client = () => {
    let jar = {};
    return async (method, path, body, headers = {}) => {
      const binary = Buffer.isBuffer(body);
      const res = await fetch(base + path, {
        method, body: body && (binary ? body : JSON.stringify(body)),
        headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body && !binary && { 'content-type': 'application/json' }), ...headers },
      });
      for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; }
      const type = res.headers.get('content-type') ?? '';
      return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
    };
  };
  const admin = client();
  assert.equal((await admin('POST', '/api/login', { username: 'admin', password: 'correct-horse' })).status, 200);
  return { admin, client, dataDir };
}

test('admin routes need a sign-in, and wrong passwords are refused then limited', async (t) => {
  const { client } = await start(t);
  const anon = client();
  for (const [m, p] of [['GET', '/api/admin/plates'], ['POST', '/api/admin/plates'], ['PATCH', '/api/admin/plates/1'], ['DELETE', '/api/admin/plates/1'],
    ['POST', '/api/admin/upload'], ['POST', '/api/admin/ai-picture'], ['GET', '/api/admin/chats'], ['GET', '/api/admin/chats/1'], ['PUT', '/api/admin/settings']]) {
    assert.equal((await anon(m, p)).status, 401, `${m} ${p}`);
  }
  for (let i = 0; i < 10; i++) assert.equal((await anon('POST', '/api/login', { username: 'admin', password: 'nope' })).status, 401);
  assert.equal((await anon('POST', '/api/login', { username: 'admin', password: 'correct-horse' })).status, 429);
});

test('listing to sold, with hidden plates and hidden prices kept from buyers', async (t) => {
  const { admin, client } = await start(t);
  const buyer = client();
  const { body: p } = await admin('POST', '/api/admin/plates', { code: 'n', number: '777', price: 50000 });
  assert.equal(p.code, 'N');
  assert.equal((await buyer('GET', '/api/plates')).body[0].price, 50000);

  await admin('PATCH', `/api/admin/plates/${p.id}`, { showPrice: false });
  const r = await buyer('GET', '/api/plates');
  assert.equal(r.body[0].price, null);
  assert.ok(!JSON.stringify(r.body).includes('50000'));

  await admin('PATCH', `/api/admin/plates/${p.id}`, { visible: false });
  assert.equal((await buyer('GET', '/api/plates')).body.length, 0);
  await buyer('POST', '/api/chat/start', { name: 'Zed', phone: '0590000000', city: 'Ramallah' });
  assert.equal((await buyer('POST', '/api/chat', { body: 'hi', plateId: p.id })).status, 404);

  await admin('PATCH', `/api/admin/plates/${p.id}`, { visible: true, sold: true });
  assert.equal((await buyer('GET', '/api/plates')).body[0].sold, true);
  assert.equal((await admin('PATCH', `/api/admin/plates/${p.id}`, { sold: false })).body.sold, false);
});

test('bad plates are refused', async (t) => {
  const { admin } = await start(t);
  assert.equal((await admin('POST', '/api/admin/plates', { number: '' })).status, 400);
  assert.equal((await admin('POST', '/api/admin/plates', { number: '<b>' })).status, 400);
  assert.equal((await admin('POST', '/api/admin/plates', { number: '1', price: -5 })).status, 400);
  assert.equal((await admin('POST', '/api/admin/plates', { number: '1', picture: 'upload', image: '/uploads/../noor.db' })).status, 400);
  assert.equal((await admin('POST', '/api/admin/plates', { number: '1' })).status, 200);
  assert.equal((await admin('POST', '/api/admin/plates', { number: '1' })).status, 409);
});

test('chat goes both ways and one buyer cannot see another', async (t) => {
  const { admin, client } = await start(t);
  const zed = client(), mia = client();
  assert.equal((await zed('POST', '/api/chat', { body: 'too soon' })).status, 403);
  for (const bad of [{ name: 'Zed', city: 'Ramallah' }, { name: 'Zed', phone: 'abc', city: 'Ramallah' }, { name: 'Zed', phone: '0590000000' }, { phone: '0590000000', city: 'Ramallah' }]) {
    assert.equal((await zed('POST', '/api/chat/start', bad)).status, 400);
  }
  assert.equal((await zed('POST', '/api/chat/start', { name: 'Zed', phone: '٠٥٩ 000-0000', city: 'Ramallah' })).status, 200);
  await zed('POST', '/api/chat', { body: 'Is it free?' });
  await mia('POST', '/api/chat/start', { name: 'Mia', phone: '+970590000001', city: 'Nablus', kind: 'seller' });
  await mia('POST', '/api/chat', { body: 'Hello' });
  assert.equal((await mia('POST', '/api/chat', { body: 'x', kind: 'boss' })).status, 400);
  const chats = (await admin('GET', '/api/admin/chats')).body;
  assert.deepEqual(chats.map((c) => [c.name, c.unread]), [['Mia', 1], ['Zed', 1]]);
  assert.deepEqual(chats.map((c) => c.kind), ['seller', '']);
  await zed('POST', '/api/chat', { body: 'I want to buy', kind: 'buyer' });
  assert.equal((await admin('GET', `/api/admin/chats/${chats[1].id}`)).body.kind, 'buyer');
  const full = (await admin('GET', `/api/admin/chats/${chats[1].id}`)).body;
  assert.deepEqual([full.phone, full.city], ['0590000000', 'Ramallah']);
  await admin('POST', `/api/admin/chats/${chats[1].id}`, { body: 'Yes!' });
  const z = (await zed('GET', '/api/chat')).body;
  assert.deepEqual(z.messages.map((m) => m.body), ['Is it free?', 'I want to buy', 'Yes!']);
  assert.equal(z.unread, 1);
  await zed('POST', '/api/chat/seen');
  assert.equal((await zed('GET', '/api/chat')).body.unread, 0);
  assert.equal((await mia('GET', '/api/chat')).body.messages.length, 1);
});

test('uploads take real pictures only, and are cleaned up', async (t) => {
  const { admin, client, dataDir } = await start(t);
  assert.equal((await admin('POST', '/api/admin/upload', Buffer.from('<svg onload=alert(1)>........'))).status, 400);
  assert.equal((await admin('POST', '/api/admin/upload', Buffer.alloc(10_000_001))).status, 413);
  const { body } = await admin('POST', '/api/admin/upload', PNG);
  const { body: p } = await admin('POST', '/api/admin/plates', { number: '5', picture: 'upload', image: body.image });
  assert.equal((await client()('GET', body.image)).status, 200);
  await admin('DELETE', `/api/admin/plates/${p.id}`);
  assert.equal(existsSync(join(dataDir, body.image)), false);
});

test('AI pictures: off without a key, saved with one, key never sent back', async (t) => {
  const { admin } = await start(t);
  assert.equal((await admin('POST', '/api/admin/ai-picture', { look: 'fog' })).status, 400);
  let seen;
  const stub = createServer(async (req, res) => {
    let s = ''; for await (const c of req) s += c;
    seen = { url: req.url, auth: req.headers.authorization, body: JSON.parse(s) };
    res.end(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }));
  });
  await new Promise((r) => stub.listen(0, r));
  process.env.OPENAI_BASE_URL = `http://localhost:${stub.address().port}/v1`;
  t.after(() => { stub.closeAllConnections(); stub.close(); delete process.env.OPENAI_BASE_URL; });
  const s = await admin('PUT', '/api/admin/settings', { shopName: 'Noor', currency: 'usd', openaiKey: 'sk-secret' });
  assert.equal(s.body.aiReady, true);
  assert.ok(!JSON.stringify(s.body).includes('sk-secret'));
  const r = await admin('POST', '/api/admin/ai-picture', { look: 'fog' });
  assert.match(r.body.image, /^\/uploads\//);
  assert.equal(seen.url, '/v1/images/generations');
  assert.equal(seen.auth, 'Bearer sk-secret');
  assert.equal((await admin('POST', '/api/admin/plates', { number: '9', picture: 'ai', image: r.body.image })).status, 200);
});

test('other sites and odd paths are refused', async (t) => {
  const { admin, client } = await start(t);
  assert.equal((await admin('POST', '/api/admin/plates', { number: '3' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await client()('GET', '/..%2fserver.js')).status, 404);
  assert.equal((await client()('GET', '/uploads/..%2fnoor.db')).status, 404);
});

test('behind Fly.io, sign-in limits follow the real visitor', async (t) => {
  process.env.FLY_APP_NAME = 'numra';
  t.after(() => { delete process.env.FLY_APP_NAME; });
  const { client } = await start(t, { trustProxy: true });
  const from = (ip) => client()('POST', '/api/login', { username: 'admin', password: 'nope' }, { 'fly-client-ip': ip, 'x-forwarded-for': `${ip}, 66.241.0.1` });
  for (let i = 0; i < 10; i++) assert.equal((await from('203.0.113.5')).status, 401);
  assert.equal((await from('203.0.113.5')).status, 429);
  assert.equal((await from('203.0.113.6')).status, 401);
});

test('contact details: cleaned, checked and shown to buyers', async (t) => {
  const { admin, client } = await start(t);
  const base = { shopName: 'Numra', currency: 'ILS' };
  const put = (b) => admin('PUT', '/api/admin/settings', { ...base, ...b });
  assert.equal((await put({ whatsapp: '0590000000' })).status, 400);
  assert.equal((await put({ email: 'nope' })).status, 400);
  assert.equal((await put({ tiktok: 'https://evil.example/x' })).status, 400);
  assert.equal((await put({ whatsapp: '00970 59 000 0000', tiktok: 'https://www.tiktok.com/@numra', address: 'Ramallah' })).status, 200);
  assert.equal((await put({ aboutEn: 'Hi' })).status, 200);
  const { body } = await client()('GET', '/api/config');
  assert.deepEqual([body.whatsapp, body.tiktok, body.address, body.aboutEn], ['+970590000000', '@numra', 'Ramallah', 'Hi']);
  assert.ok(!('openaiKey' in body));
});

test('changing the password signs everyone out', async (t) => {
  const { admin } = await start(t);
  assert.equal((await admin('POST', '/api/admin/password', { username: 'noor', current: 'x', next: 'a-new-password' })).status, 403);
  assert.equal((await admin('POST', '/api/admin/password', { username: 'noor', current: 'correct-horse', next: 'a-new-password' })).status, 200);
  assert.equal((await admin('GET', '/api/admin/plates')).status, 401);
  assert.equal((await admin('POST', '/api/login', { username: 'admin', password: 'a-new-password' })).status, 401);
  assert.equal((await admin('POST', '/api/login', { username: 'Noor', password: 'a-new-password' })).status, 200);
});
