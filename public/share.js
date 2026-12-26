// Turns a plate into a picture for TikTok, Instagram or WhatsApp, drawn in the browser.
const CARD = { story: [1080, 1920], square: [1080, 1080] };
// A link made on the owner's own computer would not open for anyone else.
const onlineShop = () => !window.NoorApi.demo && location.protocol === 'https:';
// The server puts the plate's picture and price in this address for link previews.
const plateLink = (p) => `${location.origin}/?plate=${p.id}`;

function loadPicture(src) {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error('The picture didn’t load. Try again.'));
    i.src = src;
  });
}

// The same plate as plateArt() in plate.js, for a canvas.
function drawPlate(g, p, paper = '#fbfcfb') {
  const { ink } = PLATE_STYLES[p.style] || PLATE_STYLES.green;
  const chars = [...String(p.number).replace(/[ -]/g, ''), ...String(p.code || '')];
  const step = Math.min(74, 400 / chars.length), size = Math.min(92, step * 1.3), start = 222 - (step * (chars.length - 1)) / 2;
  const box = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  g.save();
  g.direction = 'ltr'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = paper; box(0, 0, 520, 110, 11); g.fill();
  g.strokeStyle = g.fillStyle = ink;
  g.lineWidth = 4.5; box(4, 4, 512, 102, 9); g.stroke();
  g.font = `700 ${size}px Overpass, Arial, sans-serif`;
  chars.forEach((c, i) => g.fillText(c, start + i * step, 55 + size * 0.36));
  g.lineWidth = 3.5; g.beginPath(); g.moveTo(444, 16); g.lineTo(444, 94); g.moveTo(455, 55); g.lineTo(501, 55); g.stroke();
  g.font = '700 38px Overpass, Arial, sans-serif'; g.fillText('P', 478, 92);
  g.font = '500 36px Alexandria, Tahoma, sans-serif'; g.fillText('ف', 478, 42);
  g.restore();
}

async function shareCard(p, shape) {
  const [W, H] = CARD[shape], tall = shape === 'story';
  const photo = p.picture === 'upload' && p.image, ai = p.picture === 'ai' && p.image;
  const scene = SCENES[p.scene] || SCENES.garage;
  const [car, logo] = await Promise.all([loadPicture(photo || ai || scene.src), loadPicture('logo.svg'),
    document.fonts.load('700 90px Overpass', '9'), document.fonts.load('700 60px Alexandria', 'ف'), document.fonts.load('700 60px Alexandria', 'N')]);
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d');
  g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, W, H);

  // The car fills the lower part and fades into the dark at both ends. TikTok covers the bottom, so nothing to read goes there.
  const top = tall ? 760 : 400, w = tall ? 1500 : 1140, h = photo ? H - top - (tall ? 260 : 0) : w * 2 / 3;
  const area = photo ? [0, top, W, h] : [(W - w) / 2, top, w, h];
  const k = Math.max(area[2] / car.width, area[3] / car.height), sw = area[2] / k, sh = area[3] / k;
  g.drawImage(car, (car.width - sw) / 2, (car.height - sh) / 2, sw, sh, ...area);
  if (!photo && !ai) {
    const [a, b, , d] = scene.slot, z = w / 1200;
    g.save(); g.translate(area[0], area[1]); g.scale(z, z);
    g.transform((b[0] - a[0]) / 520, (b[1] - a[1]) / 520, (d[0] - a[0]) / 110, (d[1] - a[1]) / 110, a[0], a[1]);
    drawPlate(g, p, scene.shade); g.restore();
  }
  const fade = (from, to) => { const s = g.createLinearGradient(0, from, 0, to); s.addColorStop(0, '#0b0b0d'); s.addColorStop(1, '#0b0b0d00'); g.fillStyle = s; g.fillRect(0, Math.min(from, to), W, Math.abs(to - from)); };
  fade(top - 1, top + (photo ? 110 : 260)); fade(Math.min(H, top + h) + 1, Math.min(H, top + h) - 220);

  const lh = tall ? 130 : 84, lw = lh * logo.width / logo.height;
  g.drawImage(logo, (W - lw) / 2, tall ? 190 : 44, lw, lh);
  const s = (tall ? 940 : 860) / 520;
  g.save(); g.translate((W - 520 * s) / 2, tall ? 380 : 156); g.scale(s, s); drawPlate(g, p); g.restore();
  const line = p.sold ? t('Sold') : p.auction ? t(p.auction === 'upcoming' ? 'Auction soon' : 'In the auction now') : p.price == null || p.showPrice === false ? t('Ask for price') : money(p.price);
  g.textAlign = 'center'; g.direction = lang === 'ar' ? 'rtl' : 'ltr';
  g.fillStyle = '#fff'; g.font = `700 ${tall ? 84 : 64}px Alexandria, sans-serif`; g.fillText(line, W / 2, tall ? 705 : 428);
  if (onlineShop()) {
    g.direction = 'ltr'; g.font = `600 ${tall ? 42 : 34}px Alexandria, sans-serif`;
    g.fillText(location.host, W / 2, tall ? 1530 : H - 40);
  }
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
}

