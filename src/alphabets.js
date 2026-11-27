import { INITIAL_LETTERS } from './config.js';

export const ALPHABETS = {
  ru: {
    name: 'Русский',
    nativeName: 'Русский',
    letters: 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя',
    countLabel: '33 буквы',
    charClass: 'а-яё',
    placeholder: 'например, солнце и тишина',
    presets: ['дом', 'мяч', 'буква', 'трава', 'река', 'луг', 'мир', 'тишина', 'тихий луг', 'мир букв', 'буквы на лугу'],
  },
  en: {
    name: 'Английский',
    nativeName: 'English',
    letters: 'abcdefghijklmnopqrstuvwxyz',
    countLabel: '26 букв',
    charClass: 'a-z',
    placeholder: 'например, letters and peace',
    presets: ['home', 'ball', 'letter', 'grass', 'river', 'meadow', 'peace', 'quiet', 'little meadow', 'letter world', 'letters at rest'],
  },
  el: {
    name: 'Греческий',
    nativeName: 'Ελληνικά',
    letters: 'αβγδεζηθικλμνξοπρστυφχψω',
    countLabel: '24 буквы',
    charClass: 'α-ωάέήίόύώϊϋΐΰ',
    placeholder: 'π.χ. γράμματα και ειρήνη',
    presets: ['σπίτι', 'μπάλα', 'γράμμα', 'λόγος', 'ειρήνη', 'φύση', 'νερό', 'λιβάδι', 'μικρό λιβάδι', 'κόσμος γραμμάτων', 'γράμματα στη φύση'],
  },
};

export function getAlphabet(id) {
  return ALPHABETS[id] || ALPHABETS.ru;
}

// Единый набор допустимых символов: базовые буквы плюс всё, что пропускает
// charClass (греческие ударные, конечная сигма ς). Выводится из того же
// charClass, что и проверка ввода, поэтому создание и восстановление не могут
// разойтись с вводом (A01).
const charsCache = new Map();

export function alphabetChars(id) {
  const alphabet = getAlphabet(id);
  if (charsCache.has(alphabet)) return charsCache.get(alphabet);
  const chars = new Set([...alphabet.letters]);
  const pattern = alphabet.charClass;
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i + 1] === '-' && i + 2 < pattern.length) {
      const from = pattern.codePointAt(i);
      const to = pattern.codePointAt(i + 2);
      for (let code = from; code <= to; code += 1) chars.add(String.fromCodePoint(code));
      i += 2;
    } else {
      chars.add(pattern[i]);
    }
  }
  charsCache.set(alphabet, chars);
  return chars;
}

export function getInitialLetters(id) {
  const characters = [...getAlphabet(id).letters];
  return INITIAL_LETTERS.map((item, index) => ({ ...item, char: characters[index] }));
}
