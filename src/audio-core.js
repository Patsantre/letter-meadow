// Чистое ядро звука (D1): дефолты, нормализация настроек, гейтинг шин,
// расписания дакинга и кроссфейда эмбиента. Модуль не зависит от DOM/WebAudio
// и от arenas.js (тот тянет THREE), поэтому проверяется unit-тестами в node.
// Менеджер src/audio.js использует эти функции для автоматизации GainNode.

// Дефолты концепции: эффекты ВКЛ (тихо), музыка ВЫКЛ, голос ВЫКЛ.
// Мастер-громкость мягкая (0.7); звук — необязательный слой поверх игры.
export const SOUND_DEFAULTS = { sfx: true, music: false, voice: false, volume: 0.7 };

export const SOUND_BUSES = ['sfx', 'music', 'voice'];

// Базовые уровни шин (до мастер-громкости). SFX-ассеты уже сведены к пику ~0.3,
// поэтому шина эффектов близка к единице; музыка и голос — мягкие фоны.
export const BUS_BASE_GAIN = { sfx: 0.9, music: 0.55, voice: 0.95 };

// Эмбиент арены звучит ниже SFX и ниже музыкального лупа (относительный уровень
// внутри музыкальной шины). Дакинг при SFX приглушает всю музыкальную шину.
export const AMBIENT_REL_GAIN = 0.7;
export const MUSIC_REL_GAIN = 1.0;

// Дакинг: на время SFX музыка чуть тише. Мягкая атака и спад, без щелчков.
export const DUCK_DEPTH = 0.45;
export const DUCK_ATTACK = 0.04;
export const DUCK_RELEASE = 0.25;

// Кроссфейд эмбиента при смене арены (секунды).
export const CROSSFADE_SEC = 1.2;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

// Нормализация настроек звука: повреждённые/отсутствующие поля получают дефолты,
// громкость ограничивается [0,1]. Никогда не отвергает сцену — звук необязателен.
export function normalizeSoundSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const volume = typeof src.volume === 'number' && Number.isFinite(src.volume)
    ? clamp01(src.volume)
    : SOUND_DEFAULTS.volume;
  return {
    sfx: typeof src.sfx === 'boolean' ? src.sfx : SOUND_DEFAULTS.sfx,
    music: typeof src.music === 'boolean' ? src.music : SOUND_DEFAULTS.music,
    voice: typeof src.voice === 'boolean' ? src.voice : SOUND_DEFAULTS.voice,
    volume,
  };
}

// Гейтинг шины: включена ли она в настройках.
export function busEnabled(bus, settings) {
  return Boolean(normalizeSoundSettings(settings)[bus]);
}

// Эффективный уровень шины: 0, если выключена; иначе база × мастер-громкость.
export function busGain(bus, settings) {
  const normalized = normalizeSoundSettings(settings);
  if (!normalized[bus]) return 0;
  return (BUS_BASE_GAIN[bus] ?? 0) * normalized.volume;
}

// Расписание дакинга для одного SFX длительностью durationSec: точки огибающей
// (конец атаки, конец удержания, конец спада) и глубина приглушения музыки.
export function duckSchedule(durationSec) {
  const duration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const attackEnd = DUCK_ATTACK;
  const holdEnd = Math.max(attackEnd, duration);
  return { depth: DUCK_DEPTH, attackEnd, holdEnd, releaseEnd: holdEnd + DUCK_RELEASE };
}

// Множитель музыкальной шины в момент t (секунды от старта SFX): 1 → depth → 1.
// Чистая огибающая для unit-проверки формы дакинга; менеджер строит по ней ramp.
export function duckLevelAt(t, durationSec) {
  if (!(t > 0)) return 1;
  const { depth, attackEnd, holdEnd, releaseEnd } = duckSchedule(durationSec);
  if (t < attackEnd) return 1 + (depth - 1) * (t / attackEnd);
  if (t < holdEnd) return depth;
  if (t < releaseEnd) return depth + (1 - depth) * ((t - holdEnd) / (releaseEnd - holdEnd));
  return 1;
}

// Нормализованные уровни кроссфейда эмбиента: progress 0 → прежняя арена,
// 1 → новая. Сумма уровней постоянна (равномерный кроссфейд), вне [0,1] — clamp.
export function crossfadeGains(progress) {
  const p = clamp01(progress);
  return { from: 1 - p, to: p };
}

// Эмбиент арены: идентификатор арены → имя ассета. Неизвестная арена — null
// (эмбиент не играет). Список арен стабилен (meadow/forest/beach/snow); храним
// его здесь данными, чтобы ядро не зависело от arenas.js и THREE.
const ARENA_AMBIENT = {
  meadow: 'amb_meadow',
  forest: 'amb_forest',
  beach: 'amb_beach',
  snow: 'amb_snow',
};

export function ambienceForArena(arenaId) {
  return ARENA_AMBIENT[arenaId] ?? null;
}

// Короткие имена SFX (ассеты sfx_<name>.m4a). Маппинг на действия — в D2.
export const SFX_NAMES = [
  'tap', 'place', 'stone', 'pin', 'unpin', 'undo',
  'word', 'disperse', 'copy', 'delete', 'sway', 'slide',
];

export function isSfxName(name) {
  return SFX_NAMES.includes(name);
}
