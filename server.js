import { createServer } from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { openDb, getSetting, setSetting, setLogin, checkUsername, checkPassword, sha, token } from './lib/db.js';
import { paintScene } from './lib/ai.js';
import { addMarket } from './lib/market.js';
import { addMembers } from './lib/members.js';
import { addAlerts } from './lib/alerts.js';
import { addInterest } from './lib/interest.js';
import { autoBackup, listBackups, onOwnDisk, sendZip } from './lib/backup.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
const DAY = 86_400_000;
const STYLES = ['green', 'black'];
const SCENES = ['garage', 'fog', 'night', 'studio', 'sunset', 'day'];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
};
// Shown on the About us and Contact us pages, with the longest each may be.
const PAGE_TEXT = { aboutEn: 3000, aboutAr: 3000, phone: 30, whatsapp: 30, email: 120, address: 200, tiktok: 200 };
const UPLOAD = /^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function text(value, name, max, { required = false } = {}) {
  if (value == null) value = '';
  if (typeof value !== 'string') fail(400, `${name} must be text.`);
  value = value.trim();
  if (required && !value) fail(400, `${name} is required.`);
  if (value.length > max) fail(400, `${name} can be at most ${max} characters.`);
  return value;
}

// Accepts local or international numbers, typed with Western or Arabic digits.
function phoneNumber(value) {
  const phone = text(value, 'Phone number', 30, { required: true })
    .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[\s().-]/g, '');
  if (!/^\+?\d{7,15}$/.test(phone)) fail(400, 'Enter a valid phone number.');
  return phone;
}

function imageType(buf) {
  if (buf.length > 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
    if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
    if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  }
  return null;
}

// Documents may also be PDFs.
const fileType = (buf) => imageType(buf) ?? (buf.length > 12 && buf.toString('latin1', 0, 5) === '%PDF-' ? 'pdf' : null);

