import { validBonds } from './society.js';
import { ALPHABETS, alphabetChars } from './alphabets.js';
import { riverX } from './config.js';
import { SEA_BANK, seaX } from './beach.js';
import { ARENA_IDS, DEFAULT_ARENA, FIELD_BOUNDS } from './arenas.js';
import { MAX_SCENE_LETTERS } from './letter.js';
import { resolveObject } from './objects.js';
import { SKIN_IDS } from './skins.js';
import { audienceCenter, createWordLayout } from './words.js';
import { normalizeSoundSettings } from './audio-core.js';

// Чистая модель полянки: сериализация, отмена, закрепление/группы и правка слова.
// Модуль не зависит от THREE и DOM, поэтому проверяется unit-тестами в node.

// Версия 5 добавляет настройки звука (D1): settings.sound {sfx, music, voice,
// volume} с дефолтами концепции (эффекты ВКЛ тихо, музыка/голос ВЫКЛ).
// Версия 4 добавляет облик букв сцены (C3): skin — выбранный override,
// null/отсутствие — авто-дефолт арены. Версия 3 добавляет арену и отдельное
// сохранение каждой локации (Р4). Версия 2 (предметы без арены) и версия 1
// (без предметов) мигрируют в луг. Старые версии без облика получают авто,
// без настроек звука — дефолты; резерв oversized (F3) хранит оригинал как был.
export const SCHEMA_VERSION = 5;
export const STORAGE_KEY = 'letter-meadow:meadow';
export const ACTIVE_ARENA_KEY = 'letter-meadow:active-arena';
export const MOTIONS = ['idle', 'graze', 'walk', 'jump'];
// FIELD_BOUNDS — общий для арен (источник arenas.js); реэкспорт для прежних импортов.
export { FIELD_BOUNDS };
// Ключ сцены арены: луг остаётся на прежнем ключе (совместимость со старыми сохранениями).
export const arenaKey = (arenaId) => (arenaId === 'meadow' ? STORAGE_KEY : `letter-meadow:arena:${arenaId}`);
// Резерв полного оригинала oversized-сцены: отдельный ключ на каждую арену (F3).
// Лимит сцены 60 применяется только к рабочей сцене; резерв хранит все записи.
export const reserveKey = (arenaId) => `letter-meadow:reserve:${arenaId}`;
// Лимит букв при записи и чтении совпадает с лимитом сцены (A02): сохранение
// всегда parseable, а старые oversized-данные мигрируют усечением, не отказом.
const MAX_SAVED_LETTERS = MAX_SCENE_LETTERS;
const MAX_SAVED_OBJECTS = 60;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const idOf = (value) => (value && typeof value === 'object' ? value.id : value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);

// Снимок живой буквы в plain-запись. Поля выводятся из детерминированных
// параметров (id+char), поэтому характер и радиус прогулки восстанавливаются.
// В середине перехода снимок хранит конечную цель, а не промежуточную точку:
// восстановление даёт законченную композицию, а не разбросанные буквы (A03).
// Танец/хоровод (H1) — временное поведение: снапшот пишет целевые позиции
// (слоты слова / прогулочные из danceHome), не временный круг/орбиту.
export function captureLetter(letter) {
  const target = letter.wordTransition?.target ?? (letter.danceState ? letter.danceHome : null) ?? null;
  // Зрители после загрузки занимают свои места вокруг слова.
  const spectatorSlot = !letter.pinned && !letter.isDragged && !letter.inWord ? letter.circleTarget : null;
  const { x, z } = target ?? spectatorSlot ?? letter.root.position;
  const heading = spectatorSlot
    ? Math.atan2(audienceCenter.x - x, audienceCenter.z - z)
    : letter.root.rotation.y;
  const circleTarget = target
    ? (target.circle ? { x: target.x, z: target.z } : null)
    : (letter.circleTarget ? { x: letter.circleTarget.x, z: letter.circleTarget.z } : null);
  return {
    id: letter.id,
    char: letter.char,
    color: letter.color,
    x,
    z,
    heading: target ? target.heading : heading,
    scale: target ? target.scale : letter.root.scale.x,
    motion: target ? target.motion : letter.motion,
    autonomous: target ? target.autonomous : Boolean(letter.autonomous),
    pinned: Boolean(letter.pinned),
    groupId: letter.groupId ?? null,
    personality: letter.personality?.id ?? null,
    landSide: letter.landSide ?? (x < riverX(z) ? -1 : 1),
    inWord: target ? target.inWord : Boolean(letter.inWord),
    wordLine: letter.wordLine ?? null,
    wordIndex: letter.wordIndex ?? null,
    wordColumn: letter.wordColumn ?? null,
    circleTarget,
  };
}

