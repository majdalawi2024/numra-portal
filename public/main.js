// Starts the page and switches views on the address hash.
function renderFrame() {
  const name = esc(t(state.config.shopName));
  const logo = state.config.shopName === 'Numra' ? `<img src="logo.svg" alt="${name}" width="84" height="48">` : name;
  const inAdmin = location.hash.startsWith('#admin');
  document.title = state.config.shopName === 'Numra' ? 'Numra نمرة' : state.config.shopName;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  $('.skip').textContent = t('Skip to content');
  $('#top').innerHTML = `<div class="in"><a class="logo" href="#plates">${logo}</a><nav>${inAdmin
    ? `<a href="#plates">${t('See the shop')}</a>`
    : `<div class="links" id="links">${[['plates', 'Home'], ['about', 'About us'], ['contact', 'Contact us']].map(([h, n]) => `<a href="#${h}" ${h === (location.hash.slice(1) || 'plates') ? 'aria-current="page"' : ''}>${t(n)}</a>`).join('')}<a class="adm" href="#admin">${line('<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>')}${t('Admin')}</a></div>`}
    ${inAdmin ? '' : favLink() + profileMenu()}
    <button id="lang" lang="${lang === 'ar' ? 'en' : 'ar'}">${lang === 'ar' ? 'English' : 'العربية'}</button>
    ${inAdmin ? '' : `<button id="burger" aria-label="${t('Menu')}" aria-expanded="false" aria-controls="links">${line('<path d="M4 7h16M4 12h16M4 17h16"/>')}</button>`}</nav></div>`;
  $('#lang').onclick = () => { setLang(lang === 'ar' ? 'en' : 'ar'); route(); };
  if ($('#burger')) $('#burger').onclick = () => $('#burger').setAttribute('aria-expanded', $('#links').classList.toggle('open'));
  $('#foot').innerHTML = `<div class="in"><strong>${name}</strong><span>${t('Special Palestinian number plates.')}</span>
    <small>${t('Car in the drawn pictures:')} <a href="https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept" rel="noopener" target="_blank" dir="ltr">Car Concept, Darmstadt Graphics Group</a> (<a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener" target="_blank">CC BY 4.0</a>), ${t('modified')}.</small></div>`;
  document.body.classList.toggle('admin', inAdmin);
  document.body.classList.remove('gated');
}

let turn = 0;
async function route() {
  const hash = location.hash.slice(1);
  const mine = ++turn;
  if (!hash.startsWith('admin')) await loadMember();
  if (mine !== turn) return;
  renderFrame();
  try {
    if (hash.startsWith('admin')) {
      chat.open = false;
      $('#chat').innerHTML = '';
      if (!state.admin) return renderLogin();
      await ({ 'admin-plates': renderAdminPlates, 'admin-wants': renderAdminWants, 'admin-chats': renderAdminChats, 'admin-auction': renderAdminAuction, 'admin-members': renderAdminMembers, 'admin-settings': renderAdminSettings }[hash] || renderDashboard)();
    } else {
      if (hash === 'main') return;
      if (hash === 'chat') { chat.open = true; location.replace('#plates'); return; }
      [state.plates] = await Promise.all([api('GET', '/api/plates'), loadAuction()]);
      lotKey = '';
      if (mine !== turn) return;
      const id = hash.match(/^plate-(\d+)$/)?.[1];
      if (id) renderPlate(+id);
      else if (hash === 'about') renderAbout();
      else if (hash === 'contact') renderContact();
      else if (hash === 'saved') renderSaved();
      else if (hash === 'worth') renderWorth();
      else if (hash === 'terms') renderTerms();
      else if (hash === 'member') { if (state.member) renderMember(); else renderSignIn(); }
      else if (hash === 'pay') { if (state.member) renderPay(); else { state.after = 'pay'; renderSignIn(); } }
      else if (hash === 'join') { if (state.member) { location.replace('#member'); return; } renderRegister(); }
      else if (/^forgot/.test(hash)) renderForgot(hash === 'forgot-username' ? 'username' : 'password');
      else if (/^reset-/.test(hash)) renderReset(hash.slice(6));
      else renderShop();
      renderChat();
    }
  } catch (e) {
    if (e.status === 401) { state.admin = false; return renderLogin(); }
    $('#main').innerHTML = `<div class="empty"><h1>${t('The page didn’t load')}</h1><p>${esc(t(e.message))}</p><button class="btn" id="again">${t('Try again')}</button></div>`;
    $('#again').onclick = route;
  }
}

document.addEventListener('click', (e) => { if (!e.target.closest('#burger') && $('#links.open')) $('#burger').click(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#links.open')) { $('#burger').click(); $('#burger').focus(); } });
addEventListener('hashchange', () => { if (dialog.open) dialog.close(); route(); if (location.hash !== '#main') scrollTo(0, 0); });

(async () => {
  // A shared link names its plate in the address, where the server can see it.
  const shared = new URLSearchParams(location.search).get('plate');
  if (/^\d+$/.test(shared ?? '')) history.replaceState(null, '', `${location.pathname}#plate-${shared}`);
  try {
    const [config, me] = await Promise.all([api('GET', '/api/config'), api('GET', '/api/me')]);
    state.config = config;
    state.admin = me.admin;
  } catch { /* route() reports the problem */ }
  if (state.admin && onPhoneScreen() && !location.hash) history.replaceState(null, '', '#admin');
  await route();
  if (state.admin) renewAlerts('admin');
  const buyer = () => !location.hash.startsWith('#admin');
  loadChat().then(() => { if (chat.data.name) renewAlerts('buyer'); }, () => {});
  poll(async () => { if (buyer() && chat.open) await loadChat(); }, 3000, () => true);
  poll(async () => { if (buyer()) await refreshAuction(); }, 2500, () => true);
  poll(async () => { if (buyer() && !chat.open) await loadChat(); }, 15000, () => true);
  poll(async () => {
    if (buyer() || !state.admin) return;
    await refreshChats();
    if (location.hash === '#admin-auction') return refreshAdminAuction();
    if (location.hash !== '#admin-chats') return;
    if (!$('#people')) { if (desk.chats.length) await renderAdminChats(); return; }
    paintPeople();
    await paintThread(false);
  }, 4000, () => true);
})();
