import { describe, expect, it, vi } from 'vitest';
import {
  REACTION_COOLDOWN,
  REACTION_MAX_PER_EVENT,
  REACTION_RADIUS,
  getPersonality,
  reactionDurationFor,
  reactionStrengthFor,
  reactionStyleFor,
  selectReactors,
} from '../../src/personalities.js';
import { GrazingLetter } from '../../src/letter.js';
import { GROUND_Y } from '../../src/config.js';

const IDS = ['dreamy', 'curious', 'sleepy', 'cheerful', 'restless', 'gentle'];
const CHARS = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';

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
  const letter = new GrazingLetter({
    char,
    color: 0xe98978,
    x: 0,
    z: 0,
    heading: 0,
    motion: 'idle',
    autonomous: false,
    ...data,
  }, id);
  return letter;
}

function runFrames(letter, frames, dt = 1 / 60) {
  for (let i = 0; i < frames; i += 1) letter.update(dt, false);
}

describe('социальные реакции: стиль по характеру', () => {
  it('все шесть характеров получают свою различимую реакцию', () => {
    const styles = IDS.map(reactionStyleFor);
    expect(new Set(styles).size).toBe(6);
    for (const style of styles) {
      expect(['sway', 'turn', 'stretch', 'spring', 'fidget', 'nod']).toContain(style);
    }
  });

  it('любопытная поворачивается, весёлая прыгает, сонная потягивается', () => {
    expect(reactionStyleFor('curious')).toBe('turn');
    expect(reactionStyleFor('cheerful')).toBe('spring');
    expect(reactionStyleFor('sleepy')).toBe('stretch');
    expect(reactionStyleFor('dreamy')).toBe('sway');
    expect(reactionStyleFor('restless')).toBe('fidget');
    expect(reactionStyleFor('gentle')).toBe('nod');
  });

  it('стиль детерминирован и неизвестный характер откатывается к покачиванию', () => {
    for (const id of IDS) {
      expect(reactionStyleFor(id)).toBe(reactionStyleFor(id));
    }
    expect(reactionStyleFor('unknown')).toBe('sway');
  });

  it('длительность положительна для каждого стиля', () => {
    for (const id of IDS) {
      expect(reactionDurationFor(reactionStyleFor(id))).toBeGreaterThan(0);
    }
    expect(reactionDurationFor('unknown')).toBeGreaterThan(0);
  });

  it('появление сильнее соседства и фонового действия; неизвестное событие = 0', () => {
    expect(reactionStrengthFor('appear')).toBeGreaterThan(reactionStrengthFor('neighbor'));
    expect(reactionStrengthFor('neighbor')).toBeGreaterThan(reactionStrengthFor('act'));
    expect(reactionStrengthFor('act')).toBeGreaterThan(0);
    expect(reactionStrengthFor('unknown')).toBe(0);
  });
});

describe('отбор соседей: детерминизм, радиус, cooldown, лимит', () => {
  const source = { id: 0, x: 0, z: 0, event: 'appear' };
  const ring = (count, radius = 1) => Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    return { id: i + 1, x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, readyAt: 0, busy: false };
  });

  it('порядок детерминирован: ближе раньше, при равенстве — меньший id', () => {
    const neighbors = [
      { id: 5, x: 1, z: 0, readyAt: 0, busy: false },
      { id: 2, x: 1, z: 0, readyAt: 0, busy: false },
      { id: 9, x: 0.5, z: 0, readyAt: 0, busy: false },
    ];
    expect(selectReactors(source, neighbors, 10)).toEqual([9, 2, 5]);
    expect(selectReactors(source, [...neighbors].reverse(), 10)).toEqual([9, 2, 5]);
  });

  it('источник и занятые (переносимые) буквы не реагируют', () => {
    const neighbors = [
      { id: 0, x: 0.1, z: 0, readyAt: 0, busy: false },
      { id: 1, x: 0.2, z: 0, readyAt: 0, busy: true },
      { id: 2, x: 0.3, z: 0, readyAt: 0, busy: false },
    ];
    expect(selectReactors(source, neighbors, 10)).toEqual([2]);
  });

  it('за пределами радиуса не реагируют', () => {
    const near = { id: 1, x: REACTION_RADIUS - 0.1, z: 0, readyAt: 0, busy: false };
    const far = { id: 2, x: REACTION_RADIUS + 0.5, z: 0, readyAt: 0, busy: false };
    expect(selectReactors(source, [near, far], 10)).toEqual([1]);
  });

  it('cooldown отсеивает недавно отреагировавших', () => {
    const neighbors = [
      { id: 1, x: 0.5, z: 0, readyAt: 12, busy: false },
      { id: 2, x: 0.6, z: 0, readyAt: 0, busy: false },
    ];
    expect(selectReactors(source, neighbors, 10)).toEqual([2]);
    expect(selectReactors(source, neighbors, 12)).toEqual([1, 2]);
  });

  it('лимит на событие ограничивает число откликов', () => {
    expect(selectReactors(source, ring(10), 10)).toHaveLength(REACTION_MAX_PER_EVENT);
    expect(selectReactors(source, ring(2), 10)).toHaveLength(2);
  });

  it('неизвестное событие не даёт откликов', () => {
    expect(selectReactors({ ...source, event: 'unknown' }, ring(5), 10)).toEqual([]);
  });

  it('цепочка ограничена: буква не отвечает дважды за cooldown, лавины нет', () => {
    const neighbors = ring(8);
    const byId = new Map(neighbors.map((n) => [n.id, n]));
    const reactedAt = new Map();
    // 30 событий подряд с шагом 0.4с: ни одна буква не реагирует чаще cooldown.
    for (let step = 0; step < 30; step += 1) {
      const now = 10 + step * 0.4;
      const ids = selectReactors(source, neighbors, now);
      expect(ids.length).toBeLessThanOrEqual(REACTION_MAX_PER_EVENT);
      for (const id of ids) {
        const neighbor = byId.get(id);
        // Отбор допускает букву только после истечения её cooldown.
        expect(now).toBeGreaterThanOrEqual(neighbor.readyAt);
        const prev = reactedAt.get(id);
        if (prev !== undefined) expect(now - prev).toBeGreaterThanOrEqual(REACTION_COOLDOWN - 1e-9);
        reactedAt.set(id, now);
        neighbor.readyAt = now + REACTION_COOLDOWN;
      }
    }
    // Каждое событие обмежено лимитом; суммарно откликов не больше событий * лимит.
    expect(reactedAt.size).toBeLessThanOrEqual(8);
  });
});