// Снимок живого предмета в plain-запись: тип/вариант, место, поворот и seed.
export function captureObject(object) {
  return {
    id: object.id,
    variant: object.variant,
    x: object.root.position.x,
    z: object.root.position.z,
    heading: object.root.rotation.y,
    seed: object.seed ?? resolveObject(object.variant)?.seed ?? 0,
  };
}

export function captureMeadow({ arena = DEFAULT_ARENA, alphabet, letters, objects = [], word = null, settings = {}, bonds = [], residentId, groupSeq = 1, camera = null, skin = null }) {
  return {
    arena,
    alphabet,
    groupSeq,
    bonds,
    ...(residentId !== undefined ? { residentId } : {}),
    letters: letters.map(captureLetter),
    objects: objects.map(captureObject),
    word: word ? {
      text: word.text,
      members: [...word.members].map(idOf),
      bystanders: [...word.bystanders].map(idOf),
    } : null,
    settings: { paused: Boolean(settings.paused), sound: normalizeSoundSettings(settings.sound) },
    camera: camera ? { theta: camera.theta, phi: camera.phi, radius: camera.radius } : null,
    // Облик сцены (C3): null — авто по арене; хранится отдельно в каждой арене.
    skin: skin ?? null,
  };
}

// Детерминированное усечение oversized-набора букв до лимита сцены (первые N);
// слово теряет только удалённых участников. Общие правила для записи и чтения
// старых сохранений гарантируют, что снимок всегда parseable (A02).
function limitModel(model) {
  if (model.letters.length <= MAX_SAVED_LETTERS) return model;
  const letters = model.letters.slice(0, MAX_SAVED_LETTERS);
  const ids = new Set(letters.map((letter) => letter.id));
  let word = model.word;
  if (word) {
    const members = word.members.filter((id) => ids.has(id));
    const bystanders = word.bystanders.filter((id) => ids.has(id));
    word = members.length ? { ...word, members, bystanders } : null;
  }
  const result = { ...model, letters, word };
  if (result.residentId !== undefined && !ids.has(result.residentId)) result.residentId = null;
  return result;
}

export function serializeMeadow(model) {
  return JSON.stringify({ ...limitModel(model), schemaVersion: SCHEMA_VERSION });
}

function normalizeLetter(raw, alphabetId) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Number.isInteger(raw.id) || raw.id < 1) return null;
  if (typeof raw.char !== 'string' || !raw.char || !alphabetChars(alphabetId).has(raw.char)) return null;
  if (!Number.isInteger(raw.color) || raw.color < 0 || raw.color > 0xffffff) return null;
  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.z)) return null;
  if (!isFiniteNumber(raw.heading) || !isFiniteNumber(raw.scale) || raw.scale <= 0 || raw.scale > 3) return null;
  if (!MOTIONS.includes(raw.motion)) return null;
  if (typeof raw.autonomous !== 'boolean' || typeof raw.pinned !== 'boolean' || typeof raw.inWord !== 'boolean') return null;
  if (raw.groupId !== null && typeof raw.groupId !== 'string') return null;
  if (raw.wordLine !== null && !Number.isInteger(raw.wordLine)) return null;
  if (raw.wordColumn !== null && !Number.isInteger(raw.wordColumn)) return null;
  // wordIndex появился позже: в старых сохранениях поля нет — считаем null.
  const wordIndex = raw.wordIndex ?? null;
  if (wordIndex !== null && !Number.isInteger(wordIndex)) return null;
  let circleTarget = null;
  if (raw.circleTarget != null) {
    if (!isFiniteNumber(raw.circleTarget.x) || !isFiniteNumber(raw.circleTarget.z)) return null;
    circleTarget = { x: raw.circleTarget.x, z: raw.circleTarget.z };
  }
  const landSide = raw.landSide === -1 || raw.landSide === 1 ? raw.landSide : (raw.x < riverX(raw.z) ? -1 : 1);
  return {
    id: raw.id,
    char: raw.char,
    color: raw.color,
    x: clamp(raw.x, -FIELD_BOUNDS.x, FIELD_BOUNDS.x),
    z: clamp(raw.z, -FIELD_BOUNDS.z, FIELD_BOUNDS.z),
    heading: raw.heading,
    scale: raw.scale,
    motion: raw.motion,
    autonomous: raw.autonomous,
    pinned: raw.pinned,
    groupId: raw.groupId ?? null,
    personality: typeof raw.personality === 'string' ? raw.personality : null,
    landSide,
    inWord: raw.inWord,
    wordLine: raw.wordLine ?? null,
    wordIndex,
    wordColumn: raw.wordColumn ?? null,
    circleTarget,
  };
}

