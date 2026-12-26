// Offers, number requests and the auction, as buyers see them, plus how each step looks in a chat.
const digits = (s) => String(s).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660);
const wholeNumber = (s) => { const v = digits(s).replace(/[\s,٬]/g, ''); return /^\d+$/.test(v) && +v > 0 ? +v : null; };

// ---- Steps inside a chat ----
function eventText(e) {
  const a = e.amount == null ? '' : money(e.amount);
  switch (e.type) {
    case 'want': return t(a ? 'I’m looking for {n}, up to {a}' : 'I’m looking for {n}', { n: ltr(e.number), a });
    case 'offer': return t(e.by === 'admin' ? 'The shop’s offer: {a}' : 'Offer: {a}', { a });
    case 'accepted': return t('Offer of {a} accepted', { a });
    case 'refused': return t('Offer of {a} refused', { a });
    case 'cancelled': return t('The deal at {a} was cancelled', { a });
    case 'match': return t('Good news! We have a number that fits your request.');
    case 'join': return t('I want to bid in the auction.');
    case 'approved': return t('You’re approved. You can bid in the auction now.');
    case 'declined': return t('Sorry, you can’t bid in this auction.');
    case 'outbid': return t('Someone bid more than you. Bid again before time runs out.');
    case 'won': return e.payBy ? t('Congratulations! You won the auction with {a}. Pay in full and collect the plate by {d}. Your security deposit stays in your account and is not part of the price.', { a, d: day(e.payBy) }) : t('Congratulations! You won the auction with {a}. We’ll agree on payment and handover here.', { a });
    case 'over': return t('The auction has ended. Bidder {n} won with {a}.', { n: e.who, a });
    case 'lapsed': return t('The time to pay is over. You lost the plate and your security deposit.');
    case 'memberApproved': return t('Your account is approved. You can bid in the auction now.');
    case 'memberRefused': return [t('Your account wasn’t approved.'), e.reason, t('Open your account to correct it.')].filter(Boolean).join(' ');
    case 'depositReturned': return t('Your security deposit was given back. To bid again, pay it and add the new proof.');
    case 'depositHeld': return t('Your security deposit is in your account.');
    case 'stopped': return t('The auction was stopped.');
    case 'newsDrop': return t('The price of a plate you saved dropped to {a}.', { a });
    case 'newsSoon': return t('A plate you saved is going on auction. Bidding starts {d}.', { d: when(e.startsAt) });
    case 'newsOpen': return t('Bidding is open for a plate you saved.');
    default: return '';
  }
}
const OFFER_STATES = { accepted: 'Accepted', refused: 'Refused', countered: 'Answered with another offer', replaced: 'Replaced', cancelled: 'Cancelled', closed: 'Closed' };

function eventActions(e, me) {
  if (e.type !== 'offer') return '';
  const b = (act, name, cls) => `<button class="btn ${cls}" data-offer="${e.offerId}" data-act="${act}" data-amount="${e.amount}">${t(name)}</button>`;
  if (e.status === 'open') return e.by === me ? `<small>${t('Waiting for an answer')}</small>` : b('accept', 'Accept', '') + b('counter', 'Suggest a price', 'quiet') + b('refuse', 'Refuse', 'quiet');
  return `<small class="${e.status}">${t(OFFER_STATES[e.status])}</small>${e.status === 'accepted' && me === 'admin' && !e.sold ? b('cancel', 'Cancel the deal', 'quiet') : ''}`;
}

