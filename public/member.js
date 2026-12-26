// Auction members: sign in, register, forgotten details, the account page and the auction terms.
const day = (ms) => new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
const rulesNow = () => ({ depositAmount: null, payDays: 14, extendMinutes: 2, depositInfo: '', termsEn: '', termsAr: '', docsOpen: false, ...state.config.auction });

async function loadMember() {
  state.member = (await api('GET', '/api/member').catch(() => ({}))).member ?? null;
  state.pay = state.member && /^#(member|pay)$/.test(location.hash) ? await api('GET', '/api/member/payment').catch(() => null) : null;
  // These pages show the deposit and terms, which the admin may have changed since this page was opened.
  if (/^#(member|join|terms|pay)$/.test(location.hash)) state.config = await api('GET', '/api/config').catch(() => state.config);
}

// ---- The scene behind every sign-in page: a car whose plate shows what is typed, with lights that move ----
const GATES = {
  garage: { art: HERO, size: [1800, 1000], glow: '#ff2a35', lamps: [[720, 525, 150], [1080, 525, 150]], strips: [[575, 150], [1229, 150], [620, 940], [1180, 940], [29, 478], [229, 471], [366, 468], [1433, 468], [1570, 471], [1769, 478]] },
  dusk: { art: SCENES.night, size: [1200, 800], glow: '#fff3d6', lamps: [[287, 536, 120], [539, 542, 140]], strips: [] },
};
function gate(name, plate, html) {
  const { art, size: [w, h], glow, lamps, strips } = GATES[name];
  document.body.classList.add('gated');
  $('#main').innerHTML = `<section class="gate ${name}"><div class="scene" aria-hidden="true"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice">
      <defs><radialGradient id="glow"><stop offset="0" stop-color="#fff"/><stop offset=".18" stop-color="${glow}"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs>
      <image href="${art.src}" width="${w}" height="${h}"/><g id="gate-plate"></g>
      <g class="strips">${strips.map(([x, y], i) => `<ellipse cx="${x}" cy="${y}" rx="110" ry="60" fill="url(#glow)" style="animation-delay:${(i % 3) * .45}s"/>`).join('')}</g>
      <g class="lamps">${lamps.map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * .42}" fill="url(#glow)"/>`).join('')}</g>
      <g class="dust">${Array.from({ length: 18 }, (_, i) => `<circle cx="${w * (.24 + (i * .137) % .52)}" cy="${h * (.55 + (i * .271) % .45)}" r="${2 + i % 4}" fill="${glow}" style="animation-delay:${-i * .7}s;animation-duration:${7 + i % 5}s"/>`).join('')}</g></svg></div>
    <div class="pass">${html}</div></section>`;
  setGate(name, plate);
}
function setGate(name, words) {
  const art = GATES[name].art, letters = String(words || 'NUMRA').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase().slice(0, 12);
  $('#gate-plate').innerHTML = platedOn(art.slot, { number: letters || 'NUMRA', code: '' }, art.shade);
}
// Each key press makes the lights flare.
function liveGate(name, input) {
  input.addEventListener('input', () => { setGate(name, input.value.split('@')[0]); flare('rev'); });
}
function flare(cls) {
  const g = $('.gate');
  if (!g) return;
  g.classList.remove(cls);
  g.getBoundingClientRect();
  g.classList.add(cls);
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// The car lights up and the page moves in before the next view opens.
async function driveIn() { flare('go'); if (!calm()) await new Promise((r) => { setTimeout(r, 650); }); }
async function tryGate(button, action) {
  let fine = false;
  await busy(button, async () => { await action(); fine = true; });
  if (!fine) flare('no');
  return fine;
}
const passwordField = (id, name, auto, extra = '') => `<label>${t(name)}<span class="peek"><input type="password" id="${id}" autocomplete="${auto}" dir="ltr" required ${extra}><button type="button" data-peek="${id}">${t('Show')}</button></span></label>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-peek]');
  if (!b) return;
  const i = $(`#${b.dataset.peek}`), shown = i.type === 'text';
  i.type = shown ? 'password' : 'text';
  b.textContent = t(shown ? 'Show' : 'Hide');
});

