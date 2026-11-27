// Каталог природных объектов луга (этап Р3 дорожной карты).
// Чистые данные без Three.js: unit-тесты каталога не требуют WebGL и рендера.
// Визуальный ориентир — conceptbook/object-types/letter-meadow-object-types-v1.png
// (18 вариантов в 4 группах). Палитра — концептбук, слайд 6, плюс оттенки листа объектов.

// Ориентир масштаба: строчная буква с ножками ≈ 1.1 мировых единиц
// (TextGeometry size 1.4 × scale 0.9 из letter.js + ноги LEG_HEIGHT 0.34).
export const LETTER_HEIGHT = 1.1;

export const OBJECT_GROUPS = [
  { id: 'wildflowers', name: 'Полевые цветы', order: 1 },
  { id: 'stones', name: 'Камни', order: 2 },
  { id: 'mushrooms', name: 'Грибы', order: 3 },
  { id: 'shrubs-herbs', name: 'Кусты и травы', order: 4 },
];

// Отклик предмета на касание/присутствие буквы.
// sway — мягко покачивается; decor — декоративный, без анимации;
// shelter — даёт букве частичное укрытие, сохраняя доступ к ней.
export const OBJECT_RESPONSES = ['sway', 'decor', 'shelter'];

export const OBJECT_PALETTE = {
  // Базовая природная палитра концептбука (слайд 6).
  paper: 0xf3f0e7,
  conifer: 0x28372b,
  sage: 0x6d7669,
  forest: 0x58734c,
  sageLight: 0xdfe7d4,
  grass: 0x91b955,
  river: 0x4b91bd,
  path: 0xe7cd82,
  coral: 0xe98978,
  blue: 0x6c9fc4,
  yellow: 0xe5b956,
  lilac: 0xa68abb,
  // Оттенки объектов, выведенные из базовой палитры и листа «Новые объекты луга».
  petalWhite: 0xf7f3e8,
  cloverPink: 0xdb8fa4,
  stoneGrey: 0x9a968c,
  stoneSage: 0xa9b1a1,
  stoneCream: 0xe9dcc3,
  limestone: 0xe8d9bd,
  moss: 0x8fbf4d,
  mushroomCream: 0xf0e8d8,
  mushroomOchre: 0xd9a05b,
  mushroomTerracotta: 0xc77d6c,
  stem: 0x58734c,
  leaf: 0x6f9944,
  leafLight: 0xa8c96b,
  leafDark: 0x729a45,
  // Кора пней и брёвен; совпадает с COLORS.trunk деревьев (config.js).
  trunk: 0x72553a,
  // Песчаный берег (Р4/C1): та же природная гамма — тёплый песок, выбеленное
  // дерево, розоватые ракушки и терракотовая звезда. Без неона.
  sand: 0xe6d3a3,
  sandLight: 0xefe2bb,
  sandWet: 0xcdb98b,
  shellPink: 0xe8b4a0,
  starfish: 0xd98a6c,
  driftwood: 0x8a7a63,
  // Снежная поляна (Р4/C2): тёплый белый снег с голубоватой тенью, мягкий лёд
  // и приглушённая хвоя в снегу. Без неона.
  snow: 0xf2f5f0,
  snowLight: 0xfafcf8,
  snowShade: 0xdde7ee,
  ice: 0xb9d6e2,
  iceDeep: 0x93bfd2,
  firSnow: 0x40584a,
  firSnowLight: 0x567261,
};

