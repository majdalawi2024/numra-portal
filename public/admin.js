// What the admin sees: plates, chats and settings.
const AI_LOOKS = { garage: 'Underground garage', fog: 'Foggy road', city: 'City at night', hills: 'Green hills', snow: 'Snowy mountain', desert: 'Desert road' };
const desk = { plates: [], chats: [], settings: {}, chatId: null, last: null };

function renderLogin() {
  gate('hero', 'ADMIN', `<form id="login"><h1>${t('Your garage is waiting')}</h1><p>${t('Sign in to run the shop.')}</p>
    <label>${t('Username')}<input id="user" dir="ltr" autocomplete="username" autocapitalize="none" required></label>
    ${passwordField('pw', 'Password', 'current-password')}<button class="btn">${t('Sign in')}</button></form>`);
  liveGate($('#user'), 'hero');
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    if (!await tryGate($('#login .btn'), () => api('POST', '/api/login', { username: $('#user').value, password: $('#pw').value }))) return;
    state.admin = true;
    renewAlerts('admin');
    await driveIn();
    route();
  };
  if (matchMedia('(min-width: 760px)').matches) $('#user').focus();
}

const adminShell = (tab, body) => {
  const unread = desk.chats.reduce((n, c) => n + c.unread, 0);
  $('#main').innerHTML = `<section class="desk"><div class="in"><nav class="tabs" aria-label="Admin">
    ${[['admin', 'Dashboard'], ['admin-plates', 'Plates'], ['admin-chats', 'Chats'], ['admin-wants', 'Requests'], ['admin-auction', 'Auction'], ['admin-members', 'Members'], ['admin-settings', 'Settings']].map(([h, n]) =>
      `<a href="#${h}" ${h === tab ? 'aria-current="page"' : ''}>${t(n)}${h === 'admin-chats' ? `<b id="unread" ${unread ? '' : 'hidden'}>${unread}</b>` : h === 'admin-members' ? `<b id="waiting" ${desk.waiting ? '' : 'hidden'}>${desk.waiting ?? 0}</b>` : ''}</a>`).join('')}
    <button class="btn quiet" id="out">${t('Sign out')}</button></nav>${desk.settings.starterLogin ? `<p class="warn">${t('You are still using the starter password. Change it before the portal goes online.')} <a href="#admin-settings">${t('Change it')}</a></p>` : ''}${body}</div></section>`;
  $('#out').onclick = () => busy($('#out'), async () => { if (alertsOn('admin')) await turnOffAlerts('admin', true).catch(() => {}); await api('POST', '/api/logout', {}); state.admin = false; location.hash = 'plates'; });
};

async function refreshChats() {
  [desk.chats, { n: desk.waiting }] = await Promise.all([api('GET', '/api/admin/chats'), api('GET', '/api/admin/members/waiting').catch(() => ({ n: 0 }))]);
  if ($('#waiting')) { $('#waiting').hidden = !desk.waiting; $('#waiting').textContent = desk.waiting; }
  const n = desk.chats.reduce((s, c) => s + c.unread, 0), el = $('#unread');
  if (el) { el.hidden = !n; el.textContent = n; }
}

const stateOf = (p) => (p.sold ? 'Sold' : p.auction === 'upcoming' ? 'Auction soon' : p.auction ? 'On auction' : p.reserved ? 'Reserved' : p.visible ? 'For sale' : 'Hidden');