function normalizeObject(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const entry = resolveObject(raw.variant);
  if (!entry) return null;
  if (!Number.isInteger(raw.id) || raw.id < 1) return null;
  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.z) || !isFiniteNumber(raw.heading)) return null;
  const seed = Number.isInteger(raw.seed) && raw.seed >= 0 ? raw.seed : entry.seed;
  return {
    id: raw.id,
    variant: raw.variant,
    x: clamp(raw.x, -FIELD_BOUNDS.x, FIELD_BOUNDS.x),
    z: clamp(raw.z, -FIELD_BOUNDS.z, FIELD_BOUNDS.z),
    heading: raw.heading,
    seed,
  };
}

function normalizeWord(raw, ids) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || typeof raw.text !== 'string' || !raw.text) return undefined;
  if (!Array.isArray(raw.members) || !Array.isArray(raw.bystanders)) return undefined;
  const members = raw.members.filter((id) => Number.isInteger(id) && ids.has(id));
  const bystanders = raw.bystanders.filter((id) => Number.isInteger(id) && ids.has(id));
  if (members.length !== raw.members.length || bystanders.length !== raw.bystanders.length) return undefined;
  return { text: raw.text, members, bystanders };
}

// Настройки звука при миграции: сохранённый paused остаётся, sound получает
// дефолты (или нормализуется, если уже был). Сцена не отвергается из-за звука.
function migrateSettings(settings) {
  const base = settings && typeof settings === 'object' ? settings : {};
  return { ...base, sound: normalizeSoundSettings(base.sound) };
}

// Миграция старых версий в текущую: сцена ребёнка сохраняется как была и
// попадает в луг (арена по умолчанию). v1 без предметов — пустой список предметов;
// v2 с предметами — предметы сохраняются. Расстановка не выдумывается задним числом.
// v3 (арена без облика) сохраняет свою арену; облик старых версий — авто (null).
// v4 (облик без настроек звука) сохраняет облик и арену; sound — дефолты (D1).
export function migrateSave(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.schemaVersion === 1) {
    return { ...data, schemaVersion: SCHEMA_VERSION, arena: DEFAULT_ARENA, objects: [], skin: null, settings: migrateSettings(data.settings) };
  }
  if (data.schemaVersion === 2) {
    return { ...data, schemaVersion: SCHEMA_VERSION, arena: DEFAULT_ARENA, skin: null, settings: migrateSettings(data.settings) };
  }
  if (data.schemaVersion === 3) {
    return { ...data, schemaVersion: SCHEMA_VERSION, skin: data.skin ?? null, settings: migrateSettings(data.settings) };
  }
  if (data.schemaVersion === 4) {
    return { ...data, schemaVersion: SCHEMA_VERSION, settings: migrateSettings(data.settings) };
  }
  return null;
}

