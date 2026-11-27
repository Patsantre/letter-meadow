// Абстракция арены (этап Р4): каждая арена — отдельная небольшая локация для
// тех же живых букв. Здесь только данные и ссылки на окружение: идентификатор,
// имя, палитра, группы предметов для полки, начальная расстановка, зоны размещения
// и открытая площадка для слов. defaultSkin — авто-облик букв арены (C3):
// применяется, пока в сохранении сцены нет выбранного облика (override).
// Буквы, алфавиты, характеры и управление общие.
// Модуль не зависит от state.js/objects.js, чтобы граф импортов оставался ацикличным.
import { OBJECT_GROUPS, OBJECT_PALETTE, objectsByGroup } from './object-catalog.js';
import { buildForest, buildMeadow } from './meadow.js';
import { buildBeach } from './beach.js';
import { buildSnow } from './snow.js';

// Единое игровое поле для всех арен (та же основа-диорама).
export const FIELD_BOUNDS = { x: 9.25, z: 7.1 };

// Открытая площадка для сборки слов и свободной расстановки. words.js формирует
// надписи вокруг (0.8, 0.8), поэтому центр держим открытым в каждой арене.
export const OPEN_CENTER = { x: 0.9, z: 0.8, radius: 4.8 };

export const DEFAULT_ARENA = 'meadow';

const MEADOW_DOT = {
  wildflowers: OBJECT_PALETTE.coral,
  stones: OBJECT_PALETTE.stoneGrey,
  mushrooms: OBJECT_PALETTE.mushroomOchre,
  'shrubs-herbs': OBJECT_PALETTE.leaf,
};

const meadowGroups = OBJECT_GROUPS.map((group) => ({
  id: group.id,
  name: group.name,
  dot: MEADOW_DOT[group.id],
  variants: objectsByGroup(group.id).map((entry) => entry.id),
}));

// Лесной тематический набор: пни-площадки, брёвна, шишки, грибы и кусты.
// Часть вариантов (грибы, папоротник, куст, злаки) — общие с лугом, единый масштаб.
const forestGroups = [
  {
    id: 'forest-wood', name: 'Пни и брёвна', dot: OBJECT_PALETTE.trunk,
    variants: ['stump', 'stump-wide', 'log'],
  },
  {
    id: 'forest-floor', name: 'Шишки и грибы', dot: OBJECT_PALETTE.mushroomOchre,
    variants: ['pinecone', 'pinecone-cluster', 'mushroom-cream', 'mushroom-ochre', 'mushroom-terracotta', 'mushroom-cluster'],
  },
  {
    id: 'forest-plants', name: 'Кусты и травы', dot: OBJECT_PALETTE.forest,
    variants: ['forest-bush', 'shrub', 'fern', 'moss-mound', 'grasses', 'broad-leaves'],
  },
];

// Начальная расстановка лесной поляны: пни и брёвна по камерным уголкам между
// деревьями, шишки/грибы/кусты по краям; центр и передний план открыты.
const forestCandidates = [
  { variant: 'stump', x: -6.8, z: -3.4, heading: 0.4 },
  { variant: 'stump-wide', x: 6.6, z: -3.0, heading: 1.2 },
  { variant: 'stump', x: -6.4, z: 3.6, heading: 2.1 },
  { variant: 'log', x: 6.9, z: 3.4, heading: 0.7 },
  { variant: 'pinecone', x: -7.6, z: -1.2, heading: 0.3 },
  { variant: 'pinecone', x: -7.2, z: -0.6, heading: 1.4 },
  { variant: 'pinecone-cluster', x: 7.4, z: 0.8, heading: 0.9 },
  { variant: 'mushroom-cream', x: -7.5, z: 1.8, heading: 0.5 },
  { variant: 'mushroom-ochre', x: 6.2, z: -4.6, heading: 2.8 },
  { variant: 'mushroom-terracotta', x: -3.0, z: -5.8, heading: 1.4 },
  { variant: 'mushroom-cluster', x: 2.6, z: 5.9, heading: 0.7 },
  { variant: 'forest-bush', x: -7.0, z: -4.6, heading: 0.3 },
  { variant: 'forest-bush', x: 7.2, z: -4.4, heading: 1.9 },
  { variant: 'shrub', x: -6.6, z: 5.4, heading: 1.1 },
  { variant: 'fern', x: 7.5, z: 1.9, heading: 1.6 },
  { variant: 'moss-mound', x: -4.4, z: 6.2, heading: 0.6 },
  { variant: 'grasses', x: -1.6, z: -6.0, heading: 0.9 },
  { variant: 'broad-leaves', x: 5.4, z: 5.8, heading: 2.1 },
];

