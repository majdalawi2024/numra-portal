// Favorites, visit counts and "What's my number worth?".
state.favs = new Set();
const HEART = '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>';
const localFavs = () => { try { return JSON.parse(keep.get('numra-favs')) ?? []; } catch { return []; } };
const favButton = (p, words) => { const on = state.favs.has(p.id); return `<button type="button" class="fav ${words ? 'btn quiet' : ''}" data-fav="${p.id}" aria-pressed="${on}" ${words ? '' : `aria-label="${esc(t(on ? 'Remove {p} from favorites' : 'Add {p} to favorites', { p: plateLabel(p) }))}"`}>${line(HEART)}${words ? `<span>${t(on ? 'Saved' : 'Save')}</span>` : ''}</button>`; };
const favLink = () => (state.favs.size ? `<a class="me hearts" href="#saved" aria-label="${esc(t('Your favorites'))}" title="${esc(t('Your favorites'))}">${line(HEART)}<b>${state.favs.size}</b></a>` : '');

// Favorites live on this device until we know who the visitor is. Then the shop keeps them, so it can send news.
let favsFor = null;
async function loadFavs() {
  const who = chat.data.name ?? '';
  if (favsFor === who) return;
  favsFor = who;
  if (who) {
    for (const id of localFavs()) await api('PUT', `/api/favs/${id}`).catch(() => {});
    keep.set('numra-favs', null);
    state.favs = new Set(await api('GET', '/api/favs'));
  } else state.favs = new Set(localFavs());
  paintFavs();
}
function paintFavs() {
  $$('[data-fav]').forEach((b) => { const p = state.plates.find((x) => x.id === +b.dataset.fav); if (p) b.outerHTML = favButton(p, b.classList.contains('btn')); });
  $('.hearts')?.remove();
  if (!location.hash.startsWith('#admin')) $('#links')?.insertAdjacentHTML('afterend', favLink());
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-fav]');
  if (b) busy(b, async () => {
    const id = +b.dataset.fav, add = !state.favs.has(id);
    if (chat.data.name) await api(add ? 'PUT' : 'DELETE', `/api/favs/${id}`);
    state.favs[add ? 'add' : 'delete'](id);
    if (!chat.data.name) keep.set('numra-favs', JSON.stringify([...state.favs]));
    paintFavs();
    if (add) flareHeart(id);
    if (location.hash === '#saved') renderSaved();
    else if (add) toast(t(chat.data.name ? 'Saved. We’ll tell you about price drops and auctions.' : 'Saved. Open your favorites to get news about it.'));
  });
  const n = e.target.closest('[data-news]');
  if (n) identify(async () => { await loadFavs(); if (location.hash === '#saved') renderSaved(); });
});
const flareHeart = (id) => $$(`[data-fav="${id}"]`).forEach((b) => b.classList.add('beat'));

function renderSaved() {
  const list = state.plates.filter((p) => state.favs.has(p.id));
  $('#main').innerHTML = `<section class="page in saved"><h1>${t('Your favorites')}</h1>
    ${list.length ? `${chat.data.name ? `<p>${t('We write to you in the chat when a price drops or an auction starts.')}</p>${alertBox('buyer')}`
    : `<div class="alerts"><i>${line(HEART)}</i><p>${t('Want to hear when a price drops or an auction starts? Tell us who you are.')}</p><div class="row"><button class="btn dark" data-news>${t('Get news')}</button></div></div>`}
    <ul class="grid">${list.map(card).join('')}</ul>` : `<p>${t('Press the heart on a plate to keep it here.')}</p><p><a class="btn" href="#plates">${t('See the plates')}</a></p>`}</section>`;
}

// ---- Totals for the admin's "What people want". Each plate and number counts once per visit. ----
const counted = new Set();
function countOnce(path, key, body) {
  if (state.admin || counted.has(path + key)) return;
  counted.add(path + key);
  api('POST', path, body).catch(() => {});
}
let searchTimer;
function countSearch(q) {
  clearTimeout(searchTimer);
  if (/\d.*\d/.test(digits(q))) searchTimer = setTimeout(() => countOnce('/api/searched', squash(q), { q: squash(q) }), 1800);
}
async function whatPeopleWant() {
  const w = await api('GET', '/api/admin/insights').catch(() => null); // Null until the server is restarted after an update.
  if (!w) return '';
  const bars = (rows) => { const top = Math.max(...rows.map((r) => r.n), 1); return `<ul class="bars">${rows.map((r) => `<li tabindex="0" data-tip="${esc(r.tip)}"><b><bdi>${esc(r.name)}</bdi></b><span><i style="width:${Math.max((r.n / top) * 100, 1)}%"></i></span><em>${esc(r.n)}</em></li>`).join('')}</ul>`; };
  const views = w.views.map((v) => { const p = desk.plates.find((x) => x.id === v.plateId); return p && { name: plateLabel(p), n: v.n, tip: t('{a} saved it', { a: v.saves }) }; }).filter(Boolean);
  const searches = w.searches.map((s) => ({ name: ltr(s.q), n: s.n, tip: t(s.listed ? 'You have one like it on sale' : 'Not in your shop') }));
  const missing = w.searches.filter((s) => !s.listed);
  return `<h2 class="want">${t('What people want, last 30 days')}</h2><div class="charts">
    <section class="chart"><h2>${t('Most viewed plates')}</h2>${views.length ? bars(views) : `<p class="none">${t('Visits will show here soon.')}</p>`}</section>
    <section class="chart"><h2>${t('Numbers people type most')}</h2>${searches.length ? bars(searches) : `<p class="none">${t('Searches will show here soon.')}</p>`}${missing.length ? `<p class="hint">${esc(t('Not in your shop: {n}', { n: missing.map((s) => ltr(s.q)).join(lang === 'ar' ? '، ' : ', ') }))}</p>` : ''}</section></div>`;
}

