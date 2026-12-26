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
    CREATE TABLE IF NOT EXISTS wants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
      number TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      budget INTEGER,
      told_plate INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
      plate_id INTEGER NOT NULL REFERENCES plates(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      by TEXT NOT NULL CHECK (by IN ('buyer', 'admin')),
      status TEXT NOT NULL DEFAULT 'open',
      created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS offers_one_deal ON offers (plate_id) WHERE status = 'accepted';
    CREATE TABLE IF NOT EXISTS auctions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plate_id INTEGER NOT NULL REFERENCES plates(id) ON DELETE CASCADE,
      start_price INTEGER NOT NULL,
      step INTEGER NOT NULL,
      ends_at INTEGER NOT NULL,
      terms TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'ended', 'cancelled')),
      winner_id INTEGER REFERENCES buyers(id) ON DELETE SET NULL,
      final_price INTEGER,
      created_at INTEGER NOT NULL
    );
    DROP INDEX IF EXISTS auctions_one_live;
    CREATE UNIQUE INDEX IF NOT EXISTS auctions_one_per_plate ON auctions (plate_id) WHERE status = 'live';
    CREATE TABLE IF NOT EXISTS bidders (
      auction_id INTEGER NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
      buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'refused')),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (auction_id, buyer_id)
    );
    CREATE TABLE IF NOT EXISTS bids (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      auction_id INTEGER NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
      buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (auction_id, amount)
    );
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL UNIQUE REFERENCES buyers(id),
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password TEXT NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      mobile TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      id_file TEXT,
      deposit_file TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'refused')),
      reason TEXT NOT NULL DEFAULT '',
      deposit TEXT NOT NULL DEFAULT 'none' CHECK (deposit IN ('none', 'held', 'asked', 'returned', 'lost')),
      deposit_amount INTEGER,
      terms TEXT NOT NULL,
      terms_at INTEGER NOT NULL,
      help TEXT NOT NULL DEFAULT '',
      help_at INTEGER,
      decided_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS member_sessions (token TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS resets (token TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS favs (
      buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
      plate_id INTEGER NOT NULL REFERENCES plates(id) ON DELETE CASCADE,
      told_price INTEGER,
      told_auction INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (buyer_id, plate_id)
    );
    CREATE INDEX IF NOT EXISTS favs_plate ON favs (plate_id);
    CREATE TABLE IF NOT EXISTS devices (
      endpoint TEXT PRIMARY KEY,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      lang TEXT NOT NULL,
      admin INTEGER NOT NULL DEFAULT 0,
      buyer_id INTEGER REFERENCES buyers(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind, key));
    CREATE TABLE IF NOT EXISTS cards (plate_id INTEGER PRIMARY KEY REFERENCES plates(id) ON DELETE CASCADE, key TEXT NOT NULL, image TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
  `);
  // Databases made before these were asked for. `kind` is buyer, seller or empty.
  const added = { buyers: { phone: "TEXT NOT NULL DEFAULT ''", city: "TEXT NOT NULL DEFAULT ''", kind: "TEXT NOT NULL DEFAULT ''" }, messages: { event: 'TEXT' }, plates: { sold_price: 'INTEGER' },
    auctions: { pay_by: 'INTEGER', lapsed_at: 'INTEGER', starts_at: 'INTEGER' }, members: { picture_file: 'TEXT' } };
  for (const [table, wanted] of Object.entries(added)) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    for (const [c, type] of Object.entries(wanted)) if (!columns.includes(c)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${type}`);
  }
  return db;
}

export function getSetting(db, key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? DEFAULTS[key] ?? null;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
}

export function passwordFits(saved, password) {
  const [salt, hash] = (saved ?? '').split(':');
  if (!hash) return false;
  return timingSafeEqual(Buffer.from(hash, 'hex'), scryptSync(password, salt, 32));
}

export function setLogin(db, username, password) {
  setSetting(db, 'username', username);
  setSetting(db, 'password', hashPassword(password));
  db.exec('DELETE FROM sessions');
}

export function checkUsername(db, username) {
  return username.trim().toLowerCase() === (getSetting(db, 'username') ?? 'admin').toLowerCase();
}

export function checkPassword(db, password) {
  return passwordFits(getSetting(db, 'password'), password);
}
