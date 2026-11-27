import { describe, expect, it } from 'vitest';
import {
  AMBIENT_REL_GAIN,
  BUS_BASE_GAIN,
  CROSSFADE_SEC,
  DUCK_ATTACK,
  DUCK_DEPTH,
  DUCK_RELEASE,
  SOUND_BUSES,
  SOUND_DEFAULTS,
  SFX_NAMES,
  ambienceForArena,
  busEnabled,
  busGain,
  crossfadeGains,
  duckLevelAt,
  duckSchedule,
  isSfxName,
  normalizeSoundSettings,
} from '../../src/audio-core.js';

describe('дефолты и нормализация настроек звука', () => {
  it('дефолты концепции: эффекты ВКЛ, музыка и голос ВЫКЛ, мягкая громкость', () => {
    expect(SOUND_DEFAULTS).toEqual({ sfx: true, music: false, voice: false, volume: 0.7 });
  });

  it('отсутствие/повреждение настроек даёт дефолты, сцена не отвергается', () => {
    for (const raw of [undefined, null, 42, 'yes', []]) {
      expect(normalizeSoundSettings(raw)).toEqual(SOUND_DEFAULTS);
    }
    expect(normalizeSoundSettings({})).toEqual(SOUND_DEFAULTS);
  });

  it('частичные настройки дополняются дефолтами', () => {
    expect(normalizeSoundSettings({ music: true })).toEqual({ sfx: true, music: true, voice: false, volume: 0.7 });
    expect(normalizeSoundSettings({ sfx: false, volume: 0.3 })).toEqual({ sfx: false, music: false, voice: false, volume: 0.3 });
  });

  it('полные валидные настройки сохраняются', () => {
    const custom = { sfx: false, music: true, voice: true, volume: 0.42 };
    expect(normalizeSoundSettings(custom)).toEqual(custom);
  });

  it('громкость ограничивается [0,1]; нечисловая/неfinite — дефолт', () => {
    expect(normalizeSoundSettings({ volume: -1 }).volume).toBe(0);
    expect(normalizeSoundSettings({ volume: 2 }).volume).toBe(1);
    expect(normalizeSoundSettings({ volume: 0.5 }).volume).toBe(0.5);
    for (const bad of [NaN, Infinity, -Infinity, '0.5', null, {}]) {
      expect(normalizeSoundSettings({ volume: bad }).volume).toBe(SOUND_DEFAULTS.volume);
    }
  });

  it('небулевы переключатели получают дефолты (не truthy-приведение)', () => {
    expect(normalizeSoundSettings({ sfx: 1, music: 'yes', voice: null })).toEqual(SOUND_DEFAULTS);
    expect(normalizeSoundSettings({ sfx: false, music: false, voice: false }).sfx).toBe(false);
  });

  it('нормализация не мутирует входной объект', () => {
    const raw = { music: true, volume: 5 };
    normalizeSoundSettings(raw);
    expect(raw).toEqual({ music: true, volume: 5 });
  });
});

describe('гейтинг шин и уровни', () => {
  it('по умолчанию включена только шина эффектов', () => {
    expect(busEnabled('sfx', SOUND_DEFAULTS)).toBe(true);
    expect(busEnabled('music', SOUND_DEFAULTS)).toBe(false);
    expect(busEnabled('voice', SOUND_DEFAULTS)).toBe(false);
  });

  it('уровень шины = база × громкость, выключенная шина — 0', () => {
    const settings = { sfx: true, music: true, voice: true, volume: 0.5 };
    for (const bus of SOUND_BUSES) {
      expect(busGain(bus, settings)).toBeCloseTo(BUS_BASE_GAIN[bus] * 0.5, 10);
    }
    expect(busGain('music', { ...settings, music: false })).toBe(0);
    expect(busGain('sfx', { ...settings, sfx: false })).toBe(0);
  });

  it('нулевая громкость глушит все шины, даже включённые', () => {
    const settings = { sfx: true, music: true, voice: true, volume: 0 };
    for (const bus of SOUND_BUSES) expect(busGain(bus, settings)).toBe(0);
  });

  it('эмбиент ниже SFX: относительный уровень эмбиента меньше единицы', () => {
    expect(AMBIENT_REL_GAIN).toBeGreaterThan(0);
    expect(AMBIENT_REL_GAIN).toBeLessThan(1);
  });

  it('неизвестная шина выключена и имеет нулевой уровень', () => {
    expect(busEnabled('nope', SOUND_DEFAULTS)).toBe(false);
    expect(busGain('nope', SOUND_DEFAULTS)).toBe(0);
  });
});