// ---- Dashboard ----
const DAY = 864e5;
const days = (ms) => ms < DAY ? t('less than a day') : new Intl.NumberFormat(locale(), { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(Math.floor(ms / DAY));
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

async function renderDashboard() {
  [desk.plates, desk.settings] = await Promise.all([api('GET', '/api/admin/plates'), api('GET', '/api/admin/settings'), refreshChats()]);
  drawCards();
  const people = await whatPeopleWant();
  const age = (p) => (p.sold ? p.soldAt : Date.now()) - p.createdAt;
  const sold = desk.plates.filter((p) => p.sold), listed = desk.plates.filter((p) => !p.sold && p.visible), hidden = desk.plates.filter((p) => !p.sold && !p.visible);
  const worthOf = (p) => (p.sold ? p.soldPrice ?? p.price : p.price);
  const worth = (list) => list.reduce((n, p) => n + (worthOf(p) ?? 0), 0);
  const notes = (...list) => list.filter(Boolean).join(' · ');
  const unpriced = (list) => { const a = list.filter((p) => worthOf(p) == null).length; return a && t('{a} without a price', { a }); };
  const tile = (name, value, sub, cls = '') => `<div class="tile ${cls}"><dt>${t(name)}</dt><dd>${esc(value)}</dd>${sub ? `<dd class="sub">${esc(sub)}</dd>` : ''}</div>`;
  const small = (n) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n);

  // The last six months of sales, this month last.
  const today = new Date();
  const months = [5, 4, 3, 2, 1, 0].map((back) => {
    const from = new Date(today.getFullYear(), today.getMonth() - back, 1), to = new Date(today.getFullYear(), today.getMonth() - back + 1, 1);
    const list = sold.filter((p) => p.soldAt >= from && p.soldAt < to);
    return { name: from.toLocaleDateString(locale(), { month: 'short' }), total: worth(list), count: list.length };
  });
  const top = Math.max(...months.map((m) => m.total), 1);
  const oldest = [...listed].sort((a, b) => age(b) - age(a)).slice(0, 5);
  const longest = Math.max(...oldest.map(age), 1);
  const rows = [...[...listed, ...hidden].sort((a, b) => age(b) - age(a)), ...sold.sort((a, b) => b.soldAt - a.soldAt)];

  adminShell('admin', `<h1 class="sr">${t('Dashboard')}</h1>${alertsOn('admin') || window.NoorApi.demo ? '' : alertBox('admin')}<dl class="tiles">
    ${tile('Value of listed plates', money(worth(listed)), notes(hidden.length && t('plus {a} hidden', { a: money(worth(hidden)) }), unpriced(listed)), 'lead')}
    ${tile('Value of sold plates', money(worth(sold)), unpriced(sold), 'won')}
    ${tile('Listed plates', listed.length, hidden.length && t('plus {a} hidden', { a: hidden.length }))}
    ${tile('Sold plates', sold.length, sold.length && t('sold after {a} on average', { a: days(mean(sold.map(age))) }))}
    ${tile('Average time on sale', listed.length ? days(mean(listed.map(age))) : '–', listed.length && t('longest {a}', { a: days(Math.max(...listed.map(age))) }))}</dl>
    <div class="charts">
      <section class="chart"><h2>${esc(t('Sales by month, {c}', { c: state.config.currency }))}</h2>${months.some((m) => m.total) ? `<ul class="cols6">${months.map((m) => `
        <li tabindex="0" data-tip="${esc(`${money(m.total)} · ${t('{a} sold', { a: m.count })}`)}"><div><span>${m.total ? small(m.total) : ''}</span><i style="height:${m.total / top * 100}%"></i></div><b>${esc(m.name)}</b></li>`).join('')}</ul>` : `<p class="none">${t('Your sales will show here once a plate with a price is sold.')}</p>`}</section>
      <section class="chart"><h2>${t('Longest on sale')}</h2>${oldest.length ? `<ul class="bars">${oldest.map((p) => `
        <li tabindex="0" data-tip="${esc(p.price == null ? t('No price set') : money(p.price))}"><b><bdi>${esc(plateLabel(p))}</bdi></b><span><i style="width:${Math.max(age(p) / longest * 100, 1)}%"></i></span><em>${days(age(p))}</em></li>`).join('')}</ul>` : `<p class="none">${t('No plates are on sale right now.')}</p>`}</section></div>
    ${people}
    <div class="bar"><h2>${t(rows.length ? 'All plates' : 'No plates yet')}</h2><a class="btn" href="#admin-plates">${t(rows.length ? 'Manage plates' : 'List your first plate')}</a></div>
    ${rows.length ? `<table class="ledger"><thead><tr>${['Plate', 'Status', 'Price', 'Listed on', 'Time on sale'].map((h) => `<th scope="col">${t(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((p) => `<tr>
      <th scope="row"><div class="frame">${platePicture(p)}</div><bdi>${esc(plateLabel(p))}</bdi></th><td><span class="state ${p.sold ? 'sold-out' : p.visible ? 'live' : ''}">${t(stateOf(p))}</span></td><td>${worthOf(p) == null ? t('No price set') : esc(money(worthOf(p)))}</td>
      <td>${esc(new Date(p.createdAt).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }))}</td><td>${esc(p.sold ? t('sold in {a}', { a: days(age(p)) }) : days(age(p)))}</td></tr>`).join('')}</tbody></table>
    <p class="hint">${t('Sold value uses what each plate sold for. If you didn’t enter that, it uses the listed price.')}</p>` : ''}`);
}

// ---- Plates ----
async function renderAdminPlates() {
  [desk.plates, desk.settings] = await Promise.all([api('GET', '/api/admin/plates'), api('GET', '/api/admin/settings'), refreshChats()]);
  paintAdminPlates();
  drawCards();
}

function paintAdminPlates() {
  const n = (f) => desk.plates.filter(f).length;
  adminShell('admin-plates', `
    <div class="bar"><h1>${desk.plates.length ? [t('{a} on sale', { a: n((p) => p.visible && !p.sold) }), t('{a} sold', { a: n((p) => p.sold) }), t('{a} hidden', { a: n((p) => !p.visible) })].map((x) => `<span>${x}</span>`).join('') : t('List your first plate')}</h1><button class="btn" id="add">${t('Add a plate')}</button></div>
    ${desk.plates.length ? `<ul class="stock">${desk.plates.map((p) => `
      <li data-id="${p.id}" class="${p.visible ? '' : 'off'}">
        <div class="frame">${platePicture(p)}</div>
        <div class="what"><h2><bdi>${esc(plateLabel(p))}</bdi></h2><p>${p.price == null ? t('No price set') : esc(money(p.price)) + (p.showPrice ? '' : ` (${t('price hidden')})`)}</p>${p.auction || p.reserved ? `<p class="state live">${t(stateOf(p))}</p>` : ''}</div>
        <label class="switch"><input type="checkbox" data-set="visible" ${p.visible ? 'checked' : ''}><i></i>${t('Show in shop')}</label>
        <label class="switch"><input type="checkbox" data-set="sold" ${p.sold ? 'checked' : ''}><i></i>${t('Sold')}</label>
        <div class="row">${p.auction ? `<a class="btn quiet" href="#admin-auction">${t('See the auction')}</a>` : canSell(p) ? `<button class="btn dark" data-to-auction="${p.id}">${t('Put on auction')}</button>` : ''}<button class="btn quiet" data-share="${p.id}" data-shape="video">${t('Make video')}</button><button class="btn quiet" data-share="${p.id}">${t('Share')}</button><button class="btn quiet" data-edit>${t('Edit')}</button></div>
      </li>`).join('')}</ul>` : `<p class="lead">${t('Add the number, choose a picture and set a price. It appears in the shop as soon as you save it.')}</p>`}`);
  $('#add').onclick = () => editPlate();
  $$('[data-to-auction]').forEach((b) => { b.onclick = () => editAuction(null, +b.dataset.toAuction); });
  $$('.stock li').forEach((li) => {
    const p = desk.plates.find((x) => x.id === +li.dataset.id);
    $('[data-edit]', li).onclick = () => editPlate(p);
    $$('[data-set]', li).forEach((box) => { box.onchange = () => setFlag(p, box.dataset.set, box.checked); });
  });
}

async function setFlag(p, key, value, quiet) {
  const words = { visible: ['{p} is hidden', '{p} is in the shop'], sold: ['{p} is back on sale', '{p} is marked as sold'] }[key][+value];
  await busy(null, async () => {
    const next = await api('PATCH', `/api/admin/plates/${p.id}`, { [key]: value });
    desk.plates = desk.plates.map((x) => (x.id === p.id ? next : x));
    toast(t(words, { p: plateLabel(p) }), quiet ? null : () => setFlag(p, key, !value, true));
  });
  if (location.hash === '#admin-chats') paintThread(true); else if (location.hash === '#admin-plates') paintAdminPlates();
}

// Shrinks a photo in the browser. This also strips its location data.
async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('That file isn’t a picture we can read. Use JPG, PNG or WebP.'); });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
}

function editPlate(old) {
  const p = old ? { ...old } : { code: 'H', number: '', note: '', style: 'green', picture: 'drawn', scene: Object.keys(SCENES)[desk.plates.length % 6], image: null, price: null, showPrice: true, visible: true, sold: false };
  const images = { [p.picture]: p.image };
  const ai = desk.settings.aiReady;
  openDialog(`<form id="edit"><h2>${t(old ? 'Edit plate' : 'Add a plate')}</h2>
    <div class="cols"><div class="look"><div class="frame" id="preview"></div>
      <fieldset class="seg"><legend>${t('Picture')}</legend>
        ${[['drawn', 'Car scene'], ['ai', 'AI'], ['upload', 'My photo']].map(([v, n]) => `<label><input type="radio" name="picture" value="${v}" ${p.picture === v ? 'checked' : ''}><span>${t(n)}</span></label>`).join('')}</fieldset>
      <fieldset data-for="drawn" class="scenes"><legend class="sr">${t('Scene')}</legend>${Object.entries(SCENES).map(([k, s]) => `<label><input type="radio" name="scene" value="${k}" ${k === p.scene ? 'checked' : ''}><img src="${s.src}" alt=""><span>${t(s.name)}</span></label>`).join('')}</fieldset>
      <div data-for="ai">${ai ? `<label>${t('Place')}<select id="look">${Object.entries(AI_LOOKS).map(([k, n]) => `<option value="${k}">${t(n)}</option>`).join('')}</select></label>
        <label>${t('Or describe your own')}<input id="idea" maxlength="300" placeholder="${t('A black coupe by the sea at sunrise')}"></label>
        <button type="button" class="btn dark" id="paint">${t('Generate picture')}</button><p class="hint">${t('Takes up to a minute or two. AI makes the car photo and your exact number goes on top.')}</p>`
      : `<p class="hint">${esc(t(desk.settings.aiNote || 'AI pictures need an OpenAI key. Add yours in Settings and they switch on right away.'))}</p>`}</div>
      <div data-for="upload"><label>${t('Choose a photo')}<input type="file" id="file" accept="image/jpeg,image/png,image/webp"></label></div>
    </div><div class="fields">
      <div class="trio"><label>${t('Number')}<input id="number" dir="ltr" maxlength="8" required value="${esc(p.number)}" placeholder="90999" inputmode="numeric" autocomplete="off"></label>
      <label>${t('Letter')}<input id="code" dir="ltr" maxlength="3" value="${esc(p.code)}" placeholder="H" autocomplete="off"></label>
      <label>${t('Lettering')}<select id="style">${Object.entries(PLATE_STYLES).map(([k, s]) => `<option value="${k}" ${k === p.style ? 'selected' : ''}>${t(s.name)}</option>`).join('')}</select></label></div>
      <label>${esc(t('Price in {c}', { c: state.config.currency }))}<input id="price" inputmode="numeric" value="${p.price ?? ''}" placeholder="25000" autocomplete="off"></label>
      <label class="switch"><input type="checkbox" id="showPrice" ${p.showPrice ? 'checked' : ''}><i></i>${t('Show the price to buyers')}</label>
      <label class="switch"><input type="checkbox" id="visible" ${p.visible ? 'checked' : ''}><i></i>${t('Show this plate in the shop')}</label>
      <label class="switch"><input type="checkbox" id="sold" ${p.sold ? 'checked' : ''}><i></i>${t('Sold')}</label>
      ${old?.sold ? `<label id="sold-for">${esc(t('Sold for, in {c}', { c: state.config.currency }))}<input id="soldPrice" inputmode="numeric" value="${p.soldPrice ?? ''}" placeholder="${p.price ?? ''}" autocomplete="off"></label>` : ''}
      <label>${t('Note for buyers')}<textarea id="note" rows="2" maxlength="300">${esc(p.note)}</textarea></label>
    </div></div>
    <p class="error" id="err" role="alert"></p>
    <div class="row"><button class="btn" id="save">${t(old ? 'Save changes' : 'List this plate')}</button>${old ? `<button type="button" class="btn danger" id="del">${t('Delete')}</button>` : ''}</div></form>`, 'wide');

  const read = () => {
    for (const k of ['code', 'number', 'note']) p[k] = $(`#${k}`).value;
    for (const k of ['showPrice', 'visible', 'sold']) p[k] = $(`#${k}`).checked;
    p.style = $('#style').value; p.scene = $('[name=scene]:checked')?.value ?? p.scene;
    p.picture = $('[name=picture]:checked').value;
    p.image = images[p.picture] ?? null;
  };
  const paint = () => {
    read();
    $$('[data-for]').forEach((d) => { d.hidden = d.dataset.for !== p.picture; });
    $('#preview').innerHTML = p.picture !== 'drawn' && !p.image
      ? `<div class="blank">${t(p.picture === 'ai' ? 'Your AI picture will appear here' : 'Your photo will appear here')}</div>`
      : platePicture({ ...p, code: p.code.toUpperCase(), number: p.number.toUpperCase() || '90999' });
  };
  $('#edit').oninput = paint;
  paint();

  const picture = (kind, button, label, make) => busy(button, async () => {
    $('#err').textContent = '';
    const { image } = await make();
    images[kind] = image;
    if ($('#edit')) paint();
  }, label);
  $('#file').onchange = (e) => {
    const f = e.target.files[0];
    if (f) picture('upload', $('#save'), t('Adding photo…'), async () => api('POST', '/api/admin/upload', await shrink(f)));
  };
  if (ai) $('#paint').onclick = () => picture('ai', $('#paint'), t('Painting…'), () => api('POST', '/api/admin/ai-picture', { look: $('#look').value, idea: $('#idea').value }));
  $('#edit').onsubmit = async (e) => {
    e.preventDefault();
    read();
    const price = $('#price').value.replace(/[\s,]/g, '');
    if (!/^\d*$/.test(price)) { $('#err').textContent = t('Price must be a whole number.'); return; }
    const { code, number, note, style, picture: pic, scene, image, showPrice, visible, sold } = p;
    const body = { code, number, note, style, picture: pic, scene, image, showPrice, visible, sold, price: price ? +price : null };
    if ($('#soldPrice') && sold) {
      const got = $('#soldPrice').value.trim();
      body.soldPrice = got ? wholeNumber(got) : null;
      if (got && !body.soldPrice) { $('#err').textContent = t('Price must be a whole number.'); return; }
    }
    $('#save').disabled = true;
    try {
      const saved = await (old ? api('PATCH', `/api/admin/plates/${old.id}`, body) : api('POST', '/api/admin/plates', body));
      dialog.close();
      toast(t(old ? '{p} is saved' : visible ? '{p} is in the shop' : '{p} is saved, but hidden', { p: plateLabel(saved) }));
      await renderAdminPlates();
      const n = old ? 0 : await wantedBy(saved.id);
      if (n) { location.hash = 'admin-wants'; toast(t('{p} fits a number someone asked for', { p: plateLabel(saved) })); }
    } catch (err) {
      if ($('#err')) { $('#err').textContent = t(err.message); $('#save').disabled = false; } else toast(t(err.message));
    }
  };
  if (old) $('#del').onclick = async () => {
    if (!await ask(t('Delete {p} for good?', { p: plateLabel(old) }), t('Delete plate'))) return;
    await busy(null, async () => { await api('DELETE', `/api/admin/plates/${old.id}`); toast(t('{p} is deleted', { p: plateLabel(old) })); await renderAdminPlates(); });
  };
}

