// Stands in for the server in the online preview. Data stays in this browser only.
(() => {
  const KEY = 'numra-demo-5', now = Date.now();
  const P = (id, number, code, scene, price, o = {}) => ({ id, code, number, note: '', style: 'green', scene, picture: 'drawn', image: null, price, showPrice: true, visible: true, sold: false, createdAt: now, ...o });
  const ago = (listed, sold) => ({ createdAt: now - listed * 864e5, ...(sold != null && { sold: true, soldAt: now - sold * 864e5 }) });
  let db = {
    config: { shopName: 'Numra', currency: 'ILS', aboutEn: '', aboutAr: '', phone: '', whatsapp: '', email: '', tiktok: '', address: '' }, next: 100, seen: { buyer: 0, admin: 0 }, admin: false, name: null, phone: '', city: '', kind: '', messages: [], offers: [], wants: [{ id: 1, number: '777', code: '', budget: 25000, toldPlate: null, who: 'Lina', city: 'Nablus' }],
    auction: { id: 1, plateId: 13, startPrice: 20000, step: 500, endsAt: now + 2.2 * 864e5, terms: '', status: 'live', me: null, bids: [[1, 20000, 30], [2, 21000, 22], [1, 22500, 9], [3, 23000, 2]].map(([who, amount, h], i) => ({ id: i + 1, who, amount, at: now - h * 36e5 })) }, past: [],
    plates: [P(13, '77777', 'H', 'garage', null, ago(1)), P(12, '90999', 'H', 'garage', 24000, ago(3)), P(11, '22422', 'H', 'fog', 18000, ago(6)), P(10, '33733', 'M', 'night', 21000, ago(9)), P(9, '80888', 'H', 'sunset', 23000, { showPrice: false, ...ago(12) }),
      P(8, '11118', 'H', 'studio', 16500, ago(17)), P(7, '22292', 'A', 'day', 15000, ago(20)), P(6, '99993', 'H', 'fog', 17500, ago(26, 4)), P(5, '70777', 'H', 'garage', 22000, ago(31)),
      P(4, '50555', 'H', 'sunset', 19000, ago(38, 15)), P(2, '88088', 'M', 'night', 27500, ago(110, 74)), P(1, '10001', 'A', 'day', 32000, ago(150, 101)), P(3, '60666', 'H', 'studio', 20000, { visible: false, ...ago(40) })],
  };
  try { db = JSON.parse(localStorage.getItem(KEY)) || db; } catch { /* storage is off */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* too big or off */ } };
  const no = (m) => { throw new Error(m); };
  const lastId = () => db.messages.at(-1)?.id ?? 0;
  const say = (from, b) => {
    const p = db.plates.find((x) => x.id === b.plateId);
    const m = { id: db.next++, from, body: b.body.trim(), plateId: p?.id ?? null, plateLabel: p ? [p.number, p.code].filter(Boolean).join(' ') : null, at: Date.now() };
    db.messages.push(m); db.seen[from] = m.id; return m;
  };
  const unread = (who) => db.messages.filter((m) => m.from !== who && m.id > db.seen[who]).length;
  const deal = (id) => db.offers.find((o) => o.plateId === id && o.status === 'accepted') ?? db.past.find((a) => a.plateId === id && a.status === 'ended' && a.finalPrice != null && { amount: a.finalPrice });
  const live = (id) => db.auction?.plateId === id;
  const withDeal = (p) => ({ ...p, auction: live(p.id), reserved: !p.sold && !!deal(p.id) });
  const step = (from, event, plateId = null) => { const seen = { ...db.seen }; const m = say(from, { body: event.type, plateId }); m.event = event; db.seen = seen; };
  const shown = () => db.messages.map((m) => {
    if (m.event?.type !== 'offer') return m;
    const o = db.offers.find((x) => x.id === m.event.offerId), p = db.plates.find((x) => x.id === m.plateId);
    return { ...m, event: { ...m.event, by: m.from, status: !p || (o.status === 'open' && (p.sold || deal(p.id) || live(p.id))) ? 'closed' : o.status, sold: p?.sold } };
  });
  const free = (id) => { const p = db.plates.find((x) => x.id === id); if (!p || p.sold) no('This plate is already sold.'); if (live(id)) no('This plate is in the auction.'); if (deal(id)) no('This plate is reserved for another buyer.'); return p; };
  const offer = (by, plateId, amount) => { const o = { id: db.next++, by, plateId, amount, status: 'open' }; db.offers.push(o); step(by, { type: 'offer', offerId: o.id, amount }, plateId); };
  function answerOffer(who, id, b) {
    const o = db.offers.find((x) => x.id === id);
    if (b.action === 'cancel') { o.status = 'cancelled'; step('admin', { type: 'cancelled', amount: o.amount }, o.plateId); return {}; }
    if (o.status !== 'open' || o.by === who) no('This offer was already answered.');
    if (b.action !== 'refuse') free(o.plateId);
    o.status = { accept: 'accepted', refuse: 'refused', counter: 'countered' }[b.action];
    if (b.action === 'counter') offer(who, o.plateId, b.amount); else step(who, { type: o.status, amount: o.amount }, o.plateId);
    return {};
  }
  const wantFits = (w, p) => p.visible && !p.sold && !live(p.id) && !deal(p.id) && (!w.code || w.code === p.code) && new RegExp(w.number.replace(/\?/g, '.')).test(p.number);
  const topOf = (a) => a.bids.at(-1);
  const bid = (a, who, amount) => { a.bids.push({ id: db.next++, who, amount, at: Date.now() }); a.endsAt = Math.max(a.endsAt, Date.now() + 12e4); };
  // Ends an auction on time, and lets a made-up bidder answer a visitor's bid once in a while.
  function tick() {
    const a = db.auction, top = a && topOf(a);
    if (!a) return;
    if (a.endsAt <= Date.now()) {
      Object.assign(a, { status: 'ended', finalPrice: top?.amount ?? null, winnerId: top ? (top.who === 'me' ? 1 : 100 + top.who) : null });
      db.past.unshift(a); db.auction = null;
      if (top?.who === 'me') step('admin', { type: 'won', amount: top.amount }, a.plateId);
    } else if (top?.who === 'me' && Date.now() - top.at > 9000 && a.bids.filter((x) => x.who === 'me').length < 3) { bid(a, 2, top.amount + a.step); step('admin', { type: 'outbid' }, a.plateId); }
  }
  const seenAuction = () => {
    const a = db.auction ?? db.past.find((x) => x.status === 'ended'), top = a && topOf(a);
    if (!a) return {};
    const order = [...new Set(a.bids.map((b) => b.who))];
    return { ...a, now: Date.now(), live: a.status === 'live', top: top?.amount ?? null, next: top ? top.amount + a.step : a.startPrice, bidCount: a.bids.length, bids: a.bids.slice(-8).reverse().map((b) => ({ ...b, who: order.indexOf(b.who) + 1, mine: b.who === 'me' })) };
  };
  const NAMES = ['Lina', 'Omar', 'Sami'];
  const deskAuction = (a) => ({ ...a, now: Date.now(), top: topOf(a)?.amount ?? null, bidders: [...(a.me ? [{ id: 1, status: a.me, name: db.name, phone: db.phone, city: db.city, best: a.bids.findLast((b) => b.who === 'me')?.amount ?? null }] : []),
    ...[...new Set(a.bids.map((b) => b.who))].filter((w) => w !== 'me').map((w) => ({ id: 100 + w, status: 'approved', name: NAMES[w - 1], phone: '0590000000', city: 'Ramallah', best: a.bids.findLast((b) => b.who === w).amount }))].sort((x, y) => (y.best ?? 0) - (x.best ?? 0)) });
  const settings = () => ({ ...db.config, aiReady: false, aiNote: 'AI pictures are off in this preview. In the real portal, you add an OpenAI key in Settings to switch them on.' });
  function check(b, old) {
    const p = { ...old, ...b };
    p.code = (p.code || '').trim().toUpperCase(); p.number = (p.number || '').trim().toUpperCase();
    if (old && live(old.id) && (p.sold || !p.visible)) no('This plate is in the auction. Stop the auction first.');
    p.soldPrice = !p.sold ? null : b.soldPrice !== undefined ? b.soldPrice : old?.sold ? old.soldPrice : (old && deal(old.id)?.amount) ?? null;
    p.soldAt = p.sold ? p.soldAt ?? Date.now() : null;
    if (!p.number) no('Plate number is required.');
    if (!/^[\p{L}\p{N} -]*$/u.test(p.code + p.number)) no('Use only letters, digits, spaces and dashes on the plate.');
    if (p.picture !== 'drawn' && !p.image) no(p.picture === 'ai' ? 'Generate the AI picture first.' : 'Add a picture first.');
    if (db.plates.some((x) => x.id !== p.id && x.code === p.code && x.number === p.number)) no('That plate is already listed.');
    return p;
  }
  async function answer(method, path, b = {}) {
    const id = +path.match(/\/(\d+)/)?.[1], key = `${method} ${path.replace(/\/\d+/, '/:id')}`;
    tick();
    switch (key) {
      case 'GET /api/auction': return seenAuction();
      case 'POST /api/auction/:id/join': db.auction.me ??= 'pending'; step('buyer', { type: 'join' }, db.auction.plateId); return seenAuction();
      case 'POST /api/auction/:id/bid': if (!db.auction) no('This auction has ended.'); if (b.amount < seenAuction().next) no('Someone just bid. Check the new lowest bid and try again.'); bid(db.auction, 'me', b.amount); return seenAuction();
      case 'POST /api/offers': free(b.plateId); db.offers.forEach((o) => { if (o.plateId === b.plateId && o.status === 'open') o.status = 'replaced'; }); offer('buyer', b.plateId, b.amount); return {};
      case 'POST /api/offers/:id': return answerOffer('buyer', id, b);
      case 'POST /api/admin/offers/:id': return answerOffer('admin', id, b);
      case 'GET /api/wants': return db.wants.filter((w) => !w.who);
      case 'POST /api/wants': {
        const number = b.number.replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[*؟xX]/g, '?').replace(/[ -]/g, '');
        if (!/^[\d?]*\d[\d?]*$/.test(number)) no('Use digits, and ? for any digit.');
        db.wants.unshift({ id: db.next++, number, code: b.code, budget: b.budget, at: Date.now(), toldPlate: null }); step('buyer', { type: 'want', number: [number, b.code].filter(Boolean).join(' '), amount: b.budget }); return {};
      }
      case 'DELETE /api/wants/:id': case 'DELETE /api/admin/wants/:id': db.wants = db.wants.filter((w) => w.id !== id); return {};
      case 'GET /api/admin/wants': return db.wants.map((w) => ({ at: now, ...w, buyerId: 1, name: w.who ?? db.name, city: w.city ?? db.city, matches: db.plates.filter((p) => wantFits(w, p)).map((p) => p.id) }));
      case 'POST /api/admin/wants/:id/tell': { const w = db.wants.find((x) => x.id === id); w.toldPlate = b.plateId; if (!w.who) step('admin', { type: 'match' }, b.plateId); return {}; }
      case 'GET /api/admin/auctions': return [db.auction, ...db.past].filter(Boolean).map(deskAuction);
      case 'POST /api/admin/auctions': if (db.auction) no('An auction is already running.'); if (!b.startPrice || !b.step) no('Enter an amount in whole numbers.'); if (!(b.endsAt > Date.now() + 3e5)) no('Pick an end time between 5 minutes and 60 days from now.'); free(b.plateId); db.auction = { id: db.next++, ...b, status: 'live', me: null, bids: [] }; return {};
      case 'POST /api/admin/auctions/:id/cancel': { const a = db.auction?.id === id ? db.auction : db.past.find((x) => x.id === id); a.status = 'cancelled'; if (a === db.auction) { db.past.unshift(a); db.auction = null; } if (a.me) step('admin', { type: 'stopped' }, a.plateId); return {}; }
      case 'POST /api/admin/auctions/:id/bidder': { const a = db.auction; if (b.buyerId === 1) { a.me = b.status; step('admin', { type: b.status === 'approved' ? 'approved' : 'declined' }, a.plateId); } if (b.status === 'refused') a.bids = a.bids.filter((x) => x.who !== (b.buyerId === 1 ? 'me' : b.buyerId - 100)); return {}; }
      case 'GET /api/config': return db.config;
      case 'GET /api/me': return { admin: db.admin };
      case 'POST /api/login': if (b.username.trim().toLowerCase() !== 'admin' || b.password !== 'admin') no('Wrong username or password.'); db.admin = true; return {};
      case 'POST /api/logout': db.admin = false; return {};
      case 'GET /api/plates': return db.plates.filter((p) => p.visible).map((p) => withDeal({ ...p, soldPrice: undefined, price: p.showPrice ? p.price : null }));
      case 'GET /api/chat': return { name: db.name, messages: shown(), unread: unread('buyer') };
      case 'POST /api/chat': db.kind = b.kind || db.kind; return say('buyer', b);
      case 'POST /api/chat/start': if (!/^\+?[\d٠-٩]{7,15}$/.test(b.phone.replace(/[\s().-]/g, ''))) no('Enter a valid phone number.'); Object.assign(db, { name: b.name.trim(), phone: b.phone.trim(), city: b.city.trim(), kind: b.kind || '' }); return {};
      case 'POST /api/chat/seen': db.seen.buyer = lastId(); return {};
      case 'GET /api/admin/plates': return db.plates.map(withDeal);
      case 'POST /api/admin/plates': { const p = check({ ...b, createdAt: Date.now() }); p.id = db.next++; db.plates.unshift(p); return p; }
      case 'PATCH /api/admin/plates/:id': { const i = db.plates.findIndex((p) => p.id === id); return db.plates[i] = check(b, db.plates[i]); }
      case 'DELETE /api/admin/plates/:id': db.plates = db.plates.filter((p) => p.id !== id); return {};
      case 'POST /api/admin/upload': return { image: await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }) };
      case 'GET /api/admin/chats': { const m = db.messages.at(-1); return db.name ? [{ id: 1, name: db.name, city: db.city, kind: db.kind, last: m?.body, lastEvent: m?.event && { ...m.event, by: m.from }, lastFrom: m?.from, at: m?.at, unread: unread('admin') }] : []; }
      case 'GET /api/admin/chats/:id': return { id: 1, name: db.name, phone: db.phone, city: db.city, kind: db.kind, messages: shown() };
      case 'POST /api/admin/chats/:id': return say('admin', b);
      case 'POST /api/admin/chats/:id/seen': db.seen.admin = lastId(); return {};
      case 'DELETE /api/admin/chats/:id': db.messages = []; db.name = null; db.phone = db.city = db.kind = ''; return {};
      case 'GET /api/admin/settings': return settings();
      case 'PUT /api/admin/settings': db.config = { ...b, openaiKey: undefined, shopName: b.shopName.trim() || no('Shop name is required.'), currency: /^[a-z]{3}$/i.test(b.currency) ? b.currency.toUpperCase() : no('Use a 3-letter currency code, such as ILS or USD.') }; return settings();
      default: return no('That isn’t part of the preview.');
    }
  }
  window.NoorApi = { demo: true, call: async (...a) => { const r = structuredClone(await answer(...a) ?? {}); save(); return r; } };

  const bar = document.createElement('nav');
  bar.id = 'demo';
  bar.innerHTML = '<div class="in"><span>Preview معاينة. Made-up prices. Admin sign-in: admin / admin</span><a href="#plates">Buyer مشتري</a><a href="#admin">Admin إدارة</a></div>';
  document.body.prepend(bar);
})();
