import { describe, expect, it } from 'vitest';
import { ALPHABETS, alphabetChars, getAlphabet, getInitialLetters } from '../../src/alphabets.js';
import { INITIAL_LETTERS } from '../../src/config.js';
import { normalizeWord } from '../../src/words.js';

describe('алфавиты', () => {
  it('содержит ровно три алфавита: ru, en, el', () => {
    expect(Object.keys(ALPHABETS).sort()).toEqual(['el', 'en', 'ru']);
  });

  it('русский алфавит — 33 буквы, включая ё', () => {
    expect([...ALPHABETS.ru.letters]).toHaveLength(33);
    expect(ALPHABETS.ru.letters).toContain('ё');
  });

  it('английский алфавит — 26 букв', () => {
    expect([...ALPHABETS.en.letters]).toHaveLength(26);
  });

  it('греческий алфавит — 24 буквы', () => {
    expect([...ALPHABETS.el.letters]).toHaveLength(24);
  });

  it('getAlphabet возвращает русский для неизвестного id', () => {
    expect(getAlphabet('xx')).toBe(ALPHABETS.ru);
    expect(getAlphabet(undefined)).toBe(ALPHABETS.ru);
  });

  it('стартовый набор — 11 букв выбранного алфавита с позициями из config', () => {
    for (const id of ['ru', 'en', 'el']) {
      const initial = getInitialLetters(id);
      expect(initial).toHaveLength(11);
      const chars = [...ALPHABETS[id].letters];
      initial.forEach((item, index) => {
        expect(item.char).toBe(chars[index]);
        expect(item.x).toBe(INITIAL_LETTERS[index].x);
        expect(item.z).toBe(INITIAL_LETTERS[index].z);
        expect(item.color).toBe(INITIAL_LETTERS[index].color);
      });
    }
  });

  it('готовые слова каждого алфавита проходят проверку ввода', () => {
    for (const id of ['ru', 'en', 'el']) {
      expect(ALPHABETS[id].presets.length).toBeGreaterThan(0);
      for (const word of ALPHABETS[id].presets) {
        const { error } = normalizeWord(word, id);
        expect(error, `пресет «${word}» (${id})`).toBe('');
      }
    }
  });
});

describe('normalizeWord — границы ввода', () => {
  it('принимает слово из двух букв', () => {
    expect(normalizeWord('аб', 'ru')).toEqual({ word: 'аб', error: '' });
  });

  it('принимает ровно 24 буквы (два слова по 12)', () => {
    const word = `${'а'.repeat(12)} ${'б'.repeat(12)}`;
    expect(normalizeWord(word, 'ru').error).toBe('');
  });

  it('отклоняет больше 24 букв', () => {
    const word = `${'а'.repeat(9)} ${'б'.repeat(9)} ${'в'.repeat(9)}`;
    expect(normalizeWord(word, 'ru').error).toBe('Можно собрать не больше 24 букв.');
  });

  it('отклоняет пустой ввод и одну букву', () => {
    expect(normalizeWord('', 'ru').error).toBe('Введите хотя бы две буквы.');
    expect(normalizeWord('а', 'ru').error).toBe('Введите хотя бы две буквы.');
  });

  it('принимает 6 слов и отклоняет 7', () => {
    const six = 'аб вг де ёж зи ик';
    expect(normalizeWord(six, 'ru').error).toBe('');
    expect(normalizeWord(`${six} йл`, 'ru').error).toBe('Можно собрать не больше 6 слов.');
  });

  it('принимает 3 строки и отклоняет 4', () => {
    expect(normalizeWord('аб\nвг\nде', 'ru').error).toBe('');
    expect(normalizeWord('аб\nвг\nде\nёж', 'ru').error).toBe('Можно собрать не больше 3 строк.');
  });

  it('отклоняет слово длиннее 12 букв', () => {
    expect(normalizeWord('а'.repeat(13), 'ru').error).toBe('Каждое слово должно быть не длиннее 12 букв.');
  });

  it('отклоняет буквы чужого алфавита, цифры и знаки', () => {
    expect(normalizeWord('lug', 'ru').error).toContain('только буквы');
    expect(normalizeWord('луг1', 'ru').error).toContain('только буквы');
    expect(normalizeWord('луг!', 'ru').error).toContain('только буквы');
    expect(normalizeWord('луг', 'en').error).toContain('только буквы');
  });

  it('нормализует регистр, пробелы и переносы строк', () => {
    expect(normalizeWord('  ЛУГ  \r\n  МИР ', 'ru')).toEqual({ word: 'луг\nмир', error: '' });
    expect(normalizeWord('тихий   луг', 'ru')).toEqual({ word: 'тихий луг', error: '' });
  });

  it('греческий ввод проверяется по греческому алфавиту', () => {
    expect(normalizeWord('λιβάδι', 'el').error).toBe('');
    expect(normalizeWord('луг', 'el').error).toContain('только буквы');
  });
});

describe('alphabetChars — единый набор допустимых символов (A01)', () => {
  it('набор в точности совпадает с charClass ввода для каждого алфавита', () => {
    for (const id of ['ru', 'en', 'el']) {
      const chars = alphabetChars(id);
      const re = new RegExp(`^[${ALPHABETS[id].charClass}]$`);
      for (let cp = 0; cp <= 0x0500; cp += 1) {
        const ch = String.fromCodePoint(cp);
        expect(chars.has(ch), `U+${cp.toString(16)} (${id})`).toBe(re.test(ch));
      }
    }
  });

  it('греческий набор включает ударные, диерезис и конечную сигму ς', () => {
    const chars = alphabetChars('el');
    for (const ch of 'άέήίόύώϊϋΐΰς') expect(chars.has(ch), ch).toBe(true);
    expect(chars.has('σ')).toBe(true);
    expect(chars.size).toBeGreaterThan([...ALPHABETS.el.letters].length);
  });

  it('базовые буквы входят в набор; символы чужого алфавита — нет', () => {
    for (const id of ['ru', 'en', 'el']) {
      for (const ch of ALPHABETS[id].letters) expect(alphabetChars(id).has(ch)).toBe(true);
    }
    expect(alphabetChars('ru').has('z')).toBe(false);
    expect(alphabetChars('en').has('а')).toBe(false);
    expect(alphabetChars('el').has('а')).toBe(false);
  });

  it('неизвестный алфавит использует русский набор (как getAlphabet)', () => {
    expect(alphabetChars('xx')).toBe(alphabetChars('ru'));
  });
});