// Разбор сохранения: версия схемы и идентификатор арены обязательны, повреждённые
// данные отвергаются целиком (локация начнётся заново). Oversized-сохранения сверх
// лимита сцены — не повреждение, а наследие старых версий: они мигрируют усечением (A02).
export function parseMeadow(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'bad-json' };
  }
  if (!data || typeof data !== 'object') return { ok: false, error: 'bad-shape' };
  if (data.schemaVersion >= 1 && data.schemaVersion < SCHEMA_VERSION) data = migrateSave(data);
  if (!data || data.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: 'schema-version' };
  if (!ARENA_IDS.includes(data.arena)) return { ok: false, error: 'arena' };
  if (!ALPHABETS[data.alphabet]) return { ok: false, error: 'alphabet' };
  if (!Array.isArray(data.letters)) return { ok: false, error: 'letters' };

  const lettersTruncated = data.letters.length > MAX_SAVED_LETTERS;
  const ids = new Set();
  const letters = [];
  for (const raw of data.letters.slice(0, MAX_SAVED_LETTERS)) {
    const record = normalizeLetter(raw, data.alphabet);
    if (!record) return { ok: false, error: 'letter' };
    if (ids.has(record.id)) return { ok: false, error: 'duplicate-id' };
    ids.add(record.id);
    letters.push(record);
  }

  if (!Array.isArray(data.objects) || data.objects.length > MAX_SAVED_OBJECTS) return { ok: false, error: 'objects' };
  const objectIds = new Set();
  const objects = [];
  for (const raw of data.objects) {
    const record = normalizeObject(raw);
    if (!record) return { ok: false, error: 'object' };
    if (objectIds.has(record.id)) return { ok: false, error: 'duplicate-object-id' };
    objectIds.add(record.id);
    objects.push(record);
  }

  // Усечение могло убрать участников слова — отбрасываем недостающие id, а не
  // отвергаем сцену; сборка без участников считается завершённой (null).
  let wordRaw = data.word;
  if (lettersTruncated && wordRaw && typeof wordRaw === 'object') {
    const members = Array.isArray(wordRaw.members) ? wordRaw.members.filter((id) => ids.has(id)) : wordRaw.members;
    const bystanders = Array.isArray(wordRaw.bystanders) ? wordRaw.bystanders.filter((id) => ids.has(id)) : wordRaw.bystanders;
    wordRaw = Array.isArray(members) && members.length ? { ...wordRaw, members, bystanders } : null;
  }
  const word = normalizeWord(wordRaw, ids);
  if (word === undefined) return { ok: false, error: 'word' };

  // Старые записи без wordIndex мигрируют: порядок/границы слов восстанавливаются
  // по раскладке исходной фразы и фактическим участникам (A06).
  const migratedLetters = migrateWordIndex(letters, word);
  const household = data.residentId !== undefined
    ? { residentId: ids.has(data.residentId) ? data.residentId : null } : {};

  const groupSeq = Number.isInteger(data.groupSeq) && data.groupSeq >= 1 ? data.groupSeq : 1;
  // Облик (C3): отсутствие/повреждение — авто (null), сцена не отвергается.
  const skin = SKIN_IDS.includes(data.skin) ? data.skin : null;
  const settings = { paused: Boolean(data.settings?.paused), sound: normalizeSoundSettings(data.settings?.sound) };
  let camera = null;
  if (data.camera != null) {
    if (!isFiniteNumber(data.camera.theta) || !isFiniteNumber(data.camera.phi) || !isFiniteNumber(data.camera.radius)) {
      return { ok: false, error: 'camera' };
    }
    camera = { theta: data.camera.theta, phi: data.camera.phi, radius: data.camera.radius };
  }
  // Вызывающий код узнаёт о сокращении и количествах (F3): рабочая сцена
  // ограничена лимитом, полный оригинал сохраняется в резерве арены.
  return {
    ok: true,
    meadow: { arena: data.arena, alphabet: data.alphabet, groupSeq, letters: migratedLetters, bonds: validBonds(data.bonds, ids), ...household, objects, word, settings, camera, skin },
    truncated: lettersTruncated,
    originalCount: data.letters.length,
    keptCount: letters.length,
  };
}

