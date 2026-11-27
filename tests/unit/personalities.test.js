import { describe, expect, it } from 'vitest';
import { getPersonality } from '../../src/personalities.js';

const EXPECTED_IDS = ['dreamy', 'curious', 'sleepy', 'cheerful', 'restless', 'gentle'];

function sampleAll() {
  const seen = new Map();
  for (let id = 1; id <= 24; id++) {
    for (const char of 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя') {
      const personality = getPersonality(id, char);
      seen.set(personality.id, personality);
    }
  }
  return seen;
}

describe('характеры букв', () => {
  it('ровно шесть характеров', () => {
    const seen = sampleAll();
    expect([...seen.keys()].sort()).toEqual([...EXPECTED_IDS].sort());
  });

  it('getPersonality детерминирован для одной пары (id, char)', () => {
    for (let id = 1; id <= 12; id++) {
      for (const char of 'лугабв') {
        expect(getPersonality(id, char)).toBe(getPersonality(id, char));
      }
    }
  });

  it('у каждого характера уникальное имя и описание', () => {
    const seen = sampleAll();
    const names = [...seen.values()].map((personality) => personality.name);
    expect(new Set(names).size).toBe(6);
    for (const personality of seen.values()) {
      expect(personality.name.length).toBeGreaterThan(0);
      expect(personality.description.length).toBeGreaterThan(0);
    }
  });

  it('параметры характера в разумных пределах', () => {
    for (const personality of sampleAll().values()) {
      expect(personality.animationSpeed).toBeGreaterThanOrEqual(0.4);
      expect(personality.animationSpeed).toBeLessThanOrEqual(2);
      expect(personality.walkSpeed).toBeGreaterThanOrEqual(0.5);
      expect(personality.walkSpeed).toBeLessThanOrEqual(2);
      expect(personality.walkRadius).toBeGreaterThanOrEqual(0.5);
      expect(personality.walkRadius).toBeLessThanOrEqual(2);
      expect(personality.sway).toBeGreaterThanOrEqual(0.4);
      expect(personality.sway).toBeLessThanOrEqual(2);
      expect(personality.jump).toBeGreaterThanOrEqual(0.5);
      expect(personality.jump).toBeLessThanOrEqual(2);
      expect(personality.walkDuration).toBeGreaterThanOrEqual(0.5);
      expect(personality.walkDuration).toBeLessThanOrEqual(2);
      expect(personality.grazeDuration).toBeGreaterThanOrEqual(0.5);
      expect(personality.grazeDuration).toBeLessThanOrEqual(2);
    }
  });

  it('только весёлая прыгает сама', () => {
    for (const personality of sampleAll().values()) {
      if (personality.id === 'cheerful') expect(personality.autoJump).toBe(true);
      else expect(personality.autoJump ?? false).toBe(false);
    }
  });

  it('сонная медленнее и скромнее любопытной', () => {
    const sleepy = getPersonality(1, 'а');
    const curious = getPersonality(2, 'б');
    expect(sleepy.id).toBe('sleepy');
    expect(curious.id).toBe('curious');
    expect(sleepy.animationSpeed).toBeLessThan(curious.animationSpeed);
    expect(sleepy.walkSpeed).toBeLessThan(curious.walkSpeed);
    expect(sleepy.walkRadius).toBeLessThan(curious.walkRadius);
  });
});