describe('дакинг музыки на время SFX', () => {
  const duration = 0.5;

  it('расписание: глубина, атака, удержание до конца SFX, спад', () => {
    const schedule = duckSchedule(duration);
    expect(schedule.depth).toBe(DUCK_DEPTH);
    expect(schedule.attackEnd).toBe(DUCK_ATTACK);
    expect(schedule.holdEnd).toBeCloseTo(duration, 10);
    expect(schedule.releaseEnd).toBeCloseTo(duration + DUCK_RELEASE, 10);
  });

  it('короткий SFX (< атаки) удерживается до конца атаки', () => {
    const schedule = duckSchedule(0.01);
    expect(schedule.holdEnd).toBe(DUCK_ATTACK);
    expect(schedule.releaseEnd).toBeCloseTo(DUCK_ATTACK + DUCK_RELEASE, 10);
  });

  it('огибающая: 1 до старта, глубина на удержании, 1 после спада', () => {
    expect(duckLevelAt(0, duration)).toBe(1);
    expect(duckLevelAt(-0.1, duration)).toBe(1);
    expect(duckLevelAt(DUCK_ATTACK, duration)).toBeCloseTo(DUCK_DEPTH, 10);
    expect(duckLevelAt(duration, duration)).toBeCloseTo(DUCK_DEPTH, 10);
    expect(duckLevelAt(duration + DUCK_RELEASE, duration)).toBeCloseTo(1, 10);
    expect(duckLevelAt(duration + DUCK_RELEASE + 1, duration)).toBe(1);
  });

  it('атака монотонно убывает, спад монотонно возрастает', () => {
    const a1 = duckLevelAt(DUCK_ATTACK * 0.25, duration);
    const a2 = duckLevelAt(DUCK_ATTACK * 0.75, duration);
    expect(a1).toBeGreaterThan(a2);
    expect(a2).toBeGreaterThan(DUCK_DEPTH);
    const r1 = duckLevelAt(duration + DUCK_RELEASE * 0.25, duration);
    const r2 = duckLevelAt(duration + DUCK_RELEASE * 0.75, duration);
    expect(r1).toBeLessThan(r2);
    expect(r1).toBeGreaterThan(DUCK_DEPTH);
  });

  it('глубина дакинга — мягкое приглушение, не тишина', () => {
    expect(DUCK_DEPTH).toBeGreaterThan(0);
    expect(DUCK_DEPTH).toBeLessThan(1);
  });
});

describe('кроссфейд эмбиента при смене арены', () => {
  it('края: progress 0 — прежняя арена, 1 — новая', () => {
    expect(crossfadeGains(0)).toEqual({ from: 1, to: 0 });
    expect(crossfadeGains(1)).toEqual({ from: 0, to: 1 });
  });

  it('середина — равные уровни, сумма постоянна', () => {
    expect(crossfadeGains(0.5)).toEqual({ from: 0.5, to: 0.5 });
    for (const p of [0, 0.2, 0.37, 0.5, 0.8, 1]) {
      const { from, to } = crossfadeGains(p);
      expect(from + to).toBeCloseTo(1, 10);
    }
  });

  it('вне [0,1] — clamp', () => {
    expect(crossfadeGains(-1)).toEqual({ from: 1, to: 0 });
    expect(crossfadeGains(2)).toEqual({ from: 0, to: 1 });
  });

  it('длительность кроссфейда положительная и спокойная', () => {
    expect(CROSSFADE_SEC).toBeGreaterThan(0);
    expect(CROSSFADE_SEC).toBeLessThanOrEqual(2);
  });
});

describe('эмбиент арен и имена SFX', () => {
  it('каждая арена отображается в свой эмбиент', () => {
    expect(ambienceForArena('meadow')).toBe('amb_meadow');
    expect(ambienceForArena('forest')).toBe('amb_forest');
    expect(ambienceForArena('beach')).toBe('amb_beach');
    expect(ambienceForArena('snow')).toBe('amb_snow');
  });

  it('неизвестная арена — без эмбиента', () => {
    expect(ambienceForArena('xxx')).toBeNull();
    expect(ambienceForArena(undefined)).toBeNull();
    expect(ambienceForArena(null)).toBeNull();
  });

  it('имена SFX: известные принимаются, неизвестные отвергаются', () => {
    expect(SFX_NAMES).toHaveLength(12);
    expect(new Set(SFX_NAMES).size).toBe(SFX_NAMES.length);
    for (const name of SFX_NAMES) expect(isSfxName(name)).toBe(true);
    expect(isSfxName('tap')).toBe(true);
    expect(isSfxName('word')).toBe(true);
    expect(isSfxName('nope')).toBe(false);
    expect(isSfxName('')).toBe(false);
    expect(isSfxName(undefined)).toBe(false);
  });
});