// ---- Chats ----
async function renderAdminChats() {
  [desk.plates, desk.settings] = await Promise.all([api('GET', '/api/admin/plates'), api('GET', '/api/admin/settings'), refreshChats()]);
  if (!desk.chats.some((c) => c.id === desk.chatId)) desk.chatId = null;
  desk.last = null;
  if (!desk.chats.length) return adminShell('admin-chats', `<div class="empty"><h1>${t('No chats yet')}</h1><p>${t('When a buyer writes to you, the chat opens here.')}</p></div>`);
  adminShell('admin-chats', '<div class="inbox"><ul id="people"></ul><div id="thread"></div></div>');
  if (!desk.chatId && matchMedia('(min-width: 760px)').matches) desk.chatId = desk.chats[0].id;
  paintPeople();
  await paintThread(true);
}

function paintPeople() {
  const box = $('#people');
  if (!box) return;
  $('.inbox').classList.toggle('reading', !!desk.chatId);
  box.innerHTML = desk.chats.map((c) => `<li><button data-id="${c.id}" ${c.id === desk.chatId ? 'aria-current="true"' : ''}>
    <strong><bdi>${esc(c.name)}</bdi>${c.kind ? `<mark class="kind ${c.kind}">${t({ buyer: 'Buyer', seller: 'Seller' }[c.kind])}</mark>` : ''}</strong>${c.unread ? `<b>${c.unread}</b>` : ''}<span>${!c.last ? t('No message yet') : c.lastFrom === 'admin' ? `${t('You:')} ` : ''}<bdi>${esc((c.lastEvent && eventText(c.lastEvent)) || c.last || '')}</bdi></span></button></li>`).join('');
  $$('button', box).forEach((b) => { b.onclick = () => { desk.chatId = +b.dataset.id; paintPeople(); paintThread(true); }; });
}

