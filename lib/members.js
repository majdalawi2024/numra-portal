// Auction members: accounts, private documents, the security deposit and password resets.
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { getSetting, setSetting, checkPassword, hashPassword, passwordFits, sha, token } from './db.js';
import { sendMail, EMAIL } from './mail.js';

const DAY = 86_400_000;
const RESET_MS = 30 * 60_000; // A password link works for 30 minutes, whoever asked for it.
const PAY = ['bankName', 'bankHolder', 'bankNumber', 'walletName', 'walletHolder', 'walletNumber'];
const FILES = { id: 'id_file', deposit: 'deposit_file' };
const NO_ONE = hashPassword(token()); // Checked for unknown names, so they take as long to refuse as known ones.

export function addMembers({ db, dataDir, route, get, all, run, tx, fail, text, limit, phoneNumber, notify, fileType, imageType, send = sendMail, alerts }) {
  const A = { admin: true };
  const PRIVATE = join(dataDir, 'private');
  mkdirSync(PRIVATE, { recursive: true });
  const setting = (k) => getSetting(db, k) ?? '';

  // ---- Auction rules and terms, set by the admin ----
  const deposit = () => getSetting(db, 'depositAmount') ?? '1000';
  const rules = () => ({
    depositAmount: deposit() === '' ? null : +deposit(),
    payDays: +(setting('payDays') || 14), extendMinutes: +(setting('extendMinutes') || 2) * (setting('extendMinutes') === '0' ? 0 : 1),
    depositInfo: setting('depositInfo'), termsEn: setting('termsEn'), termsAr: setting('termsAr'),
  });
  // Changes whenever the terms do, so members are asked to agree again.
  const termsKey = () => { const { depositInfo, ...r } = rules(); return sha(JSON.stringify(r)).slice(0, 16); };
  // No ID copies while anyone could guess the admin password.
  let checked = {};
  const docsOpen = () => {
    const saved = setting('password');
    if (checked.saved !== saved) checked = { saved, open: !checkPassword(db, 'admin') };
    return checked.open;
  };

  // ---- Email ----
  const mailReady = () => !!(setting('smtpHost') && setting('smtpUser') && setting('smtpPass') && setting('mailFrom'));
  const siteUrl = () => setting('siteUrl') || (process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : '');
  const post = (to, subject, body) => send({ host: setting('smtpHost'), port: +(setting('smtpPort') || 465), user: setting('smtpUser'), pass: setting('smtpPass'), from: setting('mailFrom') }, { to, subject, text: body });
  // Answers whether the email went out.
  async function email(m, subject, ...lines) {
    if (!m || !mailReady()) return false;
    return post(m.email, subject, [...lines, siteUrl()].filter(Boolean).join('\n\n')).then(() => true, (e) => { console.error('Email not sent:', e.message); return false; });
  }

  // ---- Who is who ----
  const byId = (id) => get('SELECT * FROM members WHERE id = ?', +id) ?? fail(404, 'That member was not found.');
  const ofBuyer = (buyerId) => get('SELECT * FROM members WHERE buyer_id = ?', buyerId);
  const signedIn = (m) => m ?? fail(401, 'Please sign in.');
  // Why a member can or can't bid: 'approved' means yes.
  function standing(m) {
    if (!m) return 'guest';
    if (m.status !== 'approved') return m.status === 'refused' ? 'refused' : m.id_file && m.deposit_file ? 'pending' : 'papers';
    if (m.deposit !== 'held') return 'deposit';
    return m.terms === termsKey() ? 'approved' : 'terms';
  }
  const mine = (m) => ({
    username: m.username, email: m.email, firstName: m.first_name, lastName: m.last_name, address: m.address, city: m.city, mobile: m.mobile, phone: m.phone,
    picture: m.picture_file ? m.picture_file.slice(0, 8) : null, standing: standing(m), status: m.status, reason: m.reason, hasId: !!m.id_file, hasDeposit: !!m.deposit_file, deposit: m.deposit, depositAmount: m.deposit_amount,
    wins: all(`SELECT a.plate_id AS plateId, a.final_price AS price, a.pay_by AS payBy, p.number, p.code, p.sold_at IS NOT NULL AS sold, a.lapsed_at IS NOT NULL AS lapsed
      FROM auctions a JOIN plates p ON p.id = a.plate_id WHERE a.winner_id = ? AND a.status = 'ended' ORDER BY a.id DESC`, m.buyer_id).map((w) => ({ ...w, sold: !!w.sold, lapsed: !!w.lapsed })),
  });

  function details(b) {
    const need = (k, name, max) => text(b[k], name, max, { required: true });
    return {
      first_name: need('firstName', 'Legal first name', 60), last_name: need('lastName', 'Legal last name', 60), address: need('address', 'Address', 200), city: need('city', 'City', 40),
      mobile: phoneNumber(b.mobile), phone: text(b.phone, 'Phone', 30) ? phoneNumber(b.phone) : '',
    };
  }
  const newPassword = (v) => { const p = text(v, 'Password', 200); return p.length >= 10 ? hashPassword(p) : fail(400, 'Use at least 10 characters for the new password.'); };
  function startSession(m, cookie) {
    const t = token();
    run('DELETE FROM member_sessions WHERE expires_at < ?', Date.now());
    run('INSERT INTO member_sessions (token, member_id, expires_at) VALUES (?, ?, ?)', sha(t), m.id, Date.now() + 30 * DAY);
    cookie('member', t, 30 * DAY);
  }
  const memberOf = (t) => (t ? get('SELECT m.* FROM member_sessions s JOIN members m ON m.id = s.member_id WHERE s.token = ? AND s.expires_at > ?', sha(t), Date.now()) : undefined);

  route('GET', '/api/member', ({ member }) => ({ member: member ? mine(member) : null }));
  // Only for members, so the account numbers aren't open to everyone.
  const payment = () => Object.fromEntries(PAY.map((k) => [k, setting(k)]));
  route('GET', '/api/member/payment', ({ member }) => { signedIn(member); return payment(); });
  route('POST', '/api/member/register', ({ body, buyer, member, ip, cookie }) => {
    if (member) fail(409, 'You are already signed in.');
    limit(`register:${ip}`, 20, 3_600_000, 'Too many tries. Try again later.');
    const username = text(body.username, 'Username', 20, { required: true });
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,19}$/.test(username)) fail(400, 'Use 3 to 20 English letters or digits for the username.');
    const mail = text(body.email, 'Email', 120, { required: true }).toLowerCase();
    if (!EMAIL.test(mail)) fail(400, 'Enter a valid email address.');
    const d = details(body);
    if (body.terms !== true) fail(400, 'Agree to the auction terms first.');
    if (get('SELECT 1 FROM members WHERE username = ? OR email = ?', username, mail)) fail(409, 'That username or email is already taken.');
    const password = newPassword(body.password);
    const m = tx(() => {
      // An earlier chat in this browser moves into the account, and from then on opens only with the account.
      const secret = sha(token()), name = `${d.first_name} ${d.last_name}`;
      let buyerId = buyer?.id;
      if (buyerId) run('UPDATE buyers SET token = ?, name = ?, phone = ?, city = ? WHERE id = ?', secret, name, d.mobile, d.city, buyerId);
      else buyerId = Number(run('INSERT INTO buyers (token, name, phone, city, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)', secret, name, d.mobile, d.city, 'buyer', Date.now()).lastInsertRowid);
      const row = { buyer_id: buyerId, username, email: mail, password, ...d, terms: termsKey(), terms_at: Date.now(), created_at: Date.now() };
      const { lastInsertRowid } = run(`INSERT INTO members (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`, ...Object.values(row));
      return byId(lastInsertRowid);
    });
    if (buyer) cookie('buyer', '', 0);
    startSession(m, cookie);
    return { member: mine(m) };
  });
  route('POST', '/api/member/login', ({ body, ip, cookie }) => {
    const login = text(body.login, 'Username', 120).toLowerCase();
    limit(`mlogin:${ip}`, 30, 15 * 60_000, 'Too many tries. Wait 15 minutes.');
    limit(`mlogin-name:${login}`, 10, 15 * 60_000, 'Too many tries. Wait 15 minutes.');
    const m = get('SELECT * FROM members WHERE username = ? OR email = ?', login, login);
    if (!passwordFits(m?.password ?? NO_ONE, text(body.password, 'Password', 200)) || !m) fail(401, 'Wrong username or password.');
    startSession(m, cookie);
    return { member: mine(m) };
  });
  route('POST', '/api/member/logout', ({ cookies, cookie }) => {
    if (cookies.member) run('DELETE FROM member_sessions WHERE token = ?', sha(cookies.member));
    cookie('member', '', 0);
    return { member: null };
  });
  route('PUT', '/api/member', ({ member, body }) => {
    signedIn(member);
    if (member.status === 'approved') fail(409, 'Your details were checked. Ask us in the chat to change them.');
    const d = details(body);
    tx(() => {
      run(`UPDATE members SET ${Object.keys(d).map((k) => `${k} = ?`)}, status = 'pending', reason = '' WHERE id = ?`, ...Object.values(d), member.id);
      run('UPDATE buyers SET name = ?, phone = ?, city = ? WHERE id = ?', `${d.first_name} ${d.last_name}`, d.mobile, d.city, member.buyer_id);
    });
    return { member: mine(byId(member.id)) };
  });
  route('POST', '/api/member/terms', ({ member }) => {
    signedIn(member);
    run('UPDATE members SET terms = ?, terms_at = ? WHERE id = ?', termsKey(), Date.now(), member.id);
    return { member: mine(byId(member.id)) };
  });
  route('POST', '/api/member/password', ({ member, body, cookie }) => {
    signedIn(member);
    limit(`mpass:${member.id}`, 10, 15 * 60_000, 'Too many tries. Wait 15 minutes.');
    if (!passwordFits(member.password, text(body.current, 'Current password', 200))) fail(403, 'The current password is wrong.');
    run('UPDATE members SET password = ? WHERE id = ?', newPassword(body.next), member.id);
    run('DELETE FROM member_sessions WHERE member_id = ?', member.id);
    startSession(member, cookie);
    return { ok: true };
  });

  // ---- Documents. Kept outside every public folder; only a signed-in admin can open them. ----
  const dropFile = (name) => (name ? unlink(join(PRIVATE, name)).catch(() => {}) : null);
  for (const [kind, column] of Object.entries(FILES)) {
    route('POST', `/api/member/files/${kind}`, async ({ member, raw }) => {
      signedIn(member);
      if (!docsOpen()) fail(403, 'We can’t take documents yet. Please try again later.');
      limit(`files:${member.id}`, 20, 3_600_000, 'Too many tries. Try again later.');
      // Checked papers stay as they were, except a new deposit after the old one was returned or lost.
      if (member.status === 'approved' && !(kind === 'deposit' && ['returned', 'lost'].includes(member.deposit))) fail(409, 'Your documents were already checked.');
      const type = fileType(raw) ?? fail(400, 'Use a JPG, PNG, WebP or PDF file.');
      const name = `${randomBytes(16).toString('hex')}.${type}`;
      await writeFile(join(PRIVATE, name), raw, { mode: 0o600 });
      const old = byId(member.id)[column];
      run(`UPDATE members SET ${column} = ?, status = 'pending', reason = '' WHERE id = ?`, name, member.id);
      await dropFile(old);
      const now = byId(member.id);
      if (standing(now) === 'pending') alerts.memberReady(`${now.first_name} ${now.last_name}`);
      return { member: mine(now) };
    }, { binary: true });
    route('GET', `/api/admin/members/:id/${kind}`, async ({ id }) => {
      const name = byId(id)[column] || fail(404, 'Not found.');
      const type = name.split('.').pop();
      return { file: await readFile(join(PRIVATE, name)).catch(() => fail(404, 'Not found.')), type: { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }[type], name: `member-${+id}-${kind}.${type}` };
    }, A);
  }

  // A profile picture is optional and shown only to the member and the admin.
  const PICTURE = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  async function picture(m) {
    const type = m.picture_file?.split('.').pop() ?? fail(404, 'Not found.');
    return { file: await readFile(join(PRIVATE, m.picture_file)).catch(() => fail(404, 'Not found.')), type: PICTURE[type], name: `picture.${type}` };
  }
  async function setPicture(m, name) {
    const old = byId(m.id).picture_file;
    run('UPDATE members SET picture_file = ? WHERE id = ?', name, m.id);
    await dropFile(old);
    return { member: mine(byId(m.id)) };
  }
  route('GET', '/api/member/picture', ({ member }) => picture(signedIn(member)));
  route('GET', '/api/admin/members/:id/picture', ({ id }) => picture(byId(id)), A);
  route('POST', '/api/member/picture', async ({ member, raw }) => {
    signedIn(member);
    limit(`files:${member.id}`, 20, 3_600_000, 'Too many tries. Try again later.');
    const name = `${randomBytes(16).toString('hex')}.${imageType(raw) ?? fail(400, 'Use a JPG, PNG or WebP picture.')}`;
    await writeFile(join(PRIVATE, name), raw, { mode: 0o600 });
    return setPicture(member, name);
  }, { binary: true });
  route('DELETE', '/api/member/picture', ({ member }) => setPicture(signedIn(member), null));

  // The member asks; the admin hands the money back and records it. Bidding stops at once.
  route('POST', '/api/member/deposit-back', ({ member }) => {
    signedIn(member);
    if (!run("UPDATE members SET deposit = 'asked' WHERE id = ? AND deposit = 'held'", member.id).changes) fail(409, 'There is no deposit to give back.');
    return { member: mine(byId(member.id)) };
  });

  // ---- Forgotten username or password ----
  function resetToken(m) {
    const t = token();
    run('DELETE FROM resets WHERE member_id = ? OR expires_at < ?', m.id, Date.now());
    run('INSERT INTO resets (token, member_id, expires_at) VALUES (?, ?, ?)', sha(t), m.id, Date.now() + RESET_MS);
    return t;
  }
  route('POST', '/api/member/forgot', ({ body, ip }) => {
    limit(`forgot:${ip}`, 10, 3_600_000, 'Too many tries. Try again later.');
    const who = text(body.who, 'Email', 120, { required: true }).toLowerCase();
    const what = body.what === 'username' ? 'username' : 'password';
    const m = get('SELECT * FROM members WHERE email = ? OR username = ?', who, who);
    const byMail = mailReady() && (what === 'username' || !!siteUrl());
    if (m && byMail) {
      if (what === 'username') email(m, 'اسم المستخدم في نمرة | Your Numra username', `اسم المستخدم: ${m.username}`, `Your username is: ${m.username}`);
      else {
        const link = `${siteUrl()}/#reset-${resetToken(m)}`;
        email(m, 'كلمة سر جديدة في نمرة | Reset your Numra password', 'افتح الرابط لاختيار كلمة سر جديدة. ينتهي خلال 30 دقيقة. إذا لم تطلبه، تجاهل الرسالة.', 'Open this link to choose a new password. It works for 30 minutes. If you didn’t ask for it, ignore this email.', link);
      }
    } else if (m) {
      if (!m.help) alerts.memberStuck();
      run('UPDATE members SET help = ?, help_at = ? WHERE id = ?', what, Date.now(), m.id);
    }
    // The same answer either way, so nobody can test who has an account.
    return { byMail };
  });
  route('POST', '/api/member/reset', ({ body, ip }) => {
    limit(`reset:${ip}`, 20, 3_600_000, 'Too many tries. Try again later.');
    const r = get('SELECT * FROM resets WHERE token = ? AND expires_at > ?', sha(text(body.token, 'Link', 100)), Date.now()) ?? fail(410, 'This link has expired. Ask for a new one.');
    const password = newPassword(body.password);
    tx(() => {
      run("UPDATE members SET password = ?, help = '' WHERE id = ?", password, r.member_id);
      run('DELETE FROM resets WHERE member_id = ?', r.member_id);
      run('DELETE FROM member_sessions WHERE member_id = ?', r.member_id);
    });
    return { username: byId(r.member_id).username };
  });

  // ---- Admin ----
  const liveBid = (m) => get("SELECT a.id FROM bids JOIN auctions a ON a.id = auction_id WHERE buyer_id = ? AND a.status = 'live' LIMIT 1", m.buyer_id);
  const unpaid = (m) => all("SELECT a.* FROM auctions a JOIN plates p ON p.id = a.plate_id WHERE a.winner_id = ? AND a.status = 'ended' AND a.lapsed_at IS NULL AND p.sold_at IS NULL", m.buyer_id);
  const forAdmin = (m) => ({ id: m.id, buyerId: m.buyer_id, ...mine(m), help: m.help, helpAt: m.help_at, createdAt: m.created_at, termsAt: m.terms_at, bidding: !!liveBid(m), owes: unpaid(m).length });
  const isWaiting = "((status = 'pending' AND id_file IS NOT NULL AND deposit_file IS NOT NULL) OR deposit = 'asked' OR help != '')";
  route('GET', '/api/admin/members', () => all(`SELECT * FROM members ORDER BY ${isWaiting} DESC, id DESC LIMIT 500`).map(forAdmin), A);
  route('GET', '/api/admin/members/waiting', () => get(`SELECT count(*) AS n FROM members WHERE ${isWaiting}`), A);
  route('POST', '/api/admin/members/:id/decide', ({ id, body }) => {
    const m = byId(id);
    if (body.approve === true) {
      if (!m.id_file || !m.deposit_file) fail(409, 'The ID and the deposit proof are both needed first.');
      if (m.status === 'approved') fail(409, 'Nothing changed.');
      tx(() => {
        run("UPDATE members SET status = 'approved', reason = '', deposit = 'held', deposit_amount = ?, decided_at = ? WHERE id = ?", rules().depositAmount, Date.now(), m.id);
        notify(m.buyer_id, 'admin', { type: 'memberApproved' });
      });
      email(m, 'تم قبولك في مزادات نمرة | You can bid at Numra', `مرحبًا ${m.first_name}، تمت الموافقة على حسابك. بتقدر تشارك في المزاد الآن.`, `Hi ${m.first_name}, your account is approved. You can bid in the auction now.`);
    } else {
      const reason = text(body.reason, 'Reason', 300);
      if (liveBid(m) || unpaid(m).length) fail(409, 'This member has a bid or an unpaid plate. Settle that first.');
      tx(() => {
        run("UPDATE members SET status = 'refused', reason = ?, decided_at = ? WHERE id = ?", reason, Date.now(), m.id);
        notify(m.buyer_id, 'admin', { type: 'memberRefused', reason });
      });
      email(m, 'حسابك في نمرة | Your Numra account', `مرحبًا ${m.first_name}، لم تتم الموافقة على حسابك. ${reason}`, `Hi ${m.first_name}, your account was not approved. ${reason}`);
    }
    return forAdmin(byId(id));
  }, A);
  route('POST', '/api/admin/members/:id/deposit', ({ id, body }) => {
    const m = byId(id);
    const to = ['held', 'returned'].includes(body.to) ? body.to : fail(400, 'Choose one of the options.');
    if (to === 'held' ? m.status !== 'approved' || m.deposit === 'held' : !['held', 'asked'].includes(m.deposit)) fail(409, 'Nothing changed.');
    tx(() => {
      run('UPDATE members SET deposit = ? WHERE id = ?', to, m.id);
      if (to === 'returned') {
        // Without a deposit there is no bidding and no collecting.
        run("DELETE FROM bids WHERE buyer_id = ? AND auction_id IN (SELECT id FROM auctions WHERE status = 'live')", m.buyer_id);
        for (const a of unpaid(m)) run('UPDATE auctions SET lapsed_at = ? WHERE id = ?', Date.now(), a.id);
      }
      notify(m.buyer_id, 'admin', { type: to === 'returned' ? 'depositReturned' : 'depositHeld' });
    });
    return forAdmin(byId(id));
  }, A);
  // Emails the member a link. The admin also gets it, to pass on when email is off or fails.
  route('POST', '/api/admin/members/:id/reset', async ({ id }) => {
    const m = byId(id), t = resetToken(m);
    run("UPDATE members SET help = '' WHERE id = ?", m.id);
    const byMail = !!siteUrl() && await email(m, 'كلمة سر جديدة في نمرة | Reset your Numra password', `اسم المستخدم: ${m.username}. افتح الرابط لاختيار كلمة سر جديدة. ينتهي خلال 30 دقيقة.`, `Your username is ${m.username}. Open this link to choose a new password. It works for 30 minutes.`, `${siteUrl()}/#reset-${t}`);
    return { token: t, byMail, username: m.username, mobile: m.mobile };
  }, A);
  route('POST', '/api/admin/members/:id/helped', ({ id }) => { run("UPDATE members SET help = '' WHERE id = ?", byId(id).id); return { ok: true }; }, A);
  route('DELETE', '/api/admin/members/:id', async ({ id }) => {
    const m = byId(id);
    if (liveBid(m) || unpaid(m).length) fail(409, 'This member has a bid or an unpaid plate. Settle that first.');
    if (['held', 'asked'].includes(m.deposit)) fail(409, 'Give the deposit back first.');
    run('DELETE FROM members WHERE id = ?', m.id);
    await Promise.all([dropFile(m.id_file), dropFile(m.deposit_file), dropFile(m.picture_file)]);
    return { ok: true };
  }, A);

  const auctionSettings = () => ({ ...rules(), ...payment(), docsOpen: docsOpen(), siteUrl: siteUrl(), smtpHost: setting('smtpHost'), smtpPort: +(setting('smtpPort') || 465), smtpUser: setting('smtpUser'), mailFrom: setting('mailFrom'), mailReady: mailReady() });
  route('GET', '/api/admin/auction-settings', auctionSettings, A);
  route('PUT', '/api/admin/auction-settings', ({ body }) => {
    const whole = (v, min, max, message) => (Number.isInteger(v) && v >= min && v <= max ? String(v) : fail(400, message));
    const next = {
      depositAmount: body.depositAmount == null ? '' : whole(body.depositAmount, 0, 1e12, 'Enter an amount in whole numbers.'),
      payDays: whole(body.payDays, 1, 90, 'Choose between 1 and 90 days.'), extendMinutes: whole(body.extendMinutes, 0, 30, 'Choose between 0 and 30 minutes.'),
      depositInfo: text(body.depositInfo, 'Deposit', 1000), termsEn: text(body.termsEn, 'Terms', 8000), termsAr: text(body.termsAr, 'Terms', 8000),
      ...Object.fromEntries(PAY.filter((k) => body[k] !== undefined).map((k) => [k, text(body[k], 'Payment details', 120)])),
    };
    for (const [k, v] of Object.entries(next)) setSetting(db, k, v);
    return auctionSettings();
  }, A);
  route('PUT', '/api/admin/email-settings', ({ body }) => {
    const next = { smtpHost: text(body.smtpHost, 'Mail server', 120), smtpUser: text(body.smtpUser, 'Username', 120), mailFrom: text(body.mailFrom, 'Email', 120), siteUrl: text(body.siteUrl, 'Web address', 120).replace(/\/+$/, '') };
    if (next.smtpHost && !/^[a-z0-9.-]+$/i.test(next.smtpHost)) fail(400, 'Enter a mail server such as smtp.gmail.com.');
    if (next.mailFrom && !EMAIL.test(next.mailFrom)) fail(400, 'Enter a valid email address.');
    if (next.siteUrl && !/^https:\/\/[^\s/]+$/.test(next.siteUrl)) fail(400, 'Start the web address with https://');
    next.smtpPort = String([465, 587].includes(body.smtpPort) ? body.smtpPort : fail(400, 'Use port 465 or 587.'));
    // A saved password belongs to the saved server, so it never goes to a new one.
    if (next.smtpHost !== setting('smtpHost') && !body.smtpPass) next.smtpPass = '';
    if (body.smtpPass) next.smtpPass = text(body.smtpPass, 'Password', 300);
    // Google shows app passwords in four groups; the spaces aren't part of them.
    if (next.smtpPass && /^[a-z]{4}( [a-z]{4}){3}$/i.test(next.smtpPass)) next.smtpPass = next.smtpPass.replaceAll(' ', '');
    for (const [k, v] of Object.entries(next)) setSetting(db, k, v);
    return auctionSettings();
  }, A);
  route('POST', '/api/admin/email-test', async ({ body }) => {
    if (!mailReady()) fail(409, 'Fill in the email settings first.');
    const to = text(body.to, 'Email', 120);
    if (!EMAIL.test(to)) fail(400, 'Enter a valid email address.');
    try { await post(to, 'نمرة | Numra', 'البريد يعمل.\n\nEmail works.'); } catch (e) { console.error('Email test:', e.message); fail(502, 'The email didn’t go out. Check the server, username and password.'); }
    return { ok: true };
  }, A);

  return { rules, standing, ofBuyer, memberOf, email, docsOpen };
}
