import { describe, expect, it } from 'vitest';
import { ALPHABETS } from '../../src/alphabets.js';
import { GROUND_Y, riverX } from '../../src/config.js';
import { MAX_SCENE_LETTERS } from '../../src/letter.js';
import {
  captureLetter,
  captureMeadow,
  composeWordText,
  moveLetters,
  parseMeadow,
  removeLetters,
  serializeMeadow,
} from '../../src/state.js';
import { createWordLayout, startLetterTransition, updateWordTransitions } from '../../src/words.js';

// Регрессии на сценарии ревью A01–A06 (очереди 1–2): сохранность сцен и
// целостность композиций. Проверяются реальные модули модели без WebGL.

function liveLetter(id, char, x, z, overrides = {}) {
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
    wordIndex: null,
    wordColumn: null,
    circleTarget: null,
    wordTransition: null,
    root: {
      position: {
        x,
        y: GROUND_Y,
        z,
        set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; },
      },
      scale: { x: 0.9, setScalar(value) { this.x = value; } },
      rotation: { y: 0.4 },
    },
    setMotion(motion) { this.motion = motion; },
    ...overrides,
  };
}

function wordLetters(phrase, overrides = {}) {
  return createWordLayout(phrase).map((slot, index) => liveLetter(index + 1, slot.char, slot.x, slot.z, {
    inWord: true,
    wordLine: slot.line,
    wordIndex: slot.wordIndex,
    wordColumn: slot.column,
    motion: 'idle',
    autonomous: false,
    ...overrides,
  }));
}

function roundtrip(model) {
  return parseMeadow(serializeMeadow(model));
}

describe('A01: единый набор символов — готовые слова всех алфавитов восстанавливаются', () => {
  it('каждый пресет каждого алфавита проходит capture→serialize→parse ok', () => {
    for (const id of ['ru', 'en', 'el']) {
      for (const word of ALPHABETS[id].presets) {
        const letters = wordLetters(word);
        const model = captureMeadow({
          alphabet: id,
          letters,
          word: { text: word, members: new Set(letters), bystanders: new Set() },
        });
        const parsed = roundtrip(model);
        expect(parsed.ok, `пресет «${word}» (${id})`).toBe(true);
        expect(parsed.meadow.letters.map((l) => l.char).join('')).toBe(letters.map((l) => l.char).join(''));
      }
    }
  });

  it('явно γράμμα / λόγος / νερό / κόσμος восстанавливаются, а не отклоняются', () => {
    for (const word of ['γράμμα', 'λόγος', 'νερό', 'κόσμος']) {
      const letters = wordLetters(word);
      const model = captureMeadow({
        alphabet: 'el',
        letters,
        word: { text: word, members: new Set(letters), bystanders: new Set() },
      });
      const parsed = roundtrip(model);
      expect(parsed.ok, `«${word}»`).toBe(true);
      expect(parsed.meadow.word.text).toBe(word);
    }
  });

  it('символ вне набора алфавита по-прежнему отклоняется', () => {
    const model = captureMeadow({ alphabet: 'el', letters: [liveLetter(1, 'а', 0, 0)] });
    expect(roundtrip(model)).toEqual({ ok: false, error: 'letter' });
  });
});

