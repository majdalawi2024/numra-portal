// The landing page's night drive: a road that rushes past behind the car, with the shop's own plates along it.
const DRIVE = { src: 'scenes/drive.webp', slot: [[373, 340.3], [697, 340.3], [697, 409], [373, 409]], shade: '#ebdcde' };

const drivePlate = (p) => platedOn(DRIVE.slot, p, DRIVE.shade);
const driveArt = (p) => `<svg id="car" viewBox="0 0 1070 534" role="img" aria-label="${esc(t('A car wearing plate {p}', { p: plateLabel(p) }))}">
  <defs><radialGradient id="lamp"><stop offset="0" stop-color="#fff"/><stop offset=".16" stop-color="#ff2a35"/><stop offset="1" stop-color="#ff2a35" stop-opacity="0"/></radialGradient>
    <linearGradient id="wet" x1="0" y1="1" x2="0" y2="0"><stop offset=".55" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <mask id="wet-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1070" height="534"><rect width="1070" height="534" fill="url(#wet)" transform="matrix(1 0 0 -1 0 534)"/></mask></defs>
  <g transform="matrix(1 0 0 -1 0 1056)" opacity=".34"><image href="${DRIVE.src}" width="1070" height="534" mask="url(#wet-mask)"/></g>
  <ellipse cx="535" cy="522" rx="500" ry="20" fill="#000" opacity=".75"/>
  <image href="${DRIVE.src}" width="1070" height="534"/><g id="car-plate">${drivePlate(p)}</g>
  <g class="tails"><ellipse cx="315" cy="96" rx="210" ry="74" fill="url(#lamp)"/><ellipse cx="755" cy="96" rx="210" ry="74" fill="url(#lamp)"/></g></svg>`;

// The name as a lit sign shaped like a plate: English where the digits go, Arabic where the ف and P go.
const nameSign = () => `<div class="sign" dir="ltr" role="img" aria-label="Numra نمرة"><span class="en" aria-hidden="true">${[...'NUMRA'].map((c, i) => `<i style="--i:${i}">${c}</i>`).join('')}</span><img src="logo.svg" alt="" width="175" height="100"></div>`;

