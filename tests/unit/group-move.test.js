import { describe, expect, it } from 'vitest';
import { GrazingLetter } from '../../src/letter.js';
import { riverX } from '../../src/config.js';

// A05: закреплённая группа — жёсткое тело. Проверяем не только результат
// moveLetters, но и последующий constrainToLand / шаг симуляции / seek:
// они не должны двигать участников по отдельности и ломать композицию.

const STEP = 1 / 60;
const BANK = 0.88;
const GROUND_Y = 0.3;

function grazing(id, char, x, z, overrides = {}) {
  const letter = new GrazingLetter({
    char, color: 0xe98978, x, z, heading: 0, scale: 0.9, motion: 'idle', autonomous: false,
  }, id);
  Object.assign(letter, overrides);
  return letter;
}

const dist = (a, b) => Math.hypot(
  a.root.position.x - b.root.position.x,
  a.root.position.z - b.root.position.z,
);

describe('A05: закреплённая группа у берега не деформируется', () => {
  const x1 = riverX(-2) + BANK;

  it('constrainToLand не сдвигает закреплённых букв по отдельности', () => {
    const a = grazing(1, 'а', x1, -2, { pinned: true, groupId: 'g1' });
    const b = grazing(2, 'б', 9.25, -2, { pinned: true, groupId: 'g1' });
    const gap0 = dist(a, b);
    // Наследие старого конфликта: первая буква оказалась за берегом на z=0.
    // Индивидуальный clamp раньше вернул бы только её и изменил расстояние.
    a.root.position.set(x1, GROUND_Y, 0);
    b.root.position.set(9.25, GROUND_Y, 0);
    a.constrainToLand();
    b.constrainToLand();
    expect(dist(a, b)).toBeCloseTo(gap0, 6);
    expect(a.root.position.x).toBeCloseTo(x1, 6);
    expect(b.root.position.x).toBeCloseTo(9.25, 6);
  });

  it('шаг симуляции и seek сохраняют места и расстояние закреплённой группы', () => {
    const a = grazing(1, 'а', x1, -2, { pinned: true, groupId: 'g1' });
    const b = grazing(2, 'б', 9.25, -2, { pinned: true, groupId: 'g1' });
    const gap0 = dist(a, b);
    const ax = a.root.position.x;
    const az = a.root.position.z;
    for (let i = 0; i < 30; i += 1) {
      a.update(STEP, false);
      b.update(STEP, false);
    }
    expect(dist(a, b)).toBeCloseTo(gap0, 6);
    expect(a.root.position.x).toBeCloseTo(ax, 6);
    expect(a.root.position.z).toBeCloseTo(az, 6);
    expect(b.root.position.x).toBeCloseTo(9.25, 6);
    a.seek(7);
    b.seek(7);
    expect(dist(a, b)).toBeCloseTo(gap0, 6);
    expect(a.root.position.z).toBeCloseTo(az, 6);
  });

  it('свободная буква по-прежнему удерживается берегом', () => {
    const free = grazing(3, 'в', riverX(0) + 0.1, 0, { pinned: false });
    expect(free.landSide).toBe(1);
    free.constrainToLand();
    expect(free.root.position.x).toBeCloseTo(riverX(0) + BANK, 6);
  });
});
