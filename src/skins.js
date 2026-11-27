// Облики букв (C3): материал/тема поверх базового цвета буквы. Форма строчная
// и ножки не меняются — облик управляет только оттенком, шероховатостью и
// металличностью лицевой и боковой граней. Каталог — чистые данные без THREE и
// DOM, поэтому проверяется unit-тестами в node; материалы строит letter.js.
// Авто-дефолт арены задаёт arenas.js (defaultSkin), выбранный облик сцены
// хранится в её сохранении (state.js, schemaVersion 4).

export const DEFAULT_SKIN = 'candy';

// Линейное смешение двух hex-цветов в sRGB: доля tint 0..1. При amount 0
// возвращает базовый цвет без изменений (конфетный облик = прежний вид).
export function mixColor(base, tint, amount) {
  const t = Math.min(1, Math.max(0, amount));
  const channel = (shift) => {
    const b = (base >> shift) & 0xff;
    const m = (tint >> shift) & 0xff;
    return Math.round(b + (m - b) * t);
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

// Мягкая природная палитра обработки: без неона, боковая грань темнее лицевой.
// candy в точности повторяет прежние параметры (roughness 0.7 / бок ×0.76 / 0.82).
export const SKINS = [
  {
    id: 'candy', name: 'Конфетный',
    tint: 0xffffff, tintAmount: 0,
    roughness: 0.7, metalness: 0, sideDarken: 0.76, sideRoughness: 0.82,
  },
  {
    id: 'wood', name: 'Дерево',
    tint: 0x8a6a48, tintAmount: 0.3,
    roughness: 0.92, metalness: 0, sideDarken: 0.7, sideRoughness: 0.95,
  },
  {
    id: 'shell', name: 'Ракушка',
    tint: 0xe8d8c0, tintAmount: 0.34,
    roughness: 0.85, metalness: 0, sideDarken: 0.78, sideRoughness: 0.9,
  },
  {
    id: 'ice', name: 'Лёд',
    tint: 0xdceef5, tintAmount: 0.45,
    roughness: 0.32, metalness: 0.06, sideDarken: 0.82, sideRoughness: 0.4,
  },
  {
    id: 'stone', name: 'Камень',
    tint: 0x9a968c, tintAmount: 0.42,
    roughness: 0.95, metalness: 0, sideDarken: 0.72, sideRoughness: 0.97,
  },
  {
    id: 'spotted', name: 'В крапинку',
    tint: 0xfff2e0, tintAmount: 0.08,
    roughness: 0.75, metalness: 0, sideDarken: 0.76, sideRoughness: 0.85,
  },
];

export const SKIN_IDS = SKINS.map((skin) => skin.id);

const byId = new Map(SKINS.map((skin) => [skin.id, skin]));

// Неизвестный облик откатывается к конфетному (вид луга по умолчанию).
export function resolveSkin(id) {
  return byId.get(id) || byId.get(DEFAULT_SKIN);
}

// Лицевой цвет облика поверх базового — им же раскрашиваются превью полки.
export function skinFrontColor(skinId, baseColor) {
  const skin = resolveSkin(skinId);
  return mixColor(baseColor, skin.tint, skin.tintAmount);
}
