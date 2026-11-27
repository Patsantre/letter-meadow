import { expect, test } from '@playwright/test';
import { ICE } from '../../src/snow.js';

// D2: звук привязан к игровым событиям. Регрессии: офлайн, mute, пауза/фон,
// кроссфейд эмбиента при смене арены, необязательность звука, голос по касанию
// и маппинг SFX на действия. Предикаты waitForFunction используют литералы и
// аргументы (Node-константы внутри браузера не видны); звук проверяется по
// счётчикам реально стартовавших источников, а не по активным (короткие SFX
// успевают закончиться до проверки).

const BASE_URL = 'http://127.0.0.1:4173';

async function waitSceneReady(page) {
  await page.waitForFunction(() => window.__SCENE_READY__ === true, null, { timeout: 30_000 });
}

async function meadowState(page) {
  return page.evaluate(() => window.__MEADOW_STATE__());
}

async function audioState(page) {
  return page.evaluate(() => window.__AUDIO__.debugState());
}

async function startGame(page, alphabet = 'ru') {
  await page.goto('/');
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeVisible();
  await page.locator(`[data-start-alphabet="${alphabet}"]`).click();
  await page.locator('#start-play').click();
  await expect(page.locator('#start-dialog')).toBeHidden();
}

// Тумблеры звука — в родительском меню, не на детском HUD.
async function setSound(page, next) {
  await page.locator('#menu-open').click();
  await expect(page.locator('#menu-dialog')).toBeVisible();
  for (const [bus, value] of Object.entries(next)) {
    const toggle = page.locator(`#sound-${bus}`);
    if (value) await toggle.check();
    else await toggle.uncheck();
  }
  await page.locator('#menu-close').click();
  await expect(page.locator('#menu-dialog')).toBeHidden();
}

async function switchTo(page, arenaId) {
  await page.locator('#arena-open').click();
  await expect(page.locator('#arena-dialog')).toBeVisible();
  await page.locator(`[data-arena="${arenaId}"]`).click();
  await expect(page.locator('#arena-dialog')).toBeHidden();
  await page.waitForFunction((id) => window.__MEADOW_STATE__().arena === id, arenaId, { timeout: 10_000 });
}

async function formPresetWord(page, word) {
  await page.locator('#word-open').click();
  await expect(page.locator('#word-dialog')).toBeVisible();
  await page.locator(`#preset-words [data-word="${word}"]`).click();
  await expect(page.locator('#word-dialog')).toBeHidden();
}

async function tap(page, x, y) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
}

// Координаты округляются: мышь Playwright доставляет целые пиксели, а проба
// лучом по дробной точке могла бы попасть туда, куда касание уже не попадёт
// (узкий силуэт буквы, повёрнутой по направлению скольжения).
async function hitPointFor(page, letter) {
  const offsets = [[0, 0], [0, -12], [0, 12], [-12, 0], [12, 0], [0, -24], [0, 24], [-12, -12], [12, 12]];
  for (const [dx, dy] of offsets) {
    const x = Math.round(letter.screenX + dx);
    const y = Math.round(letter.screenY + dy);
    const hit = await page.evaluate(([px, py]) => window.__letterAtScreen(px, py), [x, y]);
    if (hit === letter.char) return { x, y, id: letter.id, char: letter.char };
  }
  return { x: Math.round(letter.screenX), y: Math.round(letter.screenY), id: letter.id, char: letter.char };
}

async function tapLetter(page, char) {
  const state = await meadowState(page);
  const letter = state.letters.find((item) => item.char === char) || state.letters[0];
  const pos = await hitPointFor(page, letter);
  await tap(page, pos.x, pos.y);
  return pos;
}

// Выбор буквы с клавиатуры: детерминированно, без прицеливания в гуляющую букву.
async function selectAnyLetter(page) {
  await page.locator('#scene canvas').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => window.__MEADOW_STATE__().selectedCount > 0, null, { timeout: 5000 });
}

async function waitSfx(page, name, minCount, timeout = 8000) {
  await page.waitForFunction(([expected, count]) => {
    const audio = window.__AUDIO__.debugState();
    return audio.lastSfx === expected && audio.plays.sfx >= count;
  }, [name, minCount], { timeout });
}

