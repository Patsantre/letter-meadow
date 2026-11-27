import { describe, expect, it } from 'vitest';
import {
  FIELD_BOUNDS,
  SCHEMA_VERSION,
  STORAGE_KEY,
  canJoinWord,
  captureLetter,
  captureMeadow,
  composeWordText,
  createUndoStack,
  disperseParticipantIds,
  loadMeadow,
  moveLetters,
  parseMeadow,
  pinLetters,
  pruneWord,
  removeLetters,
  saveMeadow,
  serializeMeadow,
  unpinLetters,
} from '../../src/state.js';
import { riverX } from '../../src/config.js';

function makeLetter(id, char, x, z, overrides = {}) {
  return {
    id,
    char,
    color: 0xe98978,
    motion: 'graze',
    autonomous: true,
    pinned: false,
    groupId: null,
    personality: { id: 'curious' },
    landSide: 1,
    inWord: false,
    wordLine: null,
    wordColumn: null,
    circleTarget: null,
    root: { position: { x, y: 0.3, z }, rotation: { y: 0.4 }, scale: { x: 0.9 } },
    ...overrides,
  };
}

function makeMeadow(letters = [makeLetter(1, 'а', -2, -3), makeLetter(2, 'б', 1, 2)]) {
  return captureMeadow({
    alphabet: 'ru',
    letters,
    word: null,
    settings: { paused: false },
    groupSeq: 1,
    camera: { theta: 0.58, phi: 0.73, radius: 27 },
  });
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

describe('сериализация и версия схемы', () => {
  it('roundtrip сохраняет символы, позиции, повороты, характеры, группы и режимы', () => {
    const letters = [
      makeLetter(1, 'а', -2.5, -3.5, { pinned: true, groupId: 'g1', motion: 'idle', autonomous: false }),
      makeLetter(2, 'б', 1.25, 2.5, { motion: 'walk', heading: 1.1 }),
      makeLetter(3, 'в', 0, 0, { inWord: true, wordLine: 0, wordColumn: 2, motion: 'idle', autonomous: false, circleTarget: { x: 1, z: 2 } }),
    ];
    letters[1].root.rotation.y = 1.1;
    const model = captureMeadow({
      alphabet: 'ru',
      letters,
      word: { text: 'абв', members: new Set([letters[2]]), bystanders: new Set([letters[0], letters[1]]) },
      settings: { paused: true },
      groupSeq: 4,
      camera: { theta: 0.5, phi: 0.7, radius: 30 },
    });
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    const meadow = parsed.meadow;
    expect(meadow.alphabet).toBe('ru');
    expect(meadow.groupSeq).toBe(4);
    expect(meadow.settings.paused).toBe(true);
    expect(meadow.camera).toEqual({ theta: 0.5, phi: 0.7, radius: 30 });
    expect(meadow.letters).toHaveLength(3);
    const [a, b, c] = meadow.letters;
    expect(a).toMatchObject({ id: 1, char: 'а', pinned: true, groupId: 'g1', motion: 'idle', autonomous: false, personality: 'curious' });
    expect(a.x).toBeCloseTo(-2.5, 5);
    expect(a.z).toBeCloseTo(-3.5, 5);
    expect(b.heading).toBeCloseTo(1.1, 5);
    expect(b.motion).toBe('walk');
    expect(c).toMatchObject({ inWord: true, wordLine: 0, wordColumn: 2 });
    expect(c.circleTarget).toEqual({ x: 1, z: 2 });
    expect(meadow.word).toEqual({ text: 'абв', members: [3], bystanders: [1, 2] });
  });

  it('сериализация проставляет schemaVersion', () => {
    const data = JSON.parse(serializeMeadow(makeMeadow()));
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('чужая версия схемы отвергается', () => {
    const data = JSON.parse(serializeMeadow(makeMeadow()));
    data.schemaVersion = SCHEMA_VERSION + 1;
    expect(parseMeadow(JSON.stringify(data))).toEqual({ ok: false, error: 'schema-version' });
  });

  it('повреждённый JSON и неверная форма отвергаются', () => {
    expect(parseMeadow('{не json').ok).toBe(false);
    expect(parseMeadow('null').ok).toBe(false);
    expect(parseMeadow('42').ok).toBe(false);
  });

  it('неизвестный алфавит и не-массив букв отвергаются', () => {
    const data = JSON.parse(serializeMeadow(makeMeadow()));
    data.alphabet = 'xx';
    expect(parseMeadow(JSON.stringify(data)).ok).toBe(false);
    const data2 = JSON.parse(serializeMeadow(makeMeadow()));
    data2.letters = {};
    expect(parseMeadow(JSON.stringify(data2)).ok).toBe(false);
  });

  it('буква вне алфавита, NaN-координаты и плохой режим отвергаются', () => {
    const base = JSON.parse(serializeMeadow(makeMeadow()));
    const bad = (mutate) => {
      const data = JSON.parse(serializeMeadow(makeMeadow()));
      mutate(data.letters[0]);
      return parseMeadow(JSON.stringify(data)).ok;
    };
    expect(bad((l) => { l.char = 'z'; })).toBe(false);
    expect(bad((l) => { l.x = NaN; })).toBe(false);
    expect(bad((l) => { l.motion = 'fly'; })).toBe(false);
    expect(bad((l) => { l.scale = 0; })).toBe(false);
    expect(bad((l) => { l.id = 0; })).toBe(false);
    expect(base.letters).toHaveLength(2);
  });

  it('дубликаты id и битое слово отвергаются', () => {
    const dup = JSON.parse(serializeMeadow(makeMeadow()));
    dup.letters[1].id = dup.letters[0].id;
    expect(parseMeadow(JSON.stringify(dup))).toEqual({ ok: false, error: 'duplicate-id' });

    const badWord = JSON.parse(serializeMeadow(makeMeadow()));
    badWord.word = { text: 'аб', members: [999], bystanders: [] };
    expect(parseMeadow(JSON.stringify(badWord))).toEqual({ ok: false, error: 'word' });
  });
});

describe('сохранение в хранилище', () => {
  it('save/load восстанавливает полянку из localStorage-подобного хранилища', () => {
    const storage = fakeStorage();
    const model = makeMeadow();
    expect(saveMeadow(storage, model)).toBe(true);
    expect(storage.dump().has(STORAGE_KEY)).toBe(true);
    const loaded = loadMeadow(storage);
    expect(loaded.ok).toBe(true);
    expect(loaded.meadow.letters).toHaveLength(2);
  });

  it('пустое и повреждённое хранилище даёт ok:false, а не падение', () => {
    expect(loadMeadow(fakeStorage()).ok).toBe(false);
    const storage = fakeStorage();
    storage.setItem(STORAGE_KEY, 'сломано');
    expect(loadMeadow(storage).ok).toBe(false);
  });

  it('бросящее хранилище (private mode) обрабатывается мягко', () => {
    const throwing = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('denied'); },
    };
    expect(saveMeadow(throwing, makeMeadow())).toBe(false);
    expect(loadMeadow(throwing)).toEqual({ ok: false, error: 'storage' });
  });
});

describe('стек отмены', () => {
  it('undo возвращает последний снимок и опустошает стек', () => {
    const stack = createUndoStack();
    expect(stack.canUndo()).toBe(false);
    expect(stack.undo()).toBeNull();
    stack.push({ step: 1 });
    stack.push({ step: 2 });
    expect(stack.size()).toBe(2);
    expect(stack.undo()).toEqual({ step: 2 });
    expect(stack.undo()).toEqual({ step: 1 });
    expect(stack.canUndo()).toBe(false);
    expect(stack.undo()).toBeNull();
  });

  it('лимит вытесняет самые старые снимки', () => {
    const stack = createUndoStack(3);
    for (let i = 1; i <= 5; i += 1) stack.push({ i });
    expect(stack.size()).toBe(3);
    expect(stack.undo()).toEqual({ i: 5 });
    expect(stack.undo()).toEqual({ i: 4 });
    expect(stack.undo()).toEqual({ i: 3 });
    expect(stack.undo()).toBeNull();
  });

  it('clear опустошает стек', () => {
    const stack = createUndoStack();
    stack.push({ a: 1 });
    stack.clear();
    expect(stack.canUndo()).toBe(false);
  });
});

describe('закрепление и группы', () => {
  it('pin назначает общую группу, покой и снимает прогулки', () => {
    const records = [makeLetter(1, 'а', 0, 0), makeLetter(2, 'б', 1, 0), makeLetter(3, 'в', 5, 5)]
      .map(captureLetter);
    const result = pinLetters(records, [1, 2], 7);
    expect(result.groupId).toBe('g7');
    expect(result.groupSeq).toBe(8);
    const [a, b, c] = result.letters;
    expect(a.pinned).toBe(true);
    expect(b.pinned).toBe(true);
    expect(a.groupId).toBe('g7');
    expect(b.groupId).toBe('g7');
    expect(a.motion).toBe('idle');
    expect(a.autonomous).toBe(false);
    expect(c.pinned).toBe(false);
    expect(c.groupId).toBeNull();
    expect(c.motion).toBe('graze');
  });

  it('pin пустого выбора ничего не меняет', () => {
    const records = [makeLetter(1, 'а', 0, 0)].map(captureLetter);
    const result = pinLetters(records, [], 3);
    expect(result.groupId).toBeNull();
    expect(result.groupSeq).toBe(3);
    expect(result.letters[0].pinned).toBe(false);
  });

  it('освобождение части группы распадает её, чужая группа цела', () => {
    let records = [
      makeLetter(1, 'а', 0, 0), makeLetter(2, 'б', 1, 0),
      makeLetter(3, 'в', 4, 4), makeLetter(4, 'г', 5, 4),
    ].map(captureLetter);
    records = pinLetters(records, [1, 2], 1).letters;
    records = pinLetters(records, [3, 4], 2).letters;
    // Освобождаем одну букву первой группы — в ней остаётся одна, группа распадается.
    const result = unpinLetters(records, [1]);
    const byId = Object.fromEntries(result.letters.map((r) => [r.id, r]));
    expect(byId[1].pinned).toBe(false);
    expect(byId[1].groupId).toBeNull();
    expect(byId[1].motion).toBe('graze');
    expect(byId[1].autonomous).toBe(true);
    expect(byId[2].pinned).toBe(true);
    expect(byId[2].groupId).toBeNull();
    expect(byId[3].groupId).toBe('g2');
    expect(byId[4].groupId).toBe('g2');
  });

  it('освобождение всей группы снимает закрепление со всех', () => {
    let records = [makeLetter(1, 'а', 0, 0), makeLetter(2, 'б', 1, 0)].map(captureLetter);
    records = pinLetters(records, [1, 2], 1).letters;
    const result = unpinLetters(records, [1, 2]);
    expect(result.letters.every((r) => !r.pinned && r.groupId === null)).toBe(true);
  });

  it('освобождение участника слова сохраняет его в слове (без прогулки)', () => {
    const records = [makeLetter(1, 'а', 0, 0, { inWord: true, motion: 'idle', autonomous: false, pinned: true, groupId: 'g1' })]
      .map(captureLetter);
    const result = unpinLetters(records, [1]);
    expect(result.letters[0].pinned).toBe(false);
    expect(result.letters[0].inWord).toBe(true);
    expect(result.letters[0].motion).toBe('idle');
    expect(result.letters[0].autonomous).toBe(false);
  });
});

describe('перенос группы', () => {
  it('выбранные буквы смещаются жёстко, порядок и расстояния сохраняются', () => {
    const records = [
      makeLetter(1, 'а', 0, 0, { landSide: 1 }),
      makeLetter(2, 'б', 1.5, 0, { landSide: 1 }),
      makeLetter(3, 'в', -4, -4, { landSide: 1 }),
    ].map(captureLetter);
    const moved = moveLetters(records, [1, 2], 2, 1);
    expect(moved[0].x).toBeCloseTo(2, 5);
    expect(moved[0].z).toBeCloseTo(1, 5);
    expect(moved[1].x).toBeCloseTo(3.5, 5);
    expect(moved[1].z).toBeCloseTo(1, 5);
    expect(moved[1].x - moved[0].x).toBeCloseTo(1.5, 5);
    expect(moved[2].x).toBeCloseTo(-4, 5);
    expect(moved[2].z).toBeCloseTo(-4, 5);
  });

  it('перенос ограничен границами поля', () => {
    const records = [makeLetter(1, 'а', 9, 7, { landSide: 1 })].map(captureLetter);
    const moved = moveLetters(records, [1], 5, 5);
    expect(moved[0].x).toBeLessThanOrEqual(9.25);
    expect(moved[0].z).toBeLessThanOrEqual(7.1);
  });

  it('буква не пересекает реку: берег удерживает на своей стороне', () => {
    const left = [makeLetter(1, 'а', -7, 0, { landSide: -1 })].map(captureLetter);
    const movedLeft = moveLetters(left, [1], 5, 0);
    expect(movedLeft[0].x).toBeLessThan(-5);
    const right = [makeLetter(2, 'б', -3, 0, { landSide: 1 })].map(captureLetter);
    const movedRight = moveLetters(right, [1, 2], -5, 0);
    expect(movedRight[0].x).toBeGreaterThan(-5);
  });

  it('A05: обычный край поля — общее смещение ограничено, расстояние сохранено', () => {
    const records = [
      makeLetter(1, 'а', 8, 0, { landSide: 1 }),
      makeLetter(2, 'б', 9, 0, { landSide: 1 }),
    ].map(captureLetter);
    const moved = moveLetters(records, [1, 2], 2, 0);
    expect(moved[0].x).toBeCloseTo(8.25, 5);
    expect(moved[1].x).toBeCloseTo(9.25, 5);
    expect(moved[1].x - moved[0].x).toBeCloseTo(1, 5);
  });

  it('A05: угол поля — смещение ограничено по обеим осям, композиция цела', () => {
    const records = [
      makeLetter(1, 'а', 8, 6, { landSide: 1 }),
      makeLetter(2, 'б', 9, 7, { landSide: 1 }),
    ].map(captureLetter);
    const moved = moveLetters(records, [1, 2], 3, 3);
    expect(moved[0].x).toBeCloseTo(8.25, 5);
    expect(moved[0].z).toBeCloseTo(6.1, 5);
    expect(moved[1].x).toBeCloseTo(9.25, 5);
    expect(moved[1].z).toBeCloseTo(7.1, 5);
    expect(moved[1].x - moved[0].x).toBeCloseTo(1, 5);
    expect(moved[1].z - moved[0].z).toBeCloseTo(1, 5);
  });

  it('A05: берег + противоположный край — несовместимый перенос отклонён целиком', () => {
    const x1 = riverX(-2) + 0.88;
    const records = [
      makeLetter(1, 'а', x1, -2, { landSide: 1, pinned: true, groupId: 'g1' }),
      makeLetter(2, 'б', 9.25, -2, { landSide: 1, pinned: true, groupId: 'g1' }),
    ].map(captureLetter);
    const gap0 = records[1].x - records[0].x;
    expect(gap0).toBeCloseTo(14.02454902364674, 6);
    const moved = moveLetters(records, [1, 2], 0, 2);
    // Полный Z-сдвиг с нулевым X оставил бы первую букву за берегом; перенос
    // отклонён, группа на месте, взаимные координаты сохранены.
    expect(moved[0].x).toBeCloseTo(x1, 6);
    expect(moved[0].z).toBeCloseTo(-2, 6);
    expect(moved[1].x).toBeCloseTo(9.25, 6);
    expect(moved[1].z).toBeCloseTo(-2, 6);
    expect(moved[1].x - moved[0].x).toBeCloseTo(gap0, 6);
  });

  it('A05: любой перенос группы оставляет участников на берегу и в поле, расстояние цело', () => {
    const x1 = riverX(-2) + 0.88;
    const base = [
      makeLetter(1, 'а', x1, -2, { landSide: 1 }),
      makeLetter(2, 'б', 9.25, -2, { landSide: 1 }),
    ].map(captureLetter);
    const gap0 = base[1].x - base[0].x;
    for (const dx of [-3, 0, 1, 4]) {
      for (const dz of [-4, -1, 0, 1, 2, 5]) {
        const moved = moveLetters(base, [1, 2], dx, dz);
        expect(moved[1].x - moved[0].x).toBeCloseTo(gap0, 6);
        expect(moved[1].z - moved[0].z).toBeCloseTo(0, 6);
        for (const record of moved) {
          expect(record.x).toBeGreaterThanOrEqual(-FIELD_BOUNDS.x);
          expect(record.x).toBeLessThanOrEqual(FIELD_BOUNDS.x);
          expect(record.z).toBeGreaterThanOrEqual(-FIELD_BOUNDS.z);
          expect(record.z).toBeLessThanOrEqual(FIELD_BOUNDS.z);
          // Берег: результат уже допустим, последующий constrainToLand — no-op.
          expect(record.x).toBeGreaterThanOrEqual(riverX(record.z) + 0.88 - 1e-9);
        }
      }
    }
  });
});

describe('частичное редактирование слова и truthfulness «Собрано»', () => {
  const member = (id, char, line, column) => makeLetter(id, char, 0, 0, { inWord: true, wordLine: line, wordColumn: column });

  it('composeWordText собирает надпись из фактических участников по строке/колонке', () => {
    const members = [member(3, 'г', 0, 2), member(1, 'л', 0, 0), member(2, 'у', 0, 1)];
    expect(composeWordText(members)).toBe('луг');
  });

  it('после удаления буквы надпись показывает оставшийся состав, а не прежнюю фразу', () => {
    const members = [member(1, 'л', 0, 0), member(2, 'у', 0, 1), member(3, 'г', 0, 2)];
    const after = removeLetters(members, [2]);
    expect(composeWordText(after)).toBe('лг');
    expect(after).toHaveLength(2);
  });

  it('перестановка колонок меняет надпись', () => {
    const members = [member(1, 'л', 0, 1), member(2, 'у', 0, 0), member(3, 'г', 0, 2)];
    expect(composeWordText(members)).toBe('улг');
  });

  it('многострочное слово упорядочивается по строкам с разделителем строк', () => {
    const members = [member(4, 'м', 1, 0), member(1, 'л', 0, 0), member(5, 'и', 1, 1), member(2, 'у', 0, 1), member(6, 'р', 1, 2), member(3, 'г', 0, 2)];
    expect(composeWordText(members)).toBe('луг\nмир');
  });

  it('pruneWord убирает удалённых из участников и зрителей, сохраняя остальных', () => {
    const word = { text: 'луг', members: [1, 2, 3], bystanders: [4, 5] };
    const pruned = pruneWord(word, [2, 5]);
    expect(pruned.members).toEqual([1, 3]);
    expect(pruned.bystanders).toEqual([4]);
    expect(pruned.active).toBe(true);
    expect(pruned.text).toBe('луг');
  });

  it('pruneWord деактивирует сборку, когда участников не осталось', () => {
    const word = { text: 'луг', members: [1], bystanders: [4] };
    const pruned = pruneWord(word, [1]);
    expect(pruned.members).toEqual([]);
    expect(pruned.active).toBe(false);
    expect(pruned.bystanders).toEqual([4]);
  });

  it('«Разойтись» освобождает участников, но не трогает закреплённые', () => {
    const records = [
      makeLetter(1, 'л', 0, 0, { inWord: true }),
      makeLetter(2, 'у', 1, 0, { inWord: true }),
      makeLetter(3, 'г', 2, 0, { inWord: true, pinned: true, groupId: 'g1' }),
      makeLetter(4, 'а', 4, 4, { pinned: true, groupId: 'g2' }),
      makeLetter(5, 'б', 5, 5),
    ].map(captureLetter);
    const word = { text: 'луг', members: [1, 2, 3], bystanders: [4, 5] };
    const ids = disperseParticipantIds(word, records);
    expect(ids.sort()).toEqual([1, 2, 5]);
    expect(ids).not.toContain(3);
    expect(ids).not.toContain(4);
  });

  it('закреплённая буква не recruтируется в слово', () => {
    expect(canJoinWord(captureLetter(makeLetter(1, 'а', 0, 0)))).toBe(true);
    expect(canJoinWord(captureLetter(makeLetter(2, 'б', 0, 0, { pinned: true })))).toBe(false);
  });
});

describe('captureLetter', () => {
  it('снимает живую букву в plain-запись с характером и группой', () => {
    const letter = makeLetter(9, 'я', -1.5, 2.5, { pinned: true, groupId: 'g3', motion: 'idle', autonomous: false });
    letter.root.rotation.y = 2.2;
    const record = captureLetter(letter);
    expect(record).toMatchObject({
      id: 9, char: 'я', x: -1.5, z: 2.5, heading: 2.2, scale: 0.9,
      motion: 'idle', autonomous: false, pinned: true, groupId: 'g3', personality: 'curious',
    });
  });
});
