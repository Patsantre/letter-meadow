import { OBJECT_PALETTE } from './object-catalog.js';
import paintSheet from './assets/interface/pictograms.webp';

const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;
const P = Object.fromEntries(Object.entries(OBJECT_PALETTE).map(([key, value]) => [key, hex(value)]));

// Штриховой значок HUD: единый стиль — скруглённые концы, толщина 1.8.
const stroke = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
// Плоское превью предмета: заливка природной палитрой, без неона. Мягкий контур
// даёт контраст бледным объектам (кремовый гриб, снег) на светлой карточке.
const flat = (inner) => `<svg viewBox="0 0 40 40" aria-hidden="true" stroke="rgba(40,55,43,.16)" stroke-width="0.7" stroke-linejoin="round">${inner}</svg>`;

// Each row matches the exported six-column Higgsfield sheet. Screens and controls
// reference the same named SVG symbol, so the browser loads the artwork once.
const paintRows = [
  ['addLetter', 'word', 'objects', 'skin', 'arena', 'mail'],
  ['home', 'play', 'pause', 'selectAll', 'pin', 'undo'],
  ['resetView', 'rotate', 'copy', 'delete', 'music', 'sound'],
  ['motionIdle', 'motionGraze', 'motionWalk', 'motionJump', 'voice', 'volume'],
];

export function definePaintIcons(defs) {
  const size = 160;
  const symbols = paintRows.flatMap((row, y) => row.map((name, x) =>
    `<symbol id="paint-${name}" viewBox="${x * size} ${y * size} ${size} ${size}"><use href="#paint-sheet"/></symbol>`));
  defs.innerHTML = `<image id="paint-sheet" width="960" height="640" href="${paintSheet}"/>` + symbols.join('');
}

function painted(name) {
  return `<svg class="paint-icon" viewBox="0 0 160 160" aria-hidden="true"><use href="#paint-${name}"/></svg>`;
}

export const ICONS = {
  ...Object.fromEntries(paintRows.flat().map(name => [name, painted(name)])),
  disperse: stroke('<path d="M12 12 5 5m0 0v4m0-4h4M12 12l7-7m0 0v4m0-4h-4M12 12l-7 7m0 0h4m-4 0v-4M12 12l7 7m0 0h-4m4 0v-4"/>'),
  // Жесты нижней подсказки: тап = реакция, тяни = перенос, два пальца = масштаб.
  gestureTap: stroke('<circle cx="12" cy="9" r="3"/><path d="M6 15a6 6 0 0 0 12 0M4 18.5a9 9 0 0 0 16 0"/>'),
  gestureDrag: stroke('<circle cx="7" cy="12" r="3"/><path d="M12 12h8"/><path d="m17 9 3 3-3 3"/>'),
  gesturePinch: stroke('<circle cx="9" cy="12" r="2.4"/><circle cx="15" cy="12" r="2.4"/><path d="M4 12H2m20 0h-2"/><path d="m4 10-2 2 2 2m16-4 2 2-2 2"/>'),
};

// --- Мини-превью предметов (полка): форма + природный цвет варианта ---
// Семейства переиспользуются, оттенки берутся из OBJECT_PALETTE. Ребёнок
// различает предметы картинкой; мелкие название и цветная точка — для взрослого.
const stem = (x, y, h, color = P.stem) => `<rect x="${x - 1}" y="${y}" width="2" height="${h}" rx="1" fill="${color}"/>`;
const bloom = (cx, cy, r, petal, center, n = 6) => {
  let petals = '';
  for (let i = 0; i < n; i += 1) {
    const angle = (Math.PI * 2 * i) / n;
    petals += `<circle cx="${(cx + Math.cos(angle) * r).toFixed(1)}" cy="${(cy + Math.sin(angle) * r).toFixed(1)}" r="${(r * 0.62).toFixed(1)}" fill="${petal}"/>`;
  }
  return `${petals}<circle cx="${cx}" cy="${cy}" r="${(r * 0.6).toFixed(1)}" fill="${center}"/>`;
};
const rock = (cx, cy, rx, ry, color) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${color}"/>`;
const mushroom = (cx, cy, s, cap) =>
  `${stem(cx, cy, 7 * s, P.mushroomCream)}<path d="M${cx - 7 * s} ${cy}a${7 * s} ${5 * s} 0 0 1 ${14 * s} 0Z" fill="${cap}"/>`;
