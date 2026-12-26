import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../lib/db.js';
import { start } from './helper.js';

const HOUR = 3_600_000;
async function shop(t) {
  const app = await start(t);
  const plate = async (number, o = {}) => (await app.admin('POST', '/api/admin/plates', { code: 'H', number, price: 20000, ...o })).body;
  let n = 0;
  const person = async (name) => {
    const call = app.client();
    await call('POST', '/api/chat/start', { name, phone: `059000000${n++}`, city: 'Ramallah' });
    return call;
  };
  const ok = async (promise, status = 200) => { const r = await promise; assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
  const chatOf = async (name) => ok(app.admin('GET', `/api/admin/chats/${(await app.admin('GET', '/api/admin/chats')).body.find((c) => c.name === name).id}`));
  return { ...app, plate, person, ok, chatOf };
}

test('new routes need a sign-in or a buyer’s details', async (t) => {
  const { client, plate, ok } = await shop(t);
  const p = await plate('11111');
  const anon = client();
  for (const [m, path] of [['GET', '/api/admin/wants'], ['POST', '/api/admin/wants/1/tell'], ['DELETE', '/api/admin/wants/1'], ['POST', '/api/admin/offers/1'], ['GET', '/api/admin/auctions'],
    ['POST', '/api/admin/auctions'], ['POST', '/api/admin/auctions/1/cancel'], ['POST', '/api/admin/auctions/1/bidder']]) await ok(anon(m, path, m === 'GET' ? undefined : {}), 401);
  await ok(anon('POST', '/api/offers', { plateId: p.id, amount: 5 }), 403);
  await ok(anon('POST', '/api/wants', { number: '1' }), 403);
  await ok(anon('POST', '/api/auction/1/bid', { amount: 5 }), 403);
  assert.deepEqual(await ok(anon('GET', '/api/auction')), {});
});

test('number requests match plates and tell the buyer', async (t) => {
  const { admin, person, plate, ok } = await shop(t);
  const zed = await person('Zed'), mia = await person('Mia');
  await ok(zed('POST', '/api/wants', { number: '١٩٩5', code: 'h', budget: 9000 }));
  await ok(mia('POST', '/api/wants', { number: '7???7' }));
  for (const number of ['', '??', '19a5', '.*1']) await ok(mia('POST', '/api/wants', { number }), 400);
  await ok(zed('POST', '/api/wants', { number: '1995', code: 'H' }), 409);
  const yes = await plate('51995'), seven = await plate('71237', { code: 'A' });
  await plate('19955', { visible: false });
  await plate('19951', { code: 'M' });
  const [m, z] = await ok(admin('GET', '/api/admin/wants'));
  assert.deepEqual([z.matches, m.matches, z.budget], [[yes.id], [seven.id], 9000]);
  await ok(admin('POST', `/api/admin/wants/${z.id}/tell`, { plateId: yes.id }));
  const chat = await ok(zed('GET', '/api/chat'));
  assert.deepEqual([chat.unread, chat.messages.at(-1).event.type, chat.messages.at(-1).plateId], [1, 'match', yes.id]);
  await ok(mia('DELETE', `/api/wants/${z.id}`), 404);
  await ok(zed('DELETE', `/api/wants/${z.id}`));
  assert.equal((await ok(admin('GET', '/api/admin/wants'))).length, 1);
});

test('an offer can be countered, accepted once, cancelled and recorded as the sale price', async (t) => {
  const { admin, person, plate, ok } = await shop(t);
  const zed = await person('Zed'), mia = await person('Mia'), p = await plate('11111', { showPrice: false });
  for (const amount of [0, -5, 1.5, '900', null]) await ok(zed('POST', '/api/offers', { plateId: p.id, amount }), 400);
  const first = await ok(zed('POST', '/api/offers', { plateId: p.id, amount: 15000 }));
  const other = await ok(mia('POST', '/api/offers', { plateId: p.id, amount: 16000 }));
  await ok(zed('POST', `/api/offers/${first.id}`, { action: 'accept' }), 409);
  await ok(zed('POST', `/api/offers/${other.id}`, { action: 'accept' }), 404);
  const counter = await ok(admin('POST', `/api/admin/offers/${first.id}`, { action: 'counter', amount: 18000 }));
  await ok(admin('POST', `/api/admin/offers/${first.id}`, { action: 'accept' }), 409);
  await ok(admin('POST', `/api/admin/offers/${counter.id}`, { action: 'accept' }), 409);
  await ok(zed('POST', `/api/offers/${counter.id}`, { action: 'accept' }));
  await ok(admin('POST', `/api/admin/offers/${other.id}`, { action: 'accept' }), 409);
  await ok(mia('POST', '/api/offers', { plateId: p.id, amount: 99000 }), 409);
  const seen = (await ok(mia('GET', '/api/plates')))[0];
  assert.deepEqual([seen.reserved, seen.price, 'soldPrice' in seen], [true, null, false]);
  const states = (await ok(zed('GET', '/api/chat'))).messages.filter((m) => m.event?.type === 'offer').map((m) => m.event.status);
  assert.deepEqual(states, ['countered', 'accepted']);
  assert.equal((await ok(mia('GET', '/api/chat'))).messages[0].event.status, 'closed');

  assert.equal((await ok(admin('PATCH', `/api/admin/plates/${p.id}`, { sold: true }))).soldPrice, 18000);
  await ok(admin('POST', `/api/admin/offers/${counter.id}`, { action: 'cancel' }), 409);
  assert.equal((await ok(admin('PATCH', `/api/admin/plates/${p.id}`, { soldPrice: 17500 }))).soldPrice, 17500);
  assert.ok(!JSON.stringify(await ok(mia('GET', '/api/plates'))).includes('17500'));
  assert.equal((await ok(admin('PATCH', `/api/admin/plates/${p.id}`, { sold: false }))).soldPrice, null);
  await ok(admin('POST', `/api/admin/offers/${counter.id}`, { action: 'cancel' }));
  await ok(admin('POST', `/api/admin/offers/${other.id}`, { action: 'accept' }));
});

test('auction: approval, simultaneous bids, privacy, late bids, winner', async (t) => {
  const { admin, client, person, plate, ok, db, chatOf } = await shop(t);
  const names = ['Ana', 'Ben', 'Cem', 'Dia', 'Eli', 'Fay', 'Gus', 'Hal'];
  const people = [];
  for (const n of names) people.push(await person(n));
  const p = await plate('77777'), q = await plate('88888');
  const make = (o) => admin('POST', '/api/admin/auctions', { plateId: p.id, startPrice: 1000, step: 100, endsAt: Date.now() + HOUR, terms: 'Deposit first', ...o });
  for (const bad of [{ startPrice: 0 }, { step: 1.5 }, { endsAt: Date.now() }, { endsAt: 'soon' }]) await ok(make(bad), 400);
  const a = await ok(make());
  await ok(make({ plateId: q.id }), 409);
  await ok(people[0]('POST', '/api/offers', { plateId: p.id, amount: 5 }), 409);
  for (const body of [{ sold: true }, { visible: false }, { number: '1' }]) await ok(admin('PATCH', `/api/admin/plates/${p.id}`, body), 409);
  await ok(admin('DELETE', `/api/admin/plates/${p.id}`), 409);

  const bid = (who, amount) => people[who]('POST', `/api/auction/${a.id}/bid`, { amount });
  await ok(bid(0, 1000), 403);
  for (const call of people) assert.equal((await ok(call('POST', `/api/auction/${a.id}/join`, {}))).me, 'pending');
  await ok(bid(0, 1000), 403);
  const ids = Object.fromEntries((await ok(admin('GET', '/api/admin/auctions')))[0].bidders.map((b) => [b.name, b.id]));
  for (const n of names) await ok(admin('POST', `/api/admin/auctions/${a.id}/bidder`, { buyerId: ids[n], status: 'approved' }));
  await ok(bid(0, 999), 409);

  // Eight people send the same bid at once: exactly one may get it.
  for (const amount of [1000, 1100, 1200]) {
    const got = await Promise.all(people.map((_, i) => bid(i, amount)));
    assert.equal(got.filter((r) => r.status === 200).length, 1, `one winner at ${amount}`);
    assert.ok(got.every((r) => [200, 409].includes(r.status)));
  }
  const rows = db.prepare('SELECT amount FROM bids ORDER BY id').all().map((r) => r.amount);
  assert.deepEqual(rows, [1000, 1100, 1200]);

  const outside = JSON.stringify(await ok(client()('GET', '/api/auction')));
  for (const n of [...names, '05900', 'Ramallah']) assert.ok(!outside.includes(n), `${n} stays private`);
  const lead = (await Promise.all(people.map((c) => ok(c('GET', '/api/auction'))))).findIndex((x) => x.bids[0].mine);
  await ok(bid(lead, 5000), 409);
  await ok(admin('DELETE', `/api/admin/chats/${ids[names[lead]]}`), 409);

  // A bid in the last two minutes adds time.
  db.prepare('UPDATE auctions SET ends_at = ?').run(Date.now() + 20_000);
  const next = (lead + 1) % 8;
  assert.ok((await ok(bid(next, 2000))).endsAt > Date.now() + 110_000);
  // Taking a bidder out also takes out their bids.
  await ok(admin('POST', `/api/admin/auctions/${a.id}/bidder`, { buyerId: ids[names[next]], status: 'refused' }));
  assert.equal((await ok(people[0]('GET', '/api/auction'))).top, 1200);
  await ok(bid(next, 2100), 403);

  db.prepare('UPDATE auctions SET ends_at = ?').run(Date.now() - 1);
  await ok(bid((lead + 2) % 8, 9000), 409);
  const over = await ok(people[lead]('GET', '/api/auction'));
  assert.deepEqual([over.live, over.top, over.bids[0].mine], [false, 1200, true]);
  const wins = (await chatOf(names[lead])).messages.filter((m) => m.event?.type === 'won');
  assert.equal(wins.length, 1);
  assert.ok((await ok(client()('GET', '/api/plates'))).find((x) => x.id === p.id).reserved);
  assert.equal((await ok(admin('PATCH', `/api/admin/plates/${p.id}`, { sold: true }))).soldPrice, 1200);

  // The next auction can start, and stopping it frees the plate.
  const b = await ok(make({ plateId: q.id }));
  await ok(admin('POST', `/api/admin/auctions/${b.id}/cancel`, {}));
  await ok(people[0]('POST', '/api/offers', { plateId: q.id, amount: 500 }));
});

test('only one outbid notice waits, and automatic messages do not hide unread ones', async (t) => {
  const { admin, person, plate, ok } = await shop(t);
  const zed = await person('Zed'), mia = await person('Mia'), p = await plate('77777');
  const a = await ok(admin('POST', '/api/admin/auctions', { plateId: p.id, startPrice: 10, step: 1, endsAt: Date.now() + HOUR }));
  for (const c of [zed, mia]) await ok(c('POST', `/api/auction/${a.id}/join`, {}));
  for (const b of (await ok(admin('GET', '/api/admin/auctions')))[0].bidders) await ok(admin('POST', `/api/admin/auctions/${a.id}/bidder`, { buyerId: b.id, status: 'approved' }));
  await ok(zed('POST', '/api/chat', { body: 'Hello?' }));
  for (let n = 10; n < 16; n += 2) { await ok(zed('POST', `/api/auction/${a.id}/bid`, { amount: n })); await ok(mia('POST', `/api/auction/${a.id}/bid`, { amount: n + 1 })); }
  assert.equal((await ok(zed('GET', '/api/chat'))).messages.filter((m) => m.event?.type === 'outbid').length, 1);
  assert.equal((await ok(admin('GET', '/api/admin/chats'))).find((c) => c.name === 'Zed').unread, 2);
});

test('a database from the previous version keeps its plates, chats and buyers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'numra-old-'));
  const old = new DatabaseSync(join(dir, 'noor.db'));
  old.exec(`CREATE TABLE plates (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL DEFAULT '', number TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', style TEXT NOT NULL, picture TEXT NOT NULL, scene TEXT NOT NULL, image TEXT, price INTEGER, show_price INTEGER NOT NULL DEFAULT 1, visible INTEGER NOT NULL DEFAULT 1, sold_at INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE buyers (id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT '', buyer_seen INTEGER NOT NULL DEFAULT 0, admin_seen INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE, sender TEXT NOT NULL, body TEXT NOT NULL, plate_id INTEGER, plate_label TEXT, created_at INTEGER NOT NULL);
    INSERT INTO plates (code, number, style, picture, scene, price, created_at) VALUES ('H', '90999', 'green', 'drawn', 'fog', 5, 1);
    INSERT INTO buyers (token, name, phone, city, created_at) VALUES ('x', 'Zed', '059', 'Jenin', 1);
    INSERT INTO messages (buyer_id, sender, body, created_at) VALUES (1, 'buyer', 'Hi', 1);`);
  old.close();
  openDb(dir).close();
  const db = openDb(dir);
  assert.deepEqual({ ...db.prepare('SELECT number, price, sold_price FROM plates').get() }, { number: '90999', price: 5, sold_price: null });
  assert.deepEqual({ ...db.prepare('SELECT b.name, b.phone, m.body, m.event FROM messages m JOIN buyers b ON b.id = m.buyer_id').get() }, { name: 'Zed', phone: '059', body: 'Hi', event: null });
  db.close();
});
