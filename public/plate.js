// Draws Palestinian number plates and the car pictures behind them, as SVG.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const PLATE_STYLES = { green: { name: 'Green', ink: '#2f7d52' }, black: { name: 'Black', ink: '#222326' } };

// Letters on West Bank plates and the place each stands for.
const CITIES = { A: 'Jenin', B: 'Tulkarm', C: 'Tubas', D: 'Nablus', E: 'Qalqilya', F: 'Salfit', G: 'Jericho', H: 'Ramallah', J: 'Jerusalem', K: 'Bethlehem', L: 'Hebron', M: 'Dura', N: 'Yatta' };

// `slot` is where the car's own plate sits in the picture (corners, in 1200 x 800), `shade` the light falling on it.
const SCENES = {
  garage: {"name": "Red garage", "src": "scenes/garage.webp", "slot": [[512.9, 580.1], [687.1, 580.1], [687.2, 617.2], [512.8, 617.2]], "shade": "#ebdcde"},
  fog: {"name": "Fog", "src": "scenes/fog.webp", "slot": [[514.8, 588.2], [685.2, 588.2], [685.2, 624.4], [514.8, 624.4]], "shade": "#bcbfc0"},
  night: {"name": "Dusk", "src": "scenes/night.webp", "slot": [[296.9, 587.8], [441.3, 591.9], [441.1, 628.1], [296.5, 622.6]], "shade": "#e0d5cc"},
  studio: {"name": "Studio", "src": "scenes/studio.webp", "slot": [[512.3, 587.3], [687.7, 587.3], [687.7, 624.6], [512.3, 624.6]], "shade": "#deede4"},
  sunset: {"name": "Old town", "src": "scenes/sunset.webp", "slot": [[352.1, 588.4], [499.1, 592.9], [499.0, 628.7], [351.8, 622.9]], "shade": "#eae2e2"},
  day: {"name": "Daylight", "src": "scenes/day.webp", "slot": [[753.8, 599.6], [900.3, 594.5], [900.5, 629.5], [753.9, 636.0]], "shade": "#c2c7cb"},
};
const HERO = {"src": "scenes/hero.webp", "slot": [[770.4, 720.2], [1029.6, 720.2], [1029.6, 775.2], [770.4, 775.2]], "shade": "#ebdcde"};

// Kept left to right inside Arabic text.
const ltr = (s) => (lang === 'ar' ? `\u2066${s}\u2069` : s);
const plateLabel = (p) => ltr([p.number, p.code].filter(Boolean).join(' '));

// The plate alone, 520 x 110 like the real one, with its top-left corner at 0,0.
function plateArt(p, paper = '#fbfcfb') {
  const { ink } = PLATE_STYLES[p.style] || PLATE_STYLES.green;
  const chars = [...String(p.number || '').replace(/[ -]/g, ''), ...String(p.code || '')];
  const n = Math.max(1, chars.length);
  const step = Math.min(74, 400 / n);
  const size = Math.min(92, step * 1.3);
  const start = 222 - (step * (n - 1)) / 2;
  const f = `font-family="Overpass,'Highway Gothic',Arial,sans-serif" font-weight="700" fill="${ink}" text-anchor="middle"`;
  return `<rect width="520" height="110" rx="11" fill="${paper}"/><rect x="4" y="4" width="512" height="102" rx="9" fill="none" stroke="${ink}" stroke-width="4.5"/>
    ${chars.map((c, i) => `<text ${f} font-size="${size}" x="${start + i * step}" y="${55 + size * 0.36}">${esc(c)}</text>`).join('')}
    <g stroke="${ink}" stroke-width="3.5"><path d="M444 16v78M455 55h46"/></g>
    <text font-family="Alexandria,Tahoma,sans-serif" font-weight="500" font-size="36" fill="${ink}" text-anchor="middle" x="478" y="42">ف</text>
    <text ${f} font-size="38" x="478" y="92">P</text>`;
}

// Fits a plate onto four corners of a picture.
function platedOn(slot, p, shade) {
  const [a, b, , d] = slot;
  const m = [(b[0] - a[0]) / 520, (b[1] - a[1]) / 520, (d[0] - a[0]) / 110, (d[1] - a[1]) / 110, a[0], a[1]].map((v) => +v.toFixed(5));
  return `<g transform="matrix(${m})">${plateArt(p, shade)}</g>`;
}

// The picture for a listing: an uploaded photo, or a car scene with the plate shown large above it.
function platePicture(p) {
  const alt = esc(t('Number plate {p}', { p: plateLabel(p) }));
  if (p.picture === 'upload' && p.image) return `<img class="pic" src="${esc(p.image)}" alt="${alt}" loading="lazy">`;
  const ai = p.picture === 'ai' && p.image;
  const scene = SCENES[p.scene] || SCENES.garage;
  return `<svg class="pic" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${alt}">
    <image href="${esc(ai ? p.image : scene.src)}" width="1200" height="800" preserveAspectRatio="xMidYMid slice"/>
    ${ai ? '' : platedOn(scene.slot, p, scene.shade)}
    <g transform="translate(132 104) scale(1.8)"><rect x="3" y="9" width="514" height="110" rx="12" opacity=".35"/>${plateArt(p)}</g></svg>`;
}

// A scene whose car wears the given plate, with no large plate above it.
const carScene = (key, p) => `<svg class="pic" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <image href="${SCENES[key].src}" width="1200" height="800"/>${platedOn(SCENES[key].slot, p, SCENES[key].shade)}</svg>`;

// The hero: a full-width car wearing whatever number is typed.
const heroArt = (p) => `<svg id="car" viewBox="0 0 1800 1000" preserveAspectRatio="xMidYMax slice" role="img" aria-label="${esc(t('A car wearing plate {p}', { p: plateLabel(p) }))}">
  <image href="${HERO.src}" width="1800" height="1000"/>${platedOn(HERO.slot, p, HERO.shade)}</svg>`;