function askAmount(title, { value = '', hint = '', button = 'Send offer' } = {}) {
  return new Promise((done) => {
    openDialog(`<form id="amount"><h2>${esc(title)}</h2><label>${esc(t('Amount in {c}', { c: state.config.currency }))}<input id="a-n" inputmode="numeric" dir="ltr" autocomplete="off" maxlength="16" required value="${value}"></label>
      ${hint ? `<p class="hint">${esc(hint)}</p>` : ''}<p class="error" id="a-err" role="alert"></p><div class="row"><button class="btn">${t(button)}</button></div></form>`, 'small');
    let out = null;
    $('#a-n').select();
    $('#amount').onsubmit = (e) => {
      e.preventDefault();
      out = wholeNumber($('#a-n').value);
      if (out) dialog.close(); else $('#a-err').textContent = t('Enter an amount in whole numbers.');
    };
    dialog.addEventListener('close', () => done(out), { once: true });
  });
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-offer]');
  if (!b) return;
  const { offer, act } = b.dataset, a = money(+b.dataset.amount), admin = location.hash.startsWith('#admin');
  let amount;
  if (act === 'counter') { amount = await askAmount(t('Suggest a price'), { value: b.dataset.amount }); if (!amount) return; }
  else if (!await ask(t({ accept: 'Accept {a}?', refuse: 'Refuse {a}?', cancel: 'Cancel the deal at {a}? The plate goes back on sale.' }[act], { a }), t({ accept: 'Accept', refuse: 'Refuse', cancel: 'Cancel the deal' }[act]), act !== 'accept')) return;
  await busy(b, () => api('POST', `/api${admin ? '/admin' : ''}/offers/${offer}`, { action: act, amount }));
  if (admin) { desk.plates = await api('GET', '/api/admin/plates'); await paintThread(true); } else { await loadChat(); refreshShop(); }
});

