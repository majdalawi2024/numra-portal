// What buyers see: the hero, the plates and the chat.
const filters = { q: '', letter: '', show: 'all', sort: 'new' };

const auctionOf = (p) => (p.auction && !p.sold ? state.auctions.find((a) => a.plateId === p.id && !a.winner) : null);
const priceTag = (p) => (auctionOf(p) ? money(auctionOf(p).top ?? auctionOf(p).startPrice) : p.price == null ? t('Ask for price') : money(p.price));
const squash = (s) => String(s).toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');

function shownPlates() {
  const q = squash(filters.q);
  const list = state.plates.filter((p) => (!q || squash(p.number + p.code).includes(q) || squash(p.code + p.number).includes(q))
    && (!filters.letter || p.code === filters.letter)
    && (filters.show === 'all' || (filters.show === 'auction' ? !!p.auction : filters.show === 'sold' ? p.sold : !p.sold && !p.auction)));
  const order = {
    new: (a, b) => b.id - a.id,
    low: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || b.id - a.id,
    high: (a, b) => (b.price ?? -1) - (a.price ?? -1) || b.id - a.id,
  }[filters.sort];
  return list.sort((a, b) => a.sold - b.sold || order(a, b));
}

const cityOf = (p) => (CITIES[p.code] ? t(CITIES[p.code]) : '');
const frame = (p) => `<div class="frame ${p.auction && !p.sold ? 'on-auction' : ''}">${platePicture(p)}${p.sold ? `<b class="stamp">${t('Sold')}</b>` : p.auction || p.reserved ? `<b class="flag">${t(p.auction === 'upcoming' ? 'Auction soon' : p.auction ? 'On auction' : 'Reserved')}</b>` : ''}</div>`;
const card = (p) => `<li class="card ${p.sold ? 'sold' : ''}">${favButton(p)}<a href="#plate-${p.id}">${frame(p)}
  <div class="info"><h3 dir="ltr">${esc(plateLabel(p))}</h3><span class="${p.price == null ? 'askp' : 'price'}">${esc(priceTag(p))}</span>
  <p>${esc([cityOf(p), auctionOf(p) && (auctionOf(p).upcoming ? t('bidding starts {d}', { d: when(auctionOf(p).startsAt) }) : t('bidding ends {d}', { d: when(auctionOf(p).endsAt) }))].filter(Boolean).join(' · '))}</p></div></a></li>`;

function heroPlate() {
  const typed = filters.q.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 8);
  const star = state.plates.find((p) => !p.sold) || state.plates[0];
  if (!typed) return star || { code: 'H', number: '90999' };
  const m = typed.match(/^(\p{L}?)(\p{N}+)(\p{L}*)$/u);
  return m ? { number: m[2], code: m[3] || m[1] } : { number: typed, code: '' };
}

