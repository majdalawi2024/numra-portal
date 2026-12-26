// Number requests and the auction, as the admin sees them.
const openThread = (buyerId) => { desk.chatId = buyerId; location.hash = 'admin-chats'; };
const deskPlate = (id) => desk.plates.find((p) => p.id === id);
const canSell = (p) => p.visible && !p.sold && !p.auction && !p.reserved;

// ---- Requests ----
async function renderAdminWants() {
  let wants;
  [wants, desk.plates, desk.settings] = await Promise.all([api('GET', '/api/admin/wants'), api('GET', '/api/admin/plates'), api('GET', '/api/admin/settings'), refreshChats()]);
  const fresh = (w) => w.matches.filter((id) => id !== w.toldPlate);
  wants.sort((a, b) => !!fresh(b).length - !!fresh(a).length || b.id - a.id);
  adminShell('admin-wants', wants.length ? `<div class="bar"><h1>${t('Numbers people want')}</h1></div><ul class="wanted">${wants.map((w) => `<li>
      <h2><bdi>${esc(wantLabel(w))}</bdi></h2>
      <div><p><bdi>${esc(w.name)}</bdi>, <bdi>${esc(cityName(w.city))}</bdi></p><p class="hint">${[w.budget && t('up to {a}', { a: money(w.budget) }), when(w.at)].filter(Boolean).map(esc).join(' · ')}</p></div>
      <div class="hits">${fresh(w).slice(0, 4).map((id) => `<button class="btn dark" data-tell="${w.id}" data-plate="${id}">${esc(t('Tell them about {p}', { p: plateLabel(deskPlate(id)) }))}</button>`).join('')
        || `<span class="hint">${esc(w.toldPlate && deskPlate(w.toldPlate) ? t('Told about {p}', { p: plateLabel(deskPlate(w.toldPlate)) }) : t('No match yet'))}</span>`}</div>
      <div class="row"><button class="btn quiet" data-open="${w.buyerId}">${t('Open chat')}</button><button class="btn quiet" data-drop="${w.id}">${t('Remove')}</button></div></li>`).join('')}</ul>`
    : `<div class="empty"><h1>${t('No requests yet')}</h1><p>${t('When someone asks for a number you don’t have, it shows here. You’ll see a match as soon as you list one.')}</p></div>`);
  $$('[data-tell]').forEach((b) => { b.onclick = () => busy(b, async () => { await api('POST', `/api/admin/wants/${b.dataset.tell}/tell`, { plateId: +b.dataset.plate }); toast(t('Sent to their chat')); await renderAdminWants(); }); });
  $$('[data-open]').forEach((b) => { b.onclick = () => openThread(+b.dataset.open); });
  $$('[data-drop]').forEach((b) => { b.onclick = async () => {
    if (await ask(t('Remove this request?'), t('Remove'))) await busy(b, async () => { await api('DELETE', `/api/admin/wants/${b.dataset.drop}`); await renderAdminWants(); });
  }; });
}

// After listing a plate: how many people asked for one like it.
async function wantedBy(plateId) {
  const wants = await api('GET', '/api/admin/wants').catch(() => []);
  return wants.filter((w) => w.matches.includes(plateId)).length;
}

