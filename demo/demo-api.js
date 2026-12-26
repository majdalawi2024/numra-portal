// Stands in for the server in the online preview. Data stays in this browser only.
(() => {
  const KEY = 'numra-demo-4', now = Date.now();
  const P = (id, number, code, scene, price, o = {}) => ({ id, code, number, note: '', style: 'green', scene, picture: 'drawn', image: null, price, showPrice: true, visible: true, sold: false, createdAt: now, ...o });
  const ago = (listed, sold) => ({ createdAt: now - listed * 864e5, ...(sold != null && { sold: true, soldAt: now - sold * 864e5 }) });
  let db = {
    config: { shopName: 'Numra', currency: 'ILS', aboutEn: '', aboutAr: '', phone: '', whatsapp: '', email: '', tiktok: '', address: '' }, next: 100, seen: { buyer: 0, admin: 0 }, admin: false, name: null, phone: '', city: '', kind: '', messages: [],
    plates: [P(12, '90999', 'H', 'garage', 24000, ago(3)), P(11, '22422', 'H', 'fog', 18000, ago(6)), P(10, '33733', 'M', 'night', 21000, ago(9)), P(9, '80888', 'H', 'sunset', 23000, { showPrice: false, ...ago(12) }),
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
  const settings = () => ({ ...db.config, aiReady: false, aiNote: 'AI pictures are off in this preview. In the real portal, you add an OpenAI key in Settings to switch them on.' });
  function check(b, old) {
    const p = { ...old, ...b };
    p.code = (p.code || '').trim().toUpperCase(); p.number = (p.number || '').trim().toUpperCase();
    p.soldAt = p.sold ? p.soldAt ?? Date.now() : null;
    if (!p.number) no('Plate number is required.');
    if (!/^[\p{L}\p{N} -]*$/u.test(p.code + p.number)) no('Use only letters, digits, spaces and dashes on the plate.');
    if (p.picture !== 'drawn' && !p.image) no(p.picture === 'ai' ? 'Generate the AI picture first.' : 'Add a picture first.');
    if (db.plates.some((x) => x.id !== p.id && x.code === p.code && x.number === p.number)) no('That plate is already listed.');
    return p;
  }
  async function answer(method, path, b = {}) {
    const id = +path.match(/\/(\d+)/)?.[1], key = `${method} ${path.replace(/\/\d+/, '/:id')}`;
    switch (key) {
      case 'GET /api/config': return db.config;
      case 'GET /api/me': return { admin: db.admin };
      case 'POST /api/login': if (b.username.trim().toLowerCase() !== 'admin' || b.password !== 'admin') no('Wrong username or password.'); db.admin = true; return {};
      case 'POST /api/logout': db.admin = false; return {};
      case 'GET /api/plates': return db.plates.filter((p) => p.visible).map((p) => ({ ...p, price: p.showPrice ? p.price : null }));
      case 'GET /api/chat': return { name: db.name, messages: db.messages, unread: unread('buyer') };
      case 'POST /api/chat': db.kind = b.kind || db.kind; return say('buyer', b);
      case 'POST /api/chat/start': if (!/^\+?[\d٠-٩]{7,15}$/.test(b.phone.replace(/[\s().-]/g, ''))) no('Enter a valid phone number.'); Object.assign(db, { name: b.name.trim(), phone: b.phone.trim(), city: b.city.trim(), kind: b.kind || '' }); return {};
      case 'POST /api/chat/seen': db.seen.buyer = lastId(); return {};
      case 'GET /api/admin/plates': return db.plates;
      case 'POST /api/admin/plates': { const p = check({ ...b, createdAt: Date.now() }); p.id = db.next++; db.plates.unshift(p); return p; }
      case 'PATCH /api/admin/plates/:id': { const i = db.plates.findIndex((p) => p.id === id); return db.plates[i] = check(b, db.plates[i]); }
      case 'DELETE /api/admin/plates/:id': db.plates = db.plates.filter((p) => p.id !== id); return {};
      case 'POST /api/admin/upload': return { image: await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }) };
      case 'GET /api/admin/chats': { const m = db.messages.at(-1); return db.name ? [{ id: 1, name: db.name, city: db.city, kind: db.kind, last: m?.body, lastFrom: m?.from, at: m?.at, unread: unread('admin') }] : []; }
      case 'GET /api/admin/chats/:id': return { id: 1, name: db.name, phone: db.phone, city: db.city, kind: db.kind, messages: db.messages };
      case 'POST /api/admin/chats/:id': return say('admin', b);
      case 'POST /api/admin/chats/:id/seen': db.seen.admin = lastId(); return {};
      case 'DELETE /api/admin/chats/:id': db.messages = []; db.name = null; db.phone = db.city = db.kind = ''; return {};
      case 'GET /api/admin/settings': return settings();
      case 'PUT /api/admin/settings': db.config = { ...b, openaiKey: undefined, shopName: b.shopName.trim() || no('Shop name is required.'), currency: /^[a-z]{3}$/i.test(b.currency) ? b.currency.toUpperCase() : no('Use a 3-letter currency code, such as ILS or USD.') }; return settings();
      default: return no('That isn’t part of the preview.');
    }
  }
  window.NoorApi = { call: async (...a) => { const r = structuredClone(await answer(...a) ?? {}); save(); return r; } };

  const bar = document.createElement('nav');
  bar.id = 'demo';
  bar.innerHTML = '<div class="in"><span>Preview معاينة. Made-up prices. Admin sign-in: admin / admin</span><a href="#plates">Buyer مشتري</a><a href="#admin">Admin إدارة</a></div>';
  document.body.prepend(bar);
})();
