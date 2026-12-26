import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setLogin } from '../lib/db.js';
import { PNG, start } from './helper.js';

const person = (o = {}) => ({ username: 'zed', email: 'Zed@Example.com', password: 'long-enough-1', firstName: 'Zed', lastName: 'Tester', address: 'Main Street 1', city: 'Jenin', mobile: '0591000000', terms: true, ...o });
const same = async (promise, status = 200) => { const r = await promise; assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

test('registering checks every field, and names and emails are unique', async (t) => {
  const { client } = await start(t);
  const c = client();
  for (const bad of [{ username: 'a b' }, { username: '../x' }, { email: 'x@y' }, { email: 'a@b.co\r\nBcc: z@z.co' }, { password: 'short' }, { firstName: '' }, { lastName: '' }, { address: '' }, { city: '' }, { mobile: 'abc' }, { terms: false }]) {
    await same(c('POST', '/api/member/register', person(bad)), 400);
  }
  const { member } = await same(c('POST', '/api/member/register', person()));
  assert.deepEqual([member.standing, 'password' in member], ['papers', false]);
  await same(client()('POST', '/api/member/register', person({ username: 'ZED', email: 'b@b.co' })), 409);
  await same(client()('POST', '/api/member/register', person({ username: 'other', email: 'zed@example.com' })), 409);
});

test('signing in by username or email, signing out, and slowing down guesses', async (t) => {
  const { client } = await start(t);
  await same(client()('POST', '/api/member/register', person()));
  for (const login of ['ZED', 'zed@example.com']) {
    const c = client();
    assert.equal((await same(c('POST', '/api/member/login', { login, password: 'long-enough-1' }))).member.username, 'zed');
    await same(c('POST', '/api/member/logout', {}));
    assert.equal((await same(c('GET', '/api/member'))).member, null);
    assert.equal((await same(c('GET', '/api/chat'))).name, null, 'the chat closes with the account');
  }
  const thief = client();
  for (let i = 0; i < 9; i++) await same(thief('POST', '/api/member/login', { login: 'nobody', password: 'wrong' }), 401);
  for (let i = 0; i < 10; i++) await thief('POST', '/api/member/login', { login: 'zed', password: 'wrong' });
  await same(thief('POST', '/api/member/login', { login: 'zed', password: 'long-enough-1' }), 429);
});

test('a guest chat moves into the account and closes for the old browser cookie', async (t) => {
  const { client, db } = await start(t);
  const c = client();
  await same(c('POST', '/api/chat/start', { name: 'Zed', phone: '0590000000', city: 'Jenin' }));
  await same(c('POST', '/api/chat', { body: 'Hello' }));
  const before = db.prepare('SELECT token FROM buyers').get().token;
  await same(c('POST', '/api/member/register', person()));
  assert.equal((await same(c('GET', '/api/chat'))).messages[0].body, 'Hello');
  assert.notEqual(db.prepare('SELECT token FROM buyers').get().token, before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM buyers').get().n, 1);
});

test('documents: only an admin can open them, and none are taken with the starter password', async (t) => {
  const { admin, client, dataDir, db } = await start(t);
  const zed = client(), mia = client();
  await same(zed('POST', '/api/member/register', person()));
  await same(mia('POST', '/api/member/register', person({ username: 'mia', email: 'm@m.co' })));
  await same(admin('POST', '/api/admin/members/1/decide', { approve: true }), 409);
  await same(zed('POST', '/api/member/files/id', Buffer.from('<script>alert(1)</script>')), 400);
  await same(zed('POST', '/api/member/files/id', PNG));
  await same(zed('POST', '/api/member/files/deposit', Buffer.from('%PDF-1.7 receipt text')));
  const files = readdirSync(join(dataDir, 'private'));
  assert.equal(files.length, 2);
  for (const c of [client(), zed, mia]) {
    await same(c('GET', '/api/admin/members/1/id'), 401);
    for (const f of files) for (const path of [`/private/${f}`, `/uploads/${f}`, `/uploads/../private/${f}`, `/%2e%2e/private/${f}`, `/uploads/%2e%2e/private/${f}`]) assert.equal((await c('GET', path)).status, 404, path);
  }
  assert.equal((await admin('GET', '/api/admin/members/1/id')).status, 200);
  const text = JSON.stringify([await same(zed('GET', '/api/member')), await same(client()('GET', '/api/config'))]);
  for (const f of files) assert.ok(!text.includes(f));
  await same(zed('POST', '/api/member/files/id', PNG));
  assert.equal(readdirSync(join(dataDir, 'private')).length, 2, 'the replaced file is gone');

  setLogin(db, 'admin', 'admin');
  assert.equal((await same(client()('GET', '/api/config'))).auction.docsOpen, false);
  await same(mia('POST', '/api/member/files/id', PNG), 403);
});

test('deposit: asked back, returned, and the account closed with its files', async (t) => {
  const { admin, client, dataDir } = await start(t);
  const zed = client();
  await same(zed('POST', '/api/member/register', person()));
  for (const k of ['id', 'deposit']) await same(zed('POST', `/api/member/files/${k}`, PNG));
  assert.equal((await same(admin('GET', '/api/admin/members/waiting'))).n, 1);
  await same(admin('PUT', '/api/admin/auction-settings', { depositAmount: 1500, payDays: 14, extendMinutes: 2, depositInfo: '', termsEn: '', termsAr: '' }));
  await same(admin('POST', '/api/admin/members/1/decide', { approve: true }));
  const me = async () => (await same(zed('GET', '/api/member'))).member;
  assert.deepEqual([(await me()).standing, (await me()).depositAmount], ['terms', 1500], 'changed terms must be agreed to again');
  await same(zed('POST', '/api/member/terms', {}));
  assert.equal((await me()).standing, 'approved');
  await same(zed('PUT', '/api/member', person({ firstName: 'Fake' })), 409);
  await same(zed('POST', '/api/member/files/id', PNG), 409);
  await same(admin('DELETE', '/api/admin/members/1'), 409);
  await same(zed('POST', '/api/member/deposit-back', {}));
  assert.equal((await me()).standing, 'deposit');
  await same(admin('POST', '/api/admin/members/1/deposit', { to: 'returned' }));
  await same(zed('POST', '/api/member/files/deposit', PNG));
  assert.equal((await me()).standing, 'pending');
  await same(admin('DELETE', '/api/admin/members/1'));
  assert.equal(readdirSync(join(dataDir, 'private')).length, 0);
  assert.equal((await same(zed('GET', '/api/member'))).member, null);
});

test('payment details are for members, and a password link stops after 30 minutes', async (t) => {
  const { admin, client, db } = await start(t, { send: async () => { throw new Error('refused'); } });
  const zed = client(), anon = client();
  const rules = { depositAmount: 1000, payDays: 14, extendMinutes: 2, depositInfo: '', termsEn: '', termsAr: '' };
  await same(admin('PUT', '/api/admin/auction-settings', { ...rules, bankName: 'Test Bank', bankNumber: 'PS00TEST', walletNumber: '0590000000' }));
  await same(zed('POST', '/api/member/register', person()));
  assert.equal((await same(zed('GET', '/api/member/payment'))).bankNumber, 'PS00TEST');
  await same(anon('GET', '/api/member/payment'), 401);
  assert.ok(!JSON.stringify(await same(anon('GET', '/api/config'))).includes('PS00TEST'));
  await same(admin('PUT', '/api/admin/auction-settings', rules));
  assert.equal((await same(zed('GET', '/api/member/payment'))).bankName, 'Test Bank', 'left out means unchanged');

  await same(admin('PUT', '/api/admin/email-settings', { smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpUser: 'shop@example.com', smtpPass: 'abcd efgh ijkl mnop', mailFrom: 'shop@example.com', siteUrl: 'https://shop.example.com' }));
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'smtpPass'").get().value, 'abcdefghijklmnop');
  const { token, byMail } = await same(admin('POST', '/api/admin/members/1/reset', {}));
  assert.equal(byMail, false, 'the admin is told when the email fails');
  const left = db.prepare('SELECT expires_at FROM resets').get().expires_at - Date.now();
  assert.ok(left > 29 * 60_000 && left <= 30 * 60_000);
  db.prepare('UPDATE resets SET expires_at = ?').run(Date.now() - 1);
  await same(anon('POST', '/api/member/reset', { token, password: 'brand-new-pass' }), 410);
});

test('forgotten details go to the admin, or out by email once that is set up', async (t) => {
  const sent = [];
  const { admin, client } = await start(t, { send: async (config, mail) => { sent.push({ config, ...mail }); } });
  const zed = client(), anon = client();
  await same(zed('POST', '/api/member/register', person()));
  assert.deepEqual(await same(anon('POST', '/api/member/forgot', { who: 'zed', what: 'password' })), await same(anon('POST', '/api/member/forgot', { who: 'nobody', what: 'password' })));
  assert.deepEqual([(await same(admin('GET', '/api/admin/members')))[0].help, sent.length], ['password', 0]);
  const { token } = await same(admin('POST', '/api/admin/members/1/reset', {}));
  await same(anon('POST', '/api/member/reset', { token: 'wrong', password: 'brand-new-pass' }), 410);
  await same(anon('POST', '/api/member/reset', { token, password: 'short' }), 400);
  assert.equal((await same(anon('POST', '/api/member/reset', { token, password: 'brand-new-pass' }))).username, 'zed');
  await same(anon('POST', '/api/member/reset', { token, password: 'brand-new-pass' }), 410);
  assert.equal((await same(zed('GET', '/api/member'))).member, null, 'old sign-ins end');
  await same(anon('POST', '/api/member/login', { login: 'zed', password: 'brand-new-pass' }));

  const mail = { smtpHost: 'smtp.example.com', smtpPort: 465, smtpUser: 'u', smtpPass: 'secret-pass', mailFrom: 'shop@example.com', siteUrl: 'https://shop.example.com' };
  assert.ok(!JSON.stringify(await same(admin('PUT', '/api/admin/email-settings', mail))).includes('secret-pass'));
  await same(anon('POST', '/api/member/forgot', { who: 'ZED@example.com', what: 'password' }));
  const link = sent.at(-1).text.match(/https:\/\/shop\.example\.com\/#reset-(\S+)/)[1];
  assert.equal(sent.at(-1).to, 'zed@example.com');
  await same(anon('POST', '/api/member/reset', { token: link, password: 'third-password' }));
  assert.equal((await same(admin('PUT', '/api/admin/email-settings', { ...mail, smtpHost: 'evil.example.com', smtpPass: '' }))).mailReady, false, 'a saved password never goes to another server');
});

test('a profile picture is optional, private and removed with its owner', async (t) => {
  const { admin, client, dataDir } = await start(t);
  const zed = client(), mia = client();
  await same(client()('POST', '/api/member/picture', PNG), 401);
  const { member } = await same(zed('POST', '/api/member/register', person()));
  await same(mia('POST', '/api/member/register', person({ username: 'mia', email: 'mia@example.com' })));
  assert.equal(member.picture, null);
  await same(zed('POST', '/api/member/picture', Buffer.from('<svg onload=alert(1)>')), 400);
  await same(zed('POST', '/api/member/picture', PNG));
  assert.ok((await same(zed('POST', '/api/member/picture', PNG))).member.picture);
  const files = () => readdirSync(join(dataDir, 'private')).length;
  assert.equal(files(), 1, 'the old picture is deleted');
  await same(zed('GET', '/api/member/picture'));
  await same(mia('GET', '/api/member/picture'), 404);
  await same(client()('GET', '/api/member/picture'), 401);
  const { id } = (await same(admin('GET', '/api/admin/members'))).find((m) => m.username === 'zed');
  await same(zed('GET', `/api/admin/members/${id}/picture`), 401);
  await same(admin('GET', `/api/admin/members/${id}/picture`));
  assert.equal((await same(zed('DELETE', '/api/member/picture'))).member.picture, null);
  assert.equal(files(), 0);
});