// size — высота и ширина пятна в долях LETTER_HEIGHT.
// placement: cluster — рекомендуемый размер группы при высадке [min, max];
// spacing — минимальный зазор между предметами (в долях буквы);
// avoid — зоны, где предмет не ставится; obstacle — гуляющие буквы обходят предмет.
export const OBJECT_CATALOG = [
  {
    id: 'daisy', group: 'wildflowers', variant: 'Ромашка',
    size: { height: 0.62, width: 0.4 }, movable: true, response: 'sway',
    placement: { cluster: [2, 5], spacing: 0.3, avoid: ['river', 'path'], obstacle: false },
    seed: 101,
  },
  {
    id: 'bellflower', group: 'wildflowers', variant: 'Колокольчик',
    size: { height: 0.7, width: 0.45 }, movable: true, response: 'sway',
    placement: { cluster: [1, 3], spacing: 0.35, avoid: ['river', 'path'], obstacle: false },
    seed: 102,
  },
  {
    id: 'clover-flower', group: 'wildflowers', variant: 'Клевер',
    size: { height: 0.5, width: 0.4 }, movable: true, response: 'sway',
    placement: { cluster: [2, 6], spacing: 0.25, avoid: ['river', 'path'], obstacle: false },
    seed: 103,
  },
  {
    id: 'buttercup', group: 'wildflowers', variant: 'Лютик',
    size: { height: 0.55, width: 0.4 }, movable: true, response: 'sway',
    placement: { cluster: [2, 5], spacing: 0.28, avoid: ['river', 'path'], obstacle: false },
    seed: 104,
  },
  {
    id: 'boulder', group: 'stones', variant: 'Валун',
    size: { height: 0.85, width: 0.95 }, movable: false, response: 'decor',
    placement: { cluster: [1, 1], spacing: 0.6, avoid: ['river', 'path'], obstacle: true },
    seed: 105,
  },
  {
    id: 'pebble', group: 'stones', variant: 'Галька',
    size: { height: 0.22, width: 0.45 }, movable: true, response: 'decor',
    placement: { cluster: [3, 8], spacing: 0.18, avoid: ['river', 'path'], obstacle: false },
    seed: 106,
  },
  {
    id: 'stone-cluster', group: 'stones', variant: 'Группа камней',
    size: { height: 0.35, width: 0.8 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.4, avoid: ['river', 'path'], obstacle: false },
    seed: 107,
  },
  {
    id: 'mossy-stone', group: 'stones', variant: 'Камень с мхом',
    size: { height: 0.4, width: 0.6 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.35, avoid: ['river', 'path'], obstacle: false },
    seed: 108,
  },
  {
    id: 'limestone', group: 'stones', variant: 'Известняк',
    size: { height: 0.6, width: 0.75 }, movable: false, response: 'decor',
    placement: { cluster: [1, 2], spacing: 0.5, avoid: ['river', 'path'], obstacle: true },
    seed: 109,
  },
  {
    id: 'mushroom-cream', group: 'mushrooms', variant: 'Кремовый',
    size: { height: 0.45, width: 0.42 }, movable: true, response: 'decor',
    placement: { cluster: [1, 4], spacing: 0.25, avoid: ['river', 'path'], obstacle: false },
    seed: 110,
  },
  {
    id: 'mushroom-ochre', group: 'mushrooms', variant: 'Охристый',
    size: { height: 0.42, width: 0.4 }, movable: true, response: 'decor',
    placement: { cluster: [1, 4], spacing: 0.25, avoid: ['river', 'path'], obstacle: false },
    seed: 111,
  },
  {
    id: 'mushroom-terracotta', group: 'mushrooms', variant: 'Терракотовый',
    size: { height: 0.4, width: 0.5 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.28, avoid: ['river', 'path'], obstacle: false },
    seed: 112,
  },
  {
    id: 'mushroom-cluster', group: 'mushrooms', variant: 'Маленькая группа',
    size: { height: 0.45, width: 0.6 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.35, avoid: ['river', 'path'], obstacle: false },
    seed: 113,
  },
  {
    id: 'shrub', group: 'shrubs-herbs', variant: 'Куст',
    size: { height: 1.05, width: 1.0 }, movable: false, response: 'shelter',
    placement: { cluster: [1, 2], spacing: 0.7, avoid: ['river', 'path'], obstacle: true },
    seed: 114,
  },
  {
    id: 'fern', group: 'shrubs-herbs', variant: 'Папоротник',
    size: { height: 0.6, width: 0.7 }, movable: true, response: 'sway',
    placement: { cluster: [1, 3], spacing: 0.4, avoid: ['river', 'path'], obstacle: false },
    seed: 115,
  },
  {
    id: 'broad-leaves', group: 'shrubs-herbs', variant: 'Широкие листья',
    size: { height: 0.4, width: 0.6 }, movable: true, response: 'sway',
    placement: { cluster: [1, 4], spacing: 0.3, avoid: ['river', 'path'], obstacle: false },
    seed: 116,
  },
  {
    id: 'grasses', group: 'shrubs-herbs', variant: 'Злаки',
    size: { height: 0.65, width: 0.45 }, movable: true, response: 'sway',
    placement: { cluster: [2, 6], spacing: 0.25, avoid: ['river', 'path'], obstacle: false },
    seed: 117,
  },
  {
    id: 'clover-mat', group: 'shrubs-herbs', variant: 'Низкий клевер',
    size: { height: 0.16, width: 0.9 }, movable: true, response: 'decor',
    placement: { cluster: [1, 4], spacing: 0.4, avoid: ['river', 'path'], obstacle: false },
    seed: 118,
  },
];

const byId = new Map(OBJECT_CATALOG.map((entry) => [entry.id, entry]));

export function getObject(variantId) {
  return byId.get(variantId);
}

export function objectsByGroup(groupId) {
  return OBJECT_CATALOG.filter((entry) => entry.group === groupId);
}
