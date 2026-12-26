// Number requests, offers and the auction. Buyers never see each other's names or phone numbers.
const LAST_MINUTES = 2 * 60_000; // A bid this close to the end moves the end back by the same time.
const DAY = 86_400_000;
const MAX = 1e12;

export function addMarket({ route, get, all, run, tx, fail, text, limit, plateOr404, buyerOr404, notify }) {
  const A = { admin: true };
  const amountOf = (v) => (Number.isInteger(v) && v > 0 && v <= MAX ? v : fail(400, 'Enter an amount in whole numbers.'));
  const known = (buyer) => (buyer?.phone && buyer.city ? buyer : fail(403, 'Enter your name, phone and city first.'));
  const oneOf = (v, list) => (list.includes(v) ? v : fail(400, 'Choose one of the options.'));

  // ---- What is happening to a plate ----
  const liveAuction = (plateId) => get("SELECT * FROM auctions WHERE plate_id = ? AND status = 'live'", plateId);
  // The agreed sale, if there is one: an accepted offer or a won auction.
  const deal = (plateId) =>
    get("SELECT amount AS price, buyer_id AS buyerId FROM offers WHERE plate_id = ? AND status = 'accepted'", plateId)
    ?? get("SELECT final_price AS price, winner_id AS buyerId FROM auctions WHERE plate_id = ? AND status = 'ended' AND final_price IS NOT NULL ORDER BY id DESC LIMIT 1", plateId);
  const freeToSell = (p) => {
    if (p.sold_at != null) fail(409, 'This plate is already sold.');
    if (liveAuction(p.id)) fail(409, 'This plate is in the auction.');
    if (deal(p.id)) fail(409, 'This plate is reserved for another buyer.');
    return p;
  };

  // ---- Requests: "find me this number" ----
  const fits = (want, p) => (!want.code || want.code === p.code)
    && new RegExp(want.number.replace(/\?/g, '.'), 'u').test(p.number.replace(/[ -]/g, ''));
  const onSale = () => all('SELECT * FROM plates WHERE visible = 1 AND sold_at IS NULL ORDER BY id DESC')
    .filter((p) => !liveAuction(p.id) && !deal(p.id));

  route('GET', '/api/wants', ({ buyer }) => (buyer
    ? all('SELECT id, number, code, budget FROM wants WHERE buyer_id = ? ORDER BY id DESC', buyer.id) : []));
  route('POST', '/api/wants', ({ buyer, body }) => {
    known(buyer);
    limit(`want:${buyer.id}`, 10, 3_600_000, 'Slow down a little, then try again.');
    const number = text(body.number, 'Number', 8, { required: true })
      .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[*؟xX]/g, '?').replace(/[ -]/g, '');
    if (!/^[\d?]*\d[\d?]*$/.test(number)) fail(400, 'Use digits, and ? for any digit.');
    const code = text(body.code, 'Letter', 3).toUpperCase();
    if (!/^\p{L}*$/u.test(code)) fail(400, 'The letter can only be a letter.');
    const budget = body.budget == null || body.budget === '' ? null : amountOf(body.budget);
    if (get('SELECT count(*) AS n FROM wants WHERE buyer_id = ?', buyer.id).n >= 10) fail(409, 'You have 10 requests already. Remove one first.');
    if (get('SELECT 1 FROM wants WHERE buyer_id = ? AND number = ? AND code = ?', buyer.id, number, code)) fail(409, 'You already asked for this number.');
    return tx(() => {
      const { lastInsertRowid: id } = run('INSERT INTO wants (buyer_id, number, code, budget, created_at) VALUES (?, ?, ?, ?, ?)', buyer.id, number, code, budget, Date.now());
      notify(buyer.id, 'buyer', { type: 'want', number: [number, code].filter(Boolean).join(' '), amount: budget });
      return { id: Number(id) };
    });
  });
  route('DELETE', '/api/wants/:id', ({ buyer, id }) => {
    if (!buyer || !run('DELETE FROM wants WHERE id = ? AND buyer_id = ?', +id, buyer.id).changes) fail(404, 'Not found.');
    return { ok: true };
  });

  route('GET', '/api/admin/wants', () => {
    const plates = onSale();
    return all('SELECT w.*, b.name, b.city FROM wants w JOIN buyers b ON b.id = w.buyer_id ORDER BY w.id DESC').map((w) => ({
      id: w.id, number: w.number, code: w.code, budget: w.budget, at: w.created_at, buyerId: w.buyer_id, name: w.name, city: w.city,
      toldPlate: w.told_plate, matches: plates.filter((p) => fits(w, p)).map((p) => p.id),
    }));
  }, A);
  route('POST', '/api/admin/wants/:id/tell', ({ id, body }) => {
    const w = get('SELECT * FROM wants WHERE id = ?', +id) ?? fail(404, 'Not found.');
    const p = freeToSell(plateOr404(body.plateId));
    if (!p.visible) fail(409, 'Show this plate in the shop first.');
    return tx(() => {
      run('UPDATE wants SET told_plate = ? WHERE id = ?', p.id, w.id);
      notify(w.buyer_id, 'admin', { type: 'match' }, p);
      return { ok: true };
    });
  }, A);
  route('DELETE', '/api/admin/wants/:id', ({ id }) => {
    if (!run('DELETE FROM wants WHERE id = ?', +id).changes) fail(404, 'Not found.');
    return { ok: true };
  }, A);

  // ---- Offers ----
  function makeOffer(buyerId, plate, by, amount) {
    const { lastInsertRowid } = run('INSERT INTO offers (buyer_id, plate_id, amount, by, created_at) VALUES (?, ?, ?, ?, ?)', buyerId, plate.id, amount, by, Date.now());
    notify(buyerId, by, { type: 'offer', offerId: Number(lastInsertRowid), amount }, plate);
    return { id: Number(lastInsertRowid) };
  }
  // `who` answers an offer the other side made.
  function answerOffer(o, who, body) {
    const action = oneOf(body.action, ['accept', 'refuse', 'counter']);
    if (o.status !== 'open' || o.by === who) fail(409, 'This offer was already answered.');
    const plate = plateOr404(o.plate_id);
    if (action !== 'refuse') freeToSell(plate);
    const amount = action === 'counter' ? amountOf(body.amount) : o.amount;
    return tx(() => {
      run('UPDATE offers SET status = ? WHERE id = ?', { accept: 'accepted', refuse: 'refused', counter: 'countered' }[action], o.id);
      if (action === 'counter') return makeOffer(o.buyer_id, plate, who, amount);
      notify(o.buyer_id, who, { type: action === 'accept' ? 'accepted' : 'refused', amount }, plate);
      return { ok: true };
    });
  }
  route('POST', '/api/offers', ({ buyer, body }) => {
    known(buyer);
    limit(`offer:${buyer.id}`, 20, 3_600_000, 'Slow down a little, then try again.');
    const plate = get('SELECT * FROM plates WHERE id = ? AND visible = 1', Number(body.plateId) || 0) ?? fail(404, 'That plate is no longer listed.');
    freeToSell(plate);
    const amount = amountOf(body.amount);
    return tx(() => {
      run("UPDATE offers SET status = 'replaced' WHERE buyer_id = ? AND plate_id = ? AND status = 'open'", buyer.id, plate.id);
      return makeOffer(buyer.id, plate, 'buyer', amount);
    });
  });
  route('POST', '/api/offers/:id', ({ buyer, id, body }) => {
    known(buyer);
    limit(`offer:${buyer.id}`, 20, 3_600_000, 'Slow down a little, then try again.');
    return answerOffer(get('SELECT * FROM offers WHERE id = ? AND buyer_id = ?', +id, buyer.id) ?? fail(404, 'Not found.'), 'buyer', body);
  });
  route('POST', '/api/admin/offers/:id', ({ id, body }) => {
    const o = get('SELECT * FROM offers WHERE id = ?', +id) ?? fail(404, 'Not found.');
    if (body.action !== 'cancel') return answerOffer(o, 'admin', body);
    if (o.status !== 'accepted') fail(409, 'This offer was already answered.');
    const plate = plateOr404(o.plate_id);
    if (plate.sold_at != null) fail(409, 'This plate is already sold.');
    return tx(() => {
      run("UPDATE offers SET status = 'cancelled' WHERE id = ?", o.id);
      notify(o.buyer_id, 'admin', { type: 'cancelled', amount: o.amount }, plate);
      return { ok: true };
    });
  }, A);

  // ---- Auction ----
  const topBid = (id) => get('SELECT * FROM bids WHERE auction_id = ? ORDER BY amount DESC LIMIT 1', id);
  const nextBid = (a, top) => (top ? top.amount + a.step : a.start_price);

  // Closes auctions whose time is up. Runs before every request, so a sleeping server catches up when it wakes.
  function settle() {
    for (const a of all("SELECT * FROM auctions WHERE status = 'live' AND ends_at <= ?", Date.now())) {
      tx(() => {
        const top = topBid(a.id);
        run("UPDATE auctions SET status = 'ended', winner_id = ?, final_price = ? WHERE id = ?", top?.buyer_id ?? null, top?.amount ?? null, a.id);
        if (top) notify(top.buyer_id, 'admin', { type: 'won', amount: top.amount }, plateOr404(a.plate_id));
      });
    }
  }

  // Bidders are numbered in the order they first bid.
  function publicAuction(a, buyer) {
    const bids = all('SELECT * FROM bids WHERE auction_id = ? ORDER BY id', a.id);
    const order = [...new Set(bids.map((b) => b.buyer_id))];
    const top = bids.at(-1);
    return {
      id: a.id, plateId: a.plate_id, startPrice: a.start_price, step: a.step, endsAt: a.ends_at, terms: a.terms, now: Date.now(),
      live: a.status === 'live', top: top?.amount ?? null, next: nextBid(a, top), bidCount: bids.length,
      bids: bids.slice(-8).reverse().map((b) => ({ id: b.id, who: order.indexOf(b.buyer_id) + 1, mine: b.buyer_id === buyer?.id, amount: b.amount, at: b.created_at })),
      me: (buyer && get('SELECT status FROM bidders WHERE auction_id = ? AND buyer_id = ?', a.id, buyer.id)?.status) ?? null,
    };
  }
  route('GET', '/api/auction', ({ buyer }) => {
    const a = get(`SELECT a.* FROM auctions a JOIN plates p ON p.id = a.plate_id AND p.visible = 1
      WHERE a.status = 'live' OR (a.status = 'ended' AND a.ends_at > ?) ORDER BY a.status = 'live' DESC, a.id DESC LIMIT 1`, Date.now() - 2 * DAY);
    return a ? publicAuction(a, buyer) : {};
  });
  const running = (id) => {
    const a = get('SELECT * FROM auctions WHERE id = ?', +id) ?? fail(404, 'Not found.');
    if (a.status !== 'live' || a.ends_at <= Date.now()) fail(409, 'This auction has ended.');
    return a;
  };
  route('POST', '/api/auction/:id/join', ({ buyer, id }) => {
    known(buyer);
    const a = running(id);
    if (get('SELECT 1 FROM bidders WHERE auction_id = ? AND buyer_id = ?', a.id, buyer.id)) return publicAuction(a, buyer);
    tx(() => {
      run('INSERT INTO bidders (auction_id, buyer_id, created_at) VALUES (?, ?, ?)', a.id, buyer.id, Date.now());
      notify(buyer.id, 'buyer', { type: 'join' }, plateOr404(a.plate_id));
    });
    return publicAuction(a, buyer);
  });
  route('POST', '/api/auction/:id/bid', ({ buyer, id, body }) => {
    known(buyer);
    limit(`bid:${buyer.id}`, 30, 60_000, 'Slow down a little, then try again.');
    const amount = amountOf(body.amount);
    // The checks and the write happen in one locked step, so two bids can never both win the same turn.
    return tx(() => {
      const a = running(id);
      if (get('SELECT status FROM bidders WHERE auction_id = ? AND buyer_id = ?', a.id, buyer.id)?.status !== 'approved') fail(403, 'The shop has to approve you before you can bid.');
      const top = topBid(a.id);
      if (top?.buyer_id === buyer.id) fail(409, 'You already have the highest bid.');
      if (amount < nextBid(a, top)) fail(409, 'Someone just bid. Check the new lowest bid and try again.');
      const now = Date.now();
      run('INSERT INTO bids (auction_id, buyer_id, amount, created_at) VALUES (?, ?, ?, ?)', a.id, buyer.id, amount, now);
      if (a.ends_at - now < LAST_MINUTES) run('UPDATE auctions SET ends_at = ? WHERE id = ?', now + LAST_MINUTES, a.id);
      // One notice until it is read, however fast the bidding goes.
      if (top && !get(`SELECT 1 FROM messages m JOIN buyers b ON b.id = m.buyer_id WHERE m.buyer_id = ? AND m.id > b.buyer_seen AND m.event LIKE '{"type":"outbid"%'`, top.buyer_id)) {
        notify(top.buyer_id, 'admin', { type: 'outbid' }, plateOr404(a.plate_id));
      }
      return publicAuction(get('SELECT * FROM auctions WHERE id = ?', a.id), buyer);
    });
  });

  const adminAuction = (a) => ({
    id: a.id, plateId: a.plate_id, startPrice: a.start_price, step: a.step, endsAt: a.ends_at, terms: a.terms, status: a.status, now: Date.now(),
    finalPrice: a.final_price, winnerId: a.winner_id, top: topBid(a.id)?.amount ?? null,
    bidders: all(`SELECT r.buyer_id AS id, r.status, b.name, b.phone, b.city,
      (SELECT max(amount) FROM bids WHERE auction_id = r.auction_id AND buyer_id = r.buyer_id) AS best
      FROM bidders r JOIN buyers b ON b.id = r.buyer_id WHERE r.auction_id = ? ORDER BY best IS NULL, best DESC, r.created_at`, a.id),
  });
  const auctionOr404 = (id) => get('SELECT * FROM auctions WHERE id = ?', +id) ?? fail(404, 'Not found.');
  route('GET', '/api/admin/auctions', () => all('SELECT * FROM auctions ORDER BY id DESC LIMIT 30').map(adminAuction), A);
  route('POST', '/api/admin/auctions', ({ body }) => {
    const plate = freeToSell(plateOr404(body.plateId));
    if (!plate.visible) fail(409, 'Show this plate in the shop first.');
    if (get("SELECT 1 FROM auctions WHERE status = 'live'")) fail(409, 'An auction is already running.');
    const start = amountOf(body.startPrice), step = amountOf(body.step);
    const ends = body.endsAt;
    if (!Number.isInteger(ends) || ends < Date.now() + 5 * 60_000 || ends > Date.now() + 60 * DAY) fail(400, 'Pick an end time between 5 minutes and 60 days from now.');
    const terms = text(body.terms, 'Rules', 500);
    return tx(() => {
      run("UPDATE offers SET status = 'replaced' WHERE plate_id = ? AND status = 'open'", plate.id);
      const { lastInsertRowid } = run('INSERT INTO auctions (plate_id, start_price, step, ends_at, terms, created_at) VALUES (?, ?, ?, ?, ?, ?)', plate.id, start, step, ends, terms, Date.now());
      return adminAuction(auctionOr404(lastInsertRowid));
    });
  }, A);
  // Stops a running auction, or frees a plate whose winner did not buy it.
  route('POST', '/api/admin/auctions/:id/cancel', ({ id }) => {
    const a = auctionOr404(id);
    if (!['live', 'ended'].includes(a.status)) fail(409, 'This auction has ended.');
    const plate = plateOr404(a.plate_id);
    if (plate.sold_at != null) fail(409, 'This plate is already sold.');
    return tx(() => {
      run("UPDATE auctions SET status = 'cancelled' WHERE id = ?", a.id);
      const told = a.status === 'live' ? all("SELECT buyer_id FROM bidders WHERE auction_id = ? AND status != 'refused'", a.id).map((b) => b.buyer_id) : [a.winner_id].filter(Boolean);
      for (const b of told) notify(b, 'admin', { type: 'stopped' }, plate);
      return adminAuction(auctionOr404(id));
    });
  }, A);
  route('POST', '/api/admin/auctions/:id/bidder', ({ id, body }) => {
    const a = running(id);
    const status = oneOf(body.status, ['approved', 'refused']);
    const buyer = buyerOr404(body.buyerId);
    return tx(() => {
      if (!run('UPDATE bidders SET status = ? WHERE auction_id = ? AND buyer_id = ? AND status != ?', status, a.id, buyer.id, status).changes) fail(409, 'Nothing changed.');
      if (status === 'refused') run('DELETE FROM bids WHERE auction_id = ? AND buyer_id = ?', a.id, buyer.id);
      notify(buyer.id, 'admin', { type: status === 'approved' ? 'approved' : 'declined' }, plateOr404(a.plate_id));
      return adminAuction(a);
    });
  }, A);

  return { settle, deal, liveAuction };
}