// Резерв полного оригинала записывается один раз и больше не меняется:
// повторные запуски и автосохранения сохраняют его, а не заменяют усечённой
// версией. true — оригинал уже в резерве или только что записан; false —
// ошибка чтения/записи (вызывающий код обязан оставить исходник нетронутым).
function ensureReserve(storage, arenaId, originalText) {
  try {
    if (storage.getItem(reserveKey(arenaId)) != null) return true;
    storage.setItem(reserveKey(arenaId), originalText);
    return true;
  } catch {
    return false;
  }
}

// Структурный признак oversized-оригинала в основном ключе: букв больше
// лимита сцены. Полный разбор не нужен — защита срабатывает до перезаписи.
function oversizedOriginal(text) {
  try {
    const data = JSON.parse(text);
    return Array.isArray(data?.letters) && data.letters.length > MAX_SAVED_LETTERS;
  } catch {
    return false;
  }
}

// Своя сохранённая сцена для каждой арены: ключ выводится из идентификатора.
// Любой путь записи (включая все автосейвы) сначала обеспечивает резерв
// полного оригинала; если резерв не записан, исходное сохранение не трогается.
export function saveMeadow(storage, model) {
  const arenaId = model.arena || DEFAULT_ARENA;
  try {
    const existing = storage.getItem(arenaKey(arenaId));
    if (existing && oversizedOriginal(existing) && !ensureReserve(storage, arenaId, existing)) return false;
    if (model.letters.length > MAX_SAVED_LETTERS
      && !ensureReserve(storage, arenaId, JSON.stringify({ ...model, schemaVersion: SCHEMA_VERSION }))) return false;
    storage.setItem(arenaKey(arenaId), serializeMeadow(model));
    return true;
  } catch {
    return false;
  }
}

export function loadMeadow(storage, arenaId = DEFAULT_ARENA) {
  let text = null;
  try {
    text = storage.getItem(arenaKey(arenaId));
  } catch {
    return { ok: false, error: 'storage' };
  }
  if (!text) return { ok: false, error: 'empty' };
  const parsed = parseMeadow(text);
  if (!parsed.ok || !parsed.truncated) return parsed;
  // Полный оригинал сохраняется ДО того, как вызывающий код получит усечённую
  // сцену и сможет её перезаписать. Не удалось записать резерв — миграция не
  // выполняется, исходное сохранение остаётся нетронутым (F3).
  if (!ensureReserve(storage, arenaId, text)) return { ok: false, error: 'reserve-failed' };
  return parsed;
}

// Извлечение полного оригинала из резервной копии арены (путь восстановления,
// F3): данные возвращаются без усечения — все исходные записи, слово, группы.
export function loadReserve(storage, arenaId = DEFAULT_ARENA) {
  let text = null;
  try {
    text = storage.getItem(reserveKey(arenaId));
  } catch {
    return { ok: false, error: 'storage' };
  }
  if (!text) return { ok: false, error: 'empty' };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'bad-json' };
  }
  return { ok: true, data, text };
}

// Активная арена запоминается отдельно, чтобы после перезапуска открыть ту же локацию.
export function saveActiveArena(storage, arenaId) {
  try {
    storage.setItem(ACTIVE_ARENA_KEY, arenaId);
    return true;
  } catch {
    return false;
  }
}

export function loadActiveArena(storage) {
  let value = null;
  try {
    value = storage.getItem(ACTIVE_ARENA_KEY);
  } catch {
    return DEFAULT_ARENA;
  }
  return ARENA_IDS.includes(value) ? value : DEFAULT_ARENA;
}

// Стек отмены хранит полные снимки полянки до операции; undo возвращает снимок.
export function createUndoStack(limit = 40) {
  const stack = [];
  return {
    push(snapshot) {
      stack.push(snapshot);
      if (stack.length > limit) stack.shift();
    },
    undo() {
      return stack.length ? stack.pop() : null;
    },
    canUndo() {
      return stack.length > 0;
    },
    size() {
      return stack.length;
    },
    clear() {
      stack.length = 0;
    },
  };
}