describe('реакция буквы: поза, а не место', () => {
  it('react задаёт стиль/силу/длительность по характеру и событию', () => {
    const letter = makeLetter('cheerful');
    expect(letter.react('appear', { x: 2, z: 0 }, 10)).toBe(true);
    expect(letter.reactionState.style).toBe('spring');
    expect(letter.reactionState.strength).toBe(reactionStrengthFor('appear'));
    expect(letter.reactionState.duration).toBe(reactionDurationFor('spring'));
    expect(letter.reactionCount).toBe(1);
    expect(letter.reactionReadyAt).toBe(10 + REACTION_COOLDOWN);
  });

  it('одинаковый характер + событие дают идентичную реакцию (детерминизм)', () => {
    const a = makeLetter('curious', { x: 0, z: 0, heading: 0 });
    const b = makeLetter('curious', { x: 0, z: 0, heading: 0 });
    a.react('neighbor', { x: 3, z: 0 }, 10);
    b.react('neighbor', { x: 3, z: 0 }, 10);
    expect(a.reactionState.style).toBe(b.reactionState.style);
    expect(a.reactionState.strength).toBe(b.reactionState.strength);
    expect(a.reactionState.duration).toBe(b.reactionState.duration);
    expect(a.reactionState.yaw).toBe(b.reactionState.yaw);
  });

  it('cooldown на букву: повторное событие в окне cooldown отклоняется', () => {
    const letter = makeLetter('gentle');
    expect(letter.react('appear', { x: 1, z: 0 }, 10)).toBe(true);
    expect(letter.react('appear', { x: 1, z: 0 }, 11)).toBe(false);
    expect(letter.react('appear', { x: 1, z: 0 }, 10 + REACTION_COOLDOWN)).toBe(true);
    expect(letter.reactionCount).toBe(2);
  });

  it('переносимая буква не реагирует', () => {
    const letter = makeLetter('cheerful');
    letter.isDragged = true;
    expect(letter.react('appear', { x: 1, z: 0 }, 10)).toBe(false);
    expect(letter.reactionCount).toBe(0);
  });

  it('закреплённая буква реагирует, но место и heading не сдвигаются', () => {
    const letter = makeLetter('cheerful', { x: 1.5, z: -2.25, heading: 0.7 });
    letter.pinned = true;
    const anchor = { x: letter.root.position.x, z: letter.root.position.z, heading: letter.root.rotation.y };
    letter.react('appear', { x: 2.5, z: -2.25 }, 10);
    let lifted = false;
    for (let i = 0; i < 150; i += 1) {
      letter.update(1 / 60, false);
      expect(letter.root.position.x).toBe(anchor.x);
      expect(letter.root.position.z).toBe(anchor.z);
      expect(letter.root.rotation.y).toBe(anchor.heading);
      if (letter.root.position.y > GROUND_Y + 0.02) lifted = true;
    }
    expect(lifted).toBe(true); // пружинящий отклик был виден
    expect(letter.reactionState).toBeNull();
    expect(letter.root.position.y).toBeCloseTo(GROUND_Y, 1);
    expect(letter.reactionCount).toBe(1);
  });

  it('поворот к соседу временный: heading цел, тело возвращается к исходному', () => {
    const letter = makeLetter('curious', { x: 0, z: 0, heading: 0 });
    letter.pinned = true;
    letter.react('appear', { x: 3, z: 0 }, 10);
    expect(letter.reactionState.yaw).toBeGreaterThan(0);
    let turned = false;
    for (let i = 0; i < 150; i += 1) {
      letter.update(1 / 60, false);
      expect(letter.root.rotation.y).toBe(0);
      expect(letter.root.position.x).toBe(0);
      expect(letter.root.position.z).toBe(0);
      if (Math.abs(letter.body.rotation.y) > 0.05) turned = true;
    }
    expect(turned).toBe(true);
    expect(letter.reactionState).toBeNull();
    expect(Math.abs(letter.body.rotation.y)).toBeLessThan(0.02);
  });

  it('реакция терминальна: не порождает новых социальных событий', () => {
    const letter = makeLetter('curious');
    const spy = vi.fn();
    letter.onSocialEvent = spy;
    letter.react('appear', { x: 2, z: 0 }, 10);
    runFrames(letter, 150);
    expect(spy).not.toHaveBeenCalled();
  });

  it('самостоятельный прыжок весёлой буквы — источник события act', () => {
    const letter = makeLetter('cheerful', { motion: 'graze', autonomous: true });
    const spy = vi.fn();
    letter.onSocialEvent = spy;
    letter.behaviorCountdown = 0.0001;
    letter.update(1 / 60, false);
    expect(letter.motion).toBe('jump');
    expect(spy).toHaveBeenCalledWith('act', letter);
  });
});