// The road itself, on any canvas. size() sets it up around a car, step() moves on by some seconds and paint() draws it.
function nightRoad(g, plates, speed) {
  const CRUISE = 24, FAR = 150, CAR_Z = 6;
  let W, H, f, camH, horizon, back, carW, target = CRUISE, way = 0, clock = 0, steer = 0, aim = 0;

  // Each plate is painted once and then only scaled.
  const boards = plates.slice(0, 8).map((p) => {
    const c = document.createElement('canvas'), b = c.getContext('2d');
    c.width = 416; c.height = 88;
    b.scale(0.8, 0.8);
    const { ink } = PLATE_STYLES[p.style] || PLATE_STYLES.green, chars = [...String(p.number).replace(/[ -]/g, ''), ...String(p.code || '')], gap = Math.min(74, 400 / Math.max(1, chars.length)), size = Math.min(92, gap * 1.3);
    b.fillStyle = '#eef3ef'; b.beginPath(); b.roundRect(0, 0, 520, 110, 11); b.fill();
    b.strokeStyle = b.fillStyle = ink; b.lineWidth = 5; b.beginPath(); b.roundRect(4, 4, 512, 102, 9); b.moveTo(444, 16); b.lineTo(444, 94); b.moveTo(455, 55); b.lineTo(501, 55); b.stroke();
    b.textAlign = 'center';
    b.font = `700 ${size}px Overpass, Arial, sans-serif`; chars.forEach((x, i) => b.fillText(x, 222 - (gap * (chars.length - 1)) / 2 + i * gap, 55 + size * 0.36));
    b.font = '700 38px Overpass, Arial, sans-serif'; b.fillText('P', 478, 92);
    b.font = '500 36px Alexandria, Tahoma, sans-serif'; b.fillText('ف', 478, 42);
    return c;
  });

  // `car` is where the car's picture sits; `k` is how many canvas pixels make one unit.
  function size(w, h, k, car) {
    W = w; H = h; carW = car.width;
    g.canvas.width = W * k; g.canvas.height = H * k;
    g.setTransform(k, 0, 0, k, 0, 0);
    // The road is drawn for a camera 1.25 m up, 6 m behind a car 2.1 m wide, so the wheels sit on it.
    f = (CAR_Z * carW) / 2.1; camH = 1.25;
    horizon = car.top + car.height * 0.987 - (camH * f) / CAR_Z;
    back = document.createElement('canvas');
    back.width = g.canvas.width; back.height = g.canvas.height;
    const b = back.getContext('2d');
    b.scale(k, k);
    const fill = (from, to, stops, y, h) => { const l = b.createLinearGradient(0, from, 0, to); stops.forEach(([at, c]) => l.addColorStop(at, c)); b.fillStyle = l; b.fillRect(0, y, W, h); };
    fill(0, horizon, [[0, '#08090b'], [0.55, '#0c1311'], [1, '#17362a']], 0, horizon + 1);
    fill(horizon, H, [[0, '#13211b'], [0.12, '#0e1211'], [1, '#0a0a0c']], horizon, H - horizon);
    // A town on the horizon, out of focus.
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    b.globalCompositeOperation = 'lighter';
    for (let i = 0; i < W / 9; i++) {
      const x = rnd() * W, y = horizon - 3 - rnd() ** 2 * H * 0.075, q = 1.5 + rnd() * 6, c = ['255,214,150', '255,214,150', '127,211,164', '255,70,70', '225,236,255'][Math.floor(rnd() * 5)];
      b.fillStyle = `rgba(${c},${0.08 + rnd() * 0.3})`; b.beginPath(); b.arc(x, y, q, 0, 7); b.fill();
      b.fillStyle = `rgba(${c},.03)`; b.fillRect(x - q / 2, horizon, q, 20 + rnd() * H * 0.12);
    }
  }

  // Where a point of the road lands on screen. The road bends more the farther it goes.
  let bend = 0, eye = 0;
  const X = (x, z) => W / 2 + ((x - eye + (bend * z * z) / 900) * f) / z, Y = (y, z) => horizon + ((camH - y) * f) / z;
  const quad = (x1, x2, z1, z2, y = 0) => { g.beginPath(); g.moveTo(X(x1, z1), Y(y, z1)); g.lineTo(X(x2, z1), Y(y, z1)); g.lineTo(X(x2, z2), Y(y, z2)); g.lineTo(X(x1, z2), Y(y, z2)); g.fill(); };
  const streak = (x, y, z1, z2, w, colour) => { g.strokeStyle = colour; g.lineWidth = Math.min(26, (w * f) / z1); g.beginPath(); g.moveTo(X(x, z1), Y(y, z1)); g.lineTo(X(x, z2), Y(y, z2)); g.stroke(); };
  const fade = (z) => Math.min(1, (FAR - z) / 60);
  // Calls draw(z, n) for things set every `gap` metres, the farthest first. n stays with its thing as it comes closer.
  const each = (gap, near, draw) => { const first = Math.ceil((way + near) / gap); for (let n = first + Math.floor((FAR - near) / gap); n >= first; n--) { const z = n * gap - way; if (z >= near && z < FAR) draw(z, n); } };

  function paint() {
    const NEAR = 1.6, rush = Math.max(0, speed - CRUISE) / 60, trail = 0.6 + speed * 0.05;
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.drawImage(back, 0, 0, W, H);
    g.lineCap = 'round';
    // Edge lines, then lane dashes.
    for (const x of [-5.4, 5.4]) for (let z = FAR; z > NEAR; z *= 0.8) { g.globalAlpha = 0.75 * fade(z); g.fillStyle = '#cfe9db'; quad(x - 0.07, x + 0.07, Math.max(NEAR, z * 0.8), z); }
    each(9, NEAR - 4, (z) => { g.globalAlpha = 0.85 * fade(z); g.fillStyle = '#f2f5f3'; const a = Math.max(NEAR, z), b = z + 4; if (b > a) for (const x of [-1.8, 1.8]) quad(x - 0.075, x + 0.075, a, b); });
    g.globalCompositeOperation = 'lighter';
    // Red markers along the barriers and their reflection on the wet road.
    each(6, NEAR + 1, (z) => { for (const x of [-6.6, 6.6]) { g.globalAlpha = fade(z); streak(x, 0.75, z, z + trail, 0.13, '#ff2b36'); g.globalAlpha = 0.13 * fade(z); streak(x, -0.7, z, z + trail, 0.4, '#ff2b36'); } });
    // Street lamps.
    each(30, NEAR + 3, (z) => { for (const x of [-7.6, 7.6]) {
      g.globalAlpha = 0.3 * fade(z); g.strokeStyle = '#6b7a72'; g.lineWidth = Math.max(0.6, (0.09 * f) / z); g.beginPath(); g.moveTo(X(x, z), Y(0, z)); g.lineTo(X(x, z), Y(6.4, z)); g.lineTo(X(x * 0.8, z), Y(6.6, z)); g.stroke();
      const r = (1.5 * f) / z, cx = X(x * 0.8, z), cy = Y(6.5, z), l = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      l.addColorStop(0, '#fff'); l.addColorStop(0.12, '#ffe9c4'); l.addColorStop(1, '#ffd48a00');
      g.globalAlpha = 0.8 * fade(z); g.fillStyle = l; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      g.globalAlpha = 0.05 * fade(z); streak(x * 0.8, -1.2, z, z + trail, 0.9, '#ffe2b0');
    } });
    // The shop's plates, as lit boards on alternating sides.
    if (boards.length) each(22, 6.5, (z, n) => {
      const side = n % 2 ? 1 : -1, c = boards[((n % boards.length) + boards.length) % boards.length], w = (5 * f) / z, h = (w * 88) / 416, x = X(side * 9.6, z) - w / 2, y = Y(3.1, z);
      const a = Math.max(0, Math.min(1, (50 - z) / 12, (z - 6.5) / 3)); // Not in the distance, where they would sit behind the headline.
      if (!a) return;
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = a; g.fillStyle = '#26302b'; g.fillRect(x + w * 0.2, y + h, w * 0.02, Y(0, z) - y - h); g.fillRect(x + w * 0.78, y + h, w * 0.02, Y(0, z) - y - h);
      g.drawImage(c, x, y, w, h);
      g.globalCompositeOperation = 'lighter';
      g.save(); g.globalAlpha = 0.12 * a; g.translate(0, 2 * Y(0, z)); g.scale(1, -1); g.drawImage(c, x, y, w, h); g.restore();
    });
    // Air rushing past when the car speeds up.
    if (rush > 0.02) each(2.5, 2.4, (z, n) => { const q = Math.abs(Math.sin(n * 91.7)) * 7 + 3; g.globalAlpha = Math.min(0.5, rush) * fade(z); streak(q * (n % 2 ? 1 : -1), Math.abs(Math.sin(n * 37.1)) * 5, z, z + 3 + rush * 8, 0.03, '#dff5e8'); });
    // The tail lights on the road behind the car.
    const px = W / 2 + ((steer * 0.5 - eye) * f) / CAR_Z, py = Y(0, CAR_Z), r = carW * 0.62, l = g.createRadialGradient(0, 0, 0, 0, 0, r);
    l.addColorStop(0, '#ff2a35'); l.addColorStop(1, '#ff2a3500');
    g.save(); g.globalAlpha = 0.3; g.translate(px, py + r * 0.1); g.scale(1, 0.3); g.fillStyle = l; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore();
  }

  function step(dt) {
    clock += dt;
    speed += (target - speed) * Math.min(1, dt * 1.4);
    target += (CRUISE - target) * Math.min(1, dt * 0.9);
    way += speed * dt;
    bend = Math.sin(clock * 0.23) * 0.55 + Math.sin(clock * 0.11) * 0.3;
    steer += (aim * 1.1 + bend * 0.5 + Math.sin(clock * 0.7) * 0.12 - steer) * Math.min(1, dt * 2.2);
    eye = steer * 0.55;
  }
  return {
    size, step, paint,
    // How far the car has moved from its place, and its lean in degrees.
    pose: () => ({ x: ((steer * 0.5 - eye) * f) / CAR_Z + aim * 14, y: Math.sin(clock * 9) * 0.5 - Math.max(0, speed - CRUISE) * 0.05, turn: bend * 0.9 + aim * 0.5 }),
    steerTo(v) { aim = v; },
    boost() { target = Math.min(130, Math.max(target, speed) + 34); },
    restart() { speed = Math.max(speed, 6); target = CRUISE; },
  };
}

