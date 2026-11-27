// Привязка звука к игровым событиям (D2): чистые правила «какое действие каким
// ассетом отвечает» и спокойные лимиты частоты. Модуль не зависит от DOM,
// WebAudio и THREE — проверяется unit-тестами в node. Гейтинг шин
// (enabled/volume/дакинг) и жизненный цикл остаются в менеджере src/audio.js.
import { isSfxName } from './audio-core.js';

// Маппинг SOUND_CONCEPT.md §2.1: событие игры → короткий SFX.
export const EVENT_SFX = {
  tap: 'tap',
  place: 'place',
  'place-stone': 'stone',
  pin: 'pin',
  unpin: 'unpin',
  undo: 'undo',
  word: 'word',
  disperse: 'disperse',
  copy: 'copy',
  delete: 'delete',
  sway: 'sway',
  slide: 'slide',
};

export function sfxForEvent(event) {
  const name = EVENT_SFX[event];
  return name && isSfxName(name) ? name : null;
}

// Постановка предмета: камни звучат плотнее («тук»), остальные предметы и
// буквы — мягкая постановка. Группа берётся из каталога (OBJECT_GROUPS).
export function objectPlaceEvent(group) {
  return group === 'stones' ? 'place-stone' : 'place';
}

// Скольжение порождает симуляция (буква сама выезжает на лёд), а не жест ребёнка:
// без паузы между звуками получился бы непрерывный шелест. Ответы на касание,
// постановку и сборку звучат сразу — отклик на действие не задерживается.
export const EVENT_COOLDOWN_SEC = { slide: 1.2 };

export function eventCooldown(event) {
  return EVENT_COOLDOWN_SEC[event] ?? 0;
}

// now/lastPlayedAt — секунды одной шкалы (wall time). Отсутствие прошлого
// запуска (undefined/NaN) не блокирует звук.
export function shouldPlayEvent(event, now, lastPlayedAt) {
  const cooldown = eventCooldown(event);
  if (!cooldown) return true;
  if (!Number.isFinite(lastPlayedAt)) return true;
  return now - lastPlayedAt >= cooldown;
}

// Голос — необязательная подсказка по касанию буквы; ассеты пока только русские
// (voice/ru). Остальные алфавиты молчат, и игра от этого не зависит.
export function voiceCharForTap(char, alphabet) {
  if (alphabet !== 'ru') return null;
  return typeof char === 'string' && char.length === 1 ? char : null;
}
