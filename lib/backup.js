// Copies of the data: an automatic one before a new version touches it and once a day, and a full one to download.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DAY = 86_400_000, KEEP = 14;
const NAME = /^noor-(\d+)-([a-f0-9]{8})\.db$/;

// Changes whenever the server's code does.
const LIB = dirname(fileURLToPath(import.meta.url));
const CODE = [join(LIB, '..', 'server.js'), ...readdirSync(LIB).filter((f) => f.endsWith('.js')).sort().map((f) => join(LIB, f))]
  .reduce((h, f) => h.update(readFileSync(f)), createHash('sha256')).digest('hex').slice(0, 8);

// Writes one complete, checked database file. The copy only gets its real name once it is known to be sound.
function copyDb(from, to) {
  const part = `${to}.part`;
  rmSync(part, { force: true });
  const db = new DatabaseSync(from);
  try { db.exec('PRAGMA busy_timeout = 5000'); db.prepare('VACUUM INTO ?').run(part); } finally { db.close(); }
  const copy = new DatabaseSync(part, { readOnly: true });
  try { if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('The backup is damaged.'); } finally { copy.close(); }
  renameSync(part, to);
}

export function listBackups(dataDir) {
  const dir = join(dataDir, 'backups');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).map((name) => ({ name, m: name.match(NAME) })).filter((x) => x.m)
    .map(({ name, m }) => ({ name, at: +m[1], code: m[2] })).sort((a, b) => b.at - a.at);
}

// Runs before the database is opened by a new version, and again every hour. A failure never stops the shop.
export function autoBackup(dataDir, now = Date.now()) {
  const from = join(dataDir, 'noor.db');
  if (!existsSync(from)) return false;
  const [last] = listBackups(dataDir);
  if (last && last.code === CODE && now - last.at < DAY) return false;
  try {
    mkdirSync(join(dataDir, 'backups'), { recursive: true, mode: 0o700 });
    copyDb(from, join(dataDir, 'backups', `noor-${now}-${CODE}.db`));
    for (const old of listBackups(dataDir).slice(KEEP)) rmSync(join(dataDir, 'backups', old.name), { force: true });
    return true;
  } catch (e) { console.error('The automatic backup failed:', e.message); return false; }
}

// On Fly.io, only a disk of its own survives an update. Null means this isn't Fly.io.
export const onOwnDisk = (dataDir) => (process.env.FLY_APP_NAME ? statSync(dataDir).dev !== statSync('/').dev : null);

// Sends everything as one zip, a file at a time so a small server doesn't run out of memory.
export async function sendZip(dataDir, res) {
  const fresh = join(dataDir, 'backups', `download-${process.pid}-${Date.now()}.db`);
  mkdirSync(dirname(fresh), { recursive: true, mode: 0o700 });
  copyDb(join(dataDir, 'noor.db'), fresh);
  const files = [['noor.db', fresh], ...['uploads', 'private'].flatMap((d) => (existsSync(join(dataDir, d)) ? readdirSync(join(dataDir, d)).map((f) => [`${d}/${f}`, join(dataDir, d, f)]) : []))];
  const write = async (b) => { if (res.destroyed) throw new Error('The download was stopped.'); if (!res.write(b)) await Promise.race([once(res, 'drain'), once(res, 'close')]); };
  const d = new Date(), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), time = (d.getHours() << 11) | (d.getMinutes() << 5);
  res.writeHead(200, { 'content-type': 'application/zip', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="numra-backup-${d.toISOString().slice(0, 10)}.zip"` });
  try {
    const index = [];
    let at = 0;
    for (const [name, path] of files) {
      const data = await readFile(path).catch(() => null); // A picture may be replaced while the download runs.
      if (!data) continue;
      const n = Buffer.from(name), common = Buffer.alloc(26);
      common.writeUInt16LE(20, 0); common.writeUInt16LE(time, 6); common.writeUInt16LE(date, 8);
      common.writeUInt32LE(crc32(data), 10); common.writeUInt32LE(data.length, 14); common.writeUInt32LE(data.length, 18); common.writeUInt16LE(n.length, 22);
      const place = Buffer.alloc(14);
      place.writeUInt32LE(at, 10);
      index.push(Buffer.from('504b01021400', 'hex'), common, place, n);
      const head = Buffer.concat([Buffer.from('504b0304', 'hex'), common, n]);
      await write(head); await write(data);
      at += head.length + data.length;
    }
    const list = Buffer.concat(index), end = Buffer.alloc(22), count = index.length / 4;
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
    await write(list);
    res.end(end);
  } finally { rmSync(fresh, { force: true }); }
}
