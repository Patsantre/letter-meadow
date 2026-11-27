import { describe, expect, it } from 'vitest';
import { MAX_SCENE_LETTERS } from '../../src/letter.js';
import {
  SCHEMA_VERSION,
  arenaKey,
  captureMeadow,
  loadMeadow,
  loadReserve,
  parseMeadow,
  reserveKey,
  saveMeadow,
  serializeMeadow,
} from '../../src/state.js';

// F3: сохранность старых сцен >60 букв. Лимит сцены 60 остаётся, но полный
// оригинал oversized-сохранения обязан пережить миграцию: отдельный резерв
// на каждую арену, write-once, защита оригинала при ошибке записи резерва.

const RU = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';

function rec(id, overrides = {}) {
  return {
    id,
    char: RU[(id - 1) % RU.length],
    color: 0xe98978,
    x: -3 + (id % 10) * 1.2,
    z: -6 + (id % 13),
    heading: 0.4,
    scale: 0.9,
    motion: 'graze',
    autonomous: true,
    pinned: false,
    groupId: null,
    personality: 'curious',
    landSide: 1,
    inWord: false,
    wordLine: null,
    wordIndex: null,
    wordColumn: null,
    circleTarget: null,
    ...overrides,
  };
}

// Сцена из ворк-ордера: 84 буквы, последние 24 — закреплённая композиция;
// участники слова тоже после 60-й записи. word84 — их фактические символы.
const word84 = () => ({ text: 'ыгкр', members: [62, 70, 78, 84], bystanders: [] });

function oversizedData(count = 84, { arena = 'meadow', pinnedFrom = 61, word = null } = {}) {
  const memberIndex = new Map((word?.members ?? []).map((id, index) => [id, index]));
  const letters = Array.from({ length: count }, (_, i) => {
    const id = i + 1;
    const overrides = {};
    if (id >= pinnedFrom) Object.assign(overrides, { pinned: true, groupId: 'g1', motion: 'idle', autonomous: false });
    if (memberIndex.has(id)) {
      Object.assign(overrides, {
        inWord: true, wordLine: 0, wordIndex: memberIndex.get(id), wordColumn: memberIndex.get(id),
        motion: 'idle', autonomous: false,
      });
    }
    return rec(id, overrides);
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    arena,
    alphabet: 'ru',
    groupSeq: 2,
    letters,
    objects: [],
    word,
    settings: { paused: true },
    camera: null,
  };
}

function fakeStorage() {
  const map = new Map();
  const storage = {
    failReserve: false,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      if (storage.failReserve && key.startsWith('letter-meadow:reserve:')) throw new Error('QuotaExceededError');
      map.set(key, String(value));
    },
    removeItem: (key) => map.delete(key),
    dump: () => map,
  };
  return storage;
}

describe('F3: миграция oversized-сцены сообщает о сокращении', () => {
  it('сцена 84 буквы: рабочая сцена — первые 60, количества сообщены вызывающему коду', () => {
    const parsed = parseMeadow(JSON.stringify(oversizedData(84, { word: word84() })));
    expect(parsed.ok).toBe(true);
    expect(parsed.truncated).toBe(true);
    expect(parsed.originalCount).toBe(84);
    expect(parsed.keptCount).toBe(MAX_SCENE_LETTERS);
    expect(parsed.meadow.letters).toHaveLength(MAX_SCENE_LETTERS);
    expect(parsed.meadow.letters.map((letter) => letter.id)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    // Закреплённая композиция и слово целиком после 60-й записи — в рабочей сцене их нет.
    expect(parsed.meadow.letters.some((letter) => letter.pinned)).toBe(false);
    expect(parsed.meadow.word).toBeNull();
  });

  it('сцены в пределах лимита не усекаются; метаданные сообщают отсутствие усечения', () => {
    const exact = parseMeadow(JSON.stringify(oversizedData(60, { pinnedFrom: 99 })));
    expect(exact.ok).toBe(true);
    expect(exact.truncated).toBe(false);
    expect(exact.originalCount).toBe(60);
    expect(exact.keptCount).toBe(60);
    const small = parseMeadow(JSON.stringify(oversizedData(2, { pinnedFrom: 99 })));
    expect(small.truncated).toBe(false);
    expect(small.originalCount).toBe(2);
    expect(small.keptCount).toBe(2);
  });

  it('слово с участниками по обе стороны лимита теряет только удалённых участников', () => {
    const data = oversizedData(84, { word: { text: 'чы', members: [58, 62], bystanders: [] } });
    const parsed = parseMeadow(JSON.stringify(data));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.word).toEqual({ text: 'чы', members: [58], bystanders: [] });
  });
});

