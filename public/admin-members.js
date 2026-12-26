// The admin's Members page, and the settings for auctions and email.
const memberState = (m) => (m.standing === 'papers' ? 'Documents missing' : m.standing === 'pending' ? 'Waiting for you' : m.standing === 'refused' ? 'Refused' : m.deposit === 'asked' ? 'Wants the deposit back' : m.standing === 'deposit' ? 'No deposit' : 'Approved');
const memberWaits = (m) => m.standing === 'pending' || m.deposit === 'asked' || !!m.help;

async function renderAdminMembers() {
  [desk.members, desk.settings] = await Promise.all([api('GET', '/api/admin/members'), api('GET', '/api/admin/settings'), refreshChats()]);
  const closed = !state.config.auction?.docsOpen;
  adminShell('admin-members', `${closed ? `<p class="warn">${t('Members can’t send ID copies yet. Change the starter password first, so nobody else can open them.')} <a href="#admin-settings">${t('Change it')}</a></p>` : ''}
    ${desk.members.length ? `<div class="bar"><h1>${t('Auction members')}</h1></div><ul class="wanted people">${desk.members.map((m) => `<li><h2 class="person">${avatar(m, `/admin/members/${m.id}`)}<bdi>${esc(m.firstName)} ${esc(m.lastName)}</bdi></h2>
      <div><p dir="ltr"><bdi>${esc(m.username)}</bdi></p><p class="hint"><a href="tel:${esc(m.mobile)}" dir="ltr">${esc(m.mobile)}</a></p></div>
      <div><span class="state ${m.standing === 'approved' || m.standing === 'terms' ? 'live' : memberWaits(m) ? 'wait' : ''}">${t(memberState(m))}</span>${m.help ? `<p class="hint">${t(m.help === 'username' ? 'Forgot the username' : 'Forgot the password')}</p>` : ''}</div>
      <div class="row"><button class="btn ${memberWaits(m) ? 'dark' : 'quiet'}" data-member="${m.id}">${t(memberWaits(m) ? 'Review' : 'Open')}</button></div></li>`).join('')}</ul>`
    : `<div class="empty"><h1>${t('No members yet')}</h1><p>${t('People who register for the auction show here for you to approve.')}</p></div>`}`);
  $$('[data-member]').forEach((b) => { b.onclick = () => openMember(+b.dataset.member); });
}