// Runs until the canvas leaves the page. Returns boost(), which speeds the car up for a moment, and still(), which stops or restarts it.
function startDrive(canvas, car, plates, stopped) {
  const box = canvas.parentElement, road = nightRoad(canvas.getContext('2d'), plates, stopped ? 0 : 95);
  let last = 0, seen = true, frame = 0;
  function measure() {
    const r = box.getBoundingClientRect();
    if (!r.width || !car.offsetWidth) return false;
    road.size(r.width, r.height, Math.min(devicePixelRatio || 1, 1.5), { top: car.offsetTop, width: car.offsetWidth, height: car.offsetHeight });
    return true;
  }
  function tick(now) {
    frame = 0;
    if (!canvas.isConnected) return stop();
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    if (!stopped) road.step(dt);
    road.paint();
    const { x, y, turn } = road.pose();
    car.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(2)}px) rotate(${turn.toFixed(2)}deg)`;
    if (!stopped && seen) go();
  }
  const go = () => { if (!frame) frame = requestAnimationFrame(tick); };
  const steerTo = (e) => { if (e.pointerType === 'mouse') road.steerTo((e.clientX / innerWidth - 0.5) * 2); };
  const resize = new ResizeObserver(() => { if (measure()) { last = 0; go(); } });
  const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; if (seen) go(); });
  function stop() { resize.disconnect(); watch.disconnect(); }
  resize.observe(box); watch.observe(canvas);
  box.parentElement.addEventListener('pointermove', steerTo);
  box.parentElement.addEventListener('pointerleave', () => road.steerTo(0));
  return { boost: road.boost, still(yes) { stopped = yes; last = 0; if (!yes) road.restart(); go(); } };
}
