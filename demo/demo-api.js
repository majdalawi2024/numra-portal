// Stands in for the server in the online preview. Data stays in this browser only.
(() => {
  const KEY = 'numra-demo-9', now = Date.now();
  const P = (id, number, code, scene, price, o = {}) => ({ id, code, number, note: '', style: 'green', scene, picture: 'drawn', image: null, price, showPrice: true, visible: true, sold: false, createdAt: now, ...o });
  const ago = (listed, sold) => ({ createdAt: now - listed * 864e5, ...(sold != null && { sold: true, soldAt: now - sold * 864e5 }) });
  let db = {
    config: { shopName: 'Numra', currency: 'ILS', aboutEn: '', aboutAr: '', phone: '', whatsapp: '', email: '', tiktok: '', address: '', worth: true, auction: { depositAmount: 1000, payDays: 14, extendMinutes: 2, depositInfo: '', termsEn: '', termsAr: '', docsOpen: true } }, next: 100, seen: { buyer: 0, admin: 0 }, admin: false, name: null, phone: '', city: '', kind: '', messages: [], offers: [], wants: [{ id: 1, number: '777', code: '', budget: 25000, toldPlate: null, who: 'Lina', city: 'Nablus' }],
    auctions: [{ id: 1, plateId: 13, startPrice: 20000, step: 500, startsAt: now - 30 * 36e5, endsAt: now + 2.2 * 864e5, terms: '', status: 'live', bids: [[1, 20000, 30], [2, 21000, 22], [1, 22500, 9], [3, 23000, 2]].map(([who, amount, h], i) => ({ id: i + 1, who, amount, at: now - h * 36e5 })) },
      { id: 3, plateId: 11, startPrice: 12000, step: 500, startsAt: now + 3 * 864e5, endsAt: now + 10 * 864e5, terms: '', status: 'live', bids: [] },
      { id: 2, plateId: 5, startPrice: 15000, step: 500, startsAt: now - 12 * 864e5, endsAt: now - 5 * 864e5, payBy: now + 9 * 864e5, terms: '', status: 'ended', finalPrice: 21500, winnerId: 102, bids: [{ id: 1, who: 1, amount: 21000, at: now - 5.1 * 864e5 }, { id: 2, who: 2, amount: 21500, at: now - 5.05 * 864e5 }] }],
    member: null, signedIn: false, favs: [], seen30: { 13: 412, 12: 288, 9: 231, 11: 140, 8: 96, 7: 61 }, typed30: { 777: 94, 1995: 71, 90999: 52, 2000: 38, 313: 27, 88: 19 },
    people: [['Lina', 'Example', 'lina77', 'Nablus', 'approved', 'held'], ['Omar', 'Example', 'omar_x', 'Ramallah', 'approved', 'held'], ['Sami', 'Example', 'sami9', 'Hebron', 'approved', 'held'], ['Rana', 'Example', 'rana55', 'Jenin', 'pending', 'none']].map(([firstName, lastName, username, city, status, deposit], i) => ({ id: 101 + i, buyerId: 101 + i, firstName, lastName, username, city, status, deposit, email: `${username}@example.com`, address: 'Main Street 1', mobile: '0590000000', phone: '', reason: '', hasId: true, hasDeposit: true, depositAmount: deposit === 'held' ? 1000 : null, help: i === 2 ? 'password' : '', createdAt: now - (3 + i) * 864e5, termsAt: now - (3 + i) * 864e5 })),
    plates: [P(13, '77777', 'H', 'garage', null, ago(1)), P(12, '90999', 'H', 'garage', 24000, ago(3)), P(11, '22422', 'H', 'fog', 18000, ago(6)), P(10, '33733', 'M', 'night', 21000, ago(9)), P(9, '80888', 'H', 'sunset', 23000, { showPrice: false, ...ago(12) }),
      P(8, '11118', 'H', 'studio', 16500, ago(17)), P(7, '22292', 'A', 'day', 15000, ago(20)), P(6, '99993', 'H', 'fog', 17500, ago(26, 4)), P(5, '70777', 'H', 'garage', 22000, ago(31)),
      P(4, '50555', 'H', 'sunset', 19000, ago(38, 15)), P(2, '88088', 'M', 'night', 27500, ago(110, 74)), P(1, '10001', 'A', 'day', 32000, ago(150, 101)), P(3, '60666', 'H', 'studio', 20000, { visible: false, ...ago(40) })],
  };
  try { db = JSON.parse(localStorage.getItem(KEY)) || db; } catch { /* storage is off */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* too big or off */ } };
  const asUrl = (file) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(file); });
  const no = (m) => { throw new Error(m); };
  const lastId = () => db.messages.at(-1)?.id ?? 0;
  const say = (from, b) => {
    const p = db.plates.find((x) => x.id === b.plateId);
    const m = { id: db.next++, from, body: b.body.trim(), plateId: p?.id ?? null, plateLabel: p ? [p.number, p.code].filter(Boolean).join(' ') : null, at: Date.now() };
    db.messages.push(m); db.seen[from] = m.id; return m;
  };
  const unread = (who) => db.messages.filter((m) => m.from !== who && m.id > db.seen[who]).length;
  const deal = (id) => db.offers.find((o) => o.plateId === id && o.status === 'accepted') ?? db.auctions.find((a) => a.plateId === id && a.status === 'ended' && a.finalPrice != null && { amount: a.finalPrice });
  const live = (id) => db.auctions.find((a) => a.plateId === id && a.status === 'live');
  const soon = (a) => a.status === 'live' && a.startsAt > Date.now();
  const open = (id) => db.auctions.find((a) => a.id === id && a.status === 'live') ?? no('This auction has ended.');
  const withDeal = (p) => ({ ...p, auction: live(p.id) ? (soon(live(p.id)) ? 'upcoming' : 'live') : false, reserved: !p.sold && !!deal(p.id) });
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
    for (const a of db.auctions.filter((x) => x.status === 'live')) {
      const top = topOf(a);
      if (a.endsAt <= Date.now()) {
        Object.assign(a, { status: 'ended', payBy: top ? a.endsAt + db.config.auction.payDays * 864e5 : null, finalPrice: top?.amount ?? null, winnerId: top ? (top.who === 'me' ? 1 : 100 + top.who) : null });
        if (top?.who === 'me') step('admin', { type: 'won', amount: top.amount, payBy: a.payBy }, a.plateId);
      } else if (top?.who === 'me' && Date.now() - top.at > 9000 && a.bids.filter((x) => x.who === 'me').length < 3) { bid(a, 2, top.amount + a.step); step('admin', { type: 'outbid' }, a.plateId); }
    }
  }
  const standing = (m) => (!m ? 'guest' : m.status === 'refused' ? 'refused' : m.status === 'pending' ? (m.hasId && m.hasDeposit ? 'pending' : 'papers') : m.deposit !== 'held' ? 'deposit' : 'approved');
  let face = null; // The profile picture stays in memory only.
  const mine = () => (db.signedIn && db.member ? { ...db.member, picture: face, standing: standing(db.member), wins: db.auctions.filter((a) => a.winnerId === 1 && a.status === 'ended').map((a) => { const p = db.plates.find((x) => x.id === a.plateId); return { plateId: a.plateId, price: a.finalPrice, payBy: a.payBy, number: p?.number, code: p?.code, sold: !!p?.sold, lapsed: !!a.lapsed }; }) } : null);
  const person = (id) => (id === 1 ? db.member : db.people.find((m) => m.id === id)) ?? no('That member was not found.');
  const people = () => [db.member, ...db.people].filter(Boolean).map((m) => ({ ...m, picture: m.id === 1 ? face : null, standing: standing(m), wins: [], bidding: db.auctions.some((a) => a.status === 'live' && a.bids.some((b) => b.who === (m.id === 1 ? 'me' : m.id - 100))), owes: db.auctions.filter((a) => a.winnerId === m.id && a.status === 'ended' && !a.lapsed).length })).sort((a, b) => (b.standing === 'pending' || !!b.help) - (a.standing === 'pending' || !!a.help));
  const DETAILS = ['firstName', 'lastName', 'address', 'city', 'mobile', 'phone'];
  const named = (m) => Object.assign(db, { name: `${m.firstName} ${m.lastName}`, phone: m.mobile, city: m.city });
  const seenAuction = (a) => {
    const top = topOf(a), order = [...new Set(a.bids.map((b) => b.who))];
    return { ...a, me: db.signedIn ? (a.out ? 'out' : standing(db.member)) : 'guest', winner: a.status === 'ended' && top ? order.indexOf(top.who) + 1 : null, live: a.status === 'live' && !soon(a), upcoming: soon(a), top: top?.amount ?? null, next: top ? top.amount + a.step : a.startPrice, bidCount: a.bids.length, bids: a.bids.slice(-8).reverse().map((b) => ({ ...b, who: order.indexOf(b.who) + 1, mine: b.who === 'me' })) };
  };
  const seenAuctions = () => ({ now: Date.now(), list: [
    ...db.auctions.filter((a) => a.status === 'live' && !soon(a)).sort((a, b) => a.endsAt - b.endsAt), ...db.auctions.filter(soon).sort((a, b) => a.startsAt - b.startsAt),
    ...db.auctions.filter((a) => a.status === 'ended' && !a.lapsed && topOf(a) && a.endsAt > Date.now() - 7 * 864e5)].map(seenAuction) });
  function checkAuction(b) {
    if (!b.startPrice || !b.step) no('Enter an amount in whole numbers.');
    const startsAt = Math.max(b.startsAt ?? 0, Date.now());
    if (!(b.endsAt >= startsAt + 3e5 && b.endsAt <= startsAt + 60 * 864e5)) no('Pick an end time between 5 minutes and 60 days after the start.');
    return { startPrice: b.startPrice, step: b.step, terms: b.terms, startsAt, endsAt: b.endsAt };
  }
  const NAMES = ['Lina', 'Omar', 'Sami'];
  const deskAuction = (a) => ({ ...a, upcoming: soon(a), now: Date.now(), top: topOf(a)?.amount ?? null, bidders: [...(a.bids.some((b) => b.who === 'me') || a.out ? [{ id: 1, status: a.out ? 'refused' : 'approved', name: db.name, phone: db.phone, city: db.city, best: a.bids.findLast((b) => b.who === 'me')?.amount ?? null }] : []),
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
      case 'GET /api/auctions': return seenAuctions();
      case 'POST /api/auction/:id/bid': { const a = open(id), seen = seenAuction(a); if (soon(a)) no('This auction hasn’t started yet.'); if (seen.me !== 'approved') no('Only approved members with a security deposit can bid.'); if (b.amount < seen.next) no('Someone just bid. Check the new lowest bid and try again.'); bid(a, 'me', b.amount); return seenAuction(a); }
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
      case 'GET /api/admin/auctions': return [...db.auctions].sort((a, b) => (b.status === 'live') - (a.status === 'live')).map(deskAuction);
      case 'POST /api/admin/auctions': { free(b.plateId); const a = { id: db.next++, plateId: b.plateId, ...checkAuction(b), status: 'live', bids: [] }; db.auctions.unshift(a); if (db.name && db.favs.includes(a.plateId)) step('admin', soon(a) ? { type: 'newsSoon', startsAt: a.startsAt } : { type: 'newsOpen' }, a.plateId); return deskAuction(a); }
      case 'PUT /api/admin/auctions/:id': { const a = open(id); if (soon(a)) Object.assign(a, checkAuction(b)); else if (b.endsAt >= a.endsAt) a.endsAt = b.endsAt; else no('Bidding is open, so the end can only move later.'); return deskAuction(a); }
      case 'POST /api/admin/auctions/:id/cancel': { const a = db.auctions.find((x) => x.id === id); if (a.status === 'live' && a.bids.some((x) => x.who === 'me')) step('admin', { type: 'stopped' }, a.plateId); a.status = 'cancelled'; return {}; }
      case 'POST /api/admin/auctions/:id/bidder': { const a = open(id); if (b.buyerId === 1) { a.out = b.status !== 'approved'; step('admin', { type: b.status === 'approved' ? 'approved' : 'declined' }, a.plateId); } if (b.status === 'refused') a.bids = a.bids.filter((x) => x.who !== (b.buyerId === 1 ? 'me' : b.buyerId - 100)); return {}; }
      case 'GET /api/member': return { member: mine() };
      case 'GET /api/member/payment': return db.payment ?? { bankName: 'Example Bank', bankHolder: 'Example name', bankNumber: 'PS00 EXAMPLE 0000', walletName: 'Example Wallet', walletHolder: 'Example name', walletNumber: '000 000 0000' };
      case 'POST /api/member/register': {
        for (const k of DETAILS.slice(0, 5)) if (!b[k]?.trim()) no('Something went wrong. Try again.');
        db.member = { id: 1, buyerId: 1, username: b.username, email: b.email, status: 'pending', deposit: 'none', depositAmount: null, reason: '', help: '', hasId: false, hasDeposit: false, createdAt: Date.now(), termsAt: Date.now(), ...Object.fromEntries(DETAILS.map((k) => [k, b[k]])) };
        db.signedIn = true; named(b); return { member: mine() };
      }
      // Nothing typed or chosen as a password or document is kept in the preview.
      case 'POST /api/member/login': if (!db.member || ![db.member.username, db.member.email].some((x) => x.toLowerCase() === b.login.trim().toLowerCase())) no('Wrong username or password.'); db.signedIn = true; return { member: mine() };
      case 'POST /api/member/logout': db.signedIn = false; return {};
      case 'PUT /api/member': Object.assign(db.member, b, { status: 'pending', reason: '' }); named(b); return { member: mine() };
      case 'POST /api/member/terms': case 'POST /api/member/password': return { member: mine() };
      case 'POST /api/member/picture': face = await asUrl(b); return { member: mine() };
      case 'DELETE /api/member/picture': face = null; return { member: mine() };
      case 'POST /api/member/files/id': db.member.hasId = true; db.member.status = 'pending'; return { member: mine() };
      case 'POST /api/member/files/deposit': db.member.hasDeposit = true; db.member.status = 'pending'; return { member: mine() };
      case 'POST /api/member/deposit-back': db.member.deposit = 'asked'; return { member: mine() };
      case 'POST /api/member/forgot': if (db.member && [db.member.username, db.member.email].some((x) => x.toLowerCase() === b.who.trim().toLowerCase())) db.member.help = b.what; return { byMail: false };
      case 'POST /api/member/reset': return { username: db.member?.username ?? '' };
      case 'GET /api/admin/members': return people();
      case 'GET /api/admin/members/waiting': return { n: people().filter((m) => m.standing === 'pending' || m.deposit === 'asked' || m.help).length };
      case 'POST /api/admin/members/:id/decide': { const m = person(id); Object.assign(m, b.approve ? { status: 'approved', reason: '', deposit: 'held', depositAmount: db.config.auction.depositAmount } : { status: 'refused', reason: b.reason }); if (id === 1) step('admin', { type: b.approve ? 'memberApproved' : 'memberRefused', reason: b.reason }); return {}; }
      case 'POST /api/admin/members/:id/deposit': {
        const m = person(id); m.deposit = b.to;
        if (b.to === 'returned') { db.auctions.forEach((a) => { if (a.status === 'live') a.bids = a.bids.filter((x) => x.who !== (id === 1 ? 'me' : id - 100)); }); db.auctions.forEach((a) => { if (a.winnerId === id && a.status === 'ended') a.lapsed = true; }); }
        if (id === 1) step('admin', { type: b.to === 'returned' ? 'depositReturned' : 'depositHeld' }); return {};
      }
      case 'POST /api/admin/members/:id/reset': person(id).help = ''; return { token: 'preview', byMail: false, username: person(id).username, mobile: person(id).mobile };
      case 'POST /api/admin/members/:id/helped': person(id).help = ''; return {};
      case 'DELETE /api/admin/members/:id': if (id === 1) { db.member = null; db.signedIn = false; } else db.people = db.people.filter((m) => m.id !== id); return {};
      case 'GET /api/admin/auction-settings': return { ...await answer('GET', '/api/member/payment'), ...db.config.auction };
      case 'PUT /api/admin/auction-settings': for (const [k, v] of Object.entries(b)) { if (/^(bank|wallet)/.test(k)) (db.payment ??= {})[k] = v; else db.config.auction[k] = v; } return db.config.auction;
      case 'GET /api/config': return db.config;
      case 'GET /api/favs': return db.name ? db.favs : [];
      case 'PUT /api/favs/:id': db.favs = [...new Set([...db.favs, id])]; return {};
      case 'DELETE /api/favs/:id': db.favs = db.favs.filter((x) => x !== id); return {};
      case 'POST /api/seen': db.seen30[b.plateId] = (db.seen30[b.plateId] ?? 0) + 1; return {};
      case 'POST /api/searched': db.typed30[b.q] = (db.typed30[b.q] ?? 0) + 1; return {};
      case 'GET /api/admin/insights': {
        const top = (o) => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, 6);
        return { views: top(db.seen30).map(([k, n]) => ({ plateId: +k, n, saves: Math.round(n / 23) + db.favs.includes(+k) })), searches: top(db.typed30).map(([q, n]) => ({ q, n, listed: db.plates.some((p) => p.visible && !p.sold && (p.number + p.code).includes(q)) })) };
      }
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
      case 'PATCH /api/admin/plates/:id': { const i = db.plates.findIndex((p) => p.id === id), was = db.plates[i], p = db.plates[i] = check(b, was); if (db.name && db.favs.includes(id) && was.showPrice && p.showPrice && p.visible && !p.sold && p.price != null && p.price < was.price) step('admin', { type: 'newsDrop', amount: p.price }, id); return p; }
      case 'DELETE /api/admin/plates/:id': db.plates = db.plates.filter((p) => p.id !== id); return {};
      case 'POST /api/admin/upload': return { image: await asUrl(b) };
      case 'GET /api/admin/chats': { const m = db.messages.at(-1); return db.name ? [{ id: 1, name: db.name, city: db.city, kind: db.kind, last: m?.body, lastEvent: m?.event && { ...m.event, by: m.from }, lastFrom: m?.from, at: m?.at, unread: unread('admin') }] : []; }
      case 'GET /api/admin/chats/:id': return { id: 1, name: db.name, phone: db.phone, city: db.city, kind: db.kind, messages: shown() };
      case 'POST /api/admin/chats/:id': return say('admin', b);
      case 'POST /api/admin/chats/:id/seen': db.seen.admin = lastId(); return {};
      case 'DELETE /api/admin/chats/:id': db.messages = []; db.name = null; db.phone = db.city = db.kind = ''; return {};
      case 'GET /api/admin/backups': return { last: Date.now() - 5 * 36e5, kept: 6, ownDisk: true, plates: db.plates.length, members: people().length, chats: db.name ? 1 : 0 };
      case 'GET /api/admin/settings': return settings();
      case 'PUT /api/admin/settings': db.config = { ...b, auction: db.config.auction, openaiKey: undefined, shopName: b.shopName.trim() || no('Shop name is required.'), currency: /^[a-z]{3}$/i.test(b.currency) ? b.currency.toUpperCase() : no('Use a 3-letter currency code, such as ILS or USD.') }; return settings();
      default: return no('That isn’t part of the preview.');
    }
  }
  window.NoorApi = { demo: true, call: async (...a) => { const r = structuredClone(await answer(...a) ?? {}); save(); return r; } };

  const bar = document.createElement('nav');
  bar.id = 'demo';
  bar.innerHTML = '<div class="in"><span>Preview معاينة. Made-up prices and people. Don’t enter real details. Admin sign-in: admin / admin</span><a href="#plates">Buyer مشتري</a><a href="#admin">Admin إدارة</a></div>';
  document.body.prepend(bar);
})();