function openMember(id) {
  const m = desk.members.find((x) => x.id === id), base = `/api/admin/members/${id}`;
  const file = (kind, has) => (!has ? `<div class="drop"><b>${t(kind === 'id' ? 'ID copy' : 'Deposit proof')}</b><span>${t('Not sent yet')}</span></div>`
    : `<a class="drop has" target="_blank" rel="noopener" href="${base}/${kind}" data-file><b>${t(kind === 'id' ? 'ID copy' : 'Deposit proof')}</b><span>${t('Open')}</span></a>`);
  const held = ['held', 'asked'].includes(m.deposit);
  openDialog(`<h2 class="person">${avatar(m, `/admin/members/${id}`)}<bdi>${esc(m.firstName)} ${esc(m.lastName)}</bdi></h2><div class="cols"><dl>${[['Username', m.username], ['Email', m.email], ['Mobile number', m.mobile], ['Phone', m.phone], ['Address', m.address], ['City', cityName(m.city)], ['Registered', day(m.createdAt)], ['Agreed to the terms', day(m.termsAt)]].filter(([, v]) => v).map(([k, v]) => `<div><dt>${t(k)}</dt><dd><bdi>${esc(v)}</bdi></dd></div>`).join('')}</dl>
    <div class="fields">${file('id', m.hasId)}${file('deposit', m.hasDeposit)}
      <p><b>${t('Security deposit')}:</b> ${t(DEPOSITS[m.deposit])}${held && m.depositAmount ? `, ${esc(money(m.depositAmount))}` : ''}</p>
      ${m.bidding || m.owes ? `<p class="warn">${t(m.owes ? 'This member won a plate that isn’t paid yet. If you return the deposit, they lose it.' : 'This member has a bid in the auction. If you return the deposit, the bid is removed.')}</p>` : ''}
      <div class="row">${held ? `<button class="btn quiet" data-dep="returned">${t('I gave the deposit back')}</button>` : ''}${m.status === 'approved' && m.deposit !== 'held' ? `<button class="btn quiet" data-dep="held">${t(m.deposit === 'asked' ? 'Keep the deposit' : 'I have the deposit')}</button>` : ''}</div>
      <div class="row"><button class="btn quiet" id="mm-reset">${t('Send a password reset link')}</button>${m.help ? `<button class="btn quiet" id="mm-helped">${t('Done, I helped them')}</button>` : ''}<button class="btn quiet" id="mm-chat">${t('Open chat')}</button></div></div></div>
    ${m.status === 'approved' ? '' : `<label>${t('Reason, if you refuse')}<input id="mm-why" dir="auto" maxlength="300" value="${esc(m.reason)}"></label>`}
    <div class="row">${m.status === 'approved' ? `<button class="btn danger" id="mm-no">${t('Take away approval')}</button>` : `<button class="btn dark" id="mm-yes" ${m.hasId && m.hasDeposit ? '' : 'disabled'}>${t('Approve')}</button>${m.status === 'refused' ? '' : `<button class="btn danger" id="mm-no">${t('Refuse')}</button>`}`}${held ? '' : `<button class="btn danger" id="mm-del">${t('Delete member')}</button>`}</div>`, 'wide member');
  const act = (sel, fn, words) => { if ($(sel)) $(sel).onclick = () => busy($(sel), async () => { if (await fn() === false) return; dialog.close(); if (words) toast(t(words)); await renderAdminMembers(); }); };
  act('#mm-yes', () => api('POST', `${base}/decide`, { approve: true }), 'Approved. The member can bid now.');
  act('#mm-no', () => api('POST', `${base}/decide`, { approve: false, reason: $('#mm-why')?.value ?? '' }), 'The member was told');
  act('#mm-helped', () => api('POST', `${base}/helped`, {}));
  act('#mm-del', async () => (await ask(t('Delete this member and their documents for good?'), t('Delete member')) ? api('DELETE', base) : false), 'The member is deleted');
  $$('[data-dep]').forEach((b) => { b.onclick = () => busy(b, async () => { await api('POST', `${base}/deposit`, { to: b.dataset.dep }); dialog.close(); await renderAdminMembers(); }); });
  $('#mm-chat').onclick = () => { dialog.close(); openThread(m.buyerId); };
  $$('[data-file]').forEach((a) => { a.onclick = (e) => { if (window.NoorApi.demo) { e.preventDefault(); toast(t('This preview doesn’t keep documents.')); } }; });
  $('#mm-reset').onclick = () => busy($('#mm-reset'), async () => {
    const r = await api('POST', `${base}/reset`, {}), link = `${location.origin}${location.pathname}#reset-${r.token}`;
    const words = t('Your Numra username is {u}. Choose a new password here, within 30 minutes: {l}', { u: r.username, l: link });
    openDialog(`<h2>${t('Password reset link')}</h2><p>${t(r.byMail ? 'We emailed it to the member. It works once, for 30 minutes. You can also send it yourself.' : 'The email didn’t go out, or email is off. Send this to the member yourself. It works once, for 30 minutes.')}</p><p class="linkbox" dir="ltr">${esc(link)}</p>
      <div class="row"><button class="btn" id="mm-copy">${t('Copy link')}</button><a class="btn quiet" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(words)}">${t('Send on WhatsApp')}</a></div>
      <p class="hint">${t('Check that you’re writing to {n}, the number on the account.', { n: ltr(esc(r.mobile)) })}</p>`, 'small');
    $('#mm-copy').onclick = () => navigator.clipboard.writeText(link).then(() => toast(t('Link copied')), () => toast(t('Select the link and copy it')));
    renderAdminMembers();
  });
}

