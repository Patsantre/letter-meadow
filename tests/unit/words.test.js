import { describe, expect, it } from 'vitest';
import { GROUND_Y } from '../../src/config.js';
import {
  bystanderTarget,
  createWordLayout,
  scatterTarget,
  startLetterTransition,
  updateWordTransitions,
} from '../../src/words.js';

function makeLetter(id, x = 0, z = 0) {
  return {
    id,
    root: {
      position: {
        x,
        y: GROUND_Y,
        z,
        set(nx, ny, nz) {
          this.x = nx;
          this.y = ny;
          this.z = nz;
        },
      },
      scale: {
        x: 0.9,
        setScalar(value) {
          this.x = value;
        },
      },
      rotation: { y: 0 },
    },
    motion: 'graze',
    autonomous: true,
    inWord: false,
    circleTarget: null,
    wordTransition: null,
    behaviorCountdown: 0,
    setMotion(motion) {
      this.motion = motion;
    },
  };
}

describe('createWordLayout', () => {
  it('раскладывает «луг» в три слота одной строки', () => {
    const slots = createWordLayout('луг');
    expect(slots).toHaveLength(3);
    expect(slots.map((slot) => slot.char).join('')).toBe('луг');
    slots.forEach((slot, index) => {
      expect(slot.line).toBe(0);
      expect(slot.column).toBe(index);
      expect(slot.wordIndex).toBe(0);
      expect(slot.y).toBe(GROUND_Y);
      expect(slot.inWord).toBe(true);
      expect(slot.motion).toBe('idle');
      expect(slot.autonomous).toBe(false);
      expect(slot.scale).toBeGreaterThan(0);
      expect(slot.scale).toBeLessThanOrEqual(0.84);
    });
  });

  it('короткая фраза из двух слов остаётся в одной строке', () => {
    const slots = createWordLayout('тихий луг');
    expect(new Set(slots.map((slot) => slot.line))).toEqual(new Set([0]));
    expect(slots.map((slot) => slot.char).join('')).toBe('тихийлуг');
  });

  it('длинная фраза переносится по словам, не разрывая их', () => {
    const slots = createWordLayout('буквы на лугу');
    const lines = [...new Set(slots.map((slot) => slot.line))].sort();
    expect(lines).toEqual([0, 1]);
    const byLine = lines.map((line) => slots.filter((slot) => slot.line === line));
    expect(byLine[0].map((slot) => slot.char).join('')).toBe('буквы');
    expect(byLine[1].map((slot) => slot.char).join('')).toBe('налугу');
    expect(byLine[1].filter((slot) => slot.wordIndex === 0).map((slot) => slot.char).join('')).toBe('на');
    expect(byLine[1].filter((slot) => slot.wordIndex === 1).map((slot) => slot.char).join('')).toBe('лугу');
  });

  it('ручные строки через Enter сохраняются', () => {
    const slots = createWordLayout('луг\nмир');
    expect(slots.filter((slot) => slot.line === 0).map((slot) => slot.char).join('')).toBe('луг');
    expect(slots.filter((slot) => slot.line === 1).map((slot) => slot.char).join('')).toBe('мир');
  });

  it('три строки раскладываются с разными line', () => {
    const slots = createWordLayout('абв\nгде\nжзи');
    expect(new Set(slots.map((slot) => slot.line))).toEqual(new Set([0, 1, 2]));
  });

  it('буквы слова стоят равномерно, строки разнесены на 1.65', () => {
    const slots = createWordLayout('луг');
    const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    expect(gap(slots[0], slots[1])).toBeGreaterThan(0.3);
    expect(gap(slots[0], slots[1])).toBeCloseTo(gap(slots[1], slots[2]), 5);

    const twoLines = createWordLayout('луг\nмир');
    const center = (line) => {
      const list = twoLines.filter((slot) => slot.line === line);
      return {
        x: list.reduce((sum, slot) => sum + slot.x, 0) / list.length,
        z: list.reduce((sum, slot) => sum + slot.z, 0) / list.length,
      };
    };
    expect(gap(center(0), center(1))).toBeCloseTo(1.65, 5);
  });
});