// Закрепление выбранных букв: общая группа, покой без прогулок, места сохранены.
export function pinLetters(records, ids, groupSeq = 1) {
  const idSet = new Set(ids);
  if (!idSet.size) return { letters: records, groupSeq, groupId: null };
  const groupId = `g${groupSeq}`;
  const letters = records.map((record) => (idSet.has(record.id)
    ? { ...record, pinned: true, groupId, motion: 'idle', autonomous: false }
    : record));
  return { letters, groupSeq: groupSeq + 1, groupId };
}

// Освобождение: буква покидает группу; группа меньше двух участников распадается,
// чужие закреплённые композиции не затрагиваются.
export function unpinLetters(records, ids) {
  const idSet = new Set(ids);
  const affected = new Set(records.filter((r) => idSet.has(r.id) && r.groupId).map((r) => r.groupId));
  let letters = records.map((record) => (idSet.has(record.id)
    ? {
      ...record,
      pinned: false,
      groupId: null,
      autonomous: record.inWord ? false : true,
      motion: record.inWord ? record.motion : 'graze',
    }
    : record));
  for (const groupId of affected) {
    if (letters.filter((r) => r.groupId === groupId).length < 2) {
      letters = letters.map((r) => (r.groupId === groupId ? { ...r, groupId: null } : r));
    }
  }
  return { letters };
}

export function removeLetters(records, ids) {
  const idSet = new Set(ids);
  return records.filter((record) => !idSet.has(record.id));
}

// Перенос группы: жёсткое смещение выбранных букв с ограничением поля и берега.
// Допустимое ОБЩЕЕ смещение рассчитывается по обеим осям сразу для всех
// участников, поэтому относительные координаты и расстояния сохраняются (A05).
// Если желаемый перенос несовместим с ограничениями (изгиб берега упёрся в
// противоположный край поля), он отклоняется целиком, а не частично по одной оси.
// Берег реки удерживает только в арене с рекой (луг); в лесу граница — только поле.
// На берегу моря (beach) все участники держатся правее кромки воды.
export function moveLetters(records, ids, dx, dz, arena = null) {
  const idSet = new Set(ids);
  const useRiver = !arena || arena.zones.river;
  const useSea = Boolean(arena?.zones.sea);
  const group = records.filter((record) => idSet.has(record.id));
  if (!group.length) return records;
  let loX = -Infinity;
  let hiX = Infinity;
  let loZ = -Infinity;
  let hiZ = Infinity;
  for (const record of group) {
    loX = Math.max(loX, -FIELD_BOUNDS.x - record.x);
    hiX = Math.min(hiX, FIELD_BOUNDS.x - record.x);
    loZ = Math.max(loZ, -FIELD_BOUNDS.z - record.z);
    hiZ = Math.min(hiZ, FIELD_BOUNDS.z - record.z);
  }
  const sz = clamp(dz, loZ, hiZ);
  if (useRiver) {
    for (const record of group) {
      const bank = riverX(record.z + sz) + record.landSide * 0.88;
      if (record.landSide > 0) loX = Math.max(loX, bank - record.x);
      else hiX = Math.min(hiX, bank - record.x);
    }
  }
  if (useSea) {
    for (const record of group) {
      const bank = seaX(record.z + sz) + SEA_BANK;
      loX = Math.max(loX, bank - record.x);
    }
  }
  // Конфликт ограничений: берег на новом z требует сдвига, который противоположный
  // край поля (или берег другого участника) не допускает. Сохранить полный Z-сдвиг
  // с нулевым X значило бы оставить часть группы за берегом — последующий
  // constrainToLand вернул бы только её и деформировал композицию. Поэтому
  // несовместимый жёсткий перенос отклоняем целиком: группа остаётся на месте (A05).
  if (loX > hiX) return records;
  const sx = clamp(dx, loX, hiX);
  return records.map((record) => (idSet.has(record.id)
    ? { ...record, x: record.x + sx, z: record.z + sz }
    : record));
}