async function waitVoice(page, char, minCount, timeout = 8000) {
  await page.waitForFunction(([expected, count]) => {
    const audio = window.__AUDIO__.debugState();
    return audio.lastVoice === expected && audio.plays.voice >= count;
  }, [char, minCount], { timeout });
}

async function waitAmbient(page, arenaId) {
  await page.waitForFunction((id) => {
    const audio = window.__AUDIO__.debugState();
    return audio.currentArenaId === id && audio.ambients.some((entry) => entry.id === id && !entry.fadingOut);
  }, arenaId, { timeout: 10_000 });
}

async function waitSingleAmbient(page, arenaId) {
  await page.waitForFunction((id) => {
    const audio = window.__AUDIO__.debugState();
    return audio.ambientCount === 1 && audio.ambients[0].id === id && !audio.ambients[0].fadingOut;
  }, arenaId, { timeout: 10_000 });
}

// Касание гуляющей буквы может промахнуться (буква ушла из-под луча): пробуем
// снова, пока действие не даст свой звук. Счётчик берётся ДО касания.
async function tapLetterForSfx(page, char, name) {
  const before = (await audioState(page)).plays.sfx;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await tapLetter(page, char);
    try {
      await waitSfx(page, name, before + 1, 2500);
      return;
    } catch { /* промах — повторяем касание */ }
  }
  throw new Error(`касание буквы «${char}» не дало звук ${name}`);
}

async function objectHitPoint(page, objectId) {
  const object = (await meadowState(page)).objects.find((item) => item.id === objectId);
  const offsets = [[0, 0], [0, 8], [0, 16], [0, -8], [8, 8], [-8, 8], [0, 24], [8, 16], [-8, 16]];
  for (const [dx, dy] of offsets) {
    const x = Math.round(object.screenX + dx);
    const y = Math.round(object.screenY + dy);
    const hit = await page.evaluate(([px, py]) => window.__objectAtScreen(px, py), [x, y]);
    if (hit === object.variant) return { x, y };
  }
  return { x: Math.round(object.screenX), y: Math.round(object.screenY) + 12 };
}

// Постановка предмета касанием свободного места (как в objects.spec.js).
async function placeAtFreeSpot(page, group, variant) {
  const vp = page.viewportSize();
  const before = await meadowState(page);
  const spots = [[0.78, 0.32], [0.82, 0.42], [0.75, 0.25], [0.85, 0.5], [0.7, 0.2]];
  await page.locator(`[data-object-group="${group}"]`).click();
  await page.locator(`[data-object-variant="${variant}"]`).click();
  for (const [fx, fy] of spots) {
    await tap(page, vp.width * fx, vp.height * fy);
    const after = await meadowState(page);
    if (after.objectCount > before.objectCount) {
      return after.objects.find((object) => !before.objects.some((old) => old.id === object.id));
    }
  }
  throw new Error(`не удалось поставить ${variant} на свободное место`);
}

// Точный перенос буквы в мировую точку (дельта от наземной точки старта drag).
async function dragLetterTo(page, letterId, tx, tz) {
  const cur = (await meadowState(page)).letters.find((item) => item.id === letterId);
  const grab = await hitPointFor(page, cur);
  const goal = await page.evaluate(([x, z]) => window.__groundScreen(x, z), [tx, tz]);
  const dx = goal.x - grab.x;
  const dy = goal.y - grab.y;
  const len = Math.hypot(dx, dy) || 1;
  const start = { x: Math.round(grab.x + (dx / len) * 14), y: Math.round(grab.y + (dy / len) * 14) };
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y);
  const groundStart = await page.evaluate(([x, y]) => window.__groundAtScreen(x, y), [start.x, start.y]);
  const need = { x: tx - cur.x + groundStart.x, z: tz - cur.z + groundStart.z };
  const target = await page.evaluate(([x, z]) => window.__groundScreen(x, z), [need.x, need.z]);
  await page.mouse.move(Math.round(target.x), Math.round(target.y), { steps: 6 });
  await page.mouse.up();
}

