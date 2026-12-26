// What people like: favorites, visit counts and the picture shown with a shared link.
const DAY = 86_400_000;

export function addInterest({ route, get, all, run, tx, fail, limit, plateOr404, notify, saveImage, dropFile, cardKey }) {
  const A = { admin: true };
  const today = (back = 0) => new Date(Date.now() - back * DAY).toISOString().slice(0, 10);

  // ---- Favorites ----
  const shownPrice = (p) => (p.show_price && p.visible && p.sold_at == null ? p.price : null);
  route('GET', '/api/favs', ({ buyer }) => (buyer ? all('SELECT plate_id FROM favs WHERE buyer_id = ?', buyer.id).map((f) => f.plate_id) : []));
  route('PUT', '/api/favs/:id', ({ buyer, id }) => {
    if (!buyer?.phone || !buyer.city) fail(403, 'Enter your name, phone and city first.');
    const p = plateOr404(id);
    if (!p.visible) fail(404, 'That plate is no longer listed.');
    if (get('SELECT count(*) AS n FROM favs WHERE buyer_id = ?', buyer.id).n >= 200) fail(409, 'You have 200 favorites already. Remove one first.');
    run('INSERT INTO favs (buyer_id, plate_id, told_price, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', buyer.id, p.id, shownPrice(p), Date.now());
    return { ok: true };
  });
  route('DELETE', '/api/favs/:id', ({ buyer, id }) => {
    if (buyer) run('DELETE FROM favs WHERE buyer_id = ? AND plate_id = ?', buyer.id, +id);
    return { ok: true };
  });

  // Tells people about a lower price. Each hears of a price only once, even if it goes up and down again.
  function priceChanged(p) {
    const price = shownPrice(p);
    if (price == null) return;
    for (const f of all('SELECT * FROM favs WHERE plate_id = ?', p.id)) {
      if (f.told_price != null && price >= f.told_price) continue;
      run('UPDATE favs SET told_price = ? WHERE buyer_id = ? AND plate_id = ?', price, f.buyer_id, p.id);
      if (f.told_price != null) notify(f.buyer_id, 'admin', { type: 'newsDrop', amount: price }, p);
    }
  }
  const fans = (plateId) => all('SELECT * FROM favs WHERE plate_id = ?', plateId);
  function auctionPlanned(a, p) {
    for (const f of fans(p.id)) notify(f.buyer_id, 'admin', { type: 'newsSoon', startsAt: a.starts_at }, p);
  }
  function auctionOpened() {
    for (const f of all(`SELECT f.*, a.id AS auction FROM favs f JOIN auctions a ON a.plate_id = f.plate_id
      WHERE a.status = 'live' AND coalesce(a.starts_at, a.created_at) <= ? AND f.created_at < coalesce(a.starts_at, a.created_at) AND f.told_auction < a.id`, Date.now())) {
      tx(() => {
        run('UPDATE favs SET told_auction = ? WHERE buyer_id = ? AND plate_id = ?', f.auction, f.buyer_id, f.plate_id);
        notify(f.buyer_id, 'admin', { type: 'newsOpen' }, plateOr404(f.plate_id));
      });
    }
  }

  // ---- What visitors look at. Only totals per day are kept, nothing about the visitor. ----
  function count(kind, key) {
    if (!get('SELECT 1 FROM counts WHERE day = ? AND kind = ? AND key = ?', today(), kind, key) && get('SELECT count(*) AS n FROM counts WHERE day = ?', today()).n >= 3000) return;
    run('INSERT INTO counts (day, kind, key, n) VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', today(), kind, key);
  }
  const once = (key, max, ms) => { try { limit(key, max, ms, ''); return true; } catch { return false; } };
  route('POST', '/api/seen', ({ body, admin, ip }) => {
    const p = !admin && get('SELECT id FROM plates WHERE id = ? AND visible = 1', Number(body.plateId) || 0);
    if (p && once(`view:${ip}:${p.id}`, 1, DAY / 4) && once(`views:${ip}`, 100, 3_600_000)) count('view', String(p.id));
    return { ok: true };
  });
  route('POST', '/api/searched', ({ body, admin, ip }) => {
    const q = String(body.q ?? '').replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).toUpperCase().replace(/[^A-Z\d]/g, '');
    if (!admin && /^(?=.*\d.*\d).{2,8}$/.test(q) && once(`find:${ip}:${q}`, 1, DAY / 4) && once(`finds:${ip}`, 40, 3_600_000)) count('search', q);
    return { ok: true };
  });
  route('GET', '/api/admin/insights', () => {
    run('DELETE FROM counts WHERE day < ?', today(180));
    const top = (kind) => all('SELECT key, sum(n) AS n FROM counts WHERE kind = ? AND day > ? GROUP BY key ORDER BY n DESC, key LIMIT 200', kind, today(30));
    const plates = all('SELECT * FROM plates'), byId = new Map(plates.map((p) => [String(p.id), p]));
    const saves = Object.fromEntries(all('SELECT plate_id, count(*) AS n FROM favs GROUP BY plate_id').map((f) => [f.plate_id, f.n]));
    const open = plates.filter((p) => p.visible && p.sold_at == null).map((p) => [p.number + p.code, p.code + p.number].map((x) => x.replace(/[^\p{L}\p{N}]/gu, '')));
    return {
      views: top('view').filter((v) => byId.has(v.key)).slice(0, 6).map((v) => ({ plateId: +v.key, n: v.n, saves: saves[v.key] ?? 0 })),
      searches: top('search').slice(0, 6).map((s) => ({ q: s.key, n: s.n, listed: open.some((names) => names.some((x) => x.includes(s.key))) })),
      saves,
    };
  }, A);

  // ---- The picture shown with a shared link. The admin's browser draws it, because the server can't. ----
  route('POST', '/api/admin/plates/:id/card', async ({ id, raw }) => {
    const image = await saveImage(raw), p = get('SELECT * FROM plates WHERE id = ?', +id), old = get('SELECT image FROM cards WHERE plate_id = ?', +id);
    if (!p) { await dropFile(image); fail(404, 'That plate was not found.'); }
    run('INSERT INTO cards (plate_id, key, image) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET key = excluded.key, image = excluded.image', p.id, cardKey(p), image);
    if (old) await dropFile(old.image);
    return { ok: true };
  }, { admin: true, binary: true });
  const cardOf = (p) => get('SELECT image FROM cards WHERE plate_id = ? AND key = ?', p.id, cardKey(p))?.image ?? null;

  return { priceChanged, auctionPlanned, auctionOpened, cardOf };
}