// Truthfulness «Собрано»: надпись собирается из фактических участников в
// сохранённом порядке чтения — строка, индекс слова, колонка. Индекс слова
// хранится в записи, поэтому многословная фраза не перемешивается при
// восстановлении и частичной правке (A06). Границы слов и строк сохраняются:
// пробел между словами одной строки, перенос между строками. Исходную фразу
// word.text не подставляем — подпись отражает только уцелевших участников.
export function composeWordText(members) {
  const ordered = [...members]
    .filter((member) => member.wordLine != null)
    .sort((a, b) => (a.wordLine ?? 0) - (b.wordLine ?? 0)
      || (a.wordIndex ?? 0) - (b.wordIndex ?? 0)
      || (a.wordColumn ?? 0) - (b.wordColumn ?? 0));
  let text = '';
  let prevLine = null;
  let prevIndex = null;
  for (const member of ordered) {
    const line = member.wordLine ?? 0;
    const index = member.wordIndex ?? 0;
    if (prevLine !== null) {
      if (line !== prevLine) text += '\n';
      else if (index !== prevIndex) text += ' ';
    }
    text += member.char;
    prevLine = line;
    prevIndex = index;
  }
  return text;
}

// Миграция старых сохранений без wordIndex (A06): запись хранит только строку и
// колонку внутри слова, поэтому границы слов теряются и подпись перемешивается.
// Восстанавливаем индекс слова, сопоставляя фактических участников с раскладкой
// исходной фразы. Участники после удаления/извлечения остаются на своих исходных
// местах, а word.text хранит исходную фразу, поэтому раскладка воспроизводится
// точно и уцелевшая буква попадает в свой слот даже при повторяющихся символах.
// Саму фразу в подпись не подставляем: используем только её структуру (слоты).
export function migrateWordIndex(letters, word) {
  if (!word) return letters;
  const memberIds = new Set(word.members);
  const members = letters.filter((letter) => memberIds.has(letter.id));
  if (!members.length || members.some((letter) => letter.wordIndex != null)) return letters;

  let slots = [];
  try { slots = createWordLayout(word.text); } catch { slots = []; }
  const used = new Set();
  const assigned = new Map();
  for (const member of members) {
    const line = member.wordLine ?? 0;
    let best = -1;
    let bestDistance = Infinity;
    slots.forEach((slot, index) => {
      if (used.has(index) || slot.char !== member.char || slot.line !== line) return;
      const distance = (slot.x - member.x) ** 2 + (slot.z - member.z) ** 2;
      if (distance < bestDistance) { bestDistance = distance; best = index; }
    });
    if (best >= 0 && bestDistance <= 0.25) {
      used.add(best);
      assigned.set(member.id, slots[best].wordIndex);
    }
  }
  // Неоднозначное/повреждённое наследие: участник не лёг ни в один слот исходной
  // фразы. Сцену и буквы сохраняем, такого участника ставим в конец своей строки
  // (порядок — обоснованное приближение, ограничение описано в отчёте).
  const lineWordCount = new Map();
  for (const slot of slots) {
    lineWordCount.set(slot.line, Math.max(lineWordCount.get(slot.line) ?? 0, slot.wordIndex + 1));
  }
  for (const member of members) {
    if (!assigned.has(member.id)) assigned.set(member.id, lineWordCount.get(member.wordLine ?? 0) ?? 0);
  }
  return letters.map((letter) => (assigned.has(letter.id) ? { ...letter, wordIndex: assigned.get(letter.id) } : letter));
}

// Удаление участников из сборки: остальные сохраняют места и порядок.
export function pruneWord(word, removedIds) {
  if (!word) return null;
  const removed = new Set(removedIds);
  const members = word.members.filter((id) => !removed.has(id));
  const bystanders = word.bystanders.filter((id) => !removed.has(id));
  return { text: word.text, members, bystanders, active: members.length > 0 };
}

// «Разойтись» освобождает только участников сборки; закреплённые буквы остаются.
export function disperseParticipantIds(word, records) {
  if (!word) return [];
  const participants = new Set([...word.members, ...word.bystanders]);
  return records.filter((r) => participants.has(r.id) && !r.pinned).map((r) => r.id);
}

export function canJoinWord(record) {
  return !record.pinned;
}
