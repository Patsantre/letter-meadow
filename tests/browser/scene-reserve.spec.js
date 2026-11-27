import { expect, test } from '@playwright/test';

// F3: сохранность старых сцен >60 букв. Проверяем видимый результат
// (уведомление о сокращении), состояние сцены (рабочие 60 букв), полноту
// резервной копии, независимость арен, защиту оригинала при ошибке записи
// резерва и извлечение полного оригинала через путь восстановления.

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

const word84 = () => ({ text: 'ыгкр', members: [62, 70, 78, 84], bystanders: [] });

// Сцена из ворк-ордера: 84 буквы, последние 24 — закреплённая композиция,
// участники слова после 60-й записи. Все буквы на правом берегу (x >= -3),
// сцена на паузе — расстановка не дрейфует при восстановлении.
function oversizedSave(count = 84, { arena = 'meadow', pinnedFrom = 61, word = null } = {}) {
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
    schemaVersion: 3, arena, alphabet: 'ru', groupSeq: 2,
    letters, objects: [], word, settings: { paused: true }, camera: null,
  };
}

async function waitSceneReady(page) {
  await page.waitForFunction(() => window.__SCENE_READY__ === true, null, { timeout: 30_000 });
}

async function meadowState(page) {
  return page.evaluate(() => window.__MEADOW_STATE__());
}

// Инъекция до запуска main.js (addInitScript): иначе pagehide→saveNow старой
// страницы перезаписал бы localStorage своей сценой перед перезагрузкой.
// Guard по sessionStorage не даёт повторно инъектировать на последующих reload.
// failReserve эмулирует ошибку записи резервной копии (например, квота):
// override живёт на каждой навигации, включая reload.
async function injectSaves(page, scenes, { failReserve = false } = {}) {
  await page.addInitScript(({ scenes, failReserve }) => {
    if (failReserve) {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith('letter-meadow:reserve:')) throw new DOMException('reserve quota', 'QuotaExceededError');
        return original.call(this, key, value);
      };
    }
    if (sessionStorage.getItem('__sr_injected__')) return;
    localStorage.setItem('letter-meadow:active-arena', 'meadow');
    for (const [key, value] of Object.entries(scenes)) localStorage.setItem(key, value);
    sessionStorage.setItem('__sr_injected__', '1');
  }, { scenes, failReserve });
  await page.goto('/');
  await waitSceneReady(page);
}

async function switchTo(page, arenaId) {
  await page.locator('#arena-open').click();
  await expect(page.locator('#arena-dialog')).toBeVisible();
  await page.locator(`[data-arena="${arenaId}"]`).click();
  await expect(page.locator('#arena-dialog')).toBeHidden();
  await page.waitForFunction((id) => window.__MEADOW_STATE__().arena === id, arenaId, { timeout: 10_000 });
}

const readStorage = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);

test('F3: сцена 84 буквы — уведомление, рабочая сцена 60, полный оригинал в резерве и извлекается', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const text = JSON.stringify(oversizedSave(84, { word: word84() }));
  await injectSaves(page, { 'letter-meadow:meadow': text });
  await expect(page.locator('#start-dialog')).toBeHidden();

  // Видимый результат: понятное уведомление о сокращении и сохранении оригинала.
  await expect(page.locator('#toast')).toHaveText('Сцена сокращена: показано 60 из 84 букв. Полный оригинал сохранён в резервной копии');
  await expect(page.locator('#toast')).toHaveClass(/show/);

  const state = await meadowState(page);
  expect(state.count).toBe(60);
  expect(state.letters.map((letter) => letter.id)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
  expect(state.letters.some((letter) => letter.pinned)).toBe(false);
  expect(state.paused).toBe(true);

  // Резерв записан до усечения: все 84 записи, закреплённая группа и слово целы.
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBe(text);

  // Автосейв переводит основной ключ в 60, но не заменяет оригинал.
  await page.evaluate(() => window.__saveNow());
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('letter-meadow:meadow')).letters.length)).toBe(60);
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBe(text);

  // Путь восстановления: полный оригинал извлекается без усечения.
  const restored = await page.evaluate(() => window.__loadReserve());
  expect(restored.ok).toBe(true);
  expect(restored.text).toBe(text);
  expect(restored.data.letters).toHaveLength(84);
  expect(restored.data.letters.slice(60).every((letter) => letter.pinned && letter.groupId === 'g1')).toBe(true);
  expect(restored.data.word.members).toEqual([62, 70, 78, 84]);
  expect(await page.evaluate(() => window.__loadReserve('forest'))).toEqual({ ok: false, error: 'empty' });

  // Повторная загрузка: рабочая сцена 60, оригинал не потерян и не заменён.
  await page.reload();
  await waitSceneReady(page);
  expect((await meadowState(page)).count).toBe(60);
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBe(text);
  expect(errors).toEqual([]);
});

