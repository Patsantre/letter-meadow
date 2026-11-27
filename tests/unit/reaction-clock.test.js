import { describe, expect, it } from 'vitest';
import { GrazingLetter } from '../../src/letter.js';
import { GROUND_Y } from '../../src/config.js';
import { getPersonality } from '../../src/personalities.js';

const CHARS = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
const DT = 1 / 60;

function comboFor(target) {
  for (let id = 1; id <= 8; id += 1) {
    for (const char of CHARS) {
      if (getPersonality(id, char).id === target) return { id, char };
    }
  }
  throw new Error(`не найдена пара для характера ${target}`);
}

function makeLetter(target, data = {}) {
  const { id, char } = comboFor(target);
  return new GrazingLetter({
    char,
    color: 0xe98978,
    x: 0,
    z: 0,
    heading: 0,
    motion: 'idle',
    autonomous: false,
    ...data,
  }, id);
}

function runFrames(letter, frames) {
  for (let i = 0; i < frames; i += 1) letter.update(DT, false);
}

describe('A07: часы реакции не сбрасываются сменой базового движения', () => {
  it('социальная реакция завершается вовремя после walk → graze, подъём виден', () => {
    const letter = makeLetter('cheerful', { motion: 'walk' });
    expect(letter.react('appear', { x: 2, z: 0 }, 10)).toBe(true);
    const duration = letter.reactionState.duration;
    runFrames(letter, 10);
    letter.setMotion('graze', true);
    expect(letter.reactionState).not.toBeNull();

    let lifted = false;
    let finishedAt = null;
    for (let i = 0; i < 90; i += 1) {
      letter.update(DT, false);
      if (letter.root.position.y > GROUND_Y + 0.05) lifted = true;
      if (finishedAt === null && letter.reactionState === null) finishedAt = i + 1;
    }
    expect(lifted).toBe(true);
    expect(finishedAt).not.toBeNull();
    // Отклик длится свою длительность, а не висит секунды после смены занятия.
    expect((10 + finishedAt) * DT).toBeLessThanOrEqual(duration + 0.1);
  });

  it('касание (poke) переживает смену движения и завершается', () => {
    const letter = makeLetter('cheerful', { motion: 'walk' });
    letter.poke(1);
    runFrames(letter, 8);
    letter.setMotion('graze', true);
    expect(letter.pokeState).not.toBeNull();

    let lifted = false;
    for (let i = 0; i < 60; i += 1) {
      letter.update(DT, false);
      if (letter.root.position.y > GROUND_Y + 0.05) lifted = true;
    }
    expect(lifted).toBe(true);
    expect(letter.pokeState).toBeNull();
  });

  it('автономная смена занятия посреди реакции не продлевает отклик', () => {
    const letter = makeLetter('cheerful', { motion: 'graze', autonomous: true });
    letter.behaviorCountdown = 0.05;
    letter.react('appear', { x: 2, z: 0 }, 10);
    const duration = letter.reactionState.duration;

    let switched = false;
    let finishedAt = null;
    for (let i = 0; i < 90; i += 1) {
      letter.update(DT, false);
      if (letter.motion === 'jump') switched = true;
      if (finishedAt === null && letter.reactionState === null) finishedAt = i + 1;
    }
    expect(switched).toBe(true);
    expect(finishedAt).not.toBeNull();
    expect(finishedAt * DT).toBeLessThanOrEqual(duration + 0.1);
  });

  it('часы реакции идут в реальных секундах, а не в темпе характера', () => {
    // Сонная буква (animationSpeed 0.5) не растягивает отклик вдвое.
    const letter = makeLetter('sleepy');
    letter.react('appear', { x: 1, z: 0 }, 10);
    const duration = letter.reactionState.duration;
    runFrames(letter, Math.ceil(duration / DT) + 3);
    expect(letter.reactionState).toBeNull();
  });
});

describe('A08: статичная поза на паузе (hold) без анимации', () => {
  it('hold-касание: пик позы виден сразу после applyPose, update не нужен', () => {
    const letter = makeLetter('cheerful');
    letter.poke(1, true);
    expect(letter.root.position.y).toBeCloseTo(GROUND_Y, 5);
    letter.applyPose(letter.time, 0, true);
    expect(letter.root.position.y).toBeGreaterThan(GROUND_Y + 0.3);
    expect(letter.pokeState).not.toBeNull();
    // Поза заморожена на пике: повторное применение не двигает букву.
    const y = letter.root.position.y;
    letter.applyPose(letter.time, 0, true);
    expect(letter.root.position.y).toBeCloseTo(y, 5);
  });

  it('hold-социальная реакция даёт статичный подъём', () => {
    const letter = makeLetter('cheerful');
    expect(letter.react('appear', { x: 2, z: 0 }, 10, true)).toBe(true);
    letter.applyPose(letter.time, 0, true);
    expect(letter.root.position.y).toBeGreaterThan(GROUND_Y + 0.2);
    expect(letter.reactionState).not.toBeNull();
  });

  it('пауза замораживает часы реакции: update(dt, true) не двигает отклик', () => {
    const letter = makeLetter('cheerful');
    letter.poke(1, true);
    letter.applyPose(letter.time, 0, true);
    const y = letter.root.position.y;
    for (let i = 0; i < 30; i += 1) letter.update(DT, true);
    expect(letter.root.position.y).toBeCloseTo(y, 5);
    expect(letter.pokeState).not.toBeNull();
  });
});