async function enterMember(member) {
  state.member = member;
  chat.data = { name: null, messages: [], unread: 0 };
  await driveIn();
  const back = state.after;
  state.after = null;
  if (location.hash === `#${back ?? 'member'}`) route(); else location.hash = back ?? 'member';
  loadChat().catch(() => {});
}

function renderSignIn() {
  gate('dusk', '', `<form id="m-in"><h1>${t('Welcome back')}</h1><p>${t('Sign in to bid in the auction.')}</p>
    <label>${t('Username or email')}<input id="m-login" dir="ltr" autocomplete="username" autocapitalize="none" maxlength="120" required></label>
    ${passwordField('m-pw', 'Password', 'current-password')}
    <button class="btn">${t('Sign in')}</button>
    <p class="links"><a href="#forgot">${t('Forgot your username or password?')}</a></p>
    <p class="new">${t('New here?')} <a href="#join">${t('Become a member')}</a></p></form>`);
  liveGate('dusk', $('#m-login'));
  $('#m-in').onsubmit = async (e) => {
    e.preventDefault();
    let member;
    if (await tryGate($('#m-in .btn'), async () => { ({ member } = await api('POST', '/api/member/login', { login: $('#m-login').value, password: $('#m-pw').value })); })) enterMember(member);
  };
}

function renderForgot() {
  gate('dusk', '', `<form id="m-forgot"><h1>${t('Let’s get you back in')}</h1><p>${t('Tell us what you forgot and we’ll help.')}</p>
    <fieldset class="seg two"><legend class="sr">${t('What did you forget?')}</legend>${[['password', 'My password'], ['username', 'My username']].map(([v, n], i) => `<label><input type="radio" name="what" value="${v}" ${i ? '' : 'checked'}><span>${t(n)}</span></label>`).join('')}</fieldset>
    <label>${t('Your email')}<input id="m-who" dir="ltr" autocomplete="email" autocapitalize="none" maxlength="120" required></label>
    <button class="btn">${t('Ask for help')}</button><p class="links"><a href="#member">${t('Back to sign in')}</a></p></form>`);
  $('#m-forgot').onsubmit = async (e) => {
    e.preventDefault();
    let out;
    if (!await tryGate($('#m-forgot .btn'), async () => { out = await api('POST', '/api/member/forgot', { who: $('#m-who').value, what: $('[name=what]:checked').value }); })) return;
    $('.pass').innerHTML = `<div class="done"><h1>${t('Request sent')}</h1><p>${t(out.byMail ? 'If an account matches, an email is on its way. A password link works for 30 minutes. Check your spam folder too.' : 'If an account matches, the shop will contact you on your mobile number with the next step.')}</p><a class="btn" href="#member">${t('Back to sign in')}</a></div>`;
  };
}

function renderReset(token) {
  gate('dusk', '', `<form id="m-reset"><h1>${t('Choose a new password')}</h1><p>${t('Use at least 10 characters.')}</p>${passwordField('m-new', 'New password', 'new-password', 'minlength="10" maxlength="200"')}
    <button class="btn">${t('Save password')}</button></form>`);
  $('#m-reset').onsubmit = async (e) => {
    e.preventDefault();
    let out;
    if (!await tryGate($('#m-reset .btn'), async () => { out = await api('POST', '/api/member/reset', { token, password: $('#m-new').value }); })) return;
    state.member = null;
    toast(t('Your new password is saved. Sign in with it.'));
    history.replaceState(null, '', '#member');
    await route();
    if ($('#m-login')) { $('#m-login').value = out.username; setGate('dusk', out.username); $('#m-pw').focus(); }
  };
}

