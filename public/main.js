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
    : [['plates', 'Home'], ['about', 'About us'], ['contact', 'Contact us']].map(([h, n]) => `<a href="#${h}" ${h === (location.hash.slice(1) || 'plates') ? 'aria-current="page"' : ''}>${t(n)}</a>`).join('')}
    ${inAdmin ? '' : `<a class="me ${state.member ? 'in-now' : ''}" href="#member" aria-label="${t(state.member ? 'My account' : 'Sign in')}" title="${t(state.member ? 'My account' : 'Sign in')}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c.6-4.4 3.8-6.5 8-6.5s7.4 2.1 8 6.5"/></svg></a>`}
    <button id="lang" lang="${lang === 'ar' ? 'en' : 'ar'}">${lang === 'ar' ? 'English' : 'العربية'}</button></nav></div>`;
  $('#lang').onclick = () => { setLang(lang === 'ar' ? 'en' : 'ar'); route(); };
  $('#foot').innerHTML = `<div class="in"><strong>${name}</strong><span>${t('Special Palestinian number plates.')}</span><a href="#admin">${t('Admin')}</a>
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
      [state.plates] = await Promise.all([api('GET', '/api/plates'), loadAuction()]);
      lotKey = '';
      if (mine !== turn) return;
      const id = hash.match(/^plate-(\d+)$/)?.[1];
      if (id) renderPlate(+id);
      else if (hash === 'about') renderAbout();
      else if (hash === 'contact') renderContact();
      else if (hash === 'terms') renderTerms();
      else if (hash === 'member') { if (state.member) renderMember(); else renderSignIn(); }
      else if (hash === 'pay') { if (state.member) renderPay(); else { state.after = 'pay'; renderSignIn(); } }
      else if (hash === 'join') { if (state.member) { location.replace('#member'); return; } renderRegister(); }
      else if (hash === 'forgot') renderForgot();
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

addEventListener('hashchange', () => { if (dialog.open) dialog.close(); route(); if (location.hash !== '#main') scrollTo(0, 0); });

(async () => {
  try {
    const [config, me] = await Promise.all([api('GET', '/api/config'), api('GET', '/api/me')]);
    state.config = config;
    state.admin = me.admin;
  } catch { /* route() reports the problem */ }
  await route();
  const buyer = () => !location.hash.startsWith('#admin');
  loadChat().catch(() => {});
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