describe('A02: общий лимит букв и детерминированная миграция oversized-сохранений', () => {
  const rawRecord = (id, char = 'а') => captureLetter(liveLetter(id, char, 0, 0));

  it('запись oversized-модели усечает до лимита сцены и остаётся parseable', () => {
    const letters = Array.from({ length: MAX_SCENE_LETTERS + 24 }, (_, i) => liveLetter(i + 1, 'а', 0, 0));
    const parsed = roundtrip(captureMeadow({ alphabet: 'ru', letters }));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.letters).toHaveLength(MAX_SCENE_LETTERS);
  });

  it('старое oversized-сохранение (132 буквы) мигрирует усечением, а не отказом', () => {
    const data = {
      schemaVersion: 3,
      arena: 'meadow',
      alphabet: 'ru',
      groupSeq: 1,
      letters: Array.from({ length: 132 }, (_, i) => rawRecord(i + 1)),
      objects: [],
      word: null,
      settings: { paused: false },
      camera: null,
    };
    const parsed = parseMeadow(JSON.stringify(data));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.letters).toHaveLength(MAX_SCENE_LETTERS);
    expect(parsed.meadow.letters[0].id).toBe(1);
    expect(parsed.meadow.letters[MAX_SCENE_LETTERS - 1].id).toBe(MAX_SCENE_LETTERS);
  });

  it('усечение убирает из слова только удалённых участников, остальные целы', () => {
    const letters = Array.from({ length: MAX_SCENE_LETTERS + 10 }, (_, i) => liveLetter(i + 1, 'а', 0, 0));
    const model = captureMeadow({
      alphabet: 'ru',
      letters,
      word: { text: 'аа', members: new Set([letters[0], letters[MAX_SCENE_LETTERS + 4]]), bystanders: new Set() },
    });
    const parsed = roundtrip(model);
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.word.members).toEqual([1]);
  });

  it('ровно лимит проходит без усечения; сохранение всегда parseable', () => {
    const letters = Array.from({ length: MAX_SCENE_LETTERS }, (_, i) => liveLetter(i + 1, 'а', 0, 0));
    const parsed = roundtrip(captureMeadow({ alphabet: 'ru', letters }));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.letters).toHaveLength(MAX_SCENE_LETTERS);
  });

  it('старая запись без wordIndex принимается (поле появилось позже)', () => {
    const record = rawRecord(1, 'л');
    delete record.wordIndex;
    const data = {
      schemaVersion: 3, arena: 'meadow', alphabet: 'ru', groupSeq: 1,
      letters: [record], objects: [], word: null, settings: { paused: false }, camera: null,
    };
    const parsed = parseMeadow(JSON.stringify(data));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.letters[0].wordIndex).toBeNull();
  });
});

describe('A03: снимок в середине сборки хранит конечную композицию', () => {
  it('captureLetter с активным переходом пишет цель, а не промежуточную точку', () => {
    const letter = liveLetter(1, 'л', -3, -3, { wordLine: 0, wordIndex: 0, wordColumn: 0 });
    const target = {
      x: 1, y: GROUND_Y, z: 2, scale: 0.8, heading: 0.58,
      motion: 'idle', autonomous: false, inWord: true,
    };
    startLetterTransition(letter, target, 10, 0, false);
    updateWordTransitions([letter], 10.35);
    expect(letter.wordTransition).not.toBeNull();
    expect(letter.root.position.x).not.toBeCloseTo(1, 2);

    const record = captureLetter(letter);
    expect(record.x).toBeCloseTo(1, 5);
    expect(record.z).toBeCloseTo(2, 5);
    expect(record.scale).toBeCloseTo(0.8, 5);
    expect(record.heading).toBeCloseTo(0.58, 5);
    expect(record.inWord).toBe(true);
    expect(record.motion).toBe('idle');
    expect(record.autonomous).toBe(false);
  });

  it('roundtrip середины сборки «луг» даёт законченную композицию, не разбросанные idle-буквы', () => {
    const slots = createWordLayout('луг');
    const letters = slots.map((slot, i) => liveLetter(i + 1, slot.char, -3 + i, -3, {
      wordLine: slot.line, wordIndex: slot.wordIndex, wordColumn: slot.column,
    }));
    letters.forEach((letter, i) => startLetterTransition(letter, slots[i], 10, i, false));
    updateWordTransitions(letters, 10.35);
    expect(letters.some((l) => l.wordTransition)).toBe(true);

    const model = captureMeadow({
      alphabet: 'ru',
      letters,
      word: { text: 'луг', members: new Set(letters), bystanders: new Set() },
    });
    const parsed = roundtrip(model);
    expect(parsed.ok).toBe(true);
    parsed.meadow.letters.forEach((record, i) => {
      expect(record.inWord).toBe(true);
      expect(record.autonomous).toBe(false);
      expect(record.x).toBeCloseTo(slots[i].x, 5);
      expect(record.z).toBeCloseTo(slots[i].z, 5);
    });
    expect(composeWordText(parsed.meadow.letters)).toBe('луг');
  });

  it('без перехода снимок хранит текущее место (поведение не изменилось)', () => {
    const letter = liveLetter(1, 'а', -2.5, 3.5);
    const record = captureLetter(letter);
    expect(record.x).toBeCloseTo(-2.5, 5);
    expect(record.z).toBeCloseTo(3.5, 5);
  });
});