// Береговой тематический набор: ракушки и звёзды, галька и камни, коряги и
// песчаные ряби. Крупный камень — препятствие; центр берега открыт для слов.
const beachGroups = [
  {
    id: 'beach-shells', name: 'Ракушки и звёзды', dot: OBJECT_PALETTE.shellPink,
    variants: ['shell-scallop', 'shell-spiral', 'shell-cluster', 'starfish'],
  },
  {
    id: 'beach-stones', name: 'Галька и камни', dot: OBJECT_PALETTE.stoneGrey,
    variants: ['beach-pebble', 'beach-rock'],
  },
  {
    id: 'beach-wood', name: 'Коряги и песок', dot: OBJECT_PALETTE.driftwood,
    variants: ['driftwood', 'sand-ripple'],
  },
];

// Начальная расстановка берега: коряги и камни по краям, ракушки и галька
// ближе к кромке воды; центр и передний план открыты. Кандидаты детерминированы.
const beachCandidates = [
  { variant: 'driftwood', x: -5.0, z: -4.6, heading: 0.5 },
  { variant: 'driftwood', x: 6.8, z: 4.9, heading: 1.2 },
  { variant: 'beach-rock', x: -5.1, z: 5.6, heading: 0.3 },
  { variant: 'beach-rock', x: -4.98, z: 2.4, heading: 1.5 },
  { variant: 'beach-pebble', x: -4.9, z: -2.6, heading: 0.2 },
  { variant: 'beach-pebble', x: -4.4, z: -2.0, heading: 1.1 },
  { variant: 'beach-pebble', x: 5.6, z: 6.2, heading: 0.8 },
  { variant: 'beach-pebble', x: 6.2, z: 6.6, heading: 2.0 },
  { variant: 'shell-scallop', x: -4.7, z: 0.2, heading: 0.4 },
  { variant: 'shell-scallop', x: 3.2, z: -5.9, heading: 1.6 },
  { variant: 'shell-spiral', x: 6.4, z: -1.8, heading: 0.9 },
  { variant: 'shell-spiral', x: -4.8, z: 3.6, heading: 2.3 },
  { variant: 'shell-cluster', x: 7.2, z: 1.6, heading: 0.6 },
  { variant: 'starfish', x: -4.6, z: -0.9, heading: 0.2 },
  { variant: 'starfish', x: 2.6, z: 6.0, heading: 1.0 },
  { variant: 'sand-ripple', x: -1.8, z: -6.0, heading: 0.1 },
  { variant: 'sand-ripple', x: 4.6, z: 5.6, heading: 0.5 },
];

// Снежный тематический набор: сугробы и снежный куст, ели и снежные фигуры,
// льдины и наст. Сугроб/ель/куст — препятствия; участок льда — особое
// взаимодействие арены (мягкое скольжение свободных букв).
const snowGroups = [
  {
    id: 'snow-drifts', name: 'Сугробы и снег', dot: OBJECT_PALETTE.ice,
    variants: ['snow-drift', 'snow-mound', 'snow-bush'],
  },
  {
    id: 'snow-trees', name: 'Ели и фигуры', dot: OBJECT_PALETTE.firSnow,
    variants: ['snow-fir', 'snowman', 'snow-ball'],
  },
  {
    id: 'snow-ice', name: 'Лёд и наст', dot: OBJECT_PALETTE.iceDeep,
    variants: ['ice-floe', 'snow-crust'],
  },
];

