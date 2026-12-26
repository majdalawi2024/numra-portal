// Number requests, offers and the auction. Buyers never see each other's names or phone numbers.
const DAY = 86_400_000;
const MAX = 1e12;

export function addMarket({ members, route, get, all, run, tx, fail, text, limit, plateOr404, buyerOr404, notify, alerts, interest }) {
  const A = { admin: true };
  const amountOf = (v) => (Number.isInteger(v) && v > 0 && v <= MAX ? v : fail(400, 'Enter an amount in whole numbers.'));
  const known = (buyer) => (buyer?.phone && buyer.city ? buyer : fail(403, 'Enter your name, phone and city first.'));
  const oneOf = (v, list) => (list.includes(v) ? v : fail(400, 'Choose one of the options.'));

  // ---- What is happening to a plate ----
  // 'live' covers an auction from the moment it is planned. Until `starts_at` it is upcoming, and its plate is already off direct sale.
  const startOf = (a) => a.starts_at ?? a.created_at;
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
  // Bidders are numbered in the order they first bid.
  const bidderOrder = (id) => [...new Set(all('SELECT buyer_id FROM bids WHERE auction_id = ? ORDER BY id', id).map((b) => b.buyer_id))];
  const topBid = (id) => get('SELECT * FROM bids WHERE auction_id = ? ORDER BY amount DESC LIMIT 1', id);
  const nextBid = (a, top) => (top ? top.amount + a.step : a.start_price);

  // Closes auctions whose time is up. Runs before every request, so a sleeping server catches up when it wakes.
  function settle() {
    interest.auctionOpened();
    for (const a of all("SELECT * FROM auctions WHERE status = 'live' AND ends_at <= ?", Date.now())) {
      tx(() => {
        const top = topBid(a.id), plate = plateOr404(a.plate_id), payBy = top ? Date.now() + members.rules().payDays * DAY : null;
        run("UPDATE auctions SET status = 'ended', winner_id = ?, final_price = ?, pay_by = ? WHERE id = ?", top?.buyer_id ?? null, top?.amount ?? null, payBy, a.id);
        if (!top) return;
        notify(top.buyer_id, 'admin', { type: 'won', amount: top.amount, payBy }, plate);
        const order = bidderOrder(a.id);
        for (const b of order) if (b !== top.buyer_id) notify(b, 'admin', { type: 'over', amount: top.amount, who: order.indexOf(top.buyer_id) + 1 }, plate);
        const m = members.ofBuyer(top.buyer_id), number = `${plate.number} ${plate.code}`.trim(), date = new Date(payBy).toISOString().slice(0, 10);
        members.email(m, 'مبروك، فزت بالمزاد | You won the Numra auction', `مبروك! فزت بالرقم ${number} بمبلغ ${top.amount}. آخر موعد للدفع والاستلام: ${date}. التأمين ليس جزءًا من السعر.`,
          `Congratulations! You won ${number} with ${top.amount}. Pay and collect it by ${date}. Your security deposit is not part of the price.`);
      });
    }
    // The winner did not pay in time: the deposit is lost, and the admin decides what happens to the plate.
    for (const a of all("SELECT a.* FROM auctions a JOIN plates p ON p.id = a.plate_id WHERE a.status = 'ended' AND a.pay_by <= ? AND a.lapsed_at IS NULL AND p.sold_at IS NULL", Date.now())) {
      tx(() => {
        run('UPDATE auctions SET lapsed_at = ? WHERE id = ?', Date.now(), a.id);
        run("UPDATE members SET deposit = 'lost' WHERE buyer_id = ? AND deposit IN ('held', 'asked')", a.winner_id);
        if (a.winner_id) notify(a.winner_id, 'admin', { type: 'lapsed' }, plateOr404(a.plate_id));
      });
    }
  }

  const isOut = (id, buyerId) => !!get("SELECT 1 FROM bidders WHERE auction_id = ? AND buyer_id = ? AND status = 'refused'", id, buyerId);
  function publicAuction(a, buyer) {
    const bids = all('SELECT * FROM bids WHERE auction_id = ? ORDER BY id', a.id);
    const order = bidderOrder(a.id);
    const top = bids.at(-1);
    return {
      id: a.id, plateId: a.plate_id, startPrice: a.start_price, step: a.step, startsAt: startOf(a), endsAt: a.ends_at, terms: a.terms,
      live: a.status === 'live' && startOf(a) <= Date.now(), upcoming: a.status === 'live' && startOf(a) > Date.now(), payBy: a.pay_by, winner: a.winner_id ? order.indexOf(a.winner_id) + 1 : null, top: top?.amount ?? null, next: nextBid(a, top), bidCount: bids.length,
      bids: bids.slice(-8).reverse().map((b) => ({ id: b.id, who: order.indexOf(b.buyer_id) + 1, mine: b.buyer_id === buyer?.id, amount: b.amount, at: b.created_at })),
      me: buyer && isOut(a.id, buyer.id) ? 'out' : members.standing(buyer && members.ofBuyer(buyer.id)),
    };
  }
  // Running first, then upcoming, then winners of the last 7 days.
  route('GET', '/api/auctions', ({ buyer }) => {
    const now = Date.now();
    const rows = all(`SELECT a.* FROM auctions a JOIN plates p ON p.id = a.plate_id AND p.visible = 1
      WHERE a.status = 'live' OR (a.status = 'ended' AND a.winner_id IS NOT NULL AND a.lapsed_at IS NULL AND a.ends_at > ?) ORDER BY a.ends_at`, now - 7 * DAY);
    const rank = (a) => (a.status !== 'live' ? 2 : startOf(a) > now ? 1 : 0);
    return { now, list: rows.sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? startOf(a) - startOf(b) : rank(a) ? b.ends_at - a.ends_at : 0)).map((a) => publicAuction(a, buyer)) };
  });
  const running = (id) => {
    const a = get('SELECT * FROM auctions WHERE id = ?', +id) ?? fail(404, 'Not found.');
    if (a.status !== 'live' || a.ends_at <= Date.now()) fail(409, 'This auction has ended.');
    if (startOf(a) > Date.now()) fail(409, 'This auction hasn’t started yet.');
    return a;
  };
  route('POST', '/api/auction/:id/bid', ({ buyer, member, id, body }) => {
    if (!member) fail(401, 'Please sign in.');
    limit(`bid:${buyer.id}`, 30, 60_000, 'Slow down a little, then try again.');
    const amount = amountOf(body.amount);
    // The checks and the write happen in one locked step, so two bids can never both win the same turn.
    return tx(() => {
      const a = running(id);
      if (members.standing(member) !== 'approved' || isOut(a.id, buyer.id)) fail(403, 'Only approved members with a security deposit can bid.');
      const top = topBid(a.id);
      if (top?.buyer_id === buyer.id) fail(409, 'You already have the highest bid.');
      if (amount < nextBid(a, top)) fail(409, 'Someone just bid. Check the new lowest bid and try again.');
      const now = Date.now();
      run('INSERT INTO bids (auction_id, buyer_id, amount, created_at) VALUES (?, ?, ?, ?)', a.id, buyer.id, amount, now);
      const extra = members.rules().extendMinutes * 60_000;
      alerts.bid(`${plateOr404(a.plate_id).number} ${plateOr404(a.plate_id).code}`.trim(), amount);
      if (a.ends_at - now < extra) run('UPDATE auctions SET ends_at = ? WHERE id = ?', now + extra, a.id);
      // One notice until it is read, however fast the bidding goes.
      if (top && !get(`SELECT 1 FROM messages m JOIN buyers b ON b.id = m.buyer_id WHERE m.buyer_id = ? AND m.id > b.buyer_seen AND m.event LIKE '{"type":"outbid"%'`, top.buyer_id)) {
        notify(top.buyer_id, 'admin', { type: 'outbid' }, plateOr404(a.plate_id));
      }
      return publicAuction(get('SELECT * FROM auctions WHERE id = ?', a.id), buyer);
    });
  });

  const adminAuction = (a) => ({
    id: a.id, plateId: a.plate_id, startPrice: a.start_price, step: a.step, startsAt: startOf(a), endsAt: a.ends_at, terms: a.terms, status: a.status, upcoming: a.status === 'live' && startOf(a) > Date.now(), now: Date.now(),
    finalPrice: a.final_price, winnerId: a.winner_id, top: topBid(a.id)?.amount ?? null,
    payBy: a.pay_by, lapsed: a.lapsed_at != null || (a.status === 'ended' && a.pay_by == null), winnerNumber: a.winner_id ? bidderOrder(a.id).indexOf(a.winner_id) + 1 : null,
    bidders: all(`SELECT b.id, b.name, b.phone, b.city, coalesce(r.status, 'approved') AS status,
      (SELECT max(amount) FROM bids WHERE auction_id = a.id AND buyer_id = b.id) AS best
      FROM auctions a JOIN buyers b LEFT JOIN bidders r ON r.auction_id = a.id AND r.buyer_id = b.id
      WHERE a.id = ? AND (r.status = 'refused' OR EXISTS (SELECT 1 FROM bids WHERE auction_id = a.id AND buyer_id = b.id)) ORDER BY best IS NULL, best DESC`, a.id),
  });
  const auctionOr404 = (id) => get('SELECT * FROM auctions WHERE id = ?', +id) ?? fail(404, 'Not found.');
  route('GET', '/api/admin/auctions', () => all("SELECT * FROM auctions ORDER BY status = 'live' DESC, id DESC LIMIT 60").map(adminAuction), A);
  const MINUTE = 60_000;
  // A start in the past, or none, means now.
  function dates(body) {
    const now = Date.now(), ends = body.endsAt;
    const starts = body.startsAt == null ? now : Number.isInteger(body.startsAt) && body.startsAt <= now + 60 * DAY ? Math.max(body.startsAt, now) : fail(400, 'Pick a start time in the next 60 days.');
    if (!Number.isInteger(ends) || ends < starts + 5 * MINUTE || ends > starts + 60 * DAY) fail(400, 'Pick an end time between 5 minutes and 60 days after the start.');
    return { starts, ends };
  }
  route('POST', '/api/admin/auctions', ({ body }) => {
    const plate = freeToSell(plateOr404(body.plateId));
    if (!plate.visible) fail(409, 'Show this plate in the shop first.');
    const start = amountOf(body.startPrice), step = amountOf(body.step);
    const { starts, ends } = dates(body);
    const terms = text(body.terms, 'Rules', 500);
    return tx(() => {
      run("UPDATE offers SET status = 'replaced' WHERE plate_id = ? AND status = 'open'", plate.id);
      const { lastInsertRowid } = run('INSERT INTO auctions (plate_id, start_price, step, starts_at, ends_at, terms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', plate.id, start, step, starts, ends, terms, Date.now());
      if (starts > Date.now()) interest.auctionPlanned({ starts_at: starts }, plate);
      return adminAuction(auctionOr404(lastInsertRowid));
    });
  }, A);
  // Before the start everything can change. Once bidding is open, only a later end is fair to the bidders.
  route('PUT', '/api/admin/auctions/:id', ({ id, body }) => tx(() => {
    const a = auctionOr404(id);
    if (a.status !== 'live' || a.ends_at <= Date.now()) fail(409, 'This auction has ended.');
    if (startOf(a) > Date.now()) {
      const { starts, ends } = dates(body);
      run('UPDATE auctions SET start_price = ?, step = ?, starts_at = ?, ends_at = ?, terms = ? WHERE id = ?', amountOf(body.startPrice), amountOf(body.step), starts, ends, text(body.terms, 'Rules', 500), a.id);
    } else {
      if (!Number.isInteger(body.endsAt) || body.endsAt < a.ends_at || body.endsAt > Date.now() + 60 * DAY) fail(400, 'Bidding is open, so the end can only move later.');
      run('UPDATE auctions SET ends_at = ? WHERE id = ?', body.endsAt, a.id);
    }
    return adminAuction(auctionOr404(id));
  }), A);
  // Stops a running auction, or frees a plate whose winner did not buy it.
  route('POST', '/api/admin/auctions/:id/cancel', ({ id }) => {
    const a = auctionOr404(id);
    if (!['live', 'ended'].includes(a.status)) fail(409, 'This auction has ended.');
    if (a.status === 'ended' && a.pay_by != null && a.lapsed_at == null) fail(409, 'The winner still has time to pay.');
    const plate = plateOr404(a.plate_id);
    if (plate.sold_at != null) fail(409, 'This plate is already sold.');
    return tx(() => {
      run("UPDATE auctions SET status = 'cancelled' WHERE id = ?", a.id);
      const told = a.status === 'live' ? bidderOrder(a.id) : [];
      for (const b of told) notify(b, 'admin', { type: 'stopped' }, plate);
      return adminAuction(auctionOr404(id));
    });
  }, A);
  route('POST', '/api/admin/auctions/:id/bidder', ({ id, body }) => {
    const a = running(id);
    const status = oneOf(body.status, ['approved', 'refused']);
    const buyer = buyerOr404(body.buyerId);
    return tx(() => {
      if (isOut(a.id, buyer.id) === (status === 'refused')) fail(409, 'Nothing changed.');
      run('INSERT INTO bidders (auction_id, buyer_id, status, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET status = excluded.status', a.id, buyer.id, status, Date.now());
      if (status === 'refused') run('DELETE FROM bids WHERE auction_id = ? AND buyer_id = ?', a.id, buyer.id);
      notify(buyer.id, 'admin', { type: status === 'approved' ? 'approved' : 'declined' }, plateOr404(a.plate_id));
      return adminAuction(a);
    });
  }, A);

  const auctionState = (plateId) => { const a = liveAuction(plateId); return !!a && (startOf(a) > Date.now() ? 'upcoming' : 'live'); };
  return { settle, deal, liveAuction, auctionState };
}