function renderShop() {
  let still = calm() || keep.get('numra-still') === '1';
  const letters = [...new Set(state.plates.map((p) => p.code).filter(Boolean))].sort();
  if (!letters.includes(filters.letter)) filters.letter = '';
  $('#main').innerHTML = `
    <section class="drive ${still ? 'still' : ''}"><div class="road"><canvas id="road" aria-hidden="true"></canvas><div id="carbox">${driveArt(heroPlate())}</div></div>
      <div class="top">${nameSign()}<h1>${t('The number people remember')}</h1></div>
      <div class="pitch"><label for="q">${t('Type a number and see it on the car.')}</label>
        <input id="q" dir="ltr" type="search" autocomplete="off" maxlength="10" placeholder="90999 H" aria-label="${t('Try a number')}" value="${esc(filters.q)}">
        <a id="found" role="status" href="#main"></a></div>
      <button id="motion" aria-pressed="${still}">${line('<path d="M9 5v14M15 5v14"/>', 'pause')}${line('<path d="m8 5 11 7-11 7z"/>', 'play')}<span>${t(still ? 'Start the drive' : 'Stop the drive')}</span></button>
    </section>
    <section class="spot" id="spot">${spotlight()}</section>
    <section class="shelf" id="shelf"><div class="in">
      <div class="bar"><h2>${t('On sale now')}</h2>
        <div class="controls">
          <select id="f-letter" aria-label="${t('Letter')}"><option value="">${t('Any letter')}</option>${letters.map((l) => `<option value="${esc(l)}">${esc(l)}${CITIES[l] ? ` ${t(CITIES[l])}` : ''}</option>`).join('')}</select>
          <select id="f-show" aria-label="${t('Show')}"><option value="all">${t('All')}</option><option value="open">${t('Direct sale')}</option><option value="auction">${t('On auction')}</option><option value="sold">${t('Sold')}</option></select>
          <select id="f-sort" aria-label="${t('Sort')}"><option value="new">${t('Newest')}</option><option value="low">${t('Lowest price')}</option><option value="high">${t('Highest price')}</option></select>
        </div></div>
      <ul class="grid" id="grid"></ul>
    </div></section>
    <section class="wish"><img src="${SCENES.studio.src}" alt="" loading="lazy"><div class="in"><h2>${t('Can’t find your number?')}</h2>
      <p>${t('Send us the digits you want. We’ll look for it and reply in the chat.')}</p>${wishForm()}${state.config.worth === false ? '' : `<p class="own">${t('Have a number of your own?')} ${worthLink()}</p>`}</div></section>`;
  startWish();
  for (const k of ['letter', 'show', 'sort']) {
    const el = $(`#f-${k}`);
    el.value = filters[k];
    el.onchange = () => { filters[k] = el.value; renderGrid(); };
  }
  $('#q').oninput = (e) => { filters.q = e.target.value; renderHero(); renderGrid(); drive.boost(); countSearch(filters.q); };
  $('#q').onkeydown = (e) => { if (e.key === 'Enter') { e.target.blur(); $('#shelf').scrollIntoView(); } };
  $('#found').onclick = (e) => { e.preventDefault(); if (shownPlates().some((p) => !p.sold)) $('#shelf').scrollIntoView(); else goToWish(); };
  const drive = startDrive($('#road'), $('#carbox'), state.plates.filter((p) => !p.sold), still);
  $('#motion').onclick = (e) => {
    still = !still;
    keep.set('numra-still', still ? '1' : null);
    drive.still(still);
    $('.drive').classList.toggle('still', still);
    e.currentTarget.setAttribute('aria-pressed', still);
    $('#motion span').textContent = t(still ? 'Start the drive' : 'Stop the drive');
  };
  renderGrid();
}

function renderHero() {
  const p = heroPlate();
  const car = $('#car');
  $('#car-plate').innerHTML = drivePlate(p);
  car.setAttribute('aria-label', t('A car wearing plate {p}', { p: plateLabel(p) }));
}

function renderGrid() {
  const list = shownPlates();
  const open = list.filter((p) => !p.sold).length;
  $('#found').textContent = !filters.q.trim() ? '' : open ? t('{n} available below', { n: open })
    : t(list.length ? 'Already sold. We may find you one like it.' : 'Not listed right now. Ask us to find it.');
  const none = state.plates.length ? ['No plate matches', 'Change the filters, or tell us the number you want.'] : ['New plates are on the way', 'Tell us the number you want and we’ll look for it.'];
  $('#grid').innerHTML = list.length ? list.map(card).join('')
    : `<li class="empty"><h3>${t(none[0])}</h3><p>${t(none[1])}</p><button class="btn" data-wish>${t('Ask for a number')}</button></li>`;
}