// Начальная расстановка снежной поляны: ели и сугробы по краям, снежные
// фигуры и льдины ближе к углам; центр и передний план открыты, участок льда
// свободен от предметов. Кандидаты детерминированы.
const snowCandidates = [
  { variant: 'snow-fir', x: -7.4, z: -4.8, heading: 0.3 },
  { variant: 'snow-fir', x: -3.2, z: -6.0, heading: 1.1 },
  { variant: 'snow-fir', x: 2.7, z: -6.15, heading: 0.7 },
  { variant: 'snow-fir', x: 7.6, z: -4.6, heading: 1.9 },
  { variant: 'snow-fir', x: -8.55, z: 2.06, heading: 0.5 },
  { variant: 'snow-fir', x: 8.2, z: -0.8, heading: 1.4 },
  { variant: 'snow-drift', x: -6.2, z: 4.9, heading: 0.8 },
  { variant: 'snow-drift', x: 4.9, z: 6.2, heading: 0.2 },
  { variant: 'snow-drift', x: -5.4, z: -2.6, heading: 1.6 },
  { variant: 'snow-bush', x: -7.15, z: -2.45, heading: 0.4 },
  { variant: 'snow-bush', x: 6.9, z: -2.6, heading: 2.0 },
  { variant: 'snowman', x: -4.6, z: 5.6, heading: 0.6 },
  { variant: 'snowman', x: 3.4, z: -5.2, heading: 1.2 },
  { variant: 'snow-ball', x: -4.2, z: 5.0, heading: 0.3 },
  { variant: 'snow-ball', x: 5.6, z: -5.4, heading: 0.9 },
  { variant: 'snow-mound', x: -2.6, z: 6.2, heading: 0.5 },
  { variant: 'snow-mound', x: 7.8, z: 1.9, heading: 1.7 },
  { variant: 'ice-floe', x: 3.0, z: 6.5, heading: 0.4 },
  { variant: 'ice-floe', x: -6.8, z: -3.6, heading: 1.3 },
  { variant: 'snow-crust', x: 1.4, z: 6.4, heading: 0.1 },
  { variant: 'snow-crust', x: -1.8, z: -6.1, heading: 0.6 },
];

// Крупная картинка арены для карточки выбора (инлайн-SVG, офлайн, без ассетов).
const meadowPicture = `<svg viewBox="0 0 200 120" role="img" aria-label="Луг с рекой и буквами">
  <rect width="200" height="120" rx="12" fill="#a8c96b"/>
  <rect y="78" width="200" height="42" fill="#91b955"/>
  <path d="M30 0c8 30-10 50-2 80s-6 30 2 40" stroke="#4b91bd" stroke-width="13" fill="none" stroke-linecap="round"/>
  <path d="M150 0c-6 28 8 48 2 78s6 30-2 42" stroke="#e7cd82" stroke-width="11" fill="none" stroke-linecap="round"/>
  <circle cx="62" cy="26" r="13" fill="#5c963f"/><rect x="59" y="34" width="6" height="12" fill="#72553a"/>
  <circle cx="176" cy="30" r="11" fill="#6e9e45"/><rect x="173" y="38" width="5" height="10" fill="#72553a"/>
  <text x="86" y="72" font-family="Georgia,serif" font-size="30" fill="#e98978">а</text>
  <text x="112" y="86" font-family="Georgia,serif" font-size="26" fill="#6c9fc4">б</text>
  <text x="70" y="98" font-family="Georgia,serif" font-size="24" fill="#e5b956">в</text>
</svg>`;