describe('A05: перенос группы к краю сохраняет расстояния между буквами', () => {
  const rec = (id, x, z, landSide = 1) => captureLetter(liveLetter(id, 'а', x, z, { landSide }));

  it('у края поля: общее смещение группы, расстояние неизменно', () => {
    const records = [rec(1, 8, 0), rec(2, 9, 0)];
    const moved = moveLetters(records, [1, 2], 2, 0);
    expect(moved[0].x).toBeCloseTo(8.25, 5);
    expect(moved[1].x).toBeCloseTo(9.25, 5);
    expect(moved[1].x - moved[0].x).toBeCloseTo(1, 5);
  });

  it('у берега реки: смещение ограничено ближним участником, расстояние неизменно', () => {
    const records = [rec(1, -3, 0), rec(2, -2, 0)];
    const moved = moveLetters(records, [1, 2], -5, 0);
    expect(moved[1].x - moved[0].x).toBeCloseTo(1, 5);
    const bank = riverX(0) + 0.88;
    expect(moved[0].x).toBeGreaterThanOrEqual(bank - 1e-9);
    expect(moved[1].x).toBeGreaterThanOrEqual(bank - 1e-9);
  });

  it('у края по z расстояние сохраняется, группа не выходит за поле', () => {
    const records = [rec(1, 0, 6.5), rec(2, 0, 7.0)];
    const moved = moveLetters(records, [1, 2], 0, 3);
    expect(moved[1].z - moved[0].z).toBeCloseTo(0.5, 5);
    expect(moved[1].z).toBeLessThanOrEqual(7.1);
    expect(moved[0].z).toBeLessThanOrEqual(7.1);
  });

  it('диагональный перенос к углу сохраняет оба расстояния', () => {
    const records = [rec(1, 8, 6), rec(2, 9, 7)];
    const moved = moveLetters(records, [1, 2], 4, 4);
    expect(moved[1].x - moved[0].x).toBeCloseTo(1, 5);
    expect(moved[1].z - moved[0].z).toBeCloseTo(1, 5);
    expect(moved[1].x).toBeLessThanOrEqual(9.25);
    expect(moved[1].z).toBeLessThanOrEqual(7.1);
  });
});

describe('A06: порядок многословной фразы сохраняется при restore и правке', () => {
  it('«мир букв» и «тихий луг» собираются в правильном порядке чтения с границами слов', () => {
    expect(composeWordText(wordLetters('мир букв'))).toBe('мир букв');
    expect(composeWordText(wordLetters('тихий луг'))).toBe('тихий луг');
  });

  it('порядок и границы сохраняются после roundtrip (восстановление сцены)', () => {
    // «буквы на лугу» раскладка переносит на две строки, поэтому граница строк — перенос.
    const expectedByPhrase = {
      'мир букв': 'мир букв',
      'тихий луг': 'тихий луг',
      'буквы на лугу': 'буквы\nна лугу',
    };
    for (const [phrase, expected] of Object.entries(expectedByPhrase)) {
      const letters = wordLetters(phrase);
      const model = captureMeadow({
        alphabet: 'ru',
        letters,
        word: { text: phrase, members: new Set(letters), bystanders: new Set() },
      });
      const parsed = roundtrip(model);
      expect(parsed.ok).toBe(true);
      expect(composeWordText(parsed.meadow.letters)).toBe(expected);
    }
  });

  it('после удаления одной буквы порядок и границы оставшихся участников верны', () => {
    const letters = wordLetters('мир букв').map(captureLetter);
    const removed = letters.find((l) => l.char === 'б');
    const after = removeLetters(letters, [removed.id]);
    expect(composeWordText(after)).toBe('мир укв');
  });

  it('многострочная фраза упорядочивается по строкам, словам и колонкам', () => {
    const letters = wordLetters('луг\nмир букв');
    expect(composeWordText(letters)).toBe('луг\nмир букв');
  });
});

// Старое сохранение v3 без wordIndex: поле появилось позже, поэтому в записи
// остаются только wordLine и wordColumn. word.text хранит исходную фразу (даже
// если участники удалены). Миграция должна восстановить порядок и границы слов.
function oldV3Save(phrase, removedChars = []) {
  let records = wordLetters(phrase).map(captureLetter);
  for (const char of removedChars) {
    const target = records.find((record) => record.char === char);
    if (target) records = removeLetters(records, [target.id]);
  }
  const model = {
    arena: 'meadow', alphabet: 'ru', groupSeq: 1,
    letters: records, objects: [],
    word: { text: phrase, members: records.map((record) => record.id), bystanders: [] },
    settings: { paused: false }, camera: null,
  };
  const data = JSON.parse(serializeMeadow(model));
  for (const letter of data.letters) delete letter.wordIndex;
  return JSON.stringify(data);
}