describe('bystanderTarget и scatterTarget', () => {
  it('зрители встают кругом радиуса 4.65 вокруг фразы', () => {
    const total = 8;
    for (let index = 0; index < total; index++) {
      const target = bystanderTarget(index, total);
      expect(Math.hypot(target.x - 0.9, target.z - 0.8)).toBeCloseTo(4.65, 5);
      expect(target.y).toBe(GROUND_Y);
      expect(target.inWord).toBe(false);
      expect(target.circle).toBe(true);
      expect(target.scale).toBe(0.68);
      expect(target.autonomous).toBe(false);
      expect(target.motion).toBe(index % 3 === 0 ? 'idle' : 'graze');
    }
  });

  it('scatterTarget возвращает буквы к свободному пастбищу', () => {
    for (let index = 0; index < 12; index++) {
      const target = scatterTarget(index);
      expect(target.autonomous).toBe(true);
      expect(target.inWord).toBe(false);
      expect(target.circle ?? false).toBe(false);
      expect(target.scale).toBe(0.9);
      expect(target.motion).toBe(index % 3 === 0 ? 'walk' : 'graze');
      expect(Math.abs(target.x)).toBeLessThan(9.25);
      expect(Math.abs(target.z)).toBeLessThan(7.1);
    }
  });
});

describe('переходы букв', () => {
  const wordTarget = {
    x: 1,
    y: GROUND_Y,
    z: 2,
    scale: 0.8,
    heading: 0.58,
    motion: 'idle',
    autonomous: false,
    inWord: true,
  };

  it('обычный переход завершается за duration и ставит букву в слово', () => {
    const letter = makeLetter(1, -3, -3);
    startLetterTransition(letter, wordTarget, 10, 0, false);
    expect(letter.wordTransition).not.toBeNull();
    expect(letter.autonomous).toBe(false);
    expect(letter.motion).toBe('idle');

    updateWordTransitions([letter], 10);
    expect(letter.root.position.x).toBeCloseTo(-3, 5);
    expect(letter.wordTransition).not.toBeNull();

    updateWordTransitions([letter], 10 + 1.15);
    expect(letter.wordTransition).toBeNull();
    expect(letter.root.position.x).toBeCloseTo(1, 5);
    expect(letter.root.position.z).toBeCloseTo(2, 5);
    expect(letter.root.scale.x).toBeCloseTo(0.8, 5);
    expect(letter.inWord).toBe(true);
    expect(letter.autonomous).toBe(false);
    expect(letter.behaviorCountdown).toBeGreaterThan(0);
  });

  it('reduced motion переносит букву мгновенно и возвращает в круг', () => {
    const letter = makeLetter(2, -4, 1);
    const circleTarget = {
      x: 0.5,
      y: GROUND_Y,
      z: -1,
      scale: 0.7,
      heading: 0,
      motion: 'graze',
      autonomous: true,
      inWord: false,
      circle: true,
    };
    startLetterTransition(letter, circleTarget, 5, 3, true);
    expect(letter.wordTransition.duration).toBe(0);
    expect(letter.wordTransition.delay).toBe(0);

    updateWordTransitions([letter], 5);
    expect(letter.wordTransition).toBeNull();
    expect(letter.root.position.x).toBeCloseTo(0.5, 5);
    expect(letter.root.position.z).toBeCloseTo(-1, 5);
    expect(letter.inWord).toBe(false);
    expect(letter.circleTarget).toEqual({ x: 0.5, z: -1 });
    expect(letter.autonomous).toBe(true);
    expect(letter.motion).toBe('graze');
  });

  it('задержка по индексу сдвигает старт перехода', () => {
    const letter = makeLetter(3, 0, 0);
    startLetterTransition(letter, wordTarget, 0, 2, false);
    expect(letter.wordTransition.delay).toBeCloseTo(0.11, 5);

    updateWordTransitions([letter], 0.05);
    expect(letter.root.position.x).toBe(0);
    expect(letter.wordTransition).not.toBeNull();
  });
});