const forestPicture = `<svg viewBox="0 0 200 120" role="img" aria-label="Лесная поляна с пнями и буквами">
  <rect width="200" height="120" rx="12" fill="#7fa05a"/>
  <rect y="80" width="200" height="40" fill="#6f9944"/>
  <g fill="#28372b"><path d="M22 60 34 22 46 60Z"/><path d="M26 44 34 16 42 44Z"/><path d="M158 62 172 20 186 62Z"/><path d="M162 44 172 14 182 44Z"/></g>
  <g fill="#58734c"><path d="M60 56 70 28 80 56Z"/><path d="M128 58 138 30 148 58Z"/></g>
  <rect x="86" y="74" width="30" height="16" rx="3" fill="#72553a"/><ellipse cx="101" cy="74" rx="15" ry="5" fill="#e9dcc3"/>
  <text x="92" y="70" font-family="Georgia,serif" font-size="26" fill="#e98978">а</text>
  <ellipse cx="56" cy="96" rx="9" ry="6" fill="#c77d6c"/><rect x="53" y="96" width="6" height="8" fill="#f0e8d8"/>
  <ellipse cx="146" cy="98" rx="8" ry="5" fill="#d9a05b"/><rect x="143" y="98" width="5" height="7" fill="#f0e8d8"/>
  <text x="120" y="100" font-family="Georgia,serif" font-size="22" fill="#6c9fc4">б</text>
</svg>`;

const beachPicture = `<svg viewBox="0 0 200 120" role="img" aria-label="Песчаный берег с ракушками и буквами">
  <rect width="200" height="120" rx="12" fill="#e6d3a3"/>
  <rect y="86" width="200" height="34" fill="#e0cda0"/>
  <path d="M0 0h54c-9 22 5 40-3 62s5 40-3 58H0Z" fill="#4b91bd"/>
  <path d="M54 0c-9 22 5 40-3 62s5 40-3 58" stroke="#a9d8df" stroke-width="6" fill="none"/>
  <path d="M60 2c-9 22 5 40-3 62s5 40-3 56" stroke="#f2f6ef" stroke-width="2.5" fill="none" opacity=".85"/>
  <rect x="118" y="38" width="36" height="7" rx="3.5" fill="#8a7a63" transform="rotate(-8 136 41)"/>
  <ellipse cx="94" cy="94" rx="10" ry="6" fill="#e8b4a0"/>
  <path d="M94 88v12M88 91l12 6M100 91l-12 6" stroke="#dba08c" stroke-width="1.4"/>
  <path d="m152 82 3.4 8.6 9.2.7-7 6 2.2 9-7.8-4.9-7.8 4.9 2.2-9-7-6 9.2-.7Z" fill="#d98a6c"/>
  <circle cx="76" cy="70" r="4" fill="#9a968c"/><circle cx="84" cy="74" r="3" fill="#a9b1a1"/><circle cx="70" cy="76" r="2.6" fill="#e9dcc3"/>
  <text x="96" y="66" font-family="Georgia,serif" font-size="30" fill="#e98978">а</text>
  <text x="126" y="106" font-family="Georgia,serif" font-size="26" fill="#6c9fc4">б</text>
</svg>`;