// ---- Registration, in three short steps ----
const memberFields = (m = {}) => `<div class="pair"><label>${t('Legal first name')}<input id="r-firstName" dir="auto" autocomplete="given-name" maxlength="60" required value="${esc(m.firstName)}"></label>
  <label>${t('Legal last name')}<input id="r-lastName" dir="auto" autocomplete="family-name" maxlength="60" required value="${esc(m.lastName)}"></label></div>
  <label>${t('Address')}<input id="r-address" dir="auto" autocomplete="street-address" maxlength="200" required value="${esc(m.address)}"></label>
  <label>${t('City')}<select id="r-city" required><option value="">${t('Choose your city')}</option>${cityOptions()}<option value="other">${t('Another town or village')}</option></select></label>
  <label id="r-town-box" hidden>${t('Name of your town or village')}<input id="r-town" maxlength="40"></label>
  <div class="pair"><label>${t('Mobile number')}<input id="r-mobile" type="tel" dir="ltr" autocomplete="tel" maxlength="30" required value="${esc(m.mobile)}" placeholder="059 000 0000"></label>
  <label>${t('Other phone (optional)')}<input id="r-phone" type="tel" dir="ltr" maxlength="30" value="${esc(m.phone)}"></label></div>`;
function startMemberFields(m) {
  const city = $('#r-city'), show = () => { const o = city.value === 'other'; $('#r-town-box').hidden = !o; $('#r-town').required = o; };
  if (m?.city) { const listed = inPlaces(m.city); city.value = listed ? m.city : 'other'; if (!listed) $('#r-town').value = m.city; }
  city.onchange = show;
  show();
}
const readMemberFields = () => ({ ...Object.fromEntries(['firstName', 'lastName', 'address', 'mobile', 'phone'].map((k) => [k, $(`#r-${k}`).value])), city: $('#r-city').value === 'other' ? $('#r-town').value : $('#r-city').value });

const DOCS = { id: ['Copy of your ID', 'Front side, with your name and photo clear.'], deposit: ['Proof of security deposit', 'A photo or PDF of the receipt or transfer.'] };
const DOC_TYPES = 'image/jpeg,image/png,image/webp,application/pdf';
// Photos are made smaller in the browser, which also removes their location data.
async function sendDocument(kind, file) {
  const body = file.type === 'application/pdf' ? file : await shrink(file);
  if (body.size > 9_500_000) throw new Error('That file is too big.');
  return (await api('POST', `/api/member/files/${kind}`, body)).member;
}
const docInput = (kind) => `<label class="drop"><b>${t(DOCS[kind][0])}</b><span id="d-${kind}-name">${t(DOCS[kind][1])}</span><input type="file" id="d-${kind}" accept="${DOC_TYPES}"></label>`;

