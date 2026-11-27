import { describe, expect, it } from 'vitest';
import { resolveLetterCollisions, updateCircleTargets } from '../../src/collisions.js';

function makeLetter(id, x, z, overrides = {}) {
  return {
    id,
    width: 1,
    motion: 'graze',
    inWord: false,
    isDragged: false,
    wordTransition: null,
    circleTarget: null,
    root: { position: { x, z }, scale: { x: 0.9 } },
    constrainToLand() {},
    resetWalkOrigin() {},
    ...overrides,
  };
}

const distance = (a, b) => Math.hypot(
  a.root.position.x - b.root.position.x,
  a.root.position.z - b.root.position.z,
);

describe('resolveLetterCollisions', () => {
  it('раздвигает пересекающиеся буквы до минимальной дистанции', () => {
    const a = makeLetter(1, 0, 0);
    const b = makeLetter(2, 0.3, 0);
    const corrections = resolveLetterCollisions([a, b]);
    expect(corrections).toBeGreaterThan(0);
    expect(distance(a, b)).toBeGreaterThanOrEqual(0.81);
  });

  it('оба свободных участника расходятся симметрично', () => {
    const a = makeLetter(1, 0, 0);
    const b = makeLetter(2, 0.4, 0);
    resolveLetterCollisions([a, b]);
    expect(a.root.position.x).toBeLessThan(0);
    expect(b.root.position.x).toBeGreaterThan(0.4);
    expect(Math.abs(a.root.position.x)).toBeCloseTo(Math.abs(b.root.position.x - 0.4), 5);
  });

  it('буква в слове не двигается, свободная уступает целиком', () => {
    const fixed = makeLetter(1, 0, 0, { inWord: true });
    const free = makeLetter(2, 0.3, 0);
    resolveLetterCollisions([fixed, free]);
    expect(fixed.root.position.x).toBe(0);
    expect(free.root.position.x).toBeGreaterThanOrEqual(0.81);
  });

  it('два несдвигаемых объекта не корректируются', () => {
    const a = makeLetter(1, 0, 0, { inWord: true });
    const b = makeLetter(2, 0.1, 0, { inWord: true });
    expect(resolveLetterCollisions([a, b])).toBe(0);
    expect(a.root.position.x).toBe(0);
    expect(b.root.position.x).toBe(0.1);
  });

  it('перетаскиваемая буква не участвует в разделении', () => {
    const dragged = makeLetter(1, 0, 0, { isDragged: true });
    const other = makeLetter(2, 0.2, 0);
    resolveLetterCollisions([dragged, other]);
    expect(dragged.root.position.x).toBe(0);
    expect(other.root.position.x).toBeGreaterThanOrEqual(0.81);
  });

  it('радиус коллизии ограничен снизу (0.28) и сверху (0.62)', () => {
    const tinyA = makeLetter(1, 0, 0, { width: 0.1 });
    const tinyB = makeLetter(2, 0.5, 0, { width: 0.1 });
    resolveLetterCollisions([tinyA, tinyB]);
    expect(distance(tinyA, tinyB)).toBeGreaterThanOrEqual(0.56);

    const bigA = makeLetter(3, 0, 0, { width: 10 });
    const bigB = makeLetter(4, 1.2, 0, { width: 10 });
    resolveLetterCollisions([bigA, bigB]);
    expect(distance(bigA, bigB)).toBeGreaterThanOrEqual(1.24);
  });

  it('совпавшие буквы разделяются детерминированно, без NaN', () => {
    const a = makeLetter(1, 2, 2);
    const b = makeLetter(2, 2, 2);
    resolveLetterCollisions([a, b]);
    const result = distance(a, b);
    expect(Number.isFinite(result)).toBe(true);
    expect(result).toBeGreaterThanOrEqual(0.81);
  });
});

describe('updateCircleTargets', () => {
  it('возвращает участника круга на его место', () => {
    const letter = makeLetter(1, 3, 3);
    letter.circleTarget = { x: 1, z: 1 };
    updateCircleTargets([letter], 1);
    expect(letter.root.position.x).toBeCloseTo(1, 5);
    expect(letter.root.position.z).toBeCloseTo(1, 5);
  });

  it('малым шагом подтягивает плавно, без перелёта', () => {
    const letter = makeLetter(1, 3, 3);
    letter.circleTarget = { x: 1, z: 1 };
    updateCircleTargets([letter], 0.1);
    expect(letter.root.position.x).toBeCloseTo(3 + (1 - 3) * 0.22, 5);
    expect(letter.root.position.x).toBeGreaterThan(1);
  });

  it('не трогает буквы в переходе, перетаскиваемые и без цели', () => {
    const transitioning = makeLetter(1, 3, 3, { wordTransition: {} });
    transitioning.circleTarget = { x: 1, z: 1 };
    const dragged = makeLetter(2, 3, 3, { isDragged: true });
    dragged.circleTarget = { x: 1, z: 1 };
    const plain = makeLetter(3, 3, 3);
    updateCircleTargets([transitioning, dragged, plain], 1);
    expect(transitioning.root.position.x).toBe(3);
    expect(dragged.root.position.x).toBe(3);
    expect(plain.root.position.x).toBe(3);
  });
});