const snowPicture = `<svg viewBox="0 0 200 120" role="img" aria-label="Снежная поляна с елями, снеговиком и льдиной">
  <rect width="200" height="120" rx="12" fill="#f2f5f0"/>
  <rect y="82" width="200" height="38" fill="#e9f0f4"/>
  <g fill="#40584a"><path d="M20 62 32 24 44 62Z"/><path d="M156 64 170 22 184 64Z"/></g>
  <g fill="#fafcf8"><path d="M25 44 32 24 39 44Z"/><path d="M162 44 170 22 178 44Z"/></g>
  <rect x="29" y="62" width="6" height="10" fill="#72553a"/><rect x="167" y="64" width="6" height="10" fill="#72553a"/>
  <ellipse cx="140" cy="94" rx="34" ry="13" fill="#b9d6e2"/>
  <ellipse cx="134" cy="91" rx="20" ry="7" fill="#e8f4fa" opacity=".7"/>
  <path d="M122 96l14 4M150 88l10 3" stroke="#e8f4fa" stroke-width="1.6" opacity=".8"/>
  <circle cx="62" cy="88" r="11" fill="#fafcf8"/><circle cx="62" cy="72" r="8" fill="#f2f5f0"/><circle cx="62" cy="60" r="6" fill="#fafcf8"/>
  <circle cx="59.5" cy="58.5" r="1.1" fill="#45483f"/><circle cx="64.5" cy="58.5" r="1.1" fill="#45483f"/>
  <path d="M62 61l6 1.6-6 1.4Z" fill="#c77d6c"/>
  <path d="M51 74l-9-5M73 74l9-5" stroke="#72553a" stroke-width="2" stroke-linecap="round"/>
  <ellipse cx="34" cy="100" rx="16" ry="7" fill="#fafcf8"/><ellipse cx="94" cy="106" rx="12" ry="5" fill="#fafcf8"/>
  <text x="96" y="66" font-family="Georgia,serif" font-size="30" fill="#e98978">а</text>
  <text x="130" y="98" font-family="Georgia,serif" font-size="24" fill="#6c9fc4">б</text>
</svg>`;

export const ARENAS = [
  {
    id: 'meadow',
    name: 'Буквенный луг',
    short: 'Луг',
    eyebrow: 'ЗАМЕТКИ С ЛУГА · 001',
    tagline: 'Река, дорожка и простор для слов',
    picture: meadowPicture,
    background: 0xf3f0e7,
    defaultSkin: 'candy',
    groups: meadowGroups,
    zones: { river: true, path: true, sea: false, ice: false },
    openCenter: OPEN_CENTER,
    buildEnvironment: buildMeadow,
  },
  {
    id: 'forest',
    name: 'Лесная поляна',
    short: 'Лес',
    eyebrow: 'ЛЕСНАЯ ПОЛЯНА · 002',
    tagline: 'Бревенчатый домик, пни и площадка между елями',
    picture: forestPicture,
    background: 0xeef1e6,
    defaultSkin: 'wood',
    groups: forestGroups,
    zones: { river: false, path: false, sea: false, ice: false },
    openCenter: OPEN_CENTER,
    initialCandidates: forestCandidates,
    buildEnvironment: buildForest,
  },
  {
    id: 'beach',
    name: 'Песчаный берег',
    short: 'Берег',
    eyebrow: 'ПЕСЧАНЫЙ БЕРЕГ · 003',
    tagline: 'Пляжный домик, ракушки и мяч на песке',
    picture: beachPicture,
    background: 0xf3efe4,
    defaultSkin: 'shell',
    groups: beachGroups,
    zones: { river: false, path: false, sea: true, ice: false },
    openCenter: OPEN_CENTER,
    initialCandidates: beachCandidates,
    buildEnvironment: buildBeach,
  },
  {
    id: 'snow',
    name: 'Снежная поляна',
    short: 'Снег',
    eyebrow: 'СНЕЖНАЯ ПОЛЯНА · 004',
    tagline: 'Заснеженный домик, площадка для мяча и гладкий лёд',
    picture: snowPicture,
    background: 0xf1f4f6,
    defaultSkin: 'ice',
    groups: snowGroups,
    zones: { river: false, path: false, sea: false, ice: true },
    openCenter: OPEN_CENTER,
    initialCandidates: snowCandidates,
    buildEnvironment: buildSnow,
  },
];

const byId = new Map(ARENAS.map((arena) => [arena.id, arena]));

export const ARENA_IDS = ARENAS.map((arena) => arena.id);

export function getArena(id) {
  return byId.get(id) || byId.get(DEFAULT_ARENA);
}