// Reloads the plate page behind the chat, so its price box is up to date.
async function refreshShop() {
  if (/^#plate-/.test(location.hash)) { state.plates = await api('GET', '/api/plates'); renderPlate(+location.hash.slice(7)); }
}

function makeOffer(p) {
  identify(async () => {
    const amount = await askAmount(t('Your offer for {p}', { p: plateLabel(p) }), { hint: p.price == null ? '' : t('The price is {a}.', { a: money(p.price) }) });
    if (!amount) return;
    await busy(null, async () => { await api('POST', '/api/offers', { plateId: p.id, amount }); openChat(null, 'buyer'); });
  });
}

// ---- "Find me this number" ----
const wantLabel = (w) => ltr([w.number, w.code].filter(Boolean).join(' '));
const wishForm = () => `<form id="wish"><label>${t('Digits you want')}<input id="w-n" dir="ltr" maxlength="8" required autocomplete="off" inputmode="text" placeholder="1995"></label>
  <label>${t('Letter')}<select id="w-c"><option value="">${t('Any letter')}</option>${Object.entries(CITIES).map(([l, c]) => `<option value="${l}">${l} ${t(c)}</option>`).join('')}</select></label>
  <label>${esc(t('Most you would pay, in {c}', { c: state.config.currency }))}<input id="w-b" dir="ltr" inputmode="numeric" maxlength="16" autocomplete="off" placeholder="${t('Optional')}"></label>
  <button class="btn dark">${t('Find my number')}</button><p class="hint">${t('A birthday or part of a number is enough. Use ? for any digit, such as 7???7.')}</p></form><ul id="wants"></ul>`;

async function loadWants() {
  const list = chat.data.name ? await api('GET', '/api/wants').catch(() => []) : [];
  if (!$('#wants')) return;
  $('#wants').innerHTML = list.map((w) => `<li><b>${esc(wantLabel(w))}</b>${w.budget ? `<span>${esc(t('up to {a}', { a: money(w.budget) }))}</span>` : ''}<button data-want="${w.id}" aria-label="${esc(t('Remove request {p}', { p: wantLabel(w) }))}">×</button></li>`).join('');
  $$('[data-want]').forEach((b) => { b.onclick = () => busy(b, async () => { await api('DELETE', `/api/wants/${b.dataset.want}`); await loadWants(); }); });
}

function startWish() {
  $('#wish').onsubmit = (e) => {
    e.preventDefault();
    const typedBudget = $('#w-b').value.trim(), budget = typedBudget ? wholeNumber(typedBudget) : null;
    if (typedBudget && !budget) return toast(t('Enter an amount in whole numbers.'));
    const body = { number: $('#w-n').value, code: $('#w-c').value, budget };
    identify(() => busy($('#wish .btn'), async () => {
      await api('POST', '/api/wants', body);
      if ($('#wish')) { $('#w-n').value = ''; $('#w-b').value = ''; }
      toast(t('We’re looking. The answer will come in your chat.'));
      await Promise.all([loadWants(), loadChat()]);
    }));
  };
  loadWants();
}
function goToWish() {
  const typed = digits(filters.q).replace(/[^\d?]/g, '');
  if (typed) $('#w-n').value = typed;
  $('.wish').scrollIntoView();
  $('#w-n').focus({ preventScroll: true });
}

// ---- Auction ----
let clockGap = 0; // How far this device's clock is from the server's.
async function loadAuction() {
  const { now, list } = await api('GET', '/api/auctions').catch(() => ({ list: [] }));
  state.auctions = list;
  if (now) clockGap = now - Date.now();
}
const leftOf = (endsAt) => Math.max(0, endsAt - Date.now() - clockGap);
function clock(endsAt) {
  const s = Math.floor(leftOf(endsAt) / 1000), two = (n) => String(n).padStart(2, '0');
  return [[Math.floor(s / 86400), 'days'], [two(Math.floor(s / 3600) % 24), 'hours'], [two(Math.floor(s / 60) % 60), 'min'], [two(s % 60), 'sec']]
    .map(([n, name]) => `<span><b>${n}</b>${t(name)}</span>`).join('');
}
// Counts down to the start of an upcoming auction, and to the end of a running one.
function clockBox(a) {
  const to = a.upcoming ? a.startsAt : a.endsAt;
  return `${a.upcoming ? `<p class="until">${t('Bidding starts in')}</p>` : ''}<div class="clock" data-ends="${to}" role="timer" aria-label="${t(a.upcoming ? 'Bidding starts in' : 'Time left')}">${clock(to)}</div>`;
}
setInterval(() => $$('.clock').forEach((c) => {
  c.innerHTML = clock(+c.dataset.ends);
  c.classList.toggle('soon', leftOf(+c.dataset.ends) < 120_000);
}), 1000);

const bidLine = (a) => `<p class="bid"><span>${t(a.top == null ? 'Starting price' : a.live || a.status === 'live' ? 'Highest bid' : 'Winning bid')}</span><strong>${esc(money(a.top ?? a.startPrice))}</strong></p>`;
const winnerLine = (a, p) => t(a.bids[0]?.mine ? 'You won {p} in the auction.' : 'Bidder {n} won {p} in the auction.', { n: a.winner, p: plateLabel(p) });
// The first auction is shown large; the others follow as cards.
function spotlight() {
  const withPlate = state.auctions.map((a) => [a, state.plates.find((x) => x.id === a.plateId)]).filter(([, p]) => p);
  if (!withPlate.length) return '';
  const [[a, p], ...rest] = withPlate;
  const facts = a.winner ? `<h2>${t('We have a winner!')}</h2><p class="lead">${esc(winnerLine(a, p))}</p>${bidLine(a)}`
    : `<h2>${t(a.upcoming ? 'Next auction' : 'On auction now')}</h2>${clockBox(a)}${bidLine(a)}<a class="btn" href="#plate-${p.id}">${t('See the auction')}</a>`;
  const small = ([x, q]) => `<li class="card"><a href="#plate-${q.id}">${frame(q)}<div class="info"><h3 dir="ltr">${esc(plateLabel(q))}</h3><span class="price">${esc(money(x.top ?? x.startPrice))}</span>
    <p>${esc(x.winner ? winnerLine(x, q) : t(x.upcoming ? 'bidding starts {d}' : 'bidding ends {d}', { d: when(x.upcoming ? x.startsAt : x.endsAt) }))}</p></div></a></li>`;
  return `<div class="in"><a class="frame" href="#plate-${p.id}">${platePicture(p)}</a><div class="facts">${facts}</div></div>
    ${rest.length ? `<div class="in more"><h2>${t('More auctions')}</h2><ul class="grid">${rest.map(small).join('')}</ul></div>` : ''}`;
}

function lot(a) {
  const leading = a.bids[0]?.mine;
  const p = state.plates.find((x) => x.id === a.plateId);
  let act;
  // Sends a member to the account page to finish what is missing.
  const go = (words, name) => `<p class="note">${t(words)}</p><a class="btn dark" href="#member" data-after="plate-${p.id}">${t(name)}</a>`;
  if (!a.live && !a.upcoming) act = `<p class="note">${t(a.top == null ? 'The auction ended without a bid.' : leading ? 'You won! Your account shows how long you have to pay and collect it.' : 'The auction has ended.')}</p>${a.winner ? `<p class="note good">${esc(winnerLine(a, p))}</p>` : ''}${leading ? `<a class="btn dark" href="#member">${t('My account')}</a>` : ''}`;
  else if (a.upcoming && a.me === 'approved') act = `<p class="note good">${t('You’re ready. Come back when bidding starts.')}</p>`;
  else if (a.me === 'approved') act = leading ? `<p class="note good">${t('You have the highest bid.')}</p>`
    : `<div class="row"><button class="btn dark" data-bid="${a.next}">${esc(t('Bid {a}', { a: money(a.next) }))}</button><button class="btn quiet" data-bid="">${t('Bid more')}</button></div>`;
  else if (a.me === 'out') act = `<p class="note">${t('Sorry, you can’t bid in this auction.')}</p>`;
  else if (STANDINGS[a.me]) act = go(STANDINGS[a.me][0], 'Open my account');
  else act = `<p class="note">${t('Only approved members can bid. Registering takes a few minutes.')}</p><div class="row"><a class="btn dark" href="#join" data-after="plate-${p.id}">${t('Become a member')}</a><a class="btn quiet" href="#member" data-after="plate-${p.id}">${t('Sign in')}</a></div>`;
  const open = a.live || a.upcoming;
  return `${open ? clockBox(a) : ''}${bidLine(a)}${act}
    ${a.bids.length ? `<ol class="bids">${a.bids.map((b) => `<li class="${b.mine ? 'mine' : ''}"><span>${b.mine ? t('You') : t('Bidder {n}', { n: b.who })}</span><b>${esc(money(b.amount))}</b><time>${esc(when(b.at))}</time></li>`).join('')}</ol>` : ''}
    ${open ? `<p class="hint">${esc(t('Starts {a}, ends {b}', { a: when(a.startsAt), b: when(a.endsAt) }))}</p><ul class="rules">${a.terms ? `<li dir="auto">${esc(a.terms)}</li>` : ''}<li>${esc(t('Each bid must be at least {a} higher.', { a: money(a.step) }))}</li><li>${esc(t('The winner has {d} days to pay and collect the plate.', { d: rulesNow().payDays }))}</li>${rulesNow().extendMinutes ? `<li>${t('A bid in the last {n} minutes adds {n} minutes.', { n: rulesNow().extendMinutes })}</li>` : ''}<li><a href="#terms">${t('Read the auction terms')}</a></li></ul>` : ''}
    <div class="row"><button class="btn quiet" data-chat="${p.id}">${t('Ask a question')}</button>${favButton(p, true)}<button class="btn quiet" data-share="${p.id}">${t('Share')}</button></div>`;
}

let lotKey = '';
function paintLot() {
  const box = $('#lot'), a = state.auctions.find((x) => `#plate-${x.plateId}` === location.hash);
  if (!box || !a) return;
  const key = JSON.stringify([a, lang]);
  if (key === lotKey && box.innerHTML) return;
  lotKey = key;
  box.innerHTML = lot(a);
  $$('[data-bid]', box).forEach((b) => { b.onclick = async () => {
    const amount = +b.dataset.bid || await askAmount(t('Your bid'), { value: a.next, hint: t('The lowest bid now is {a}.', { a: money(a.next) }), button: 'Continue' });
    if (!amount || !await ask(t('Bid {a}? You can’t take a bid back.', { a: money(amount) }), t('Place bid'), false)) return;
    await busy(null, async () => { await api('POST', `/api/auction/${a.id}/bid`, { amount }); toast(t('Your bid is in. You have the highest bid.')); });
    await loadAuction();
    paintLot();
  }; });
}

async function refreshAuction() {
  const key = () => JSON.stringify(state.auctions.map((a) => [a.id, a.top, a.startsAt, a.endsAt, a.live])), before = key();
  if (!state.auctions.some((a) => a.live || a.upcoming) || !($('#lot') || $('#spot'))) return;
  await loadAuction();
  paintLot();
  if (before === key()) return;
  if ($('#spot')) $('#spot').innerHTML = spotlight();
}

document.addEventListener('click', (e) => {
  const s = e.target.closest('[data-share]'), o = e.target.closest('[data-make-offer]');
  if (s) openShare([...(location.hash.startsWith('#admin') ? desk.plates : state.plates)].find((p) => p.id === +s.dataset.share), s.dataset.shape);
  if (o) makeOffer(state.plates.find((p) => p.id === +o.dataset.makeOffer));
  if (e.target.closest('[data-wish]')) { if ($('#wish')) goToWish(); else location.hash = 'plates'; }
});