async function paintThread(full) {
  const box = $('#thread');
  if (!box) return;
  if (!desk.chatId) { box.innerHTML = ''; return; }
  const id = desk.chatId;
  const c = await api('GET', `/api/admin/chats/${id}`);
  if (id !== desk.chatId || !$('#thread')) return;
  const plateId = c.messages.findLast((m) => m.plateId)?.plateId;
  const p = desk.plates.find((x) => x.id === plateId);
  const key = `${id}:${chatKey(c.messages)}`;
  if (!full && desk.last === key) return;
  const draft = full && box.dataset.id !== String(id) ? '' : $('#reply')?.value ?? '';
  const focused = document.activeElement?.id === 'reply';
  box.dataset.id = id;
  desk.last = key;
  box.innerHTML = `<header><button class="btn quiet" id="people-back">${t('Back')}</button><div class="who"><h1><bdi>${esc(c.name)}</bdi>${c.kind ? `<mark class="kind ${c.kind}">${t({ buyer: 'Buyer', seller: 'Seller' }[c.kind])}</mark>` : ''}</h1><p>${c.phone ? `<a href="tel:${esc(c.phone)}" dir="ltr">${esc(c.phone)}</a>` : ''} <bdi>${esc(cityName(c.city))}</bdi></p></div><button class="btn quiet" id="chat-del">${t('Delete chat')}</button></header>
    ${p ? `<div class="deal"><div class="frame">${platePicture(p)}</div><div><strong>${esc(plateLabel(p))}</strong><span>${p.price == null ? t('No price set') : esc(money(p.price))}</span></div>
      <button class="btn ${p.sold ? 'quiet' : 'dark'}" id="deal">${t(p.sold ? 'Put back on sale' : 'Mark as sold')}</button></div>` : ''}
    <div id="alog">${bubbles(c.messages, 'admin')}</div>
    <form id="answer" class="send"><label class="sr" for="reply">${t('Reply')}</label><textarea id="reply" rows="2" maxlength="1000" required placeholder="${t('Write a reply')}"></textarea><button class="btn">${t('Send')}</button></form>`;
  $('#alog').scrollTop = 1e9;
  $('#reply').value = draft;
  if (focused) $('#reply').focus();
  $('#people-back').onclick = () => { desk.chatId = null; paintPeople(); paintThread(true); };
  if (p) $('#deal').onclick = () => setFlag(p, 'sold', !p.sold);
  $('#chat-del').onclick = async () => {
    if (!await ask(t('Delete the chat with {p}?', { p: c.name }), t('Delete chat'))) return;
    await busy(null, async () => { await api('DELETE', `/api/admin/chats/${id}`); desk.chatId = null; await renderAdminChats(); });
  };
  $('#reply').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#answer').requestSubmit(); } };
  $('#answer').onsubmit = (e) => {
    e.preventDefault();
    const body = $('#reply').value;
    if (!body.trim()) return;
    busy($('#answer .btn'), async () => {
      await api('POST', `/api/admin/chats/${id}`, { body });
      $('#reply').value = '';
      $('#reply').focus();
      await paintThread(false);
      await refreshChats();
      paintPeople();
    });
  };
  if (desk.chats.find((x) => x.id === id)?.unread || !full) {
    await api('POST', `/api/admin/chats/${id}/seen`, {});
    await refreshChats();
    paintPeople();
  }
}