// ---- Auction ----
let auctionKey = '';
async function renderAdminAuction() {
  [desk.auctions, desk.plates, desk.settings] = await Promise.all([api('GET', '/api/admin/auctions'), api('GET', '/api/admin/plates'), api('GET', '/api/admin/settings'), refreshChats()]);
  auctionKey = keyOf(desk.auctions);
  if (desk.auctions[0]) clockGap = desk.auctions[0].now - Date.now();
  const running = desk.auctions.filter((a) => a.status === 'live' && !a.upcoming), soon = desk.auctions.filter((a) => a.upcoming).sort((a, b) => a.startsAt - b.startsAt);
  const past = desk.auctions.filter((a) => a.status !== 'live');
  adminShell('admin-auction', `<div class="bar"><h1>${t('Auctions')}</h1><button class="btn dark" id="new">${t('Create new auction')}</button></div>
    ${running.length + soon.length ? '' : `<div class="empty"><h2>${t('No auction yet')}</h2><p>${t('Pick a plate, set the start and end dates, and the plate moves from direct sale to auction.')}</p></div>`}
    ${running.map(liveAuctionBox).join('')}
    ${soon.length ? `<h2 class="past">${t('Coming up')}</h2><ul class="wanted">${soon.map(soonRow).join('')}</ul>` : ''}
    ${past.length ? `<h2 class="past">${t('Past auctions')}</h2><ul class="wanted">${past.map(pastRow).join('')}</ul>` : ''}`);
  $('#new').onclick = () => editAuction();
  const act = (sel, fn) => $$(sel).forEach((b) => { b.onclick = () => fn(b); });
  const byId = (id) => desk.auctions.find((a) => a.id === +id);
  act('[data-open]', (b) => openThread(+b.dataset.open));
  act('[data-change]', (b) => editAuction(byId(b.dataset.change)));
  act('[data-who]', async (b) => {
    const ok = b.dataset.to === 'approved';
    if (!ok && b.dataset.best && !await ask(t('Take this bidder out? Their bids are removed too.'), t('Take out'))) return;
    await busy(b, async () => { await api('POST', `/api/admin/auctions/${b.dataset.in}/bidder`, { buyerId: +b.dataset.who, status: b.dataset.to }); await renderAdminAuction(); });
  });
  act('[data-stop]', async (b) => {
    const a = byId(b.dataset.stop), again = +b.dataset.again;
    const [question, yes] = a.upcoming ? ['Cancel this auction? The plate goes back to direct sale.', 'Cancel the auction'] : a.status === 'live' ? ['Stop this auction? All bids are dropped and the plate goes back on sale.', 'Stop the auction']
      : again ? ['Send this plate back to the auction? You set the new price and time next.', 'Back to auction'] : ['Put this plate back on sale?', 'Back to sale'];
    if (!await ask(t(question), t(yes), a.status === 'live')) return;
    await busy(b, async () => { await api('POST', `/api/admin/auctions/${a.id}/cancel`, {}); await renderAdminAuction(); if (again) editAuction(null, again); });
  });
  act('[data-sell]', (b) => busy(b, async () => { const p = await api('PATCH', `/api/admin/plates/${b.dataset.sell}`, { sold: true }); toast(t('{p} is marked as sold', { p: plateLabel(p) })); await renderAdminAuction(); }));
}
const keyOf = (list) => JSON.stringify(list, (k, v) => (k === 'now' ? undefined : v));

// A time as the date field wants it, in this device's time zone.
const localTime = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

