// Makes a short upright video for TikTok: the car drives at night while the number lands on its plate. Recorded in the browser.
const FILM = { w: 1080, h: 1920, seconds: 8, car: { width: 800, height: 399, top: 1040 } };
const FILM_TYPES = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
const filmType = () => (window.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? FILM_TYPES.find((x) => MediaRecorder.isTypeSupported(x)) : null);

const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

// Returns draw(seconds, dt), which paints one moment of the film.
async function filmOf(canvas, p, k) {
  const { w: W, h: H, car } = FILM, g = canvas.getContext('2d');
  const [body, logo] = await Promise.all([loadPicture(DRIVE.src), loadPicture('logo.svg'),
    document.fonts.load('700 90px Overpass', '9'), document.fonts.load('700 60px Alexandria', 'ف'), document.fonts.load('700 60px Alexandria', 'N')]);
  const road = nightRoad(g, (location.hash.startsWith('#admin') ? desk.plates : state.plates).filter((x) => x.visible !== false && !x.sold && x.id !== p.id), 95);
  road.size(W, H, k, car);
  const chars = [...String(p.number).replace(/[ -]/g, ''), ...String(p.code || '')], digits = [...String(p.number).replace(/[ -]/g, '')].length;
  const landed = (i) => 1.1 + i * 0.28, allIn = landed(chars.length - 1) + 0.35;
  const price = p.sold ? t('Sold') : p.auction ? t(p.auction === 'upcoming' ? 'Auction soon' : 'In the auction now') : p.price == null || p.showPrice === false ? t('Ask for price') : money(p.price);
  let shown = 0;

  const write = (words, y, size, weight, a, colour = '#fff') => {
    if (a <= 0) return;
    g.globalAlpha = a; g.fillStyle = colour; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.direction = lang === 'ar' ? 'rtl' : 'ltr';
    g.shadowColor = '#000c'; g.shadowBlur = 24 * k;
    g.font = `${weight} ${size}px Alexandria, sans-serif`;
    const fit = Math.min(1, (W - 120) / g.measureText(words).width);
    g.font = `${weight} ${size * fit}px Alexandria, sans-serif`;
    g.fillText(words, W / 2, y); g.shadowBlur = 0; g.globalAlpha = 1;
  };

  return (at, dt) => {
    road.step(dt);
    const now = chars.filter((_, i) => at >= landed(i)).length;
    if (now > shown) { shown = now; road.boost(); }
    road.paint();
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    // Digits first, then the letter. Unwritten places keep the plate's spacing.
    const wearing = { ...p, number: chars.slice(0, digits).map((c, i) => (i < shown ? c : '\u2007')).join(''), code: chars.slice(digits).map((c, i) => (i + digits < shown ? c : '\u2007')).join('') };

    const wear = () => { const [a, b, , d] = DRIVE.slot; g.save(); g.transform((b[0] - a[0]) / 520, (b[1] - a[1]) / 520, (d[0] - a[0]) / 110, (d[1] - a[1]) / 110, a[0], a[1]); drawPlate(g, wearing, DRIVE.shade); g.restore(); };

    // The car pulls away from the viewer, then holds its place.
    const pose = road.pose(), near = 1 + 0.9 * (1 - ease(at / 1.3)), z = car.width / 1070;
    g.save();
    g.translate(W / 2 + pose.x, car.top + car.height + pose.y + 900 * (near - 1)); g.rotate(pose.turn * Math.PI / 180); g.scale(near * z, near * z); g.translate(-535, -534);
    g.save(); g.globalAlpha = 0.2; g.translate(0, 1056); g.scale(1, -1); g.beginPath(); g.rect(0, 250, 1070, 284); g.clip(); g.drawImage(body, 0, 0, 1070, 534); wear(); g.restore();
    g.fillStyle = '#000b'; g.beginPath(); g.ellipse(535, 522, 500, 20, 0, 0, 7); g.fill();
    g.drawImage(body, 0, 0, 1070, 534);
    wear();
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.6 + 0.3 * Math.sin(at * 2);
    for (const x of [315, 755]) {
      g.save(); g.translate(x, 96); g.scale(1, 0.35);
      const l = g.createRadialGradient(0, 0, 0, 0, 0, 210);
      l.addColorStop(0, '#fff'); l.addColorStop(0.16, '#ff2a35'); l.addColorStop(1, '#ff2a3500'); g.fillStyle = l; g.fillRect(-210, -210, 420, 420); g.restore();
    }
    g.restore();
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;

    // Above the car: logo, plate, price, address. TikTok's own buttons cover the bottom and the right edge.
    const up = ease((at - 0.2) / 0.8), lh = 130, lw = lh * logo.width / logo.height;
    g.globalAlpha = up; g.drawImage(logo, (W - lw) / 2, 170 - 40 * (1 - up), lw, lh);
    const drop = ease((at - 0.6) / 0.6), pop = 1 + 0.07 * Math.max(0, 1 - Math.abs(at - allIn) / 0.18), s = (900 / 520) * pop;
    if (drop > 0) {
      g.globalAlpha = drop; g.save(); g.translate(W / 2, 455 - 60 * (1 - drop)); g.scale(s, s); g.translate(-260, -55); drawPlate(g, wearing);
      const gleam = (at - allIn) / 0.7;
      if (gleam > 0 && gleam < 1) { g.beginPath(); g.roundRect(0, 0, 520, 110, 11); g.clip(); g.transform(1, 0, -0.35, 1, 0, 0); const x = -140 + 860 * gleam, l = g.createLinearGradient(x, 0, x + 130, 0); l.addColorStop(0, '#fff0'); l.addColorStop(0.5, '#ffffffcc'); l.addColorStop(1, '#fff0'); g.fillStyle = l; g.fillRect(x, 0, 130, 110); }
      g.restore();
    }
    const paid = ease((at - allIn - 0.35) / 0.5);
    write(price, 700 + 30 * (1 - paid), 92, 700, paid);
    const end = ease((at - allIn - 1.3) / 0.6);
    write(t('The number people remember'), 790 + 24 * (1 - end), 46, 600, end, '#dff5e8');
    if (onlineShop()) write(location.host, 865 + 24 * (1 - end), 40, 600, end, '#7fd3a4');
    g.globalAlpha = 1;
  };
}

