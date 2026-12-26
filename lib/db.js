import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULTS = {
  shopName: 'Numra',
  currency: 'ILS',
};

export const sha = (s) => createHash('sha256').update(s).digest('hex');
export const token = () => randomBytes(32).toString('base64url');

export function openDb(dir) {
  mkdirSync(join(dir, 'uploads'), { recursive: true });
  const db = new DatabaseSync(join(dir, 'noor.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS plates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL DEFAULT '',
      number TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      style TEXT NOT NULL,
      picture TEXT NOT NULL,
      scene TEXT NOT NULL,
      image TEXT,
      price INTEGER,
      show_price INTEGER NOT NULL DEFAULT 1,
      visible INTEGER NOT NULL DEFAULT 1,
      sold_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS buyers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT '',
      buyer_seen INTEGER NOT NULL DEFAULT 0,
      admin_seen INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
      sender TEXT NOT NULL CHECK (sender IN ('buyer', 'admin')),
      body TEXT NOT NULL,
      plate_id INTEGER,
      plate_label TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS messages_buyer ON messages (buyer_id, id);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
  `);
  // Databases made before these were asked for. `kind` is buyer, seller or empty.
  const columns = db.prepare('PRAGMA table_info(buyers)').all().map((c) => c.name);
  for (const c of ['phone', 'city', 'kind']) if (!columns.includes(c)) db.exec(`ALTER TABLE buyers ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
  return db;
}

export function getSetting(db, key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? DEFAULTS[key] ?? null;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}

export function setLogin(db, username, password) {
  setSetting(db, 'username', username);
  const salt = randomBytes(16).toString('hex');
  setSetting(db, 'password', `${salt}:${scryptSync(password, salt, 32).toString('hex')}`);
  db.exec('DELETE FROM sessions');
}

export function checkUsername(db, username) {
  return username.trim().toLowerCase() === (getSetting(db, 'username') ?? 'admin').toLowerCase();
}

export function checkPassword(db, password) {
  const [salt, hash] = (getSetting(db, 'password') ?? '').split(':');
  if (!hash) return false;
  return timingSafeEqual(Buffer.from(hash, 'hex'), scryptSync(password, salt, 32));
}