// Creates an auction, or changes one. Once bidding is open, only the end can move, and only later.
function editAuction(a = null, plateId = a?.plateId) {
  const open = a && !a.upcoming, free = a ? [deskPlate(a.plateId)] : desk.plates.filter(canSell);
  if (!free.length) return openDialog(`<h2>${t('No plate to auction')}</h2><p>${t('Every plate is hidden, sold, reserved or already on auction. Add a plate, or show one in the shop.')}</p><div class="row"><a class="btn" href="#admin-plates">${t('Manage plates')}</a></div>`, 'small');
  const evening = new Date(Date.now() + 7 * DAY); evening.setHours(20, 0, 0, 0);
  const picked = free.find((p) => p.id === plateId) ?? free[0], later = !!a?.upcoming;
  openDialog(`<form id="new-auction"><h2>${esc(a ? t('Auction for {p}', { p: plateLabel(picked) }) : t('Create new auction'))}</h2><div class="cols">
    <div class="look"><div class="frame" id="x-look"></div>${a ? '' : `<label>${t('Plate')}<select id="x-plate">${free.map((p) => `<option value="${p.id}" ${p === picked ? 'selected' : ''}>${esc(plateLabel(p))}${p.price == null ? '' : ` · ${esc(money(p.price))}`}</option>`).join('')}</select></label>`}
      <p class="hint">${t(open ? 'Bidding is open, so the end can only move later.' : 'This plate will show as on auction. Direct sale and offers stay off until the auction is over.')}</p></div>
    <div class="fields">${open ? '' : `<fieldset class="seg two"><legend class="sr">${t('Starts')}</legend>${[['now', 'Start now'], ['later', 'Start on a date']].map(([v, n]) => `<label><input type="radio" name="x-when" value="${v}" ${(v === 'later') === later ? 'checked' : ''}><span>${t(n)}</span></label>`).join('')}</fieldset>
      <label id="x-start-box">${t('Starts')}<input id="x-from" type="datetime-local" value="${localTime(later ? a.startsAt : Date.now() + DAY)}"></label>`}
      <label>${t('Ends')}<input id="x-end" type="datetime-local" required value="${localTime(a?.endsAt ?? +evening)}"></label>
      ${open ? '' : `<div class="row days">${[1, 3, 7, 14].map((n) => `<button type="button" class="btn quiet" data-days="${n}">${t({ 1: '1 day', 14: '2 weeks' }[n] ?? '{n} days', { n })}</button>`).join('')}</div>
      <div class="pair"><label>${esc(t('Starting price in {c}', { c: state.config.currency }))}<input id="x-start" inputmode="numeric" dir="ltr" required maxlength="16" placeholder="10000" value="${a?.startPrice ?? ''}"></label>
      <label>${esc(t('Smallest raise in {c}', { c: state.config.currency }))}<input id="x-step" inputmode="numeric" dir="ltr" required maxlength="16" placeholder="500" value="${a?.step ?? ''}"></label></div>
      <label>${t('Extra rules for this auction')}<textarea id="x-terms" dir="auto" rows="2" maxlength="500">${esc(a?.terms)}</textarea></label>
      <p class="hint">${t('Only members you approved can bid. The winner is picked automatically when the time is up.')} <a href="#admin-settings">${t('Auction rules')}</a></p>`}</div></div>
    <p class="error" id="x-err" role="alert"></p><div class="row"><button class="btn dark" id="x-go"></button></div></form>`, 'wide');
  const starts = () => (!open && $('[name=x-when]:checked').value === 'later' ? new Date($('#x-from').value).getTime() : null);
  const paint = () => {
    $('#x-look').innerHTML = platePicture(a ? picked : free.find((p) => p.id === +$('#x-plate').value));
    if (!open) { const l = $('[name=x-when]:checked').value === 'later'; $('#x-start-box').hidden = !l; $('#x-from').required = l; $('#x-go').textContent = t(a ? 'Save changes' : l ? 'Schedule the auction' : 'Start the auction'); } else $('#x-go').textContent = t('Save changes');
  };
  paint();
  $$('#x-plate,[name=x-when]').forEach((el) => { el.onchange = paint; });
  $$('[data-days]').forEach((b) => { b.onclick = () => { $('#x-end').value = localTime((starts() || Date.now()) + b.dataset.days * DAY); }; });
  $('#new-auction').onsubmit = async (e) => {
    e.preventDefault();
    const end = $('#x-end').value;
    // The field has no seconds, so an end that wasn't touched is sent as it was.
    const body = { endsAt: a && end === localTime(a.endsAt) ? a.endsAt : new Date(end).getTime(), ...(!open && { startsAt: starts(), startPrice: wholeNumber($('#x-start').value), step: wholeNumber($('#x-step').value), terms: $('#x-terms').value }), ...(!a && { plateId: +$('#x-plate').value }) };
    $('#x-go').disabled = true;
    try {
      const made = await api(a ? 'PUT' : 'POST', `/api/admin/auctions${a ? `/${a.id}` : ''}`, body);
      dialog.close();
      toast(t(a ? 'The auction is saved' : made.upcoming ? 'The auction is scheduled' : 'The auction is running'));
      if (location.hash === '#admin-auction') await renderAdminAuction(); else location.hash = 'admin-auction';
    } catch (x) { if ($('#x-err')) { $('#x-err').textContent = t(x.message); $('#x-go').disabled = false; } }
  };
}

function soonRow(a) {
  const p = deskPlate(a.plateId);
  return `<li><h2><bdi>${esc(plateLabel(p))}</bdi></h2><div><p>${esc(t('Starts {a}', { a: when(a.startsAt) }))}</p><p class="hint">${esc(t('Ends {a}', { a: when(a.endsAt) }))}</p></div>
    <div><p>${esc(money(a.startPrice))}</p><p class="hint">${esc(t('Smallest raise {b}', { b: money(a.step) }))}</p></div>
    <div class="row"><button class="btn dark" data-change="${a.id}">${t('Change')}</button><button class="btn quiet" data-share="${p.id}">${t('Share')}</button><button class="btn quiet" data-stop="${a.id}">${t('Cancel')}</button></div></li>`;
}

