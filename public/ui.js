// Shared state and small helpers.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const api = (method, path, body) => window.NoorApi.call(method, path, body);

const state = { config: { shopName: 'Numra', currency: 'ILS' }, plates: [], auctions: [], member: null, after: null, admin: false };

function money(n) {
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: state.config.currency, maximumFractionDigits: 0 }).format(n);
  } catch { return `${state.config.currency} ${n}`; }
}

function when(ms) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}, ${time}`;
}

let toastTimer;
function toast(text, undo) {
  const el = $('#toast');
  el.textContent = text;
  if (undo) {
    const b = document.createElement('button');
    b.textContent = t('Undo');
    b.onclick = () => { el.className = ''; undo(); };
    el.append(b);
  }
  el.className = 'on';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, undo ? 7000 : 4000);
}

// Runs an async action with the button locked, and shows any error.
async function busy(button, action, label) {
  const old = button?.textContent;
  if (button) { button.disabled = true; if (label) button.textContent = label; }
  try { return await action(); } catch (e) {
    toast(t(e.message));
    if (e.status === 401 && state.admin && location.hash.startsWith('#admin')) { state.admin = false; route(); }
  } finally {
    if (button) { button.disabled = false; if (label) button.textContent = old; }
  }
}

const dialog = $('#dialog');
// A line icon on a 24 x 24 grid.
const line = (d, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

function openDialog(html, cls = '') {
  dialog.className = cls;
  dialog.innerHTML = `<button class="x" data-close aria-label="${t('Close')}">×</button>${html}`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target.closest('[data-close]')) dialog.close(); });

function ask(question, yes, danger = true) {
  return new Promise((done) => {
    openDialog(`<h2>${esc(question)}</h2><div class="row"><button class="btn ${danger ? 'danger' : ''}" id="yes">${esc(yes)}</button><button class="btn quiet" data-close>${t('Cancel')}</button></div>`, 'small');
    $('#yes').onclick = () => { done(true); dialog.close(); };
    dialog.addEventListener('close', () => done(false), { once: true });
  });
}

const bubbles = (messages, me) => messages.map((m) => `
  <div class="msg ${m.from === me ? 'me' : ''}">${m.plateLabel ? `<${me === 'buyer' ? `a href="#plate-${m.plateId}"` : 'span'} class="tag">${esc(t('About {p}', { p: ltr(m.plateLabel) }))}</${me === 'buyer' ? 'a' : 'span'}>` : ''}
  <p dir="auto">${esc(m.event ? eventText(m.event) || m.body : m.body)}</p>${m.event ? `<div class="steps">${eventActions(m.event, me)}</div>` : ''}<time>${esc(when(m.at))}</time></div>`).join('');

// Repeats `job` while `alive` is true and the page is visible.
function poll(job, ms, alive) {
  const id = setInterval(async () => {
    if (!alive()) return clearInterval(id);
    if (!document.hidden) await job().catch(() => {});
  }, ms);
}