function renderPlate(id) {
  const p = state.plates.find((x) => x.id === id);
  if (!p) {
    $('#main').innerHTML = `<div class="empty"><h1>${t('This plate isn’t listed any more')}</h1><a class="btn" href="#plates">${t('See all plates')}</a></div>`;
    return;
  }
  countOnce('/api/seen', id, { plateId: id });
  const a = p.sold ? null : state.auctions.find((x) => x.plateId === p.id);
  const more = state.plates.filter((x) => x.id !== id && !x.sold).slice(0, 3);
  $('#main').innerHTML = `
    <section class="one"><div class="in"><a class="back" href="#plates">${t('All plates')}</a>
      <div class="duo ${p.sold ? 'sold' : ''}">${frame(p)}
        <div class="facts"><h1 dir="ltr">${esc(plateLabel(p))}</h1>
          <p class="tags">${cityOf(p) ? `<span>${esc(cityOf(p))}</span>` : ''}${p.auction ? `<span class="auctioned">${t('On auction, not for direct sale')}</span>` : ''}</p>
          ${a ? '' : `<p class="${p.price == null ? 'big none' : 'big'}">${esc(priceTag(p))}</p>`}
          ${p.note ? `<p class="note" dir="auto">${esc(p.note)}</p>` : ''}
          ${a ? '<div id="lot"></div>' : `<div class="row">${p.sold ? `<button class="btn" data-wish>${t('Find me one like it')}</button>` : `${p.reserved ? '' : `<button class="btn dark" data-make-offer="${p.id}">${t('Make an offer')}</button>`}<button class="btn" data-chat="${p.id}">${t('Chat about this plate')}</button>`}${favButton(p, true)}<button class="btn quiet" data-share="${p.id}">${t('Share')}</button></div>
          <p class="hint">${t(p.sold ? 'This number has a new owner.' : p.reserved ? 'Another buyer has agreed a price for this number.' : 'Payment and handover are agreed in the chat.')}</p>`}</div>
      </div></div></section>
    ${more.length ? `<section class="shelf"><div class="in"><h2>${t('More plates')}</h2><ul class="grid">${more.map(card).join('')}</ul></div></section>` : ''}`;
  paintLot();
}

// ---- About us and Contact us ----
const PHOTOS = {
  shop: 'Noor Majdalawi at a shop counter with seven special number plates', gti: 'Noor holding plate 66616 N beside a black Golf GTI',
  range: 'Noor holding two plates beside a black Range Rover', x5: 'Noor holding plate 99889 H beside a black BMW X5',
  pair: 'A gold Volkswagen and a white BMW with special number plates', tiguan: 'A black Volkswagen with a special number plate',
};
const photo = (name) => `<button class="shot" data-photo="${name}" aria-label="${t('Enlarge photo')}"><img src="photos/${name}.webp" alt="${t(PHOTOS[name])}"></button>`;

function renderAbout() {
  const own = state.config[lang === 'ar' ? 'aboutAr' : 'aboutEn'] || state.config.aboutEn || state.config.aboutAr;
  const story = own ? own.split(/\n+/).map(esc) : STORY.map((x) => t(x));
  $('#main').innerHTML = `<section class="founder"><h1 aria-label="${t('About us')}: Numra نمرة"><img src="logo.svg" alt=""><span aria-hidden="true">NUMRA</span></h1><div class="stage"><img src="photos/garage-back.webp" alt="">
      <img src="photos/garage-front.webp" alt="${t('Noor holding two plates beside a grey BMW in a garage')}"></div>
      <p class="role"><strong>${t('Noor Majdalawi')}</strong>${t('Founder and CEO of Numra')}</p></section>
    <section class="story in"><p class="lede" dir="auto">${story[0]}</p>
      <div class="split">${photo('shop')}<div class="facts">${story.slice(1).map((x) => `<p dir="auto">${x}</p>`).join('')}<a class="btn" href="#plates">${t('See the plates')}</a></div></div>
      <div class="reel">${['gti', 'range', 'x5'].map(photo).join('')}</div></section>`;
}