// ---- Settings ----
function backupSheet(b, demo) {
  return `<section class="sheet" id="backup"><h1>${t('Your data')}</h1>
    ${b.ownDisk === false ? `<p class="note bad">${t('Warning: this shop has no permanent disk, so an update will erase everything. Download a backup now and don’t update until a disk is added.')}</p>` : ''}
    <dl>${[['Plates', b.plates], ['Members', b.members], ['Chats', b.chats], ['Last automatic backup', b.last ? when(b.last) : t('None yet')], ...(b.ownDisk ? [['Permanent disk', t('Yes, your data stays after updates')]] : [])].map(([k, v]) => `<div><dt>${t(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <p class="hint">${t('Numra copies its database before every update and once a day, and keeps the last 14 copies.')}</p>
    <div class="row">${demo ? `<button class="btn" type="button" disabled>${t('Download a backup')}</button>` : `<a class="btn" href="/api/admin/backup" download>${t('Download a backup')}</a>`}</div>
    <p class="hint">${t('The download has everything, including phone numbers, ID copies and saved passwords for email. Keep it private.')}</p></section>`;
}

async function renderAdminSettings() {
  [desk.settings] = await Promise.all([api('GET', '/api/admin/settings'), refreshChats()]);
  const s = desk.settings, b = await api('GET', '/api/admin/backups').catch(() => null); // Null until the server is restarted after an update.
  adminShell('admin-settings', `<div class="sheets">
    <section class="sheet"><h1>${t('Alerts on your phone')}</h1>${alertBox('admin')}</section>
    ${b ? backupSheet(b, s.aiNote) : ''}
    <form class="sheet" id="shop-form"><h1>${t('Shop')}</h1>
      <label>${t('Shop name')}<input id="s-name" maxlength="40" required value="${esc(s.shopName)}"></label>
      <label>${t('Currency code')}<input id="s-cur" maxlength="3" required value="${esc(s.currency)}"></label>
      <h2>${t('Contact us')}</h2><p class="hint">${t('Fill in only what buyers may see. Empty ones stay hidden.')}</p>
      <div class="pair"><label>${t('Phone')}<input id="s-phone" type="tel" dir="ltr" maxlength="30" value="${esc(s.phone)}"></label>
      <label>${t('WhatsApp')}<input id="s-whatsapp" type="tel" dir="ltr" maxlength="30" value="${esc(s.whatsapp)}" placeholder="+970 …"></label></div>
      <div class="pair"><label>${t('Email')}<input id="s-email" type="email" dir="ltr" maxlength="120" value="${esc(s.email)}"></label>
      <label>${t('TikTok')}<input id="s-tiktok" dir="ltr" maxlength="200" value="${esc(s.tiktok)}" placeholder="@"></label></div>
      <label>${t('Address')}<input id="s-address" dir="auto" maxlength="200" value="${esc(s.address)}"></label>
      <h2>${t('About us')}</h2><p class="hint">${t('Leave empty to show Noor’s story.')}</p>
      <label>${t('English text')}<textarea id="s-aboutEn" dir="ltr" rows="4" maxlength="3000">${esc(s.aboutEn)}</textarea></label>
      <label>${t('Arabic text')}<textarea id="s-aboutAr" dir="rtl" rows="4" maxlength="3000">${esc(s.aboutAr)}</textarea></label>
      <label class="switch"><input type="checkbox" id="s-worth" ${s.worth === false ? '' : 'checked'}><i></i>${t('Show “What’s my number worth?” to visitors')}</label>
      <h2>${t('AI pictures')}</h2>
      <p class="hint">${esc(t(s.aiNote || (s.aiFromServer ? 'On. The key is set on the server.' : s.aiReady ? 'On. Your key is saved and never shown again.' : 'Off. Paste an OpenAI API key to switch them on. OpenAI charges your account for each picture.')))}</p>
      ${s.aiFromServer || s.aiNote ? '' : `<label>${t(s.aiReady ? 'Replace the key' : 'OpenAI API key')}<input id="s-key" type="password" autocomplete="off" maxlength="300"></label>`}
      <div class="row"><button class="btn">${t('Save settings')}</button>${s.aiReady && !s.aiFromServer ? `<button type="button" class="btn quiet" id="s-nokey">${t('Remove key')}</button>` : ''}</div></form>
    ${s.aiNote ? '' : `<form class="sheet" id="pw-form"><h1>${t('Sign-in details')}</h1>
      <label>${t('Username')}<input id="p-user" dir="ltr" autocomplete="username" maxlength="60" required value="${esc(s.username)}"></label>
      <label>${t('Current password')}<input type="password" id="p-old" autocomplete="current-password" required></label>
      <label>${t('New password, 10 characters or more')}<input type="password" id="p-new" autocomplete="new-password" minlength="10" required></label>
      <div class="row"><button class="btn">${t('Save sign-in details')}</button></div></form>`}</div>`);
  renderAuctionSettings($('.sheets')).catch((e) => toast(t(e.message)));
  const save = (extra) => busy($('#shop-form .btn'), async () => {
    await api('PUT', '/api/admin/settings', { shopName: $('#s-name').value, currency: $('#s-cur').value,
      ...Object.fromEntries(['phone', 'whatsapp', 'email', 'tiktok', 'address', 'aboutEn', 'aboutAr'].map((k) => [k, $(`#s-${k}`).value])), worth: $('#s-worth').checked, openaiKey: $('#s-key')?.value, ...extra });
    state.config = await api('GET', '/api/config');
    renderFrame();
    toast(t('Settings saved'));
    await renderAdminSettings();
  });
  $('#shop-form').onsubmit = (e) => { e.preventDefault(); save(); };
  if ($('#s-nokey')) $('#s-nokey').onclick = () => save({ removeKey: true });
  if (!$('#pw-form')) return;
  $('#pw-form').onsubmit = (e) => {
    e.preventDefault();
    busy($('#pw-form .btn'), async () => {
      await api('POST', '/api/admin/password', { username: $('#p-user').value, current: $('#p-old').value, next: $('#p-new').value });
      state.admin = false;
      toast(t('Saved. Sign in with the new details.'));
      route();
    });
  };
}
