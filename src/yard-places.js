// Координаты в мире используют и модели, и жесты. Порог двери и личные места на
// крыльце одинаковы у всех домов, положение дома и площадки задаёт сама арена.
import { PLAY_PLACES, PLAY_SPACE } from './playground.js';

export const COURT_MARK_OFFSET = 1.48;

// Дорожка обходит поле для слов. Имена — остановки, координаты — повороты
// по свободному краю конкретной арены.
export const YARD_WALKS = {
  meadow: ['porch', 'mailbox', 'swing', 'court', 'bench', 'slide', [8.1, 4.0], [5.4, 6.5], 'sandbox'],
  forest: ['mailbox', 'porch', 'bench', 'court', [7.3, -4.15], 'slide', [8.05, 4.3], [5.0, 6.6], 'sandbox', [-4.6, 6.6], 'swing'],
  beach: ['swing', 'porch', 'mailbox', 'court', 'bench', [8.5, -3.0], 'slide', [7.9, 4.2], [5.2, 6.55], [1, 6.72], 'sandbox'],
  snow: ['slide', 'mailbox', 'porch', 'swing', [-7.55, -3.55], 'bench', 'court', [-6.5, 3.1], [-5.1, 5.45], 'sandbox'],
};

function yardLayout(house, courtCenter, bench, playground, mailboxSide = 1) {
  const court = { ...courtCenter, radius: 2.08 };
  const mailbox = { x: house.x + mailboxSide * 2.10, z: house.z + 1.63 };
  const benchOffset = Math.max(0.14, 3.23 - Math.hypot(bench.x - court.x, bench.z - court.z));

  // Дом и крыльцо — одна остановка. Маленькие площадки почты и скамейки
  // смещены наружу, чтобы их можно было отличить от соседних кругов.
  const pads = {
    porch: { x: house.x - mailboxSide * 0.32, z: house.z + 0.52, rx: 1.91, rz: 1.86 },
    mailbox: { x: mailbox.x + mailboxSide * 0.10, z: mailbox.z + 0.02, rx: 0.70, rz: 0.70 },
    court: { ...courtCenter, rx: court.radius + 0.12, rz: court.radius + 0.12 },
    bench: { x: bench.x + Math.sign(bench.x - court.x) * benchOffset,
      z: bench.z + Math.sign(bench.z - court.z) * 0.08, rx: 0.76, rz: 1.04 },
    slide: { ...playground.slide, rx: 1.40, rz: 1.94 },
    sandbox: { x: playground.sandbox.x, z: playground.sandbox.z + 0.19, rx: 2.03, rz: 1.15 },
    swing: { ...playground.swing, rx: 1.61, rz: 1.39 },
  };
  const padNames = Object.keys(pads);
  function padAt(x, z, extra = 0) {
    for (const name of padNames) {
      const p = pads[name];
      const dx = (x - p.x) / (p.rx + extra), dz = (z - p.z) / (p.rz + extra);
      if (dx * dx + dz * dz <= 1) return name;
    }
    return null;
  }

  function fixtureAt(x, z, extra = 0) {
    const dx = x - house.x;
    const dz = z - house.z;
    if (Math.abs(x - mailbox.x) < 0.54 + extra && Math.abs(z - mailbox.z) < 0.46 + extra) return 'mailbox';
    if (Math.abs(dx) < 1.48 + extra && Math.abs(dz) < 1.0 + extra) return 'house';
    if (Math.abs(dx) < 1.68 + extra && dz >= 0.94 - extra && dz < 2.35 + extra) return 'porch';
    if (Math.abs(x - bench.x) < 0.55 + extra && Math.abs(z - bench.z) < 0.96 + extra) return 'bench';
    if (Math.hypot(x - court.x, z - court.z) < court.radius + extra) return 'court';
    for (const name of PLAY_PLACES) {
      const site = playground[name];
      const { halfX, halfZ } = PLAY_SPACE[name];
      if (Math.abs(x - site.x) <= halfX + extra && Math.abs(z - site.z) <= halfZ + extra) return name;
    }
    return null;
  }

  function placeAt(x, z, extra = 0) {
    return fixtureAt(x, z, extra) ?? padAt(x, z, extra);
  }

  function floorHeight(x, z) {
    const place = fixtureAt(x, z);
    if (place === 'bench') return 0.42;
    if (place === 'porch' || place === 'house') return 0.12;
    return 0;
  }

  return {
    house, court, bench, playground, mailbox, pads, padAt, fixtureAt, placeAt, floorHeight,
    room: { x: house.x + 0.43, z: house.z + 0.31 },
    host: { x: house.x + 0.47, z: house.z + 1.66 },
    guest: { x: house.x - 1.10, z: house.z + 1.85 },
  };
}

export const YARD_LAYOUTS = {
  meadow: yardLayout({ x: -1.15, z: -6.45 }, { x: 6.62, z: -3.90 }, { x: 8.66, z: -2.20 }, {
    slide: { x: 8.05, z: 0.68 }, sandbox: { x: 0.63, z: 6.57 }, swing: { x: 3.42, z: -6.12 },
  }),
  forest: yardLayout({ x: -5.05, z: -6.38 }, { x: 3.75, z: -5.50 }, { x: 1.02, z: -4.50 }, {
    slide: { x: 8.05, z: 0.04 }, sandbox: { x: -0.15, z: 6.50 }, swing: { x: -8.05, z: 5.50 },
  }, -1),
  beach: yardLayout({ x: 0.48, z: -6.40 }, { x: 5.51, z: -5.56 }, { x: 8.72, z: -5.90 }, {
    slide: { x: 7.80, z: 1.04 }, sandbox: { x: -3.20, z: 6.02 }, swing: { x: -3.52, z: -5.78 },
  }),
  snow: yardLayout({ x: 0.30, z: -6.40 }, { x: -6.05, z: 0.25 }, { x: -8.87, z: -0.83 }, {
    slide: { x: 6.64, z: -5.42 }, sandbox: { x: -3.15, z: 6.05 }, swing: { x: -5.72, z: -5.72 },
  }),
};

export const homeGlyph = alphabet => ({ ru: 'м', en: 'm', el: 'μ' })[alphabet] ?? 'м';
export const groundDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function yardWordEffect(word) {
  if (['дом', 'home', 'house', 'σπίτι'].includes(word)) return 'window';
  if (['мяч', 'ball', 'μπάλα'].includes(word)) return 'ball';
  return null;
}