const bush = (cx, cy, s, color) =>
  `<circle cx="${cx - 4 * s}" cy="${cy}" r="${5 * s}" fill="${color}"/><circle cx="${cx + 4 * s}" cy="${cy}" r="${5 * s}" fill="${color}"/><circle cx="${cx}" cy="${cy - 3 * s}" r="${5.5 * s}" fill="${color}"/>`;
const fir = (cx, cy, s, color, snow) =>
  `<rect x="${cx - 1.5 * s}" y="${cy}" width="${3 * s}" height="${5 * s}" fill="${P.trunk}"/><path d="M${cx - 8 * s} ${cy} ${cx} ${cy - 16 * s} ${cx + 8 * s} ${cy}Z" fill="${color}"/><path d="M${cx - 5 * s} ${cy - 8 * s} ${cx} ${cy - 16 * s} ${cx + 5 * s} ${cy - 8 * s}Z" fill="${snow}"/>`;

const OBJECT_ART = {
  daisy: flat(`${stem(20, 22, 14)}${bloom(20, 14, 6, P.petalWhite, P.yellow, 8)}`),
  bellflower: flat(`${stem(20, 20, 16)}<path d="M14 12c0-5 3-8 6-8s6 3 6 8l-3 4h-6Z" fill="${P.lilac}"/><path d="M17 16h6l-1 3h-4Z" fill="${P.blue}"/>`),
  'clover-flower': flat(`${stem(20, 22, 13)}<circle cx="20" cy="13" r="6" fill="${P.cloverPink}"/><circle cx="17" cy="11" r="2" fill="${P.petalWhite}" opacity=".5"/><path d="M20 27c-4 0-6-2-6-4 4 0 6 2 6 4Zm0 0c4 0 6-2 6-4-4 0-6 2-6 4Z" fill="${P.leaf}"/>`),
  buttercup: flat(`${stem(20, 22, 14)}${bloom(20, 14, 5.5, P.yellow, P.mushroomOchre, 5)}`),
  boulder: flat(`${rock(20, 24, 13, 10, P.stoneGrey)}<path d="M12 20c3-3 8-4 13-2" stroke="${P.stoneSage}" stroke-width="2" fill="none" stroke-linecap="round"/>`),
  pebble: flat(`${rock(15, 26, 7, 4.5, P.stoneSage)}${rock(26, 28, 5, 3.5, P.stoneCream)}`),
  'stone-cluster': flat(`${rock(13, 26, 7, 5, P.stoneGrey)}${rock(26, 27, 6, 4, P.stoneSage)}${rock(20, 20, 5, 3.5, P.stoneCream)}`),
  'mossy-stone': flat(`${rock(20, 25, 11, 8, P.stoneGrey)}<path d="M11 22c4-3 12-3 17 1-3 2-12 2-17-1Z" fill="${P.moss}"/>`),
  limestone: flat(`<path d="M9 30 13 16h14l4 14Z" fill="${P.limestone}"/><path d="M15 22h10M14 26h12" stroke="${P.stoneCream}" stroke-width="1.6"/>`),
  'mushroom-cream': flat(mushroom(20, 24, 1.1, P.mushroomCream)),
  'mushroom-ochre': flat(mushroom(20, 24, 1.1, P.mushroomOchre)),
  'mushroom-terracotta': flat(mushroom(20, 24, 1.1, P.mushroomTerracotta)),
  'mushroom-cluster': flat(`${mushroom(14, 26, 0.8, P.mushroomOchre)}${mushroom(26, 27, 0.7, P.mushroomTerracotta)}`),
  shrub: flat(`${bush(20, 24, 1.5, P.forest)}<circle cx="16" cy="20" r="2" fill="${P.leafLight}" opacity=".6"/>`),
  fern: flat(`<path d="M20 34V12" stroke="${P.leafDark}" stroke-width="2"/><path d="M20 16c-5-1-8-4-9-8 5 0 8 3 9 8Zm0 0c5-1 8-4 9-8-5 0-8 3-9 8Zm0 7c-4-1-7-3-8-6 4 0 7 2 8 6Zm0 0c4-1 7-3 8-6-4 0-7 2-8 6Z" fill="${P.leaf}"/>`),
  'broad-leaves': flat(`${stem(20, 26, 8)}<path d="M20 24c-8 0-12-5-12-11 8 0 12 5 12 11Z" fill="${P.leaf}"/><path d="M20 24c8 0 12-5 12-11-8 0-12 5-12 11Z" fill="${P.leafLight}"/>`),
  grasses: flat(`<path d="M12 34c1-9 3-14 3-20M20 34c0-10 1-16 1-22M28 34c-1-8 1-13 3-18" stroke="${P.grass}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`),
  'clover-mat': flat(`<circle cx="12" cy="28" r="4" fill="${P.leaf}"/><circle cx="20" cy="30" r="4" fill="${P.leafLight}"/><circle cx="28" cy="28" r="4" fill="${P.leaf}"/><circle cx="16" cy="24" r="3" fill="${P.leafDark}"/><circle cx="24" cy="24" r="3" fill="${P.leaf}"/>`),
  stump: flat(`<rect x="12" y="20" width="16" height="12" rx="2" fill="${P.trunk}"/><ellipse cx="20" cy="20" rx="8" ry="3.5" fill="${P.stoneCream}"/><ellipse cx="20" cy="20" rx="4" ry="1.8" fill="${P.trunk}" opacity=".5"/>`),
  'stump-wide': flat(`<rect x="8" y="22" width="24" height="10" rx="2" fill="${P.trunk}"/><ellipse cx="20" cy="22" rx="12" ry="4" fill="${P.stoneCream}"/><ellipse cx="20" cy="22" rx="6" ry="2" fill="${P.trunk}" opacity=".5"/>`),
  log: flat(`<rect x="7" y="20" width="26" height="9" rx="4.5" fill="${P.trunk}"/><ellipse cx="33" cy="24.5" rx="3" ry="4.5" fill="${P.stoneCream}"/><path d="M12 24h14" stroke="${P.stoneCream}" stroke-width="1.4" opacity=".5"/>`),
  pinecone: flat(`<ellipse cx="20" cy="22" rx="7" ry="10" fill="${P.trunk}"/><path d="M15 16h10M14 21h12M15 26h10M17 30h6" stroke="${P.stoneCream}" stroke-width="1.6"/>`),
  'pinecone-cluster': flat(`<ellipse cx="14" cy="24" rx="5" ry="7" fill="${P.trunk}"/><ellipse cx="26" cy="26" rx="4.5" ry="6" fill="${P.mushroomOchre}"/><path d="M11 21h6M11 25h6M23 24h6" stroke="${P.stoneCream}" stroke-width="1.3"/>`),
  'forest-bush': flat(`${bush(20, 24, 1.5, P.firSnow)}<circle cx="15" cy="20" r="2" fill="${P.firSnowLight}"/>`),
  'moss-mound': flat(`<path d="M8 32c2-8 8-12 12-12s10 4 12 12Z" fill="${P.moss}"/><circle cx="16" cy="26" r="2" fill="${P.leafLight}" opacity=".6"/>`),
  'shell-scallop': flat(`<path d="M20 32 8 18a12 12 0 0 1 24 0Z" fill="${P.shellPink}"/><path d="M20 32V12M20 32 12 16M20 32l8-16" stroke="${P.starfish}" stroke-width="1.4"/>`),
  'shell-spiral': flat(`<path d="M20 30a10 10 0 1 1 10-10c0 4-3 7-7 7s-6-2-6-5 2-4 4-4" fill="none" stroke="${P.shellPink}" stroke-width="4" stroke-linecap="round"/>`),
  'shell-cluster': flat(`<path d="M14 30 7 20a8 8 0 0 1 14 0Z" fill="${P.shellPink}"/><path d="M27 31 22 24a6 6 0 0 1 10 0Z" fill="${P.stoneCream}"/>`),
  starfish: flat(`<path d="m20 8 3.5 8.6 9.2.7-7 6 2.2 9-7.9-4.9-7.9 4.9 2.2-9-7-6 9.2-.7Z" fill="${P.starfish}"/>`),
  'beach-pebble': flat(`${rock(15, 27, 7, 4.5, P.stoneSage)}${rock(26, 28, 5, 3.5, P.stoneCream)}`),
  'beach-rock': flat(`${rock(20, 24, 12, 9, P.stoneGrey)}<path d="M12 20c3-3 8-4 13-2" stroke="${P.stoneSage}" stroke-width="2" fill="none" stroke-linecap="round"/>`),
  driftwood: flat(`<path d="M7 28c8-2 12-8 26-10" stroke="${P.driftwood}" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M18 22c2-3 5-4 8-4" stroke="${P.driftwood}" stroke-width="3" fill="none" stroke-linecap="round"/>`),
  'sand-ripple': flat(`<path d="M8 18c4-3 8-3 12 0s8 3 12 0M8 26c4-3 8-3 12 0s8 3 12 0" stroke="${P.sandWet}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`),
  'snow-drift': flat(`<path d="M6 32c3-10 9-15 14-15s11 5 14 15Z" fill="${P.snowLight}"/><path d="M12 28c4-3 12-3 16 0" stroke="${P.snowShade}" stroke-width="2" fill="none"/>`),
  'snow-mound': flat(`<ellipse cx="20" cy="28" rx="13" ry="7" fill="${P.snowLight}"/><ellipse cx="16" cy="26" rx="6" ry="3" fill="${P.snow}" opacity=".7"/>`),
  'snow-bush': flat(`${bush(20, 24, 1.4, P.firSnow)}<circle cx="16" cy="19" r="3" fill="${P.snowLight}"/><circle cx="24" cy="21" r="2.5" fill="${P.snowLight}"/>`),
  'snow-fir': flat(fir(20, 30, 1.1, P.firSnow, P.snowLight)),
  snowman: flat(`<circle cx="20" cy="28" r="8" fill="${P.snowLight}"/><circle cx="20" cy="17" r="6" fill="${P.snow}"/><circle cx="20" cy="9" r="4.5" fill="${P.snowLight}"/><circle cx="18.5" cy="8" r="0.9" fill="${P.conifer}"/><circle cx="21.5" cy="8" r="0.9" fill="${P.conifer}"/><path d="M20 10l4 1-4 1Z" fill="${P.mushroomTerracotta}"/>`),
  'snow-ball': flat(`<circle cx="20" cy="24" r="9" fill="${P.snowLight}"/><ellipse cx="17" cy="21" rx="3" ry="2" fill="${P.snow}" opacity=".8"/>`),
  'ice-floe': flat(`<path d="M8 24 14 16h14l6 8-6 6H14Z" fill="${P.ice}"/><path d="M14 20h12M16 26h10" stroke="${P.snowLight}" stroke-width="1.6" opacity=".8"/>`),
  'snow-crust': flat(`<path d="M6 26c4-4 8-4 12 0s8 4 12 0" stroke="${P.iceDeep}" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M8 31c4-3 8-3 12 0s8 3 12 0" stroke="${P.snowShade}" stroke-width="2" fill="none" stroke-linecap="round"/>`),
};

// Запасная картинка для неизвестного варианта: нейтральный природный объект.
const FALLBACK_ART = flat(`${bush(20, 24, 1.3, P.sage)}`);

export function objectPictogram(variantId) {
  return OBJECT_ART[variantId] || FALLBACK_ART;
}

// Представитель группы для кнопки-категории на полке (выбор категории картинкой).
const GROUP_REPRESENTATIVE = {
  wildflowers: 'daisy',
  stones: 'pebble',
  mushrooms: 'mushroom-ochre',
  'shrubs-herbs': 'shrub',
  'forest-wood': 'stump',
  'forest-floor': 'pinecone',
  'forest-plants': 'forest-bush',
  'beach-shells': 'shell-scallop',
  'beach-stones': 'beach-pebble',
  'beach-wood': 'driftwood',
  'snow-drifts': 'snow-drift',
  'snow-trees': 'snow-fir',
  'snow-ice': 'ice-floe',
};

export function groupPictogram(groupId) {
  return objectPictogram(GROUP_REPRESENTATIVE[groupId] || 'shrub');
}
