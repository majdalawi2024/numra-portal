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
  const live = desk.auctions.find((a) => a.status === 'live'), past = desk.auctions.filter((a) => a !== live);
  adminShell('admin-auction', `${live ? liveAuctionBox(live) : auctionForm()}
    ${past.length ? `<h2 class="past">${t('Past auctions')}</h2><ul class="wanted">${past.map(pastRow).join('')}</ul>` : ''}`);
  const act = (sel, fn) => $$(sel).forEach((b) => { b.onclick = () => fn(b); });
  act('[data-open]', (b) => openThread(+b.dataset.open));
  act('[data-who]', async (b) => {
    const ok = b.dataset.to === 'approved';
    if (!ok && b.dataset.best && !await ask(t('Take this bidder out? Their bids are removed too.'), t('Take out'))) return;
    await busy(b, async () => { await api('POST', `/api/admin/auctions/${live.id}/bidder`, { buyerId: +b.dataset.who, status: b.dataset.to }); await renderAdminAuction(); });
  });
  act('[data-stop]', async (b) => {
    if (!await ask(t(live?.id === +b.dataset.stop ? 'Stop this auction? All bids are dropped and the plate goes back on sale.' : b.dataset.again ? 'Send this plate back to the auction? You set the new price and time next.' : 'Put this plate back on sale?'), t(live?.id === +b.dataset.stop ? 'Stop the auction' : b.dataset.again ? 'Back to auction' : 'Back to sale'), live?.id === +b.dataset.stop)) return;
    await busy(b, async () => { await api('POST', `/api/admin/auctions/${b.dataset.stop}/cancel`, {}); await renderAdminAuction(); if (b.dataset.again && $('#x-plate')) { $('#x-plate').value = b.dataset.again; $('#x-start').focus(); } });
  });
  act('[data-sell]', (b) => busy(b, async () => { const p = await api('PATCH', `/api/admin/plates/${b.dataset.sell}`, { sold: true }); toast(t('{p} is marked as sold', { p: plateLabel(p) })); await renderAdminAuction(); }));
  if ($('#new-auction')) $('#new-auction').onsubmit = (e) => {
    e.preventDefault();
    const body = { plateId: +$('#x-plate').value, startPrice: wholeNumber($('#x-start').value), step: wholeNumber($('#x-step').value), endsAt: new Date($('#x-end').value).getTime(), terms: $('#x-terms').value };
    busy($('#new-auction .btn'), async () => { await api('POST', '/api/admin/auctions', body); toast(t('The auction is running')); await renderAdminAuction(); });
  };
}
const keyOf = (list) => JSON.stringify(list, (k, v) => (k === 'now' ? undefined : v));

