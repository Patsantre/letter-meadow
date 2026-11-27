import { describe, expect, it } from 'vitest';
import { MAX_SCENE_LETTERS, planCopy, pokeStyleFor } from '../../src/letter.js';

describe('лимит копирования букв', () => {
  it('копирование в пределах лимита разрешено полностью', () => {
    expect(planCopy(11, 11)).toEqual({ allowed: 11, skipped: 0, total: 22 });
    expect(planCopy(0, 5)).toEqual({ allowed: 5, skipped: 0, total: 5 });
  });

  it('на границе лимита копируется только остаток места', () => {
    expect(planCopy(50, 20)).toEqual({ allowed: 10, skipped: 10, total: 60 });
    expect(planCopy(59, 5)).toEqual({ allowed: 1, skipped: 4, total: 60 });
  });

  it('полный луг не принимает новые копии', () => {
    expect(planCopy(60, 10)).toEqual({ allowed: 0, skipped: 10, total: 60 });
    expect(planCopy(75, 10)).toEqual({ allowed: 0, skipped: 10, total: 75 });
  });

  it('нулевой или отрицательный запрос ничего не копирует', () => {
    expect(planCopy(10, 0)).toEqual({ allowed: 0, skipped: 0, total: 10 });
    expect(planCopy(10, -5)).toEqual({ allowed: 0, skipped: 0, total: 10 });
    expect(planCopy(-3, 4)).toEqual({ allowed: 4, skipped: 0, total: 4 });
  });

  it('итог никогда не превышает лимит', () => {
    for (let current = 0; current <= 80; current += 7) {
      for (let requested = 0; requested <= 40; requested += 3) {
        const { allowed, skipped, total } = planCopy(current, requested);
        expect(allowed).toBeGreaterThanOrEqual(0);
        expect(allowed + skipped).toBe(Math.max(0, requested));
        expect(total).toBeLessThanOrEqual(Math.max(MAX_SCENE_LETTERS, current));
        expect(total).toBe(current + allowed);
      }
    }
  });

  it('кастомный лимит уважается', () => {
    expect(planCopy(8, 5, 10)).toEqual({ allowed: 2, skipped: 3, total: 10 });
  });

  it('MAX_SCENE_LETTERS вмещает алфавит и запас на копии', () => {
    expect(MAX_SCENE_LETTERS).toBeGreaterThanOrEqual(33);
    expect(MAX_SCENE_LETTERS).toBeLessThanOrEqual(120);
  });
});

describe('реакция на касание по характеру', () => {
  it('все шесть характеров получают осмысленный стиль отклика', () => {
    const styles = ['dreamy', 'curious', 'sleepy', 'cheerful', 'restless', 'gentle']
      .map(pokeStyleFor);
    for (const style of styles) {
      expect(['sway', 'stretch', 'spring']).toContain(style);
    }
  });

  it('весёлая и непоседливая пружинят, сонная потягивается', () => {
    expect(pokeStyleFor('cheerful')).toBe('spring');
    expect(pokeStyleFor('restless')).toBe('spring');
    expect(pokeStyleFor('sleepy')).toBe('stretch');
  });

  it('мечтательная и тихоня покачиваются', () => {
    expect(pokeStyleFor('dreamy')).toBe('sway');
    expect(pokeStyleFor('gentle')).toBe('sway');
  });

  it('неизвестный характер откатывается к покачиванию', () => {
    expect(pokeStyleFor('unknown')).toBe('sway');
  });
});
