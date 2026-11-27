export const PAGE = {
  background: 0xf3f0e7,
  exposure: 1.12,
  viewHeight: 21,
};

export const CAMERA = {
  target: [0, 0.2, 0],
  radius: 27,
  theta: 0.58,
  phi: 0.73,
  minRadius: 18,
  maxRadius: 42,
  minPhi: 0.38,
  maxPhi: 1.18,
};

export const GROUND_Y = 0.3;
export const riverX = (z) => -5.25 + Math.sin(z * 0.7) * 0.42 + Math.sin(z * 1.6) * 0.16;

export const COLORS = {
  grass: 0x91b955,
  grassLight: 0xa8c96b,
  grassDark: 0x729a45,
  river: 0x4b91bd,
  riverDeep: 0x3477aa,
  riverLight: 0xa9d8df,
  bank: 0xd8d49a,
  path: 0xe7cd82,
  pathEdge: 0xd0b96f,
  trunk: 0x72553a,
  legs: 0x45483f,
};

export const INITIAL_LETTERS = [
  { char: 'а', color: 0xe98978, x: -2.7, z: -4.5, heading: 0.5, motion: 'graze' },
  { char: 'б', color: 0x6c9fc4, x: -0.6, z: -4.7, heading: -0.6, motion: 'walk' },
  { char: 'в', color: 0xe5b956, x: 1.7, z: -3.3, heading: 1.2, motion: 'graze' },
  { char: 'г', color: 0xa68abb, x: -2.4, z: -1.5, heading: 2.1, motion: 'idle' },
  { char: 'д', color: 0x77ad91, x: 0.1, z: -0.8, heading: -1.4, motion: 'graze' },
  { char: 'е', color: 0xdb8fa4, x: 2.1, z: 0.6, heading: 0.2, motion: 'idle' },
  { char: 'ё', color: 0xd99b62, x: -2.9, z: 1.8, heading: -2.2, motion: 'walk' },
  { char: 'ж', color: 0x5f9f9a, x: -0.7, z: 2.1, heading: 0.8, motion: 'graze' },
  { char: 'з', color: 0x929dcc, x: 1.3, z: 3.8, heading: 2.7, motion: 'graze' },
  { char: 'и', color: 0xc77d6c, x: -2.0, z: 4.8, heading: -0.2, motion: 'walk' },
  { char: 'й', color: 0x8ba85e, x: 6.1, z: -1.6, heading: 1.8, motion: 'graze' },
];

export const TREE_POSITIONS = [
  { x: -7.3, z: -5.3, scale: 1.0, color: 0x5c963f },
  { x: -3.7, z: -5.9, scale: 0.75, color: 0x77a94c },
  { x: 1.2, z: -5.9, scale: 0.78, color: 0x6e9e45 },
  { x: 8.7, z: -6.45, scale: 0.9, color: 0x5d913e },
  { x: 7.1, z: 4.8, scale: 1.12, color: 0x60963f },
  { x: -6.9, z: 4.8, scale: 0.9, color: 0xb47eae },
  { x: -3.9, z: 5.8, scale: 0.62, color: 0x6f9f45 },
];
