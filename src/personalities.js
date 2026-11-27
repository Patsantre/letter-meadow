const PERSONALITIES = [
  {
    id: 'dreamy',
    name: 'мечтательная',
    description: 'качается в своём ритме',
    animationSpeed: 0.7,
    walkSpeed: 0.8,
    walkRadius: 1.05,
    sway: 1.65,
    jump: 0.85,
    walkDuration: 0.9,
    grazeDuration: 1.25,
  },
  {
    id: 'curious',
    name: 'любопытная',
    description: 'ходит шире и всё исследует',
    animationSpeed: 1.05,
    walkSpeed: 1.25,
    walkRadius: 1.35,
    sway: 1,
    jump: 1,
    walkDuration: 1.2,
    grazeDuration: 0.75,
  },
  {
    id: 'sleepy',
    name: 'сонная',
    description: 'дольше отдыхает и щиплет траву',
    animationSpeed: 0.5,
    walkSpeed: 0.65,
    walkRadius: 0.75,
    sway: 0.55,
    jump: 0.65,
    walkDuration: 0.65,
    grazeDuration: 1.65,
  },
  {
    id: 'cheerful',
    name: 'весёлая',
    description: 'иногда прыгает сама',
    animationSpeed: 1.25,
    walkSpeed: 1.1,
    walkRadius: 1.05,
    sway: 1.25,
    jump: 1.25,
    walkDuration: 1,
    grazeDuration: 0.9,
    autoJump: true,
  },
  {
    id: 'restless',
    name: 'непоседливая',
    description: 'быстро ходит и часто меняет занятия',
    animationSpeed: 1.55,
    walkSpeed: 1.5,
    walkRadius: 1.2,
    sway: 1.35,
    jump: 1.05,
    walkDuration: 1.25,
    grazeDuration: 0.65,
  },
  {
    id: 'gentle',
    name: 'тихоня',
    description: 'двигается мягко и остаётся рядом',
    animationSpeed: 0.85,
    walkSpeed: 0.9,
    walkRadius: 0.9,
    sway: 0.8,
    jump: 0.85,
    walkDuration: 0.85,
    grazeDuration: 1.2,
  },
];

export function getPersonality(id, char) {
  const index = (id * 2 + char.codePointAt(0) * 3) % PERSONALITIES.length;
  return PERSONALITIES[index];
}

// --- Социальные реакции (Р2): короткий отклик на событие рядом ---
// По одной ясной реакции на характер — тот же механизм поз, что и касание.
// Реакция меняет позу/анимацию, но не место и не heading буквы, поэтому
// закреплённые композиции не разрушаются. Реакции не порождают новых событий.
const REACTION_STYLES = {
  dreamy: 'sway',
  curious: 'turn',
  sleepy: 'stretch',
  cheerful: 'spring',
  restless: 'fidget',
  gentle: 'nod',
};
const REACTION_DURATION = {
  sway: 1,
  turn: 0.85,
  stretch: 1.1,
  spring: 0.7,
  fidget: 0.6,
  nod: 0.75,
};
// Появление заметно сильнее, чем фоновое действие другой буквы.
const REACTION_STRENGTH = { greet: 0.8, passing: 1, appear: 1, neighbor: 0.85, act: 0.6 };

export const REACTION_RADIUS = 3.4;
export const REACTION_COOLDOWN = 3.2;
export const REACTION_MAX_PER_EVENT = 3;

export function reactionStyleFor(personalityId) {
  return REACTION_STYLES[personalityId] || 'sway';
}

export function reactionDurationFor(style) {
  return REACTION_DURATION[style] ?? REACTION_DURATION.sway;
}

export function reactionStrengthFor(event) {
  return REACTION_STRENGTH[event] ?? 0;
}

// Чистый отбор соседей, которые отреагируют на событие. Порядок детерминирован
// (ближе → раньше, при равенстве — меньший id). Лимит на событие и per-letter
// cooldown не дают ответам превратиться в бесконечную лавину.
export function selectReactors(source, neighbors, now, opts = {}) {
  const radius = opts.radius ?? REACTION_RADIUS;
  const max = opts.max ?? REACTION_MAX_PER_EVENT;
  if (!reactionStrengthFor(source.event)) return [];
  const distance = (n) => Math.hypot(n.x - source.x, n.z - source.z);
  const eligible = neighbors.filter((n) => n.id !== source.id
    && !n.busy
    && now >= (n.readyAt ?? 0)
    && distance(n) <= radius);
  eligible.sort((a, b) => distance(a) - distance(b) || a.id - b.id);
  return eligible.slice(0, max).map((n) => n.id);
}