// Records the film while it plays on `canvas`. `alive()` turns false when the visitor moves on.
async function recordFilm(canvas, p, alive) {
  const type = filmType();
  if (!type) throw new Error('This browser can’t make videos. Try Chrome or Safari.');
  // A slower phone gets a smaller film, so the motion stays smooth.
  let k = 1, draw = await filmOf(canvas, p, k);
  const t0 = performance.now();
  for (let i = 0; i < 6; i++) draw(4, 0.03);
  canvas.getContext('2d').getImageData(0, 0, 1, 1);
  if ((performance.now() - t0) / 6 > 24) k = 2 / 3;
  draw = await filmOf(canvas, p, k);
  const stream = canvas.captureStream(30), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: k === 1 ? 10_000_000 : 6_000_000 }), parts = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const done = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = () => no(new Error('The video didn’t work. Try again.')); });
  draw(0, 0);
  rec.start(500);
  const start = performance.now();
  let last = start, broken = null;
  await new Promise((ok) => {
    const next = (now) => {
      if (!alive()) { broken = 'left'; return ok(); }
      if (now - last > 1500) { broken = 'away'; return ok(); }
      const at = (now - start) / 1000;
      if (at >= FILM.seconds) return ok();
      draw(at, Math.min(0.1, (now - last) / 1000));
      last = now;
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  });
  if (rec.state !== 'inactive') rec.stop();
  await done;
  stream.getTracks().forEach((x) => x.stop());
  if (broken === 'left') return null;
  if (broken) throw new Error('The video stopped because you left this page. Keep it open while the video is made.');
  const mime = type.split(';')[0];
  return new File(parts, `numra-${p.number}${p.code}.${mime.endsWith('mp4') ? 'mp4' : 'webm'}`.replace(/\s/g, ''), { type: mime });
}