describe('F3: резерв полного оригинала на каждую арену', () => {
  it('loadMeadow записывает полный оригинал ДО усечения — все 84 записи побайтово', () => {
    const storage = fakeStorage();
    const data = oversizedData(84, { word: word84() });
    const text = JSON.stringify(data);
    storage.setItem(arenaKey('meadow'), text);

    const loaded = loadMeadow(storage, 'meadow');
    expect(loaded.ok).toBe(true);
    expect(loaded.truncated).toBe(true);
    expect(storage.getItem(reserveKey('meadow'))).toBe(text);

    const reserve = loadReserve(storage, 'meadow');
    expect(reserve.ok).toBe(true);
    expect(reserve.data.letters).toHaveLength(84);
    expect(reserve.data.letters).toEqual(data.letters);
    const tail = reserve.data.letters.slice(60);
    expect(tail).toHaveLength(24);
    expect(tail.every((letter) => letter.pinned && letter.groupId === 'g1')).toBe(true);
    expect(reserve.data.word.members).toEqual([62, 70, 78, 84]);
  });

  it('повторная загрузка и автосохранения сохраняют оригинал, не заменяют усечённой версией', () => {
    const storage = fakeStorage();
    const text = JSON.stringify(oversizedData(84, { word: word84() }));
    storage.setItem(arenaKey('meadow'), text);
    const loaded = loadMeadow(storage, 'meadow');
    const reserveText = storage.getItem(reserveKey('meadow'));

    // Автосейв усечённой рабочей сцены: основной ключ становится 60, резерв цел.
    expect(saveMeadow(storage, loaded.meadow)).toBe(true);
    expect(JSON.parse(storage.getItem(arenaKey('meadow'))).letters).toHaveLength(60);
    expect(storage.getItem(reserveKey('meadow'))).toBe(reserveText);

    // Повторный запуск читает уже усечённую сцену; резерв не трогается.
    const again = loadMeadow(storage, 'meadow');
    expect(again.ok).toBe(true);
    expect(again.truncated).toBe(false);
    expect(storage.getItem(reserveKey('meadow'))).toBe(reserveText);

    // Правка сцены и ещё один автосейв — оригинал по-прежнему полный.
    const edited = { ...again.meadow, letters: again.meadow.letters.map((letter, i) => (i === 0 ? { ...letter, x: 5 } : letter)) };
    expect(saveMeadow(storage, edited)).toBe(true);
    expect(storage.getItem(reserveKey('meadow'))).toBe(reserveText);
    expect(loadReserve(storage, 'meadow').data.letters).toHaveLength(84);
  });

  it('луг и лес имеют независимые резервы; автосейвы обеих арен их не трогают', () => {
    const storage = fakeStorage();
    const meadowText = JSON.stringify(oversizedData(84, { word: word84() }));
    const forestText = JSON.stringify(oversizedData(70, { arena: 'forest' }));
    storage.setItem(arenaKey('meadow'), meadowText);
    storage.setItem(arenaKey('forest'), forestText);
    expect(reserveKey('meadow')).not.toBe(reserveKey('forest'));

    expect(loadMeadow(storage, 'meadow').ok).toBe(true);
    expect(loadMeadow(storage, 'forest').ok).toBe(true);
    expect(storage.getItem(reserveKey('meadow'))).toBe(meadowText);
    expect(storage.getItem(reserveKey('forest'))).toBe(forestText);

    expect(saveMeadow(storage, loadMeadow(storage, 'meadow').meadow)).toBe(true);
    expect(saveMeadow(storage, loadMeadow(storage, 'forest').meadow)).toBe(true);
    expect(storage.getItem(reserveKey('meadow'))).toBe(meadowText);
    expect(storage.getItem(reserveKey('forest'))).toBe(forestText);
    expect(loadReserve(storage, 'meadow').data.letters).toHaveLength(84);
    expect(loadReserve(storage, 'forest').data.letters).toHaveLength(70);
  });

  it('write-once: уже записанный резерв не перезаписывается другим oversized-оригиналом', () => {
    const storage = fakeStorage();
    const first = JSON.stringify(oversizedData(84));
    const second = JSON.stringify(oversizedData(90, { pinnedFrom: 70 }));
    storage.setItem(reserveKey('meadow'), first);
    storage.setItem(arenaKey('meadow'), second);

    const loaded = loadMeadow(storage, 'meadow');
    expect(loaded.ok).toBe(true);
    expect(loaded.originalCount).toBe(90);
    expect(storage.getItem(reserveKey('meadow'))).toBe(first);
    expect(saveMeadow(storage, loaded.meadow)).toBe(true);
    expect(storage.getItem(reserveKey('meadow'))).toBe(first);
  });

  it('сцены в пределах лимита не создают резерв', () => {
    const storage = fakeStorage();
    storage.setItem(arenaKey('meadow'), JSON.stringify(oversizedData(60, { pinnedFrom: 99 })));
    const loaded = loadMeadow(storage, 'meadow');
    expect(loaded.ok).toBe(true);
    expect(storage.getItem(reserveKey('meadow'))).toBeNull();
    expect(saveMeadow(storage, loaded.meadow)).toBe(true);
    expect(storage.getItem(reserveKey('meadow'))).toBeNull();
  });

  it('старые v1 oversized-сохранения мигрируют с резервом полного оригинала', () => {
    const storage = fakeStorage();
    const v1 = {
      schemaVersion: 1, alphabet: 'ru', groupSeq: 1,
      letters: oversizedData(84).letters, word: null, settings: { paused: true }, camera: null,
    };
    const text = JSON.stringify(v1);
    storage.setItem(arenaKey('meadow'), text);
    const loaded = loadMeadow(storage, 'meadow');
    expect(loaded.ok).toBe(true);
    expect(loaded.truncated).toBe(true);
    expect(loaded.meadow.arena).toBe('meadow');
    expect(loaded.meadow.objects).toEqual([]);
    expect(storage.getItem(reserveKey('meadow'))).toBe(text);
    expect(loadReserve(storage, 'meadow').data.letters).toHaveLength(84);
  });
});