// ---- Settings for auctions and email ----
async function renderAuctionSettings(box) {
  const s = await api('GET', '/api/admin/auction-settings');
  if (!box.isConnected) return;
  box.insertAdjacentHTML('beforeend', `<form class="sheet" id="rules-form"><h1>${t('Auction rules')}</h1>
      <label>${esc(t('Security deposit in {c}', { c: state.config.currency }))}<input id="u-amount" inputmode="numeric" dir="ltr" maxlength="16" value="${s.depositAmount ?? ''}"></label>
      <h2>${t('Payment details')}</h2><p class="hint">${t('Members see these in their account and can print them.')}</p>
      ${[['Bank transfer', 'bankName', 'Bank and branch', 'bankHolder', 'bankNumber', 'Account number or IBAN'], ['E-wallet', 'walletName', 'Wallet name', 'walletHolder', 'walletNumber', 'Wallet number']].map(([title, name, nameWords, holder, number, numberWords]) => `<h3>${t(title)}</h3>${[[name, nameWords], [holder, 'Name on the account'], [number, numberWords]].map(([k, w]) => `<label>${t(w)}<input id="u-${k}" dir="auto" maxlength="120" autocomplete="off" value="${esc(s[k])}"></label>`).join('')}`).join('')}
      <label>${t('Other payment instructions')}<textarea id="u-info" dir="auto" rows="3" maxlength="1000">${esc(s.depositInfo)}</textarea></label>
      <div class="pair"><label>${t('Days the winner has to pay')}<input id="u-days" type="number" min="1" max="90" required value="${s.payDays}"></label>
      <label>${t('Minutes added by a late bid (0 is off)')}<input id="u-min" type="number" min="0" max="30" required value="${s.extendMinutes}"></label></div>
      <h2>${t('Auction terms')}</h2><p class="hint">${t('Leave empty to use the ready-made terms. If you change these rules, members agree again before they bid.')} <a href="#terms">${t('Read the terms')}</a></p>
      <label>${t('English text')}<textarea id="u-en" dir="ltr" rows="4" maxlength="8000">${esc(s.termsEn)}</textarea></label><label>${t('Arabic text')}<textarea id="u-ar" dir="rtl" rows="4" maxlength="8000">${esc(s.termsAr)}</textarea></label>
      <div class="row"><button class="btn">${t('Save auction rules')}</button></div></form>
    ${window.NoorApi.demo ? '' : `<form class="sheet" id="mail-form"><h1>${t('Email')}</h1><p class="hint">${t(s.mailReady ? 'On. Members get approvals, wins and password links by email.' : 'Off. Until you fill this in, members see news in their account, and you send password links yourself.')}</p>
      <label>${t('Send from')}<input id="e-from" type="email" dir="ltr" maxlength="120" value="${esc(s.mailFrom)}"></label>
      <div class="pair"><label>${t('Mail server')}<input id="e-host" dir="ltr" maxlength="120" value="${esc(s.smtpHost)}" placeholder="smtp.gmail.com"></label>
      <label>${t('Port')}<select id="e-port"><option ${s.smtpPort === 465 ? 'selected' : ''}>465</option><option ${s.smtpPort === 587 ? 'selected' : ''}>587</option></select></label></div>
      <label>${t('Username')}<input id="e-user" dir="ltr" autocomplete="off" maxlength="120" value="${esc(s.smtpUser)}"></label>
      <label>${t(s.mailReady ? 'Replace the email password' : 'Email password')}<input id="e-pass" type="password" autocomplete="new-password" maxlength="300"></label><p class="hint">${t('With Gmail: server smtp.gmail.com, port 465, your full Gmail address as the username, and an app password instead of your normal one.')}</p>
      <label>${t('Shop web address')}<input id="e-site" dir="ltr" maxlength="120" value="${esc(s.siteUrl)}" placeholder="https://"></label>
      <div class="row"><button class="btn">${t('Save email')}</button>${s.mailReady ? `<button type="button" class="btn quiet" id="e-test">${t('Send a test')}</button>` : ''}</div></form>`}`);
  $('#rules-form').onsubmit = (e) => {
    e.preventDefault();
    const typed = $('#u-amount').value.trim(), amount = typed ? wholeNumber(typed) : null;
    if (typed && !amount) return toast(t('Enter an amount in whole numbers.'));
    busy($('#rules-form .btn'), async () => {
      await api('PUT', '/api/admin/auction-settings', { depositAmount: amount, payDays: +$('#u-days').value, extendMinutes: +$('#u-min').value, depositInfo: $('#u-info').value, ...Object.fromEntries(['bankName', 'bankHolder', 'bankNumber', 'walletName', 'walletHolder', 'walletNumber'].map((k) => [k, $(`#u-${k}`).value])), termsEn: $('#u-en').value, termsAr: $('#u-ar').value });
      state.config = await api('GET', '/api/config');
      toast(t('Settings saved'));
    });
  };
  if ($('#mail-form')) $('#mail-form').onsubmit = (e) => {
    e.preventDefault();
    busy($('#mail-form .btn'), async () => {
      await api('PUT', '/api/admin/email-settings', { smtpHost: $('#e-host').value, smtpPort: +$('#e-port').value, smtpUser: $('#e-user').value, smtpPass: $('#e-pass').value, mailFrom: $('#e-from').value, siteUrl: $('#e-site').value });
      toast(t('Settings saved'));
      await renderAdminSettings();
    });
  };
  if ($('#e-test')) $('#e-test').onclick = () => busy($('#e-test'), async () => { await api('POST', '/api/admin/email-test', { to: $('#e-from').value }); toast(t('Test email sent. Check your inbox.')); });
}