async function readBody(req, max) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) fail(413, 'That file is too big.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

export function createApp({ dataDir, trustProxy = false, send, deliver }) {
  autoBackup(dataDir);
  const db = openDb(dataDir);
  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const tx = (work) => {
    db.exec('BEGIN IMMEDIATE');
    try { const out = work(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  // Simple in-memory limiter: `max` hits per `ms` for each key.
  const hits = new Map();
  function limit(key, max, ms, message) {
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    let h = hits.get(key);
    if (!h || h.until < now) hits.set(key, h = { n: 0, until: now + ms });
    if (++h.n > max) fail(429, message);
  }

  const aiKey = () => process.env.OPENAI_API_KEY || getSetting(db, 'openaiKey');
  // Changes when the plate or its picture does, so an old picture is never shown with a link.
  const cardKey = (p) => sha(['1', p.number, p.code, p.style, p.picture, p.scene, p.image].join('|')).slice(0, 16);
  const label = (p) => [p.number, p.code].filter(Boolean).join(' ');
  const adminPlate = (p) => ({
    id: p.id, code: p.code, number: p.number, note: p.note, style: p.style, picture: p.picture,
    scene: p.scene, image: p.image, price: p.price, showPrice: !!p.show_price, visible: !!p.visible,
    sold: p.sold_at != null, soldAt: p.sold_at, soldPrice: p.sold_price, createdAt: p.created_at,
  });
  const deskPlate = (p) => withDeal({ ...adminPlate(p), noCard: !interest.cardOf(p) });
  const withDeal = (p) => ({ ...p, auction: market.auctionState(p.id), reserved: !p.sold && !!market.deal(p.id) });
  // What buyers may see: a hidden price, or what a plate sold for, never leaves the server.
  const publicPlate = (p) => {
    const { price, showPrice, visible, soldAt, soldPrice, ...rest } = adminPlate(p);
    return withDeal({ ...rest, price: showPrice ? price : null });
  };
  const message = (m) => ({
    id: m.id, from: m.sender, body: m.body, plateId: m.plate_id, plateLabel: m.plate_label, at: m.created_at, event: eventOf(m),
  });
  // Offers and other steps are messages too. `event` lets the page show them in the reader's language, with an offer's latest state.
  function eventOf(m) {
    if (!m.event) return null;
    const e = JSON.parse(m.event);
    if (e.type !== 'offer') return e;
    const o = get('SELECT o.by, o.status, p.sold_at FROM offers o JOIN plates p ON p.id = o.plate_id WHERE o.id = ?', e.offerId);
    const closed = o?.status === 'open' && (o.sold_at != null || market.deal(m.plate_id) || market.liveAuction(m.plate_id));
    return { ...e, by: m.sender, status: closed || !o ? 'closed' : o.status, sold: o?.sold_at != null };
  }
  const config = () => ({
    shopName: getSetting(db, 'shopName'), currency: getSetting(db, 'currency'),
    ...Object.fromEntries(Object.keys(PAGE_TEXT).map((k) => [k, getSetting(db, k) ?? ''])),
    worth: getSetting(db, 'worth') !== 'off',
    auction: { ...members.rules(), docsOpen: members.docsOpen() },
  });

  function plateInput(b, old) {
    const v = { ...(old ? adminPlate(old) : { style: 'green', picture: 'drawn', scene: 'garage', showPrice: true, visible: true, price: null, sold: false, image: null }), ...b };
    const code = text(v.code, 'Plate letter', 3).toUpperCase();
    const number = text(v.number, 'Plate number', 8, { required: true }).toUpperCase();
    if (!/^[\p{L}\p{N} -]*$/u.test(code + number)) fail(400, 'Use only letters, digits, spaces and dashes on the plate.');
    if (!STYLES.includes(v.style)) fail(400, 'Pick a lettering colour.');
    if (!SCENES.includes(v.scene)) fail(400, 'Pick a scene.');
    if (!['drawn', 'ai', 'upload'].includes(v.picture)) fail(400, 'Pick a picture type.');
    const priceOf = (x) => {
      const n = x === '' || x == null ? null : Number(x);
      if (n !== null && (!Number.isInteger(n) || n < 0 || n > 1e12)) fail(400, 'Price must be a whole number.');
      return n;
    };
    const price = priceOf(v.price);
    let image = null;
    if (v.picture !== 'drawn') {
      image = v.image;
      if (typeof image !== 'string' || !UPLOAD.test(image) || !existsSync(join(dataDir, image))) {
        fail(400, v.picture === 'ai' ? 'Generate the AI picture first.' : 'Add a picture first.');
      }
    }
    for (const k of ['showPrice', 'visible', 'sold']) if (typeof v[k] !== 'boolean') fail(400, `${k} must be true or false.`);
    const twin = get('SELECT id FROM plates WHERE code = ? AND number = ? AND id != ?', code, number, old?.id ?? 0);
    if (twin) fail(409, 'That plate is already listed.');
    if (old && (v.sold || !v.visible || code !== old.code || number !== old.number) && market.liveAuction(old.id)) fail(409, 'This plate is in the auction. Stop the auction first.');
    // A plate that has just sold takes the agreed price, if there was an offer or auction.
    const soldPrice = !v.sold ? null : b.soldPrice !== undefined ? priceOf(b.soldPrice) : old?.sold_at ? old.sold_price : (old && market.deal(old.id)?.price) ?? null;
    return {
      code, number, note: text(v.note, 'Note', 300), style: v.style, picture: v.picture, scene: v.scene, image, price,
      show_price: +v.showPrice, visible: +v.visible, sold_at: v.sold ? (old?.sold_at ?? Date.now()) : null, sold_price: soldPrice,
    };
  }

  async function dropImage(image) {
    if (image && UPLOAD.test(image) && !get('SELECT 1 FROM plates WHERE image = ? UNION SELECT 1 FROM cards WHERE image = ?', image, image)) {
      await unlink(join(dataDir, image)).catch(() => {});
    }
  }

  async function saveImage(buf) {
    const type = imageType(buf);
    if (!type) fail(400, 'Use a JPG, PNG or WebP picture.');
    const image = `/uploads/${randomBytes(16).toString('hex')}.${type}`;
    await writeFile(join(dataDir, image), buf);
    return image;
  }

  const plateOr404 = (id) => get('SELECT * FROM plates WHERE id = ?', +id) ?? fail(404, 'That plate was not found.');
  const buyerOr404 = (id) => get('SELECT * FROM buyers WHERE id = ?', +id) ?? fail(404, 'That chat was not found.');

  function addMessage(buyerId, sender, b) {
    const body = text(b.body, 'Message', 1000, { required: true });
    let plate = null;
    if (b.plateId != null) {
      plate = get('SELECT * FROM plates WHERE id = ?', Number(b.plateId) || 0);
      if (!plate || (sender === 'buyer' && !plate.visible)) fail(404, 'That plate is no longer listed.');
    }
    const { lastInsertRowid } = run(
      'INSERT INTO messages (buyer_id, sender, body, plate_id, plate_label, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      buyerId, sender, body, plate?.id ?? null, plate ? label(plate) : null, Date.now());
    run(`UPDATE buyers SET ${sender}_seen = ? WHERE id = ?`, lastInsertRowid, buyerId);
    alerts.message(lastInsertRowid);
    return message(get('SELECT * FROM messages WHERE id = ?', lastInsertRowid));
  }

  // A step such as an offer, saved in the chat. It leaves unread counts alone, so nobody misses a message because of one.
  function notify(buyerId, sender, event, plate = null) {
    const amount = event.amount == null ? '' : `${event.amount} ${getSetting(db, 'currency')}`;
    const body = {
      want: `Looking for ${event.number}${amount && `, up to ${amount}`}`, match: 'We have a number that fits your request.',
      offer: `Offer: ${amount}`, accepted: `Offer of ${amount} accepted`, refused: `Offer of ${amount} refused`, cancelled: `The deal at ${amount} was cancelled`,
      join: 'I want to bid in the auction.', approved: 'You can bid in the auction now.', declined: 'You can’t bid in this auction.',
      outbid: 'Someone bid more than you.', won: `You won the auction with ${amount}.`, stopped: 'The auction was stopped.', over: `The auction ended at ${amount}.`,
      lapsed: 'The time to pay is over. The plate and the security deposit are lost.', memberApproved: 'Your account is approved. You can bid in the auction now.',
      memberRefused: `Your account was not approved. ${event.reason ?? ''}`.trim(), depositReturned: 'Your security deposit was given back.', depositHeld: 'We are holding your security deposit.',
      newsDrop: `A plate you saved now costs ${amount}.`, newsSoon: 'A plate you saved is going on auction.', newsOpen: 'Bidding is open for a plate you saved.',
    }[event.type];
    const { lastInsertRowid } = run('INSERT INTO messages (buyer_id, sender, body, plate_id, plate_label, event, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      buyerId, sender, body, plate?.id ?? null, plate ? label(plate) : null, JSON.stringify(event), Date.now());
    alerts.message(lastInsertRowid);
  }

  const thread = (id) => all('SELECT * FROM (SELECT * FROM messages WHERE buyer_id = ? ORDER BY id DESC LIMIT 300) ORDER BY id', id).map(message);

  // ---- Routes. `admin: true` needs a signed-in admin. ----
  const routes = [];
  const route = (method, path, handler, opts = {}) =>
    routes.push({ method, re: new RegExp(`^${path.replace(/:id/g, '(\\d+)')}$`), handler, ...opts });
  const alerts = addAlerts({ db, route, get, all, run, fail, limit, deliver });
  const members = addMembers({ alerts, db, dataDir, route, get, all, run, tx, fail, text, limit, phoneNumber, notify, fileType, imageType, send });
  const interest = addInterest({ route, get, all, run, tx, fail, limit, plateOr404, notify, saveImage, dropFile: dropImage, cardKey });
  const market = addMarket({ alerts, interest, members, route, get, all, run, tx, fail, text, limit, plateOr404, buyerOr404, notify });

  route('GET', '/api/config', () => config());
  route('GET', '/api/plates', () =>
    all('SELECT * FROM plates WHERE visible = 1 ORDER BY sold_at IS NOT NULL, id DESC').map(publicPlate));

  route('GET', '/api/chat', ({ buyer }) => {
    if (!buyer) return { name: null, messages: [], unread: 0 };
    const messages = thread(buyer.id);
    return { name: buyer.phone && buyer.city ? buyer.name : null, messages, unread: messages.filter((m) => m.from === 'admin' && m.id > buyer.buyer_seen).length };
  });
  const chatKind = (v) => (v == null || v === '' ? '' : ['buyer', 'seller'].includes(v) ? v : fail(400, 'Choose buyer or seller.'));
  // A buyer gives name, phone and city once, before the first message.
  route('POST', '/api/chat/start', ({ buyer, member, body, ip, cookie }) => {
    const name = text(body.name, 'Name', 60, { required: true });
    const phone = phoneNumber(body.phone);
    const city = text(body.city, 'City', 40, { required: true });
    const kind = chatKind(body.kind);
    if (member) return { name: buyer.name };
    if (buyer) {
      run('UPDATE buyers SET name = ?, phone = ?, city = ?, kind = coalesce(nullif(?, \'\'), kind) WHERE id = ?', name, phone, city, kind, buyer.id);
      return { name };
    }
    limit(`new:${ip}`, 10, 3_600_000, 'Too many new chats from here. Try again later.');
    const t = token();
    run('INSERT INTO buyers (token, name, phone, city, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)', sha(t), name, phone, city, kind, Date.now());
    cookie('buyer', t, 365 * DAY);
    return { name };
  });
  route('POST', '/api/chat', ({ buyer, body, ip }) => {
    limit(`msg:${ip}`, 30, 60_000, 'Slow down a little, then try again.');
    if (!buyer?.phone || !buyer.city) fail(403, 'Enter your name, phone and city first.');
    const kind = chatKind(body.kind);
    const message = addMessage(buyer.id, 'buyer', body);
    if (kind) run('UPDATE buyers SET kind = ? WHERE id = ?', kind, buyer.id);
    return message;
  });
  route('POST', '/api/chat/seen', ({ buyer }) => {
    if (buyer) run('UPDATE buyers SET buyer_seen = (SELECT coalesce(max(id), 0) FROM messages WHERE buyer_id = ?) WHERE id = ?', buyer.id, buyer.id);
    return { ok: true };
  });

  route('GET', '/api/me', ({ admin }) => ({ admin }));
  route('POST', '/api/login', ({ body, ip, cookie }) => {
    limit(`login:${ip}`, 10, 15 * 60_000, 'Too many tries. Wait 15 minutes.');
    const known = checkUsername(db, text(body.username, 'Username', 60));
    if (!checkPassword(db, text(body.password, 'Password', 200)) || !known) fail(401, 'Wrong username or password.');
    hits.delete(`login:${ip}`);
    const t = token();
    run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
    run('INSERT INTO sessions (token, expires_at) VALUES (?, ?)', sha(t), Date.now() + 30 * DAY);
    cookie('admin', t, 30 * DAY);
    return { admin: true };
  });
  route('POST', '/api/logout', ({ cookies, cookie }) => {
    if (cookies.admin) run('DELETE FROM sessions WHERE token = ?', sha(cookies.admin));
    cookie('admin', '', 0);
    return { admin: false };
  });

  const A = { admin: true };
  route('GET', '/api/admin/plates', () => all('SELECT * FROM plates ORDER BY id DESC').map(deskPlate), A);
  route('POST', '/api/admin/plates', ({ body }) => {
    const p = plateInput(body);
    p.created_at = Date.now();
    const keys = Object.keys(p);
    const r = run(`INSERT INTO plates (${keys}) VALUES (${keys.map(() => '?')})`, ...Object.values(p));
    return deskPlate(plateOr404(r.lastInsertRowid));
  }, A);
  route('PATCH', '/api/admin/plates/:id', async ({ body, id }) => {
    const old = plateOr404(id);
    const p = plateInput(body, old);
    run(`UPDATE plates SET ${Object.keys(p).map((k) => `${k} = ?`)} WHERE id = ?`, ...Object.values(p), old.id);
    interest.priceChanged(plateOr404(id));
    if (old.image !== p.image) await dropImage(old.image);
    return deskPlate(plateOr404(id));
  }, A);
  route('DELETE', '/api/admin/plates/:id', async ({ id }) => {
    const old = plateOr404(id);
    if (market.liveAuction(old.id)) fail(409, 'This plate is in the auction. Stop the auction first.');
    const card = get('SELECT image FROM cards WHERE plate_id = ?', old.id);
    run('DELETE FROM plates WHERE id = ?', old.id);
    if (card) await dropImage(card.image);
    await dropImage(old.image);
    return { ok: true };
  }, A);
  route('POST', '/api/admin/upload', async ({ raw }) => ({ image: await saveImage(raw) }), { admin: true, binary: true });
  route('POST', '/api/admin/ai-picture', async ({ body }) => {
    const apiKey = aiKey() || fail(400, 'Add an OpenAI key in Settings to switch on AI pictures.');
    const look = text(body.look, 'Look', 20);
    const idea = text(body.idea, 'Idea', 300);
    let buf;
    try { buf = await paintScene({ apiKey, look, idea }); } catch (e) { fail(502, e.message); }
    return { image: await saveImage(buf) };
  }, A);

  route('GET', '/api/admin/chats', () => all(`
    SELECT b.id, b.name, b.city, b.kind, m.body, m.event, m.sender, coalesce(m.created_at, b.created_at) AS at,
      (SELECT count(*) FROM messages x WHERE x.buyer_id = b.id AND x.sender = 'buyer' AND x.id > b.admin_seen) AS unread
    FROM buyers b LEFT JOIN messages m ON m.id = (SELECT max(id) FROM messages WHERE buyer_id = b.id AND coalesce(event, '') NOT LIKE '{"type":"news%')
    ORDER BY at DESC, m.id DESC LIMIT 200`)
    .map((c) => ({ id: c.id, name: c.name, city: c.city, kind: c.kind, last: c.body, lastEvent: c.event && { ...JSON.parse(c.event), by: c.sender }, lastFrom: c.sender, at: c.at, unread: c.unread })), A);
  route('GET', '/api/admin/chats/:id', ({ id }) => {
    const b = buyerOr404(id);
    return { id: b.id, name: b.name, phone: b.phone, city: b.city, kind: b.kind, messages: thread(b.id) };
  }, A);
  route('POST', '/api/admin/chats/:id', ({ id, body }) => addMessage(buyerOr404(id).id, 'admin', body), A);
  route('POST', '/api/admin/chats/:id/seen', ({ id }) => {
    run('UPDATE buyers SET admin_seen = (SELECT coalesce(max(id), 0) FROM messages WHERE buyer_id = ?) WHERE id = ?', +id, +id);
    return { ok: true };
  }, A);
  route('DELETE', '/api/admin/chats/:id', ({ id }) => {
    const b = buyerOr404(id);
    if (get("SELECT 1 FROM bids JOIN auctions a ON a.id = auction_id WHERE buyer_id = ? AND a.status = 'live'", b.id)) fail(409, 'This person has a bid in the auction. Delete the chat after it ends.');
    if (members.ofBuyer(b.id)) fail(409, 'This chat belongs to a member. Delete the member first.');
    run('DELETE FROM buyers WHERE id = ?', b.id);
    return { ok: true };
  }, A);

  const settings = () => ({ ...config(), aiReady: !!aiKey(), aiFromServer: !!process.env.OPENAI_API_KEY,
    username: getSetting(db, 'username') ?? 'admin', starterLogin: checkPassword(db, 'admin') });
  route('GET', '/api/admin/settings', settings, A);
  route('PUT', '/api/admin/settings', ({ body }) => {
    const next = {
      shopName: text(body.shopName, 'Shop name', 40, { required: true }),
      currency: text(body.currency, 'Currency', 3, { required: true }).toUpperCase(),
    };
    if (!/^[A-Z]{3}$/.test(next.currency)) fail(400, 'Use a 3-letter currency code, such as ILS or USD.');
    for (const [k, max] of Object.entries(PAGE_TEXT)) if (body[k] !== undefined) next[k] = text(body[k], k, max);
    if (next.phone) next.phone = phoneNumber(next.phone);
    if (next.whatsapp) {
      next.whatsapp = phoneNumber(next.whatsapp).replace(/^00/, '+');
      if (!next.whatsapp.startsWith('+')) fail(400, 'Start the WhatsApp number with + and the country code.');
    }
    if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) fail(400, 'Enter a valid email address.');
    if (next.tiktok) {
      const name = next.tiktok.match(/^(?:https:\/\/(?:www\.)?tiktok\.com\/)?@?([\w.]{2,24})\/?(?:\?.*)?$/)?.[1] ?? fail(400, 'Enter a TikTok name such as @numra.');
      next.tiktok = `@${name}`;
    }
    for (const [k, v] of Object.entries(next)) setSetting(db, k, v);
    if (typeof body.worth === 'boolean') setSetting(db, 'worth', body.worth ? 'on' : 'off');
    if (body.removeKey === true) setSetting(db, 'openaiKey', '');
    else if (body.openaiKey) setSetting(db, 'openaiKey', text(body.openaiKey, 'OpenAI key', 300));
    return settings();
  }, A);
  route('GET', '/api/admin/backups', () => {
    const list = listBackups(dataDir), count = (table) => get(`SELECT count(*) AS n FROM ${table}`).n;
    return { last: list[0]?.at ?? null, kept: list.length, ownDisk: onOwnDisk(dataDir), plates: count('plates'), members: count('members'), chats: count('buyers') };
  }, A);
  route('GET', '/api/admin/backup', () => ({ send: (res) => sendZip(dataDir, res) }), A);
  route('POST', '/api/admin/password', ({ body, ip }) => {
    limit(`login:${ip}`, 10, 15 * 60_000, 'Too many tries. Wait 15 minutes.');
    if (!checkPassword(db, text(body.current, 'Current password', 200))) fail(403, 'The current password is wrong.');
    const username = text(body.username, 'Username', 60, { required: true });
    const next = text(body.next, 'New password', 200);
    if (next.length < 10) fail(400, 'Use at least 10 characters for the new password.');
    setLogin(db, username, next);
    alerts.forgetAdmins();
    return { ok: true };
  }, A);

  async function serveFile(root, path, res, cache) {
    const file = resolve(root, `.${path}`);
    if (!file.startsWith(resolve(root) + sep) || !TYPES[extname(file)]) fail(404, 'Not found.');
    const data = await readFile(file).catch(() => fail(404, 'Not found.'));
    res.writeHead(200, { 'content-type': TYPES[extname(file)], 'cache-control': cache });
    res.end(data);
  }

  // The shop page with a title, text and picture for the link previews of WhatsApp and others.
  async function servePage(req, res, plateId) {
    const html = await readFile(join(PUBLIC, 'index.html'), 'utf8');
    const host = /^[\w.:-]+$/.test(req.headers.host ?? '') ? req.headers.host : 'localhost', site = `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${host}`;
    const p = plateId ? get('SELECT * FROM plates WHERE id = ? AND visible = 1', plateId) : null;
    const price = !p ? '' : p.sold_at != null ? 'مباع · Sold' : market.liveAuction(p.id) ? 'في المزاد · On auction' : p.show_price && p.price != null ? `${p.price.toLocaleString('en')} ${getSetting(db, 'currency')}` : 'اسأل عن السعر · Ask for price';
    const card = p && (interest.cardOf(p) ?? (p.picture === 'upload' ? p.image : null));
    const tags = {
      'og:type': 'website', 'og:site_name': 'Numra نمرة', 'og:url': p ? `${site}/?plate=${p.id}` : `${site}/`, 'og:image': `${site}${card ?? '/share.jpg'}`,
      'og:title': p ? `${label(p)} · ${price}` : 'Numra نمرة', 'og:description': p ? 'رقم مميز في متجر نمرة. Special number plate at Numra.' : 'أرقام فلسطينية مميزة. Special Palestinian number plates.',
    };
    const safe = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache' });
    res.end(html.replace('</head>', () => `${Object.entries(tags).map(([k, v]) => `<meta property="${k}" content="${safe(v)}">`).join('\n')}\n<meta name="twitter:card" content="summary_large_image">\n</head>`));
  }

  async function handle(req, res) {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('content-security-policy',
      "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);

    if (!path.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Not allowed.');
      if (path === '/admin') { res.writeHead(302, { location: '/#admin' }); return res.end(); }
      if (UPLOAD.test(path)) return serveFile(dataDir, path, res, 'public, max-age=31536000, immutable');
      if (path === '/' || path === '/index.html') return servePage(req, res, Number(url.searchParams.get('plate')) || 0);
      return serveFile(PUBLIC, path, res, path.startsWith('/fonts/') ? 'public, max-age=31536000' : 'no-cache');
    }

    const match = routes.find((r) => r.method === req.method && r.re.test(path)) ?? fail(404, 'Not found.');
    if (req.method !== 'GET' && req.headers.origin) {
      let host; try { host = new URL(req.headers.origin).host; } catch { /* "null" */ }
      if (host !== req.headers.host) fail(403, 'That request came from another site.');
    }
    const cookies = Object.fromEntries((req.headers.cookie ?? '').split('; ').map((c) => [c.split('=')[0], c.slice(c.indexOf('=') + 1)]));
    const admin = !!cookies.admin && !!get('SELECT 1 FROM sessions WHERE token = ? AND expires_at > ?', sha(cookies.admin), Date.now());
    if (match.admin && !admin) fail(401, 'Please sign in.');

    let raw, body = {};
    if (req.method !== 'GET') {
      raw = await readBody(req, match.binary ? 10_000_000 : 50_000);
      if (!match.binary && raw.length) {
        if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'Send JSON.');
        try { body = JSON.parse(raw); } catch { fail(400, 'That was not valid JSON.'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Send a JSON object.');
      }
    }
    market.settle();
    const setCookies = [];
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    // On Fly.io the last X-Forwarded-For entry is the app's own address, so use Fly's header there.
    const forwarded = trustProxy && (process.env.FLY_APP_NAME ? req.headers['fly-client-ip'] : req.headers['x-forwarded-for']?.split(',').pop().trim());
    const member = members.memberOf(cookies.member);
    const out = await match.handler({
      id: path.match(match.re)[1], body, origin: `${secure ? 'https' : 'http'}://${req.headers.host}`, raw, admin, cookies,
      ip: forwarded || req.socket.remoteAddress,
      member,
      buyer: member ? get('SELECT * FROM buyers WHERE id = ?', member.buyer_id) : cookies.buyer ? get('SELECT * FROM buyers WHERE token = ?', sha(cookies.buyer)) : undefined,
      cookie: (n, v, ms) => setCookies.push(`${n}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${ms / 1000}${secure}`),
    });
    if (setCookies.length) res.setHeader('set-cookie', setCookies);
    if (out.send) return out.send(res);
    if (out.file) {
      res.writeHead(200, { 'content-type': out.type, 'cache-control': 'no-store', 'content-disposition': `${out.type === 'application/pdf' ? 'attachment' : 'inline'}; filename="${out.name}"` });
      return res.end(out.file);
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(out));
  }

  const server = createServer((req, res) => handle(req, res).catch((e) => {
    const status = e.status ?? (e instanceof URIError ? 400 : 500);
    if (status === 500) console.error(e);
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { 'content-type': 'application/json', ...(status === 413 && { connection: 'close' }) });
    res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong. Try again.' : e.message }));
  }));
  // Closes auctions on time even when nobody is visiting.
  const clock = setInterval(() => { try { market.settle(); } catch (e) { console.error(e); } }, 15_000);
  clock.unref();
  const copies = setInterval(() => autoBackup(dataDir), 3_600_000);
  copies.unref();
  server.on('close', () => { clearInterval(clock); clearInterval(copies); db.close(); });
  return { server, db };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server, db } = createApp({ dataDir: resolve(process.env.DATA_DIR || './data'), trustProxy: process.env.TRUST_PROXY === '1' });
  const reset = process.argv.includes('--reset-password');
  if (reset || !getSetting(db, 'password')) {
    const username = process.env.ADMIN_USERNAME || 'admin';
    setLogin(db, username, process.env.ADMIN_PASSWORD || 'admin');
    console.log(process.env.ADMIN_PASSWORD ? `Admin username: ${username}. The password is the one in ADMIN_PASSWORD.`
      : `Admin username: ${username}, password: admin\nChange them in Admin > Settings before the portal goes online.`);
  }
  if (reset) process.exit(0);
  const port = +(process.env.PORT || 5000);
  server.listen(port, () => console.log(`Portal: http://localhost:${port}\nAdmin:  http://localhost:${port}/admin`));
}