describe('F3: ошибка записи резерва — исходное сохранение нетронуто', () => {
  it('loadMeadow не выполняет миграцию без резерва и возвращает reserve-failed', () => {
    const storage = fakeStorage();
    storage.failReserve = true;
    const text = JSON.stringify(oversizedData(84, { word: word84() }));
    storage.setItem(arenaKey('meadow'), text);
    expect(loadMeadow(storage, 'meadow')).toEqual({ ok: false, error: 'reserve-failed' });
    expect(storage.getItem(arenaKey('meadow'))).toBe(text);
    expect(storage.getItem(reserveKey('meadow'))).toBeNull();
  });

  it('последующие автосейвы не перезаписывают оригинал; после восстановления записи резерв создаётся', () => {
    const storage = fakeStorage();
    storage.failReserve = true;
    const text = JSON.stringify(oversizedData(84, { word: word84() }));
    storage.setItem(arenaKey('meadow'), text);
    expect(loadMeadow(storage, 'meadow').ok).toBe(false);

    // Пути автосохранения: свежая сцена (initFreshArena/resetAlphabet) и
    // усечённая сцена, которую вызывающий код мог бы записать после чтения.
    const fresh = captureMeadow({ alphabet: 'ru', letters: [] });
    const truncated = parseMeadow(text).meadow;
    expect(saveMeadow(storage, fresh)).toBe(false);
    expect(saveMeadow(storage, truncated)).toBe(false);
    expect(saveMeadow(storage, fresh)).toBe(false);
    expect(storage.getItem(arenaKey('meadow'))).toBe(text);
    expect(storage.getItem(reserveKey('meadow'))).toBeNull();

    // Хранилище ожило: резерв записывается, и только потом основная запись.
    storage.failReserve = false;
    expect(saveMeadow(storage, fresh)).toBe(true);
    expect(storage.getItem(reserveKey('meadow'))).toBe(text);
    expect(JSON.parse(storage.getItem(arenaKey('meadow'))).letters).toHaveLength(0);
  });

  it('saveMeadow oversized-модели при ошибке резерва не меняет прежнее сохранение', () => {
    const storage = fakeStorage();
    const oldText = JSON.stringify(oversizedData(3, { pinnedFrom: 99 }));
    storage.setItem(arenaKey('meadow'), oldText);
    storage.failReserve = true;
    const { schemaVersion, ...model } = oversizedData(84);
    expect(saveMeadow(storage, model)).toBe(false);
    expect(storage.getItem(arenaKey('meadow'))).toBe(oldText);
    expect(storage.getItem(reserveKey('meadow'))).toBeNull();
  });
});