function renderContact() {
  const c = state.config;
  const ways = [
    c.phone && ['Phone', `<a href="tel:${esc(c.phone)}" dir="ltr">${esc(c.phone)}</a>`],
    c.whatsapp && ['WhatsApp', `<a href="https://wa.me/${esc(c.whatsapp.slice(1))}" target="_blank" rel="noopener" dir="ltr">${esc(c.whatsapp)}</a>`],
    c.email && ['Email', `<a href="mailto:${esc(c.email)}" dir="ltr">${esc(c.email)}</a>`],
    c.tiktok && ['TikTok', `<a href="https://www.tiktok.com/${esc(c.tiktok)}" target="_blank" rel="noopener" dir="ltr">${esc(c.tiktok)}</a>`],
    c.address && ['Address', `<span dir="auto">${esc(c.address)}</span>`],
  ].filter(Boolean);
  const pick = (kind, name, line) => `<button class="pick ${kind}" data-chat data-kind="${kind}"><strong>${t(name)}</strong><span>${t(line)}</span></button>`;
  $('#main').innerHTML = `<section class="meet"><div class="in"><h1>${t('Contact us')}</h1><p>${t('Choose one and a chat opens. We answer there, and you can come back any time to read the reply.')}</p></div>
      <img src="photos/pair.webp" alt="${t(PHOTOS.pair)}">
      <div class="in"><div class="picks">${pick('buyer', 'Buyer', 'I’m looking for a special number')}${pick('seller', 'Seller', 'I have a number to sell')}</div>
      ${ways.length ? `<dl>${ways.map(([k, v]) => `<div><dt>${t(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}</div></section>
    <section class="page in"><div class="duo sell">${photo('tiguan')}<div class="facts"><h2>${t('Want to sell your number plate?')}</h2>
      <p>${t('If you have a special number to sell, or you want us to market it for you, contact us. Tell us the number, your city and the price you have in mind.')}</p>
      <button class="btn" data-chat data-kind="seller">${t('Offer your number')}</button>${worthLink()}</div></div></section>`;
}

const STORY = [
  'Noor Majdalawi loves cars, and he studies business administration at Birzeit University. Numra is where the two meet.',
  'When the Ministry of Transportation launched its special number program, Noor saw more than plates. He saw a huge new market: people who want to stand out in everything they do, with a number that shows who they are and matches their beautiful car.',
  'So he set out to bring that market together. Owners of special numbers get one store where they can sell them and make a profit. Buyers get one place to find the number that fits them.',
  'Noor took the business skills he was learning at Birzeit and put them to work in real life. He spotted a demand, built the supply and helped create a new market, all while still a student.',
];

// ---- Buyer chat ----
const chat = { open: false, about: null, kind: '', data: { name: null, messages: [], unread: 0 }, last: null, then: null, draft: '' };

async function loadChat() {
  const known = chat.data.name;
  chat.data = await api('GET', '/api/chat');
  if (chat.open && known !== chat.data.name) renderChat();
  loadFavs().catch(() => {});
  if (chat.open && chat.data.unread) { await api('POST', '/api/chat/seen', {}); chat.data.unread = 0; }
  paintChat();
}

// Changes when a message arrives or an offer is answered.
const chatKey = (messages) => messages.map((m) => m.id + (m.event?.status ?? '') + (m.event?.sold ?? '')).join();

function paintChat() {
  const { name, messages, unread } = chat.data;
  const fab = $('#fab');
  if (fab) fab.innerHTML = `${t('Chat')}${unread ? ` <b>${unread}</b>` : ''}`;
  if (!chat.open || !$('#log')) return;
  const key = chatKey(messages);
  if (chat.last !== key) {
    chat.last = key;
    $('#log').innerHTML = messages.length ? bubbles(messages, 'buyer') + (messages.at(-1).from === 'buyer' && !alertsOn('buyer') && alertsWork() ? alertBox('buyer') : '') : `<p class="hello">${esc(t(chat.kind === 'seller' ? 'Hi {name}! Which number are you selling, and what price do you have in mind? Come back here for the reply.' : 'Hi {name}! Which number are you after? Leave a message and come back here for the reply.', { name }))}</p>`;
    $('#log').scrollTop = 1e9;
  }
}

const cityOptions = () => Object.entries(PLACES).map(([region, cities]) => `<optgroup label="${t(region)}">${Object.keys(cities)
  .sort((a, b) => t(a).localeCompare(t(b), lang)).map((c) => `<option value="${esc(c)}">${esc(t(c))}</option>`).join('')}</optgroup>`).join('');

function renderChat() {
  const p = chat.about && state.plates.find((x) => x.id === chat.about);
  const draft = $('#body')?.value ?? '';
  const typed = ['c-name', 'c-phone', 'c-city', 'c-town'].map((id) => $(`#${id}`)?.value ?? '');
  chat.last = null;
  const tag = p ? `<p class="about">${esc(t('About {p}', { p: plateLabel(p) }))}<button type="button" id="unabout" aria-label="${t('Remove plate')}">×</button></p>` : '';
  $('#chat').innerHTML = chat.open ? `
    <section class="panel" role="dialog" aria-label="${t('Chat with us')}">
      <header><h2>${t({ seller: 'Sell your number', buyer: 'Buy a number' }[chat.kind] ?? 'Chat with us')}</h2><button class="x" id="chat-x" aria-label="${t('Close chat')}">×</button></header>
      ${chat.data.name ? `<div id="log" aria-live="polite"></div>
      <form id="say">
        ${tag}
        <label class="sr" for="body">${t('Message')}</label>
        <div class="send"><textarea id="body" dir="auto" rows="2" maxlength="1000" required placeholder="${t(chat.kind === 'seller' ? 'The number you’re selling and your price' : 'Write a message')}"></textarea><button class="btn">${t('Send')}</button></div>
        <p class="hint">${t('Never send passwords or card numbers here.')}</p>
      </form>` : `<form id="who"><h3>${t('First, tell us who you are')}</h3>${tag}
        <label>${t('Name')}<input id="c-name" maxlength="60" required autocomplete="name"></label>
        <label>${t('Phone number')}<input id="c-phone" type="tel" dir="ltr" maxlength="30" required autocomplete="tel" placeholder="059 000 0000"></label>
        <label>${t('City')}<select id="c-city" required><option value="">${t('Choose your city')}</option>${cityOptions()}<option value="other">${t('Another town or village')}</option></select></label>
        <label id="town" hidden>${t('Name of your town or village')}<input id="c-town" maxlength="40" autocomplete="address-level2"></label>
        <button class="btn dark">${t(chat.then ? 'Continue' : 'Start chat')}</button><p class="hint">${t('Only the shop sees these details.')}</p>
      </form>`}
    </section>` : '<button class="btn" id="fab"></button>';
  if (chat.open) {
    $('#chat-x').onclick = () => { chat.open = false; chat.then = null; renderChat(); $('#fab').focus(); };
    if (p) $('#unabout').onclick = () => { chat.about = null; $('.about').remove(); };
    if (!chat.data.name) {
      ['c-name', 'c-phone', 'c-city', 'c-town'].forEach((id, i) => { $(`#${id}`).value = typed[i]; });
      const other = () => $('#c-city').value === 'other';
      const showTown = () => { $('#town').hidden = !other(); $('#c-town').required = other(); };
      showTown();
      $('#c-city').onchange = () => { showTown(); if (other()) $('#c-town').focus(); };
      $('#who').onsubmit = (e) => {
        e.preventDefault();
        busy($('#who .btn'), async () => {
          await api('POST', '/api/chat/start', { name: $('#c-name').value, phone: $('#c-phone').value, city: other() ? $('#c-town').value : $('#c-city').value, kind: chat.kind });
          const next = chat.then;
          chat.then = null;
          if (next) chat.open = false;
          await loadChat();
          if (next) { renderChat(); next(); } else $('#body').focus();
        });
      };
      return;
    }
    $('#body').value = draft || chat.draft || '';
    chat.draft = '';
    $('#body').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#say').requestSubmit(); } };
    $('#say').onsubmit = (e) => {
      e.preventDefault();
      const body = $('#body').value;
      if (!body.trim()) return;
      busy($('#say .btn'), async () => {
        await api('POST', '/api/chat', { body, plateId: chat.about, kind: chat.kind });
        chat.about = null;
        $('.about')?.remove();
        $('#body').value = '';
        await loadChat();
      });
    };
  } else $('#fab').onclick = () => openChat();
  paintChat();
}

// Runs `then` once we know who the buyer is, asking for their details first if needed.
function identify(then) {
  if (chat.data.name) return then();
  chat.then = then;
  openChat(null, 'buyer');
}

function openChat(plateId = null, kind = chat.kind) {
  chat.open = true;
  chat.kind = kind;
  chat.about = plateId;
  renderChat();
  $(chat.data.name ? '#body' : '#c-name').focus();
  loadChat().catch((e) => toast(t(e.message)));
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-chat]');
  if (b) chat.then = null;
  if (b) openChat(+b.dataset.chat || null, b.dataset.kind || 'buyer');
  const shot = e.target.closest('[data-photo]');
  if (shot) openDialog(`<img src="photos/${shot.dataset.photo}.webp" alt="${t(PHOTOS[shot.dataset.photo])}">`, 'photo');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && chat.open && !dialog.open) $('#chat-x')?.click(); });
