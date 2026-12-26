// Turns a plate into a picture for TikTok, Instagram or WhatsApp, drawn in the browser.
const CARD = { story: [1080, 1920], square: [1080, 1080] };
// A link made on the owner's own computer would not open for anyone else.
const onlineShop = () => !window.NoorApi.demo && location.protocol === 'https:';
const plateLink = (p) => `${location.origin}${location.pathname}#plate-${p.id}`;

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
  const auction = state.auction?.live && state.auction.plateId === p.id;
  const line = p.sold ? t('Sold') : auction ? t('In the auction now') : p.price == null || p.showPrice === false ? t('Ask for price') : money(p.price);
  g.textAlign = 'center'; g.direction = lang === 'ar' ? 'rtl' : 'ltr';
  g.fillStyle = '#fff'; g.font = `700 ${tall ? 84 : 64}px Alexandria, sans-serif`; g.fillText(line, W / 2, tall ? 705 : 428);
  if (onlineShop()) {
    g.direction = 'ltr'; g.font = `600 ${tall ? 42 : 34}px Alexandria, sans-serif`;
    g.fillText(location.host, W / 2, tall ? 1530 : H - 40);
  }
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
}

function openShare(p) {
  const words = `${t('Number plate {p}', { p: plateLabel(p) })}${p.sold || p.price == null || p.showPrice === false ? '' : `, ${money(p.price)}`}`;
  openDialog(`<h2>${t('Share {p}', { p: esc(plateLabel(p)) })}</h2><div class="share"><div class="shot-card" id="card"><p>${t('Making your picture…')}</p></div><div class="fields">
    <fieldset class="seg two"><legend class="sr">${t('Shape')}</legend>${[['story', 'TikTok and stories'], ['square', 'WhatsApp and posts']].map(([v, n], i) => `<label><input type="radio" name="shape" value="${v}" ${i ? '' : 'checked'}><span>${t(n)}</span></label>`).join('')}</fieldset>
    <button class="btn dark" id="sh-go" hidden>${t('Share picture')}</button><a class="btn" id="sh-save" hidden>${t('Save picture')}</a>
    ${onlineShop() ? `<a class="btn quiet" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`${words}\n${plateLink(p)}`)}">${t('Send link on WhatsApp')}</a><button class="btn quiet" id="sh-copy">${t('Copy link')}</button>`
    : `<p class="hint">${t('Share from the live shop to add its address and a link buyers can open.')}</p>`}</div></div>`, 'wide');
  const draw = async () => {
    const shape = $('[name=shape]:checked').value;
    try {
      const blob = await shareCard(p, shape);
      if (!$('#card') || $('[name=shape]:checked').value !== shape) return;
      const url = URL.createObjectURL(blob), name = `numra-${p.number}${p.code}.jpg`.replace(/\s/g, '');
      $('#card').innerHTML = `<img src="${url}" alt="${esc(words)}">`;
      Object.assign($('#sh-save'), { href: url, download: name, hidden: false });
      const file = new File([blob], name, { type: 'image/jpeg' });
      const go = $('#sh-go');
      go.hidden = !navigator.canShare?.({ files: [file] });
      go.onclick = () => navigator.share({ files: [file], text: onlineShop() ? `${words}\n${plateLink(p)}` : words }).catch((e) => { if (e.name !== 'AbortError') toast(t('Sharing didn’t work. Save the picture instead.')); });
    } catch (e) { if ($('#card')) $('#card').innerHTML = `<p>${esc(t(e.message))}</p>`; }
  };
  $$('[name=shape]').forEach((r) => { r.onchange = draw; });
  if ($('#sh-copy')) $('#sh-copy').onclick = () => navigator.clipboard.writeText(plateLink(p)).then(() => toast(t('Link copied')), () => toast(plateLink(p)));
  draw();
}
