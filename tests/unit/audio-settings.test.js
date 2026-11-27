import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  arenaKey,
  captureLetter,
  captureMeadow,
  composeWordText,
  loadMeadow,
  loadReserve,
  migrateSave,
  moveLetters,
  parseMeadow,
  pinLetters,
  reserveKey,
  saveMeadow,
  serializeMeadow,
} from '../../src/state.js';
import { SOUND_DEFAULTS } from '../../src/audio-core.js';
import { getArena } from '../../src/arenas.js';
import { createWordLayout } from '../../src/words.js';

function makeLetter(id, char, x, z, overrides = {}) {
  return {
    id, char, color: 0xe98978, motion: 'graze', autonomous: true, pinned: false,
    groupId: null, personality: { id: 'curious' }, landSide: 1, inWord: false,
    wordLine: null, wordColumn: null, circleTarget: null,
    root: { position: { x, y: 0.3, z }, rotation: { y: 0.4 }, scale: { x: 0.9 } },
    ...overrides,
  };
}

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    dump: () => map,
  };
}

describe('настройки звука в сохранении (schema 5)', () => {
  it('captureMeadow без звука пишет дефолты концепции', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] });
    expect(model.settings.sound).toEqual(SOUND_DEFAULTS);
    expect(model.settings.paused).toBe(false);
  });

  it('captureMeadow нормализует пользовательский звук', () => {
    const model = captureMeadow({
      alphabet: 'ru', letters: [],
      settings: { paused: true, sound: { sfx: false, music: true, voice: true, volume: 2 } },
    });
    expect(model.settings.sound).toEqual({ sfx: false, music: true, voice: true, volume: 1 });
    expect(model.settings.paused).toBe(true);
  });

  it('сериализация проставляет schemaVersion 5 и хранит звук', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [], settings: { sound: { music: true, volume: 0.4 } } });
    const data = JSON.parse(serializeMeadow(model));
    expect(data.schemaVersion).toBe(5);
    expect(SCHEMA_VERSION).toBe(5);
    expect(data.settings.sound).toEqual({ sfx: true, music: true, voice: false, volume: 0.4 });
  });

  it('roundtrip v5 сохраняет звук и паузу', () => {
    const sound = { sfx: false, music: true, voice: true, volume: 0.33 };
    const model = captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', -2, -3)], settings: { paused: true, sound } });
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.settings.sound).toEqual(sound);
    expect(parsed.meadow.settings.paused).toBe(true);
  });

  it('отсутствие/повреждение звука при разборе — дефолты, сцена не отвергается', () => {
    const base = JSON.parse(serializeMeadow(captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] })));
    delete base.settings.sound;
    expect(parseMeadow(JSON.stringify(base)).meadow.settings.sound).toEqual(SOUND_DEFAULTS);
    for (const bad of [null, 42, 'loud', { volume: 'x', sfx: 1 }]) {
      const data = { ...base, settings: { paused: false, sound: bad } };
      const parsed = parseMeadow(JSON.stringify(data));
      expect(parsed.ok).toBe(true);
      expect(parsed.meadow.settings.sound).toEqual(SOUND_DEFAULTS);
    }
  });
});

describe('миграция v4→5 и старых версий: звук получает дефолты', () => {
  it('v4 (облик без звука) мигрирует в 5, облик/арена/сцена сохраняются', () => {
    const model = captureMeadow({ arena: 'forest', alphabet: 'ru', letters: [makeLetter(1, 'а', -2, -3)], skin: 'ice' });
    const old = JSON.parse(serializeMeadow(model));
    old.schemaVersion = 4;
    delete old.settings.sound;
    const migrated = migrateSave(old);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.skin).toBe('ice');
    expect(migrated.arena).toBe('forest');
    expect(migrated.settings.sound).toEqual(SOUND_DEFAULTS);
    const parsed = parseMeadow(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.skin).toBe('ice');
    expect(parsed.meadow.settings.sound).toEqual(SOUND_DEFAULTS);
    expect(parsed.meadow.letters).toHaveLength(1);
  });

  it('v4 с уже сохранённым звуком нормализуется, а не сбрасывается', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [], settings: { sound: { music: true, volume: 0.2 } } });
    const old = JSON.parse(serializeMeadow(model));
    old.schemaVersion = 4;
    const migrated = migrateSave(old);
    expect(migrated.settings.sound).toEqual({ sfx: true, music: true, voice: false, volume: 0.2 });
  });

  it('версии 1/2/3 мигрируют в 5 с дефолтами звука', () => {
    const model = captureMeadow({ arena: 'beach', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] });
    for (const version of [1, 2, 3]) {
      const old = JSON.parse(serializeMeadow(model));
      old.schemaVersion = version;
      delete old.settings.sound;
      if (version < 3) delete old.arena;
      if (version === 1) delete old.objects;
      const migrated = migrateSave(old);
      expect(migrated.schemaVersion, `v${version}`).toBe(5);
      expect(migrated.settings.sound, `v${version}`).toEqual(SOUND_DEFAULTS);
      const parsed = parseMeadow(JSON.stringify(old));
      expect(parsed.ok, `v${version}`).toBe(true);
      expect(parsed.meadow.settings.sound, `v${version}`).toEqual(SOUND_DEFAULTS);
    }
  });

  it('migrateSave не трогает актуальную v5 и чужую версию', () => {
    const current = JSON.parse(serializeMeadow(captureMeadow({ alphabet: 'ru', letters: [] })));
    expect(migrateSave(current)).toBeNull();
    expect(migrateSave({ schemaVersion: 99 })).toBeNull();
    expect(migrateSave(null)).toBeNull();
  });
});