describe('A06: миграция старых сохранений без wordIndex восстанавливает порядок и границы', () => {
  it('старая v3 «мир букв» и «тихий луг» читаются верно, индекс слова восстановлен', () => {
    for (const [phrase, expected] of [['мир букв', 'мир букв'], ['тихий луг', 'тихий луг']]) {
      const parsed = parseMeadow(oldV3Save(phrase));
      expect(parsed.ok, `«${phrase}»`).toBe(true);
      expect(composeWordText(parsed.meadow.letters)).toBe(expected);
      expect(parsed.meadow.letters.every((letter) => Number.isInteger(letter.wordIndex))).toBe(true);
    }
    const mir = parseMeadow(oldV3Save('мир букв')).meadow.letters;
    const indexByChar = Object.fromEntries(mir.map((letter) => [letter.char, letter.wordIndex]));
    expect(indexByChar).toEqual({ м: 0, и: 0, р: 0, б: 1, у: 1, к: 1, в: 1 });
  });

  it('старая v3 с удалённым участником: подпись без возвращённого символа', () => {
    const parsed = parseMeadow(oldV3Save('мир букв', ['б']));
    expect(parsed.ok).toBe(true);
    expect(composeWordText(parsed.meadow.letters)).toBe('мир укв');
  });

  it('повторяющиеся буквы: границы слов верны и после удаления первого «а» в «ма ма»', () => {
    expect(composeWordText(parseMeadow(oldV3Save('ма ма')).meadow.letters)).toBe('ма ма');
    const parsed = parseMeadow(oldV3Save('ма ма', ['а']));
    expect(parsed.ok).toBe(true);
    expect(composeWordText(parsed.meadow.letters)).toBe('м ма');
  });

  it('несколько строк и автоперенос длинной фразы мигрируют без перемешивания', () => {
    expect(composeWordText(parseMeadow(oldV3Save('луг\nмир букв')).meadow.letters)).toBe('луг\nмир букв');
    expect(composeWordText(parseMeadow(oldV3Save('буквы на лугу')).meadow.letters)).toBe('буквы\nна лугу');
  });

  it('сохранение и повторное восстановление после миграции сохраняют порядок', () => {
    const first = parseMeadow(oldV3Save('мир букв', ['б']));
    expect(first.ok).toBe(true);
    const resaved = serializeMeadow(first.meadow);
    const second = parseMeadow(resaved);
    expect(second.ok).toBe(true);
    expect(composeWordText(second.meadow.letters)).toBe('мир укв');
    expect(second.meadow.letters.every((letter) => Number.isInteger(letter.wordIndex))).toBe(true);
    const third = parseMeadow(serializeMeadow(second.meadow));
    expect(composeWordText(third.meadow.letters)).toBe('мир укв');
  });

  it('частичное удаление нескольких участников разных слов сохраняет границы', () => {
    const parsed = parseMeadow(oldV3Save('мир букв', ['и', 'к']));
    expect(parsed.ok).toBe(true);
    expect(composeWordText(parsed.meadow.letters)).toBe('мр був');
  });
});


describe('Жилец домика сохраняется по экземпляру буквы', () => {
  const letters = [liveLetter(4, 'м', 0, 0), liveLetter(7, 'м', 2, 0)];

  it('различает две одинаковые буквы, свободный дом и старую сцену', () => {
    for (const residentId of [7, null, undefined]) {
      const model = captureMeadow({ alphabet: 'ru', letters, residentId });
      expect(roundtrip(model).meadow.residentId).toBe(residentId);
    }
  });

  it('каждая арена хранит своего жильца, пропавшая буква освобождает дом', () => {
    for (const arena of ['meadow', 'forest', 'beach', 'snow']) {
      expect(roundtrip(captureMeadow({ arena, alphabet: 'ru', letters, residentId: 7 })).meadow.residentId).toBe(7);
      expect(roundtrip(captureMeadow({ arena, alphabet: 'ru', letters, residentId: 99 })).meadow.residentId).toBeNull();
      expect(roundtrip(captureMeadow({ arena, alphabet: 'ru', letters })).meadow.residentId).toBeUndefined();
    }
  });
});