function trackExternalRequests(page) {
  const urls = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(BASE_URL) && !url.startsWith('data:')) urls.push(url);
  });
  return urls;
}

function trackAudioRequests(page) {
  const urls = [];
  page.on('request', (request) => {
    if (request.url().endsWith('.m4a')) urls.push(request.url());
  });
  return urls;
}

test('офлайн: со звуком ноль внешних запросов, ассеты только из бандла', async ({ page }) => {
  const external = trackExternalRequests(page);
  const audioUrls = trackAudioRequests(page);
  await startGame(page);
  await setSound(page, { sfx: true, music: true, voice: true });
  await waitAmbient(page, 'meadow');
  await page.waitForFunction(() => window.__AUDIO__.debugState().musicPlaying === true, null, { timeout: 8000 });

  await tapLetterForSfx(page, 'а', 'tap');
  await waitVoice(page, 'а', 1);
  await formPresetWord(page, 'луг');
  await waitSfx(page, 'word', 2);
  await switchTo(page, 'forest');
  await waitAmbient(page, 'forest');

  const audio = await audioState(page);
  expect(audio.plays.sfx).toBeGreaterThanOrEqual(2);
  expect(audio.plays.voice).toBeGreaterThanOrEqual(1);
  expect(audio.plays.music).toBe(1);
  expect(audio.plays.ambient).toBeGreaterThanOrEqual(2);
  expect(external).toEqual([]);
  expect(audioUrls.length).toBeGreaterThan(0);
  for (const url of audioUrls) expect(url.startsWith(BASE_URL)).toBe(true);
});

test('SFX: касание буквы, постановка с полки, закрепление и освобождение', async ({ page }) => {
  await startGame(page);
  await tapLetterForSfx(page, 'а', 'tap');

  await page.locator('#alphabet-open').click();
  await expect(page.locator('#alphabet-shelf')).toBeVisible();
  let before = (await audioState(page)).plays.sfx;
  await page.locator('[data-add-letter="ю"]').click();
  await waitSfx(page, 'place', before + 1);
  expect((await meadowState(page)).count).toBe(12);

  await selectAnyLetter(page);
  before = (await audioState(page)).plays.sfx;
  await page.locator('#pin-letter').click();
  await waitSfx(page, 'pin', before + 1);
  expect((await meadowState(page)).letters.some((letter) => letter.pinned)).toBe(true);

  before = (await audioState(page)).plays.sfx;
  await page.locator('#pin-letter').click();
  await waitSfx(page, 'unpin', before + 1);
  expect((await meadowState(page)).letters.every((letter) => !letter.pinned)).toBe(true);
});

test('SFX: сборка слова, «Разойтись», копирование, удаление и отмена', async ({ page }) => {
  await startGame(page);
  let before = (await audioState(page)).plays.sfx;
  await formPresetWord(page, 'луг');
  await waitSfx(page, 'word', before + 1);
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.word === 'луг' && !state.forming && state.wordLetters === 'луг';
  }, null, { timeout: 20_000 });

  before = (await audioState(page)).plays.sfx;
  await page.locator('#disperse-word').click();
  await waitSfx(page, 'disperse', before + 1);
  await page.waitForFunction(() => window.__MEADOW_STATE__().word === null, null, { timeout: 20_000 });

  await selectAnyLetter(page);
  const count = (await meadowState(page)).count;
  before = (await audioState(page)).plays.sfx;
  await page.locator('#duplicate-letter').click();
  await waitSfx(page, 'copy', before + 1);
  expect((await meadowState(page)).count).toBe(count + 1);

  before = (await audioState(page)).plays.sfx;
  await page.locator('#delete-letter').click();
  await waitSfx(page, 'delete', before + 1);
  expect((await meadowState(page)).count).toBe(count);

  before = (await audioState(page)).plays.sfx;
  await page.locator('#undo-action').click();
  await waitSfx(page, 'undo', before + 1);
  expect((await meadowState(page)).count).toBe(count + 1);
});