// ---- What's my number worth? ----
// How rare a number looks: repeated digits count most, then mirrors, runs such as 12345, and being short.
function rarity(number) {
  const d = [...number], n = d.length, counts = {};
  for (const c of d) counts[c] = (counts[c] ?? 0) + 1;
  const run = n > 2 && [1, -1].some((s) => d.every((c, i) => !i || +c - +d[i - 1] === s));
  return Object.values(counts).reduce((s, c) => s + c * c, 0) / (n * n) + (n > 2 && number === d.toReversed().join('') ? 0.08 : 0) + (run ? 0.6 : 0) + (5 - n) * 0.12;
}
// Compares the number with the prices buyers can already see in this shop. Returns null when there are too few.
function worthOf(number, code) {
  const priced = state.plates.filter((p) => p.price != null && /^\d+$/.test(squash(p.number))).map((p) => ({ price: p.price, code: p.code, number: squash(p.number), r: rarity(squash(p.number)) }));
  if (priced.length < 5) return null;
  const r = rarity(number), prices = priced.map((p) => p.price), most = (s) => [...s].sort((a, b) => s.split(b).length - s.split(a).length)[0];
  if (r > Math.max(...priced.map((p) => p.r)) + 0.06) return { more: Math.max(...prices) };
  if (r < Math.min(...priced.map((p) => p.r)) - 0.06) return { less: Math.min(...prices) };
  const near = priced.map((p) => ({ ...p, far: Math.abs(p.r - r) - (code && p.code === code ? 0.05 : 0) - (most(p.number) === most(number) ? 0.03 : 0) })).sort((a, b) => a.far - b.far).slice(0, 5).map((p) => p.price);
  return { low: Math.min(...near), high: Math.max(...near) };
}
const worthLink = () => (state.config.worth === false ? '' : `<a class="btn quiet" href="#worth">${t('What’s my number worth?')}</a>`);
let mineNumber = '';
function renderWorth() {
  if (state.config.worth === false) return renderShop();
  $('#main').innerHTML = `<section class="worth"><div class="in"><h1>${t('What’s my number worth?')}</h1><p>${t('Type your number to see a price range.')}</p>
      <input id="w-q" class="platebox" dir="ltr" autocomplete="off" maxlength="8" placeholder="90999 H" aria-label="${t('Your number')}" value="${esc(mineNumber)}">
      <div class="range" id="range" role="status"></div></div><div class="stagecar" id="w-car"></div></section>`;
  const paint = () => {
    mineNumber = $('#w-q').value;
    const m = digits(mineNumber).toUpperCase().replace(/[^A-Z\d]/g, '').match(/^([A-Z]?)(\d+)([A-Z]?)$/), number = m?.[2] ?? '', code = m?.[3] || m?.[1] || '';
    const p = number ? { number, code } : { number: '90999', code: 'H' };
    $('#w-car').innerHTML = `<svg viewBox="150 290 900 440" role="img" aria-label="${esc(t('A car wearing plate {p}', { p: plateLabel(p) }))}"><image href="${SCENES.studio.src}" width="1200" height="800"/>${platedOn(SCENES.studio.slot, p, SCENES.studio.shade)}</svg>`;
    if (number.length < 2) { $('#range').innerHTML = mineNumber.trim().length > 1 && !number ? `<p>${t('Type digits, with a letter if you like.')}</p>` : ''; return; }
    const w = worthOf(number, code);
    const big = !w ? t('Ask us for a price') : w.more ? t('{a} or more', { a: money(w.more) }) : w.less ? t('Less than {a}', { a: money(w.less) }) : w.low === w.high ? t('About {a}', { a: money(w.low) }) : t('{a} to {b}', { a: money(w.low), b: money(w.high) });
    const why = !w ? 'We don’t have enough prices to compare yet. Send us your number and we’ll look at it.' : w.more ? 'This number looks rarer than anything on sale here now.' : w.less ? 'The plates on sale here follow a rarer pattern.' : 'Based on asking prices of similar plates in this shop.';
    $('#range').innerHTML = `<strong>${esc(big)}</strong><p>${t(why)}</p><button class="btn dark" id="w-sell">${t('Sell it with Numra')}</button><p class="hint">${t('This is a rough guess, not an offer. The real price depends on the buyer.')}</p>`;
    $('#w-sell').onclick = () => { chat.draft = t('I want to sell my number {p}.', { p: [number, code].filter(Boolean).join(' ') }); openChat(null, 'seller'); };
  };
  $('#w-q').oninput = paint;
  paint();
}