function auctionForm() {
  const free = desk.plates.filter(canSell);
  if (!free.length) return `<div class="empty"><h1>${t('No plate to auction')}</h1><p>${t('List a plate and show it in the shop first.')}</p><a class="btn" href="#admin-plates">${t('Manage plates')}</a></div>`;
  const end = new Date(Date.now() + 7 * DAY); end.setHours(20, 0, 0, 0);
  const local = new Date(end - end.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  return `<form class="sheet" id="new-auction"><h1>${t('Start an auction')}</h1>
    <label>${t('Plate')}<select id="x-plate">${free.map((p) => `<option value="${p.id}">${esc(plateLabel(p))}${p.price == null ? '' : ` · ${esc(money(p.price))}`}</option>`).join('')}</select></label>
    <div class="pair"><label>${esc(t('Starting price in {c}', { c: state.config.currency }))}<input id="x-start" inputmode="numeric" dir="ltr" required maxlength="16" placeholder="10000"></label>
    <label>${esc(t('Smallest raise in {c}', { c: state.config.currency }))}<input id="x-step" inputmode="numeric" dir="ltr" required maxlength="16" placeholder="500"></label></div>
    <label>${t('Ends')}<input id="x-end" type="datetime-local" required value="${local}"></label>
    <label>${t('Extra rules for this auction')}<textarea id="x-terms" dir="auto" rows="3" maxlength="500"></textarea></label>
    <p class="hint">${t('Only members you approved can bid. The winner is picked automatically when the time is up.')} <a href="#admin-settings">${t('Auction rules')}</a></p>
    <div class="row"><button class="btn dark">${t('Start the auction')}</button></div></form>`;
}

function liveAuctionBox(a) {
  const p = deskPlate(a.plateId);
  const button = (b, to, name, cls) => `<button class="btn ${cls}" data-who="${b.id}" data-to="${to}" data-best="${b.best ?? ''}">${t(name)}</button>`;
  return `<section class="running"><div class="frame">${platePicture(p)}</div><div class="facts"><h1>${esc(t('Auction for {p}', { p: plateLabel(p) }))}</h1>${clockBox(a)}${bidLine({ ...a, live: true })}
      <p class="hint">${esc(t('Ends {a}. Smallest raise {b}.', { a: when(a.endsAt), b: money(a.step) }))}</p>
      <div class="row"><button class="btn quiet" data-share="${p.id}">${t('Share')}</button><button class="btn danger" data-stop="${a.id}">${t('Stop the auction')}</button></div></div></section>
    <h2 class="past">${t('Bidders')}</h2>${a.bidders.length ? `<ul class="wanted">${a.bidders.map((b) => `<li><h2>${b.best ? esc(money(b.best)) : '–'}</h2>
      <div><p><bdi>${esc(b.name)}</bdi>, <bdi>${esc(cityName(b.city))}</bdi></p><p class="hint"><a href="tel:${esc(b.phone)}" dir="ltr">${esc(b.phone)}</a></p></div>
      <div><span class="state ${b.status === 'approved' ? 'live' : b.status === 'refused' ? 'sold-out' : ''}">${t({ approved: 'Can bid', refused: 'Taken out' }[b.status])}</span></div>
      <div class="row">${b.status !== 'approved' ? button(b, 'approved', 'Let back in', 'dark') : ''}${b.status !== 'refused' ? button(b, 'refused', 'Take out', 'quiet') : ''}<button class="btn quiet" data-open="${b.id}">${t('Open chat')}</button></div></li>`).join('')}</ul>`
    : `<p class="hint">${t('No bids yet. Share the plate to bring people in.')}</p>`}`;
}

// A won plate is on hold until it is paid or the time is up. Only then can it go back.
function pastRow(a) {
  const p = deskPlate(a.plateId), won = a.status === 'ended' && a.finalPrice != null, who = a.bidders.find((b) => b.id === a.winnerId), open = won && p && !p.sold;
  const busyNow = desk.auctions.some((x) => x.status === 'live');
  return `<li><h2><bdi>${esc(p ? plateLabel(p) : '–')}</bdi></h2><div><p>${esc(won ? money(a.finalPrice) : t(a.status === 'cancelled' ? 'Stopped' : 'No bids'))}</p><p class="hint">${esc(when(a.endsAt))}</p>${open ? `<p class="state ${a.lapsed ? 'sold-out' : 'live'}">${esc(a.lapsed ? t('Not paid. You decide what’s next.') : t('On hold until {d}', { d: day(a.payBy) }))}</p>` : ''}</div>
    <div>${won && who ? `<p>${t('Winner:')} <bdi>${esc(who.name)}</bdi></p><p class="hint"><a href="tel:${esc(who.phone)}" dir="ltr">${esc(who.phone)}</a></p>` : ''}</div>
    <div class="row">${open ? `<button class="btn dark" data-sell="${p.id}">${t(a.lapsed ? 'Mark as sold' : 'Paid: mark as sold')}</button>${a.lapsed ? `${busyNow ? '' : `<button class="btn quiet" data-stop="${a.id}" data-again="${p.id}">${t('Back to auction')}</button>`}<button class="btn quiet" data-stop="${a.id}">${t('Back to sale')}</button>` : ''}` : ''}${won && who ? `<button class="btn quiet" data-open="${who.id}">${t('Open chat')}</button>` : ''}</div></li>`;
}

// Keeps a running auction up to date without disturbing an open dialog.
async function refreshAdminAuction() {
  if (dialog.open || $('#new-auction')) return;
  if (keyOf(await api('GET', '/api/admin/auctions')) !== auctionKey) await renderAdminAuction();
}