test('SFX: покачивание цветка касанием и постановка камня', async ({ page }) => {
  await startGame(page);
  await page.locator('#object-picker-open').click();
  await expect(page.locator('#object-shelf')).toBeVisible();
  let before = (await audioState(page)).plays.sfx;
  const daisy = await placeAtFreeSpot(page, 'wildflowers', 'daisy');
  await waitSfx(page, 'place', before + 1);
  await page.locator('#object-shelf-close').click();

  // Ждём конца покачивания от постановки: проверяем именно отклик на касание.
  await page.waitForFunction((id) => {
    const object = window.__MEADOW_STATE__().objects.find((item) => item.id === id);
    return object && !object.swaying;
  }, daisy.id, { timeout: 8000 });
  const point = await objectHitPoint(page, daisy.id);
  before = (await audioState(page)).plays.sfx;
  await tap(page, point.x, point.y);
  await waitSfx(page, 'sway', before + 1);
  expect((await meadowState(page)).objects.find((item) => item.id === daisy.id).swaying).toBe(true);

  await page.locator('#object-picker-open').click();
  before = (await audioState(page)).plays.sfx;
  const pebble = await placeAtFreeSpot(page, 'stones', 'pebble');
  await waitSfx(page, 'stone', before + 1);
  expect(pebble.group).toBe('stones');
  await page.locator('#object-shelf-close').click();
});

test('SFX: скольжение на льду звучит на старте, а не на каждом кадре', async ({ page }) => {
  await startGame(page);
  await switchTo(page, 'snow');
  await page.waitForFunction(() => window.__MEADOW_STATE__().paused === false, null, { timeout: 8000 });
  const letter = (await meadowState(page)).letters.find((item) => item.char === 'а');

  const before = (await audioState(page)).plays.sfx;
  await dragLetterTo(page, letter.id, ICE.x, ICE.z);
  await page.waitForFunction((id) => {
    const item = window.__MEADOW_STATE__().letters.find((l) => l.id === id);
    return item && item.sliding === true;
  }, letter.id, { timeout: 8000 });
  await waitSfx(page, 'slide', before + 1);

  // Скольжение продолжается, но новых звуков нет: симуляция не спамит шиной.
  const during = (await audioState(page)).plays.sfx;
  await page.waitForTimeout(700);
  expect((await meadowState(page)).letters.find((item) => item.id === letter.id).sliding).toBe(true);
  expect((await audioState(page)).plays.sfx).toBe(during);

  // Ждём естественного конца скольжения: буква замедляется и остаётся на льду.
  // Прицеливаться в движущуюся букву не нужно — остановку касанием проверяет
  // snow.spec.js, здесь проверяется звук второго пути скольжения (въезд прогулкой).
  await page.waitForFunction((id) => {
    const item = window.__MEADOW_STATE__().letters.find((l) => l.id === id);
    return item && item.sliding === false;
  }, letter.id, { timeout: 15_000 });
  expect((await meadowState(page)).letters.find((item) => item.id === letter.id).sliding).toBe(false);

  // Прогулка, начатая на льду, снова даёт скольжение и звук (пауза лимита вышла).
  const beforeWalk = (await audioState(page)).plays.sfx;
  await page.locator('[data-motion="walk"]').click();
  await page.waitForFunction((id) => {
    const item = window.__MEADOW_STATE__().letters.find((l) => l.id === id);
    return item && item.sliding === true;
  }, letter.id, { timeout: 8000 });
  await waitSfx(page, 'slide', beforeWalk + 1);
});