describe('звук не ломает резерв F3, подпись A06 и группы A05', () => {
  it('резерв oversized хранит оригинал побайтово (без выдуманного звука)', () => {
    const letters = Array.from({ length: 84 }, (_, i) => captureLetter(makeLetter(i + 1, 'а', 0, 0)));
    const original = {
      schemaVersion: 5, arena: 'meadow', alphabet: 'ru', groupSeq: 2,
      letters, objects: [], word: null, settings: { paused: true }, camera: null, skin: null,
    };
    const text = JSON.stringify(original);
    const storage = fakeStorage();
    storage.setItem(arenaKey('meadow'), text);
    const loaded = loadMeadow(storage, 'meadow');
    expect(loaded.ok).toBe(true);
    expect(loaded.truncated).toBe(true);
    // Рабочая сцена получила нормализованный звук…
    expect(loaded.meadow.settings.sound).toEqual(SOUND_DEFAULTS);
    // …а резерв сохранил исходный текст без добавленного звука.
    const reserve = loadReserve(storage, 'meadow');
    expect(reserve.ok).toBe(true);
    expect(reserve.text).toBe(text);
    expect(reserve.data.settings).toEqual({ paused: true });
    expect(reserve.data.letters).toHaveLength(84);
  });

  it('подпись слова и закреплённая группа переживают roundtrip со звуком', () => {
    const slots = createWordLayout('мир букв');
    const letters = slots.map((slot, i) => makeLetter(i + 1, slot.char, slot.x, slot.z, {
      inWord: true, wordLine: slot.line, wordIndex: slot.wordIndex, wordColumn: slot.column,
      motion: 'idle', autonomous: false,
    }));
    const model = captureMeadow({
      alphabet: 'ru', letters, skin: 'ice',
      settings: { sound: { music: true, voice: true, volume: 0.6 } },
      word: { text: 'мир букв', members: new Set(letters), bystanders: new Set() },
    });
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    expect(composeWordText(parsed.meadow.letters)).toBe('мир букв');
    expect(parsed.meadow.settings.sound).toEqual({ sfx: true, music: true, voice: true, volume: 0.6 });
    const pinned = pinLetters(parsed.meadow.letters, [1, 2], 1);
    expect(pinned.letters[0].pinned).toBe(true);
    const moved = moveLetters(pinned.letters, [1, 2], 1, 0, getArena('meadow'));
    expect(moved[1].x - moved[0].x).toBeCloseTo(parsed.meadow.letters[1].x - parsed.meadow.letters[0].x, 5);
  });

  it('звук хранится per-arena: сцены луга и леса не делят настройки', () => {
    const storage = fakeStorage();
    const meadow = captureMeadow({ arena: 'meadow', alphabet: 'ru', letters: [], settings: { sound: { music: true } } });
    const forest = captureMeadow({ arena: 'forest', alphabet: 'ru', letters: [], settings: { sound: { music: false, volume: 0.2 } } });
    expect(saveMeadow(storage, meadow)).toBe(true);
    expect(saveMeadow(storage, forest)).toBe(true);
    expect(loadMeadow(storage, 'meadow').meadow.settings.sound.music).toBe(true);
    expect(loadMeadow(storage, 'forest').meadow.settings.sound.music).toBe(false);
    expect(loadMeadow(storage, 'forest').meadow.settings.sound.volume).toBe(0.2);
    expect(storage.dump().has(reserveKey('meadow'))).toBe(false);
  });
});
