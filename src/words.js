import { GROUND_Y } from './config.js';
import { getAlphabet } from './alphabets.js';
export const WORD_COLORS = [
  0xe98978, 0x6c9fc4, 0xe5b956, 0xa68abb, 0x77ad91,
  0xdb8fa4, 0xd99b62, 0x5f9f9a, 0x929dcc, 0xc77d6c,
];

export function normalizeWord(raw, alphabetId = 'ru') {
  const alphabet = getAlphabet(alphabetId);
  const letterPattern = new RegExp(`[${alphabet.charClass}]`, 'g');
  const validPattern = new RegExp(`^[${alphabet.charClass} \\n]+$`);
  const word = String(raw || '')
    .toLowerCase()
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim().replace(/ +/g, ' '))
    .filter(Boolean)
    .join('\n');
  const letterCount = (word.match(letterPattern) || []).length;
  if (!word) return { word, error: 'Введите хотя бы две буквы.' };
  if (!validPattern.test(word)) {
    return { word, error: 'Используйте только буквы выбранного алфавита, пробелы и переносы строк.' };
  }
  if (letterCount < 2) return { word, error: 'Введите хотя бы две буквы.' };
  if (letterCount > 24) return { word, error: 'Можно собрать не больше 24 букв.' };
  const lines = word.split('\n');
  if (lines.length > 3) return { word, error: 'Можно собрать не больше 3 строк.' };
  const words = word.split(/\s+/).filter(Boolean);
  if (words.length > 6) return { word, error: 'Можно собрать не больше 6 слов.' };
  if (words.some((item) => item.length > 12)) {
    return { word, error: 'Каждое слово должно быть не длиннее 12 букв.' };
  }
  return { word, error: '' };
}

function lineUnits(line) {
  const words = line.split(' ');
  const letters = words.reduce((sum, item) => sum + item.length, 0);
  return Math.max(0, letters - 1 + (words.length - 1) * 0.9);
}

function balancedLines(words) {
  const totalLetters = words.reduce((sum, item) => sum + item.length, 0);
  if (words.length <= 2 && totalLetters <= 12) return [words.join(' ')];
  let best = null;
  for (let split = 1; split < words.length; split++) {
    const first = words.slice(0, split).join(' ');
    const second = words.slice(split).join(' ');
    const firstUnits = lineUnits(first);
    const secondUnits = lineUnits(second);
    const score = Math.max(firstUnits, secondUnits) + Math.abs(firstUnits - secondUnits) * 2;
    if (!best || score < best.score) best = { lines: [first, second], score };
  }
  return best.lines;
}

function phraseLines(phrase) {
  const explicit = phrase.split('\n');
  if (explicit.length > 1) return explicit;
  return balancedLines(phrase.split(' '));
}

export function createWordLayout(phrase) {
  const lines = phraseLines(phrase);
  const maxUnits = Math.max(1, ...lines.map(lineUnits));
  const spacing = Math.min(1.08, 10 / maxUnits);
  const scale = Math.min(0.84, spacing * 0.78);
  const facing = 0.58;
  const slots = [];

  lines.forEach((line, lineIndex) => {
    const words = line.split(' ');
    const width = lineUnits(line);
    const vertical = (lineIndex - (lines.length - 1) / 2) * 1.65;
    let cursor = 0;
    words.forEach((item, wordIndex) => {
      [...item].forEach((char, column) => {
        const horizontal = (cursor - width / 2) * spacing;
        slots.push({
          char,
          line: lineIndex,
          column,
          wordIndex,
          x: 0.8 + horizontal * Math.cos(facing) + vertical * Math.sin(facing),
          y: GROUND_Y,
          z: 0.8 - horizontal * Math.sin(facing) + vertical * Math.cos(facing),
          scale,
          heading: facing,
          motion: 'idle',
          autonomous: false,
          inWord: true,
        });
        cursor += 1;
      });
      if (wordIndex < words.length - 1) cursor += 0.9;
    });
  });
  return slots;
}

export const audienceCenter = { x: 0.9, z: 0.8 };

export function bystanderTarget(index, total) {
  const angle = -Math.PI / 2 + index / Math.max(1, total) * Math.PI * 2;
  const radius = 4.65;
  return {
    x: audienceCenter.x + Math.cos(angle) * radius,
    y: GROUND_Y,
    z: audienceCenter.z + Math.sin(angle) * radius,
    scale: 0.68,
    heading: Math.atan2(-Math.cos(angle), -Math.sin(angle)),
    motion: index % 3 === 0 ? 'idle' : 'graze',
    autonomous: false,
    inWord: false,
    circle: true,
  };
}

export function scatterTarget(index) {
  const angle = index * 2.399963 + 0.35;
  const ring = 2.1 + (index % 3) * 0.45;
  return {
    x: 0.1 + Math.cos(angle) * ring,
    y: GROUND_Y,
    z: Math.sin(angle) * (3.4 + (index % 2) * 0.8),
    scale: 0.9,
    heading: angle + Math.PI / 2,
    motion: index % 3 === 0 ? 'walk' : 'graze',
    autonomous: true,
    inWord: false,
  };
}

export function startLetterTransition(letter, target, time, index, reducedMotion) {
  letter.autonomous = false;
  letter.inWord = false;
  letter.circleTarget = null;
  // Переход сборки/разгона отменяет танец буквы (H1): место ведёт переход.
  letter.danceState = null;
  letter.danceHome = null;
  letter.dancePose = null;
  letter.setMotion('idle', false, false);
  letter.wordTransition = {
    startTime: time,
    delay: reducedMotion ? 0 : index * 0.055,
    duration: reducedMotion ? 0 : 1.15,
    from: {
      x: letter.root.position.x,
      y: letter.root.position.y,
      z: letter.root.position.z,
      scale: letter.root.scale.x,
      heading: letter.root.rotation.y,
    },
    target,
  };
}

function lerpAngle(from, to, amount) {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * amount;
}

export function updateWordTransitions(letters, time) {
  for (const letter of letters) {
    const transition = letter.wordTransition;
    if (!transition) continue;
    // Закреплённая буква не участвует в переходах: её место и порядок неприкосновенны.
    if (letter.pinned) {
      letter.wordTransition = null;
      continue;
    }
    const { from, target } = transition;
    const raw = transition.duration === 0
      ? 1
      : (time - transition.startTime - transition.delay) / transition.duration;
    if (raw < 0) continue;
    const amount = Math.min(1, raw);
    const eased = 1 - Math.pow(1 - amount, 3);
    letter.root.position.set(
      from.x + (target.x - from.x) * eased,
      from.y + (target.y - from.y) * eased,
      from.z + (target.z - from.z) * eased,
    );
    letter.root.scale.setScalar(from.scale + (target.scale - from.scale) * eased);
    letter.root.rotation.y = lerpAngle(from.heading, target.heading, eased);
    if (amount < 1) continue;

    letter.root.position.set(target.x, target.y, target.z);
    letter.root.scale.setScalar(target.scale);
    letter.root.rotation.y = target.heading;
    letter.wordTransition = null;
    letter.inWord = target.inWord;
    letter.circleTarget = target.circle ? { x: target.x, z: target.z } : null;
    letter.setMotion(target.motion, true, false);
    letter.autonomous = target.autonomous;
    letter.behaviorCountdown = 2.5 + (letter.id % 4) * 0.8;
  }
}