function renderRegister() {
  const steps = ['Your account', 'About you', 'Documents and terms'];
  gate('dusk', '', `<form id="m-join" novalidate><ol class="steps3">${steps.map((s) => `<li>${t(s)}</li>`).join('')}</ol><h1>${t('Become a member')}</h1>
    <div data-step><p>${t('Members can bid in the auction. The shop checks every account first.')}</p><label>${t('Username')}<input id="r-username" dir="ltr" autocomplete="username" autocapitalize="none" minlength="3" maxlength="20" pattern="[A-Za-z0-9][A-Za-z0-9_.\\-]{2,19}" title="${t('Use 3 to 20 English letters or digits for the username.')}" required></label>
      <label>${t('Email')}<input id="r-email" type="email" dir="ltr" autocomplete="email" maxlength="120" required></label>
      ${passwordField('r-password', 'Password, 10 characters or more', 'new-password', 'minlength="10" maxlength="200"')}</div>
    <div data-step hidden><p>${t('Write your name exactly as it is on your ID.')}</p>${memberFields()}</div>
    <div data-step hidden>${depositNote()}${rulesNow().docsOpen ? `${docInput('id')}${docInput('deposit')}<p class="hint">${t('You can add these later. After you register, your account shows how to pay the deposit. Only the shop can open these files.')}</p>` : `<p class="hint">${t('We’ll ask for your ID and deposit proof later, in your account.')}</p>`}
      <label class="check"><input type="checkbox" id="r-terms" required><span>${t('I have read and agree to the')} <button type="button" class="link" id="r-read">${t('auction terms')}</button></span></label></div>
    <div class="row"><button type="button" class="btn quiet" id="r-back" hidden>${t('Back')}</button><button class="btn" id="r-next">${t('Continue')}</button></div>
    <p class="new">${t('Already a member?')} <a href="#member">${t('Sign in')}</a></p></form>`);
  liveGate('dusk', $('#r-username'));
  startMemberFields();
  $('#r-read').onclick = () => openDialog(`<h2>${t('Auction terms')}</h2>${termsBody()}`, 'wide');
  for (const kind of Object.keys(DOCS)) if ($(`#d-${kind}`)) $(`#d-${kind}`).onchange = (e) => { if (e.target.files[0]) $(`#d-${kind}-name`).textContent = e.target.files[0].name; };
  let at = 0;
  const boxes = $$('[data-step]');
  const show = () => {
    boxes.forEach((b, i) => { b.hidden = i !== at; });
    $$('.steps3 li').forEach((li, i) => { li.className = i < at ? 'did' : i === at ? 'now' : ''; if (i === at) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
    $('#r-back').hidden = !at;
    $('#r-next').textContent = t(at === 2 ? 'Create my account' : 'Continue');
  };
  show();
  $('#r-back').onclick = () => { at -= 1; show(); };
  $('#m-join').onsubmit = async (e) => {
    e.preventDefault();
    const bad = $$('input,select', boxes[at]).find((i) => !i.checkValidity());
    if (bad) { bad.reportValidity(); flare('no'); return; }
    flare('rev');
    if (at < 2) { at += 1; show(); $('input,select', boxes[at])?.focus({ preventScroll: true }); $('#m-join').scrollIntoView({ block: 'nearest' }); return; }
    const body = { username: $('#r-username').value.trim(), email: $('#r-email').value, password: $('#r-password').value, ...readMemberFields(), terms: true };
    const files = Object.keys(DOCS).map((k) => [k, $(`#d-${k}`)?.files[0]]).filter(([, f]) => f);
    let member;
    if (!await tryGate($('#r-next'), async () => { ({ member } = await api('POST', '/api/member/register', body)); })) return;
    // The account exists now, so a document that fails can be added from the account page.
    for (const [kind, file] of files) await busy($('#r-next'), async () => { member = await sendDocument(kind, file); }, t('Sending documents…'));
    enterMember(member);
  };
}

// ---- Terms ----
function depositNote() {
  const r = rulesNow();
  return `<p>${esc(r.depositAmount ? t('The security deposit is {a}. It stays yours and is not part of the plate’s price.', { a: money(r.depositAmount) }) : t('The shop will tell you the deposit amount. It stays yours and is not part of the plate’s price.'))}</p>${r.depositInfo ? `<p class="note" dir="auto">${esc(r.depositInfo)}</p>` : ''}`;
}
const TERMS = [
  ['Who can bid', 'Only registered members the shop has approved can bid. Your legal name, address, mobile number, email and ID must be correct.'],
  ['Security deposit', 'You pay a security deposit before you can bid.'],
  ['The deposit stays yours', 'The deposit stays in your account. It is not part of the price of the plate.'],
  ['Taking the deposit back', 'You can ask for your deposit back. Once you do, you can’t bid, and when it is returned you can’t collect a plate you won.'],
  ['Your bids', 'A bid is a promise to buy at that price. You can’t take it back.'],
  ['The winner', 'When the time is up, the system picks the highest bid as the winner. It is announced to everyone by bidder number, without your name.'],
  ['Payment', 'The winner has {d} days to pay the full price and collect the plate. The plate is on hold during that time.'],
  ['If the winner doesn’t pay', 'After {d} days without full payment, the winner loses the plate and the security deposit. The shop can put the plate back in the auction or sell it.'],
  ['The shop’s rights', 'The shop can refuse or remove a member, and can stop an auction before it ends.'],
  ['Your documents', 'Your ID and deposit proof are used only to check your account. Only the shop can open them.'],
];
function termsBody() {
  const r = rulesNow(), own = lang === 'ar' ? r.termsAr || r.termsEn : r.termsEn || r.termsAr;
  if (own) return `<div class="terms">${own.split(/\n+/).map((x) => `<p dir="auto">${esc(x)}</p>`).join('')}</div>`;
  const extra = [r.depositAmount && ['Security deposit', t('The security deposit is {a}.', { a: money(r.depositAmount) })], r.extendMinutes && ['Your bids', t('A bid in the last {n} minutes adds {n} minutes, so everyone can answer.', { n: r.extendMinutes })]].filter(Boolean);
  return `<ol class="terms">${TERMS.map(([h, x]) => `<li><h3>${t(h)}</h3><p>${esc([t(x, { d: r.payDays }), ...extra.filter(([k]) => k === h).map(([, v]) => v)].join(' '))}</p></li>`).join('')}</ol>`;
}
function renderTerms() {
  $('#main').innerHTML = `<section class="page terms-page in"><h1>${t('Auction terms')}</h1><p class="lead">${t('Read these before you bid. They are short on purpose.')}</p>${termsBody()}
    <div class="row">${state.member ? `<a class="btn" href="#member">${t('My account')}</a>` : `<a class="btn" href="#join">${t('Become a member')}</a>`}</div></section>`;
}

// ---- Payment details, on a page that prints cleanly ----
const PAY_WAYS = [['Bank transfer', 'bankName', 'Bank and branch', 'bankHolder', 'bankNumber', 'Account number or IBAN'], ['E-wallet', 'walletName', 'Wallet name', 'walletHolder', 'walletNumber', 'Wallet number']];
function renderPay() {
  const m = state.member, r = rulesNow(), ways = PAY_WAYS.filter((w) => state.pay?.[w[4]]);
  const owed = [...(m.deposit === 'held' || m.deposit === 'asked' || !r.depositAmount ? [] : [[t('Security deposit'), money(r.depositAmount)]]),
    ...m.wins.filter((w) => !w.sold && !w.lapsed).map((w) => [plateLabel(w), `${money(w.price)}, ${t('by {d}', { d: day(w.payBy) })}`])];
  const row = (k, v) => `<div><dt>${esc(k)}</dt><dd><bdi>${esc(v)}</bdi></dd></div>`;
  $('#main').innerHTML = `<section class="page pay-page in"><a class="back" href="#member">${t('My account')}</a><article class="slip"><img src="icon.svg" alt="" width="44" height="44"><h1>${t('Payment details')}</h1>
      ${owed.length ? `<h2>${t('To pay')}</h2><dl>${owed.map(([k, v]) => row(k, v)).join('')}</dl>` : ''}
      ${ways.map(([title, name, nameWords, holder, number, numberWords]) => `<h2>${t(title)}</h2><dl>${[[name, nameWords], [holder, 'Name on the account'], [number, numberWords]].filter(([k]) => state.pay[k]).map(([k, w]) => row(t(w), state.pay[k])).join('')}</dl>`).join('') || `<p>${t('The shop will send you the payment details in the chat.')}</p>`}
      ${r.depositInfo ? `<p class="note" dir="auto">${esc(r.depositInfo)}</p>` : ''}
      <h2>${t('Write this with your payment')}</h2><p class="ref" dir="ltr">${esc(m.username)}</p><p>${t('Keep the receipt. For the deposit, add a photo or PDF of it to your account.')}</p></article>
    <div class="row"><button class="btn" id="print">${t('Print')}</button><button class="btn quiet" data-chat="">${t('Ask a question')}</button></div></section>`;
  $('#print').onclick = () => print();
}

// ---- Account page ----
const STANDINGS = {
  papers: ['Add your documents', 'We need a copy of your ID and the proof of your security deposit before we can approve you.'],
  pending: ['We’re checking your account', 'The shop is looking at your details and documents. The answer comes here and in your chat.'],
  refused: ['Your account wasn’t approved', 'Correct your details or documents below and we’ll look again.'],
  deposit: ['You can’t bid without a deposit', 'Pay the security deposit and add the new proof to bid again.'],
  terms: ['The auction terms have changed', 'Read them and agree to bid again.'],
  approved: ['You’re ready to bid', 'Your account is approved and your security deposit is in place.'],
};
const DEPOSITS = { none: 'Not confirmed yet', held: 'In your account', asked: 'You asked for it back', returned: 'Given back', lost: 'Lost, because a plate you won wasn’t paid in time' };

function renderMember() {
  document.body.classList.remove('gated');
  const m = state.member, [title, line] = STANDINGS[m.standing], locked = m.status === 'approved';
  const again = locked && ['returned', 'lost'].includes(m.deposit);
  const asked = m.standing === 'deposit' && m.deposit === 'asked';
  const done = [true, m.hasId && m.hasDeposit, locked, m.standing === 'approved'];
  const doc = (kind, has) => (locked && !(kind === 'deposit' && again) ? `<div class="drop done"><b>${t(DOCS[kind][0])}</b><span>${t('Checked')}</span></div>`
    : rulesNow().docsOpen ? `<label class="drop ${has ? 'has' : ''}"><b>${t(DOCS[kind][0])}</b><span>${t(has && !again ? 'Received. Choose another file to replace it.' : DOCS[kind][1])}</span><input type="file" data-doc="${kind}" accept="${DOC_TYPES}"></label>`
      : `<div class="drop"><b>${t(DOCS[kind][0])}</b><span>${t('We can’t take documents yet. Please try again later.')}</span></div>`);
  $('#main').innerHTML = `<section class="account"><div class="in">
    <header class="hi ${m.standing}"><div><p><bdi>${esc(m.firstName)} ${esc(m.lastName)}</bdi></p><h1>${t(asked ? 'Your deposit is on its way back' : title)}</h1><p>${t(asked ? 'You asked for your deposit, so you can’t bid now. The shop will contact you to return it.' : line)}</p>${m.reason ? `<p class="note" dir="auto">${esc(m.reason)}</p>` : ''}
      <div class="row">${m.standing === 'terms' ? `<a class="btn quiet" href="#terms">${t('Read the terms')}</a><button class="btn" id="m-agree">${t('I agree')}</button>` : ''}${m.standing === 'approved' && state.auction?.live ? `<a class="btn" href="#plate-${state.auction.plateId}">${t('Go to the auction')}</a>` : ''}</div></div>
      <ol class="track">${['Account', 'Documents', 'Approval', 'Bidding'].map((s, i) => `<li class="${done[i] ? 'did' : ''}">${t(s)}</li>`).join('')}</ol></header>
    ${m.wins.map((w) => `<section class="win"><div class="frame">${platePicture(state.plates.find((p) => p.id === w.plateId) ?? { number: w.number, code: w.code, scene: 'garage' })}</div><div class="facts"><h2>${esc(t(w.sold ? '{p} is yours' : w.lapsed ? '{p} is no longer on hold for you' : 'You won {p}', { p: plateLabel(w) }))}</h2><p class="big">${esc(money(w.price))}</p>
      ${w.sold || w.lapsed || !w.payBy ? '' : `<p>${esc(t('Pay in full and collect it by {d}.', { d: day(w.payBy) }))}</p>${clockBox({ endsAt: w.payBy })}`}<div class="row">${w.sold || w.lapsed ? '' : `<a class="btn" href="#pay">${t('Payment details')}</a>`}<button class="btn dark" data-chat="${w.plateId}">${t('Open chat')}</button></div></div></section>`).join('')}
    <div class="sheets"><section class="sheet"><h2>${t('Documents')}</h2>${doc('id', m.hasId)}${doc('deposit', m.hasDeposit)}<p class="hint">${t('Only the shop can open these files.')}</p></section>
      <section class="sheet"><h2>${t('Security deposit')}</h2><p class="big">${m.depositAmount && ['held', 'asked'].includes(m.deposit) ? esc(money(m.depositAmount)) : ''}</p><p>${t(DEPOSITS[m.deposit])}</p>${m.deposit === 'held' ? `<p class="hint">${t('It is not part of the price of a plate.')}</p><button class="btn quiet" id="m-back">${t('Ask for my deposit back')}</button>` : depositNote()}<p><a class="btn quiet" href="#pay">${t('Payment details')}</a></p><p><a href="#terms">${t('Auction terms')}</a></p></section>
      <form class="sheet" id="m-details"><h2>${t('Your details')}</h2>${locked ? `<dl>${[['Username', m.username], ['Email', m.email], ['Mobile number', m.mobile], ['Phone', m.phone], ['Address', m.address], ['City', cityName(m.city)]].filter(([, v]) => v).map(([k, v]) => `<div><dt>${t(k)}</dt><dd><bdi>${esc(v)}</bdi></dd></div>`).join('')}</dl><p class="hint">${t('To change these, ask us in the chat.')}</p>`
    : `${memberFields(m)}<div class="row"><button class="btn quiet">${t('Save details')}</button></div>`}</form>
      <form class="sheet" id="m-pass"><h2>${t('Password')}</h2>${passwordField('m-old', 'Current password', 'current-password')}${passwordField('m-next', 'New password, 10 characters or more', 'new-password', 'minlength="10"')}
        <div class="row"><button class="btn quiet">${t('Change password')}</button><button type="button" class="btn quiet" id="m-out">${t('Sign out')}</button></div></form></div></div></section>`;

  const update = (member, words) => { state.member = member; renderMember(); if (words) toast(t(words)); };
  if ($('#m-agree')) $('#m-agree').onclick = () => busy($('#m-agree'), async () => update((await api('POST', '/api/member/terms', {})).member));
  $$('[data-doc]').forEach((i) => { i.onchange = () => {
    const file = i.files[0];
    if (!file) return;
    i.previousElementSibling.textContent = t('Sending…');
    busy(null, async () => update(await sendDocument(i.dataset.doc, file), 'Received')).then(() => { if (i.isConnected) renderMember(); });
  }; });
  if ($('#m-back')) $('#m-back').onclick = async () => {
    if (await ask(t('Ask for your deposit back? You can’t bid after this, and if you won a plate you lose the right to collect it once the deposit is returned.'), t('Ask for it back'))) await busy($('#m-back'), async () => update((await api('POST', '/api/member/deposit-back', {})).member));
  };
  if (!locked) {
    startMemberFields(m);
    $('#m-details').onsubmit = (e) => { e.preventDefault(); busy($('#m-details .row .btn'), async () => update((await api('PUT', '/api/member', readMemberFields())).member, 'Your details are saved')); };
  }
  $('#m-pass').onsubmit = (e) => { e.preventDefault(); busy($('#m-pass .row .btn'), async () => { await api('POST', '/api/member/password', { current: $('#m-old').value, next: $('#m-next').value }); $('#m-pass').reset(); toast(t('Your new password is saved')); }); };
  $('#m-out').onclick = () => busy($('#m-out'), async () => { await api('POST', '/api/member/logout', {}); state.member = null; chat.data = { name: null, messages: [], unread: 0 }; chat.open = false; route(); loadChat().catch(() => {}); });
}

// Remembers where to go after signing in.
document.addEventListener('click', (e) => { const b = e.target.closest('[data-after]'); if (b) state.after = b.dataset.after; });