test('F3: независимые резервы луга и леса переживают переключения, автосейвы и reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const meadowText = JSON.stringify(oversizedSave(84, { word: word84() }));
  const forestText = JSON.stringify(oversizedSave(70, { arena: 'forest' }));
  await injectSaves(page, {
    'letter-meadow:meadow': meadowText,
    'letter-meadow:arena:forest': forestText,
  });
  await expect(page.locator('#start-dialog')).toBeHidden();
  expect((await meadowState(page)).count).toBe(60);
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBe(meadowText);

  // Переход в лес: своя oversized-сцена усекается, свой резерв полон.
  await switchTo(page, 'forest');
  const forestState = await meadowState(page);
  expect(forestState.count).toBe(60);
  expect(forestState.letters.some((letter) => letter.pinned)).toBe(false);
  await expect(page.locator('#toast')).toHaveText('Сцена сокращена: показано 60 из 70 букв. Полный оригинал сохранён в резервной копии');
  expect(await readStorage(page, 'letter-meadow:reserve:forest')).toBe(forestText);
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBe(meadowText);

  await page.evaluate(() => window.__saveNow());
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('letter-meadow:arena:forest')).letters.length)).toBe(60);

  // Возврат на луг и автосейв: оба резерва независимы и неизменны.
  await switchTo(page, 'meadow');
  expect((await meadowState(page)).count).toBe(60);
  await page.evaluate(() => window.__saveNow());
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBe(meadowText);
  expect(await readStorage(page, 'letter-meadow:reserve:forest')).toBe(forestText);

  await page.reload();
  await waitSceneReady(page);
  expect((await meadowState(page)).arena).toBe('meadow');
  expect((await meadowState(page)).count).toBe(60);
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBe(meadowText);
  expect(await readStorage(page, 'letter-meadow:reserve:forest')).toBe(forestText);
  expect(errors).toEqual([]);
});

test('F3: ошибка записи резерва — оригинал нетронут, автосейвы и перезапуск не перезаписывают', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const text = JSON.stringify(oversizedSave(84, { word: word84() }));
  await injectSaves(page, { 'letter-meadow:meadow': text }, { failReserve: true });

  // Миграция не выполнена: свежая сцена со стартовым диалогом и предупреждение.
  await expect(page.locator('#start-dialog')).toBeVisible();
  await expect(page.locator('#toast')).toHaveText('Резервная копия не записана: прежняя сцена оставлена нетронутой');
  const state = await meadowState(page);
  expect(state.count).toBeGreaterThan(0);
  expect(state.count).toBeLessThan(60);

  // Исходное сохранение нетронуто, резерв не создан.
  expect(await readStorage(page, 'letter-meadow:meadow')).toBe(text);
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBeNull();

  // Последующие пути автосохранения не перезаписывают оригинал усечённым.
  await page.evaluate(() => window.__saveNow());
  await page.evaluate(() => window.__saveNow());
  expect(await readStorage(page, 'letter-meadow:meadow')).toBe(text);

  // Перезапуск (pagehide→saveNow) тоже оставляет оригинал нетронутым.
  await page.reload();
  await waitSceneReady(page);
  expect(await readStorage(page, 'letter-meadow:meadow')).toBe(text);
  expect(await readStorage(page, 'letter-meadow:reserve:meadow')).toBeNull();
  expect(errors).toEqual([]);
});