function liveAuctionBox(a) {
  const p = deskPlate(a.plateId);
  const button = (b, to, name, cls) => `<button class="btn ${cls}" data-in="${a.id}" data-who="${b.id}" data-to="${to}" data-best="${b.best ?? ''}">${t(name)}</button>`;
  return `<section class="running"><div class="frame">${platePicture(p)}</div><div class="facts"><h2>${esc(t('Auction for {p}', { p: plateLabel(p) }))}</h2>${clockBox(a)}${bidLine({ ...a, live: true })}
      <p class="hint">${esc(t('Started {s}. Ends {a}. Smallest raise {b}.', { s: when(a.startsAt), a: when(a.endsAt), b: money(a.step) }))}</p>
      <div class="row"><button class="btn quiet" data-share="${p.id}">${t('Share')}</button><button class="btn quiet" data-change="${a.id}">${t('Change the end')}</button><button class="btn danger" data-stop="${a.id}">${t('Stop the auction')}</button></div></div></section>
    <h2 class="past">${t('Bidders')}</h2>${a.bidders.length ? `<ul class="wanted">${a.bidders.map((b) => `<li><h2>${b.best ? esc(money(b.best)) : '–'}</h2>
      <div><p><bdi>${esc(b.name)}</bdi>, <bdi>${esc(cityName(b.city))}</bdi></p><p class="hint"><a href="tel:${esc(b.phone)}" dir="ltr">${esc(b.phone)}</a></p></div>
      <div><span class="state ${b.status === 'approved' ? 'live' : b.status === 'refused' ? 'sold-out' : ''}">${t({ approved: 'Can bid', refused: 'Taken out' }[b.status])}</span></div>
      <div class="row">${b.status !== 'approved' ? button(b, 'approved', 'Let back in', 'dark') : ''}${b.status !== 'refused' ? button(b, 'refused', 'Take out', 'quiet') : ''}<button class="btn quiet" data-open="${b.id}">${t('Open chat')}</button></div></li>`).join('')}</ul>`
    : `<p class="hint">${t('No bids yet. Share the plate to bring people in.')}</p>`}`;
}

// A won plate is on hold until it is paid or the time is up. Only then can it go back.
function pastRow(a) {
  const p = deskPlate(a.plateId), won = a.status === 'ended' && a.finalPrice != null, who = a.bidders.find((b) => b.id === a.winnerId), open = won && p && !p.sold;
  return `<li><h2><bdi>${esc(p ? plateLabel(p) : '–')}</bdi></h2><div><p>${esc(won ? money(a.finalPrice) : t(a.status === 'cancelled' ? 'Stopped' : 'No bids'))}</p><p class="hint">${esc(when(a.endsAt))}</p>${open ? `<p class="state ${a.lapsed ? 'sold-out' : 'live'}">${esc(a.lapsed ? t('Not paid. You decide what’s next.') : t('On hold until {d}', { d: day(a.payBy) }))}</p>` : ''}</div>
    <div>${won && who ? `<p>${t('Winner:')} <bdi>${esc(who.name)}</bdi></p><p class="hint"><a href="tel:${esc(who.phone)}" dir="ltr">${esc(who.phone)}</a></p>` : ''}</div>
    <div class="row">${open ? `<button class="btn dark" data-sell="${p.id}">${t(a.lapsed ? 'Mark as sold' : 'Paid: mark as sold')}</button>${a.lapsed ? `<button class="btn quiet" data-stop="${a.id}" data-again="${p.id}">${t('Back to auction')}</button><button class="btn quiet" data-stop="${a.id}">${t('Back to sale')}</button>` : ''}` : ''}${won && who ? `<button class="btn quiet" data-open="${who.id}">${t('Open chat')}</button>` : ''}</div></li>`;
}

// Keeps a running auction up to date without disturbing an open dialog.
async function refreshAdminAuction() {
  if (dialog.open) return;
  if (keyOf(await api('GET', '/api/admin/auctions')) !== auctionKey) await renderAdminAuction();
}