// The picture WhatsApp shows with a link: the listing's own picture, 1200 x 630. It has no price, because prices change.
async function linkCard(p) {
  const photo = p.picture === 'upload' && p.image, ai = p.picture === 'ai' && p.image, scene = SCENES[p.scene] || SCENES.garage;
  const [pic] = await Promise.all([loadPicture(photo || ai || scene.src), document.fonts.load('700 90px Overpass', '9'), document.fonts.load('700 60px Alexandria', 'ف')]);
  const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 630 }), g = c.getContext('2d');
  const h = photo ? 630 : 800, k = Math.max(1200 / pic.width, h / pic.height), w = pic.width * k, high = pic.height * k;
  g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, 1200, 630);
  if (!photo) g.translate(0, -70);
  g.drawImage(pic, (1200 - w) / 2, (h - high) / 2, w, high);
  if (!photo) {
    if (!ai) {
      const [a, b, , d] = scene.slot;
      g.save(); g.transform((b[0] - a[0]) / 520, (b[1] - a[1]) / 520, (d[0] - a[0]) / 110, (d[1] - a[1]) / 110, a[0], a[1]); drawPlate(g, p, scene.shade); g.restore();
    }
    g.save(); g.translate(132, 104); g.scale(1.8, 1.8); g.fillStyle = '#0006'; g.beginPath(); g.roundRect(3, 9, 514, 110, 12); g.fill(); drawPlate(g, p); g.restore();
  }
  return new Promise((ok) => { c.toBlob(ok, 'image/jpeg', 0.84); });
}

// Draws the missing link pictures one by one while the admin area is open.
let drawingCards = false;
async function drawCards() {
  if (drawingCards || window.NoorApi.demo) return;
  drawingCards = true;
  try {
    for (const p of desk.plates.filter((x) => x.noCard)) {
      if (!state.admin) return;
      await api('POST', `/api/admin/plates/${p.id}/card`, await linkCard(p));
      p.noCard = false;
    }
  } catch { /* tried again the next time the plates are opened */ } finally { drawingCards = false; }
}

function openShare(p, first = 'story') {
  const words = `${t('Number plate {p}', { p: plateLabel(p) })}${p.sold || p.price == null || p.showPrice === false ? '' : `, ${money(p.price)}`}`;
  openDialog(`<h2>${t('Share {p}', { p: esc(plateLabel(p)) })}</h2><div class="share"><div class="shot-card" id="card"></div><div class="fields">
    <fieldset class="seg"><legend class="sr">${t('Shape')}</legend>${[['video', 'TikTok video'], ['story', 'Story picture'], ['square', 'Post picture']].map(([v, n]) => `<label><input type="radio" name="shape" value="${v}" ${v === first ? 'checked' : ''}><span>${t(n)}</span></label>`).join('')}</fieldset>
    <p class="hint" id="sh-note"></p>
    <button class="btn dark" id="sh-go" hidden></button><a class="btn" id="sh-save" hidden></a><button class="btn quiet" id="sh-again" hidden>${t('Make it again')}</button>
    ${onlineShop() ? `<a class="btn quiet" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${words}\n${plateLink(p)}`)}">${t('Send link on WhatsApp')}</a><button class="btn quiet" id="sh-copy">${t('Copy link')}</button>`
    : `<p class="hint">${t('Share from the live shop to add its address and a link buyers can open.')}</p>`}</div></div>`, 'wide');
  let turn = 0, made = null;
  const draw = async () => {
    const mine = ++turn, shape = $('[name=shape]:checked').value, film = shape === 'video';
    const alive = () => mine === turn && dialog.open && !!$('#card');
    if (made) URL.revokeObjectURL(made);
    made = null;
    for (const id of ['sh-go', 'sh-save', 'sh-again']) $(`#${id}`).hidden = true;
    $('#sh-note').textContent = film ? t('Making your video. It takes about 10 seconds. Keep this page open.') : '';
    $('#card').innerHTML = film ? `<canvas width="1080" height="1920" role="img" aria-label="${esc(words)}"></canvas>` : `<p>${t('Making your picture…')}</p>`;
    try {
      const file = film ? await recordFilm($('#card canvas'), p, alive)
        : new File([await shareCard(p, shape)], `numra-${p.number}${p.code}.jpg`.replace(/\s/g, ''), { type: 'image/jpeg' });
      if (!file || !alive()) return;
      made = URL.createObjectURL(file);
      $('#card').innerHTML = film ? `<video src="${made}" controls autoplay loop muted playsinline aria-label="${esc(words)}"></video>` : `<img src="${made}" alt="${esc(words)}">`;
      $('#sh-note').textContent = !film ? '' : t(file.type === 'video/mp4' ? 'Your video is ready. It has no sound, so add a song in TikTok.' : 'Your video is ready, without sound. This browser saves it as WebM, which some phones can’t open. Use Chrome or Safari for MP4.');
      Object.assign($('#sh-save'), { href: made, download: file.name, hidden: false, textContent: t(film ? 'Save video' : 'Save picture') });
      $('#sh-again').hidden = !film;
      const go = $('#sh-go');
      go.hidden = !navigator.canShare?.({ files: [file] });
      go.textContent = t(film ? 'Share video' : 'Share picture');
      go.onclick = () => navigator.share({ files: [file], text: onlineShop() ? `${words}\n${plateLink(p)}` : words }).catch((e) => { if (e.name !== 'AbortError') toast(t('Sharing didn’t work. Save it instead.')); });
    } catch (e) {
      if (!alive()) return;
      $('#sh-note').textContent = '';
      $('#card').innerHTML = `<p>${esc(t(e.message))}</p>`;
      $('#sh-again').hidden = !film || !filmType();
    }
  };
  dialog.addEventListener('close', () => { turn++; if (made) URL.revokeObjectURL(made); }, { once: true });
  $$('[name=shape]').forEach((r) => { r.onchange = draw; });
  $('#sh-again').onclick = draw;
  if ($('#sh-copy')) $('#sh-copy').onclick = () => navigator.clipboard.writeText(plateLink(p)).then(() => toast(t('Link copied')), () => toast(plateLink(p)));
  draw();
}