test('mute: выключенные шины молчат и не грузят звук, включение возвращает эффекты', async ({ page }) => {
  const audioUrls = trackAudioRequests(page);
  await startGame(page);
  await setSound(page, { sfx: false, music: false, voice: false });
  let audio = await audioState(page);
  expect(audio.settings).toEqual({ sfx: false, music: false, voice: false, volume: 0.7 });
  expect(audio.gains).toEqual({ sfx: 0, music: 0, voice: 0 });

  await tapLetter(page, 'а');
  await formPresetWord(page, 'луг');
  await page.waitForFunction(() => window.__MEADOW_STATE__().word === 'луг', null, { timeout: 20_000 });
  await selectAnyLetter(page);
  await page.locator('#pin-letter').click();
  await page.waitForFunction(() => window.__MEADOW_STATE__().letters.some((letter) => letter.pinned), null, { timeout: 5000 });
  await page.waitForTimeout(400);

  audio = await audioState(page);
  expect(audio.plays).toEqual({ sfx: 0, music: 0, ambient: 0, voice: 0 });
  expect(audio.ambientCount).toBe(0);
  expect(audio.musicPlaying).toBe(false);
  expect(audioUrls).toEqual([]);

  await setSound(page, { sfx: true });
  await tapLetterForSfx(page, 'б', 'tap');
  audio = await audioState(page);
  expect(audio.plays.sfx).toBe(1);
  expect(audio.plays.music).toBe(0);
  expect(audio.plays.voice).toBe(0);
  expect(audio.gains.sfx).toBeGreaterThan(0);
  expect(audio.gains.music).toBe(0);
  expect(audio.gains.voice).toBe(0);
  expect(audioUrls.some((url) => url.includes('sfx_tap'))).toBe(true);
});

test('пауза и фон останавливают звук, возврат возобновляет эмбиент и музыку', async ({ page }) => {
  await startGame(page);
  await setSound(page, { music: true });
  await waitAmbient(page, 'meadow');
  await page.waitForFunction(() => window.__AUDIO__.debugState().musicPlaying === true, null, { timeout: 8000 });

  await page.locator('#toggle-motion').click();
  await page.waitForFunction(() => {
    const audio = window.__AUDIO__.debugState();
    return audio.stopped && audio.ambientCount === 0 && !audio.musicPlaying && audio.ctxState === 'suspended';
  }, null, { timeout: 8000 });
  expect((await meadowState(page)).paused).toBe(true);

  // На паузе действия не создают звук.
  const pausedPlays = (await audioState(page)).plays.sfx;
  await tapLetter(page, 'а');
  await page.waitForTimeout(400);
  expect((await audioState(page)).plays.sfx).toBe(pausedPlays);

  await page.locator('#toggle-motion').click();
  await waitAmbient(page, 'meadow');
  await page.waitForFunction(() => {
    const audio = window.__AUDIO__.debugState();
    return !audio.stopped && audio.musicPlaying && audio.ctxState === 'running';
  }, null, { timeout: 8000 });

  // Уход в фон: document.hidden подменяется, как в interaction.spec.js.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => {
    const audio = window.__AUDIO__.debugState();
    return audio.stopped && audio.ambientCount === 0 && !audio.musicPlaying;
  }, null, { timeout: 8000 });

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await waitAmbient(page, 'meadow');
  await page.waitForFunction(() => {
    const audio = window.__AUDIO__.debugState();
    return !audio.stopped && audio.musicPlaying && audio.ambientCount === 1;
  }, null, { timeout: 8000 });
  expect((await meadowState(page)).paused).toBe(false);
});

test('смена арены: эмбиент переключается кроссфейдом, прежний не играет', async ({ page }) => {
  await startGame(page);
  await setSound(page, { music: true });
  await waitAmbient(page, 'meadow');
  const startPlays = (await audioState(page)).plays.ambient;

  await switchTo(page, 'forest');
  // Момент кроссфейда: прежний эмбиент затухает, новый уже звучит.
  await page.waitForFunction(() => {
    const audio = window.__AUDIO__.debugState();
    return audio.ambients.some((entry) => entry.id === 'meadow' && entry.fadingOut)
      && audio.ambients.some((entry) => entry.id === 'forest' && !entry.fadingOut);
  }, null, { timeout: 8000 });
  await waitSingleAmbient(page, 'forest');
  expect((await audioState(page)).currentArenaId).toBe('forest');

  await switchTo(page, 'beach');
  await waitSingleAmbient(page, 'beach');
  await switchTo(page, 'snow');
  await waitSingleAmbient(page, 'snow');

  const audio = await audioState(page);
  expect(audio.currentArenaId).toBe('snow');
  expect(audio.ambients.map((entry) => entry.id)).toEqual(['snow']);
  expect(audio.plays.ambient).toBeGreaterThanOrEqual(startPlays + 3);
  expect(audio.musicPlaying).toBe(true);
});