describe('F3: запись oversized-модели и извлечение полного оригинала', () => {
  it('saveMeadow oversized-модели: полный снимок уходит в резерв до усечения', () => {
    const storage = fakeStorage();
    const { schemaVersion, ...model } = oversizedData(84, { word: word84() });
    expect(saveMeadow(storage, model)).toBe(true);
    expect(JSON.parse(storage.getItem(arenaKey('meadow'))).letters).toHaveLength(60);
    const reserve = loadReserve(storage, 'meadow');
    expect(reserve.ok).toBe(true);
    expect(reserve.data.letters).toHaveLength(84);
    expect(reserve.data.schemaVersion).toBe(SCHEMA_VERSION);
    expect(reserve.data.word.members).toEqual([62, 70, 78, 84]);
  });

  it('полный оригинал извлекается из сохранённой копии целиком, без усечения', () => {
    const storage = fakeStorage();
    const data = oversizedData(84, { word: word84() });
    const text = JSON.stringify(data);
    storage.setItem(arenaKey('meadow'), text);
    loadMeadow(storage, 'meadow');
    saveMeadow(storage, loadMeadow(storage, 'meadow').meadow);

    const reserve = loadReserve(storage, 'meadow');
    expect(reserve.ok).toBe(true);
    expect(reserve.text).toBe(text);
    expect(reserve.data).toEqual(data);
    expect(reserve.data.settings).toEqual({ paused: true });
    expect(reserve.data.groupSeq).toBe(2);
  });

  it('loadReserve: пустой, повреждённый резерв и бросящее хранилище обрабатываются мягко', () => {
    expect(loadReserve(fakeStorage(), 'meadow')).toEqual({ ok: false, error: 'empty' });
    const storage = fakeStorage();
    storage.setItem(reserveKey('meadow'), '{не json');
    expect(loadReserve(storage, 'meadow')).toEqual({ ok: false, error: 'bad-json' });
    const throwing = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('denied'); },
    };
    expect(loadReserve(throwing)).toEqual({ ok: false, error: 'storage' });
  });

  it('обычный roundtrip малой сцены не изменился (резерв не создаётся)', () => {
    const storage = fakeStorage();
    const model = captureMeadow({ alphabet: 'ru', letters: [] });
    expect(saveMeadow(storage, model)).toBe(true);
    const loaded = loadMeadow(storage);
    expect(loaded.ok).toBe(true);
    expect(loaded.truncated).toBe(false);
    expect(storage.getItem(reserveKey('meadow'))).toBeNull();
    expect(serializeMeadow(model)).toBe(JSON.stringify({ ...model, schemaVersion: SCHEMA_VERSION }));
  });
});
