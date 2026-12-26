import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { autoBackup, listBackups } from '../lib/backup.js';
import { createApp } from '../server.js';
import { PNG, start } from './helper.js';

const DAY = 86_400_000;

test('a copy is made before an update and once a day, and only 14 are kept', async (t) => {
  const { admin, dataDir } = await start(t);
  assert.equal(listBackups(dataDir).length, 0, 'nothing to copy on the first start');
  assert.equal((await admin('POST', '/api/admin/plates', { number: '12345', code: 'H', price: 5 })).status, 200);
  assert.ok(autoBackup(dataDir));
  assert.ok(!autoBackup(dataDir), 'one a day is enough while the code is the same');
  const [first] = listBackups(dataDir);
  const copy = new DatabaseSync(join(dataDir, 'backups', first.name), { readOnly: true });
  assert.equal(copy.prepare('SELECT number FROM plates').get().number, '12345');
  copy.close();
  // The same copy, as another version would have named it: the next start is an update.
  writeFileSync(join(dataDir, 'backups', `noor-${first.at + 1}-00000000.db`), '');
  assert.ok(autoBackup(dataDir, first.at + 2));
  for (let i = 1; i < 20; i++) assert.ok(autoBackup(dataDir, first.at + 2 + i * DAY));
  assert.equal(listBackups(dataDir).length, 14);
  assert.ok(readdirSync(join(dataDir, 'backups')).every((f) => f.endsWith('.db')));
});

test('the download is for the admin only, and a shop started from it has everything', async (t) => {
  const { admin, client, dataDir } = await start(t);
  for (const path of ['/api/admin/backup', '/api/admin/backups']) assert.equal((await client()('GET', path)).status, 401);
  const { image } = (await admin('POST', '/api/admin/upload', PNG)).body;
  assert.equal((await admin('POST', '/api/admin/plates', { number: '777', code: 'A', price: 9, picture: 'upload', image })).status, 200);
  const res = await admin('GET', '/api/admin/backup');
  assert.equal(res.status, 200);
  const to = mkdtempSync(join(tmpdir(), 'noor-restore-'));
  writeFileSync(join(to, 'b.zip'), res.bytes);
  execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])', join(to, 'b.zip'), join(to, 'data')]);
  const { server, db } = createApp({ dataDir: join(to, 'data') });
  t.after(() => server.emit('close'));
  assert.deepEqual({ ...db.prepare('SELECT number, price, image FROM plates').get() }, { number: '777', price: 9, image });
  assert.deepEqual(readFileSync(join(to, 'data', image)), PNG);
  assert.deepEqual(readdirSync(join(dataDir, 'backups')), [], 'the temporary copy is removed');
  const { body } = await admin('GET', '/api/admin/backups');
  assert.deepEqual([body.plates, body.members, body.ownDisk], [1, 0, null]);
});