test('голос по умолчанию ВЫКЛ; включение даёт название буквы и прерывает прежнее', async ({ page }) => {
  await startGame(page);
  expect((await audioState(page)).settings.voice).toBe(false);
  await tapLetterForSfx(page, 'а', 'tap');
  expect((await audioState(page)).plays.voice).toBe(0);
  expect((await audioState(page)).gains.voice).toBe(0);

  await setSound(page, { voice: true });
  await tapLetterForSfx(page, 'б', 'tap');
  await waitVoice(page, 'б', 1);

  // Повторное касание сразу: прежняя подсказка прерывается, не наслаивается.
  const state = await meadowState(page);
  const letter = state.letters.find((item) => item.char === 'б');
  const pos = await hitPointFor(page, letter);
  await tap(page, pos.x, pos.y);
  await waitVoice(page, 'б', 2);

  const audio = await audioState(page);
  expect(audio.lastVoice).toBe('б');
  expect(audio.voiceInterrupts).toBeGreaterThanOrEqual(1);
  expect(audio.gains.voice).toBeGreaterThan(0);
  expect(audio.plays.sfx).toBeGreaterThanOrEqual(3);
});

test('необязательность: игра полностью проходима со звуком ВЫКЛ', async ({ page }) => {
  const external = trackExternalRequests(page);
  const audioUrls = trackAudioRequests(page);
  await startGame(page);
  await setSound(page, { sfx: false, music: false, voice: false });

  // Сборка слова и «Разойтись».
  await formPresetWord(page, 'луг');
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.word === 'луг' && state.count === 13 && !state.forming && state.wordLetters === 'луг';
  }, null, { timeout: 20_000 });
  await page.locator('#disperse-word').click();
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.word === null && !state.forming;
  }, null, { timeout: 20_000 });

  // Пауза фиксирует сцену для точного переноса (звук и так выключен).
  await page.locator('#toggle-motion').click();
  await page.waitForFunction(() => window.__MEADOW_STATE__().paused === true, null, { timeout: 5000 });
  await tapLetter(page, 'а');
  await page.waitForFunction(() => window.__MEADOW_STATE__().selected === 'а', null, { timeout: 5000 });

  await page.locator('#pin-letter').click();
  await page.waitForFunction(() => window.__MEADOW_STATE__().letters.some((letter) => letter.char === 'а' && letter.pinned), null, { timeout: 5000 });

  const pinned = (await meadowState(page)).letters.find((letter) => letter.char === 'а');
  await dragLetterTo(page, pinned.id, 4.6, -4.4);
  const moved = (await meadowState(page)).letters.find((letter) => letter.id === pinned.id);
  expect(Math.hypot(moved.x - pinned.x, moved.z - pinned.z)).toBeGreaterThan(0.3);
  expect(moved.pinned).toBe(true);

  await page.locator('#pin-letter').click();
  await page.waitForFunction((id) => {
    const letter = window.__MEADOW_STATE__().letters.find((item) => item.id === id);
    return letter && !letter.pinned;
  }, pinned.id, { timeout: 5000 });

  const count = (await meadowState(page)).count;
  await page.locator('#duplicate-letter').click();
  await page.waitForFunction((n) => window.__MEADOW_STATE__().count === n, count + 1, { timeout: 5000 });
  await page.locator('#delete-letter').click();
  await page.waitForFunction((n) => window.__MEADOW_STATE__().count === n, count, { timeout: 5000 });
  await page.locator('#undo-action').click();
  await page.waitForFunction((n) => window.__MEADOW_STATE__().count === n, count + 1, { timeout: 5000 });

  await page.locator('#toggle-motion').click();
  await page.locator('#alphabet-open').click();
  await page.locator('[data-add-letter="ю"]').click();
  await page.waitForFunction((n) => window.__MEADOW_STATE__().count === n, count + 2, { timeout: 5000 });

  const audio = await audioState(page);
  expect(audio.plays).toEqual({ sfx: 0, music: 0, ambient: 0, voice: 0 });
  expect(audioUrls).toEqual([]);
  expect(external).toEqual([]);
  const state = await meadowState(page);
  expect(state.count).toBe(count + 2);
  expect(state.word).toBeNull();
});
