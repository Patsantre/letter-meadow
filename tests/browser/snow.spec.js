import { expect, test } from '@playwright/test';
import { ICE, inIce } from '../../src/snow.js';

// C2: снежная поляна — карточка, переходы с сохранением, предметы, скольжение
// на льду (остановка касанием, пределы участка, pinned не скользят),
// освобождение ресурсов и резерв F3. Предикаты page.waitForFunction используют
// литералы/аргументы: Node-константы внутри браузера не видны; ожидания покоя —
// адаптивные по renderCount.

async function waitSceneReady(page) {
  await page.waitForFunction(() => window.__SCENE_READY__ === true, null, { timeout: 30_000 });
}

async function meadowState(page) {
  return page.evaluate(() => window.__MEADOW_STATE__());
}

async function startGame(page, alphabet = 'ru') {
  await page.goto('/');
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeVisible();
  await page.locator(`[data-start-alphabet="${alphabet}"]`).click();
  await page.locator('#start-play').click();
  await expect(page.locator('#start-dialog')).toBeHidden();
}

async function switchTo(page, arenaId) {
  await page.locator('#arena-open').click();
  await expect(page.locator('#arena-dialog')).toBeVisible();
  await page.locator(`[data-arena="${arenaId}"]`).click();
  await expect(page.locator('#arena-dialog')).toBeHidden();
  await page.waitForFunction((id) => window.__MEADOW_STATE__().arena === id, arenaId, { timeout: 10_000 });
}

// Паузные сцены: счётчик читается ДО перехода — единственный кадр восстановления
// гарантированно даёт прирост (читать после нельзя: кадр может проскочить).
async function switchAndRender(page, arenaId) {
  const before = (await meadowState(page)).renderCount;
  await switchTo(page, arenaId);
  await page.waitForFunction((n) => window.__MEADOW_STATE__().renderCount > n, before, { timeout: 10_000 });
}

// Живые сцены: счётчик читается ПОСЛЕ подтверждённого перехода — иначе ожидание
// удовлетворилось бы кадрами прежней арены во время диалога.
async function switchAndRenderLive(page, arenaId) {
  await switchTo(page, arenaId);
  const before = (await meadowState(page)).renderCount;
  await page.waitForFunction((n) => window.__MEADOW_STATE__().renderCount > n, before, { timeout: 10_000 });
}

async function letterByChar(page, char) {
  const state = await meadowState(page);
  return state.letters.find((item) => item.char === char);
}

async function hitPointFor(page, letter) {
  const offsets = [[0, 0], [0, -12], [0, 12], [-12, 0], [12, 0], [0, -24], [0, 24]];
  for (const [dx, dy] of offsets) {
    const x = letter.screenX + dx;
    const y = letter.screenY + dy;
    const hit = await page.evaluate(([px, py]) => window.__letterAtScreen(px, py), [x, y]);
    if (hit === letter.char) return { x, y };
  }
  return { x: letter.screenX, y: letter.screenY };
}

async function tap(page, x, y) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
}

// Плоские предметы (льдина, наст) ниже проекции root+0.4: хват ищем смещениями
// вниз от экранного центра и проверяем лучом __objectAtScreen.
async function hitPointForObject(page, object) {
  const offsets = [[0, 14], [0, 8], [0, 20], [0, 0], [-8, 14], [8, 14], [0, 28]];
  for (const [dx, dy] of offsets) {
    const x = object.screenX + dx;
    const y = object.screenY + dy;
    const hit = await page.evaluate(([px, py]) => window.__objectAtScreen(px, py), [x, y]);
    if (hit === object.variant) return { x, y };
  }
  return { x: object.screenX, y: object.screenY + 14 };
}

// Точный перенос буквы: первый ход за порог drag фиксирует наземную точку
// старта, от неё считается дельта (параллакс хвата компенсируется).
async function dragLetterTo(page, letterId, tx, tz) {
  const cur = (await meadowState(page)).letters.find((l) => l.id === letterId);
  const grab = await hitPointFor(page, cur);
  const goal = await page.evaluate(([x, z]) => window.__groundScreen(x, z), [tx, tz]);
  const dx = goal.x - grab.x;
  const dy = goal.y - grab.y;
  const len = Math.hypot(dx, dy) || 1;
  const start = { x: grab.x + (dx / len) * 14, y: grab.y + (dy / len) * 14 };
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y);
  const groundStart = await page.evaluate(([x, y]) => window.__groundAtScreen(x, y), [start.x, start.y]);
  const need = { x: tx - cur.x + groundStart.x, z: tz - cur.z + groundStart.z };
  const target = await page.evaluate(([x, z]) => window.__groundScreen(x, z), [need.x, need.z]);
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await page.mouse.up();
}

async function placeAtFreeSpot(page, group, variant) {
  const vp = page.viewportSize();
  const before = await meadowState(page);
  const spots = [[0.8, 0.3], [0.84, 0.42], [0.76, 0.24], [0.86, 0.5], [0.72, 0.2]];
  await page.locator('#object-picker-open').click();
  await expect(page.locator('#object-shelf')).toBeVisible();
  await page.locator(`[data-object-group="${group}"]`).click();
  await page.locator(`[data-object-variant="${variant}"]`).click();
  for (const [fx, fy] of spots) {
    const point = { x: vp.width * fx, y: vp.height * fy };
    await tap(page, point.x, point.y);
    const after = await meadowState(page);
    if (after.objectCount > before.objectCount) {
      const added = after.objects.find((object) => !before.objects.some((old) => old.id === object.id));
      await page.locator('#object-shelf-close').click();
      return added;
    }
  }
  throw new Error(`не удалось поставить ${variant}`);
}

function expectSceneMatches(state, saved, label) {
  expect(state.count, `${label}: буквы`).toBe(saved.count);
  expect(state.objectCount, `${label}: предметы`).toBe(saved.objectCount);
  for (const letter of saved.letters) {
    const back = state.letters.find((l) => l.id === letter.id);
    expect(back, `${label}: буква ${letter.id} (${letter.char})`).toBeTruthy();
    expect(Math.hypot(back.x - letter.x, back.z - letter.z), `${label}: буква ${letter.char}`).toBeLessThan(0.05);
  }
  for (const object of saved.objects) {
    const back = state.objects.find((o) => o.id === object.id);
    expect(back, `${label}: предмет ${object.id} (${object.variant})`).toBeTruthy();
    expect(Math.hypot(back.x - object.x, back.z - object.z), `${label}: предмет ${object.variant}`).toBeLessThan(0.05);
  }
}

test('карточка снега: крупная картинка, свободный доступ, тематическая полка без ошибок', async ({ page }) => {
  const errors = [];
  const external = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('request', (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.startsWith('http://127.0.0.1:4173')) external.push(url);
  });
  await startGame(page);

  await page.locator('#arena-open').click();
  await expect(page.locator('#arena-dialog')).toBeVisible();
  await expect(page.locator('[data-arena]')).toHaveCount(4);
  await expect(page.locator('[data-arena="snow"] .arena-picture svg')).toBeVisible();
  const box = await page.locator('[data-arena="snow"]').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(48);
  expect(box.height).toBeGreaterThanOrEqual(48);
  await page.locator('[data-arena="snow"]').click();
  await page.waitForFunction(() => window.__MEADOW_STATE__().arena === 'snow', null, { timeout: 10_000 });

  const state = await meadowState(page);
  expect(state.arenaName).toBe('Снежная поляна');
  expect(state.arenaCount).toBe(4);
  expect(state.objectCount).toBeGreaterThan(0);
  expect(state.objects.some((o) => o.variant === 'snow-fir')).toBe(true);
  expect(state.objects.some((o) => o.variant === 'snowman')).toBe(true);
  expect(state.objects.some((o) => o.variant === 'snow-drift')).toBe(true);
  // Начальная расстановка не заходит на участок льда.
  for (const object of state.objects) expect(inIce(object.x, object.z)).toBe(false);
  await expect(page.locator('.scene-title span')).toHaveText('СНЕЖНАЯ ПОЛЯНА · 004');
  await expect(page.locator('.live-pill')).toContainText('СНЕГ');

  // Полка снега: три тематические группы, все варианты с цветными точками.
  const expected = { 'snow-drifts': 3, 'snow-trees': 3, 'snow-ice': 2 };
  await page.locator('#object-picker-open').click();
  await expect(page.locator('#object-shelf')).toBeVisible();
  const groups = page.locator('[data-object-group]');
  await expect(groups).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    const group = groups.nth(i);
    const id = await group.getAttribute('data-object-group');
    await group.click();
    const variants = page.locator('[data-object-variant]');
    await expect(variants, id).toHaveCount(expected[id]);
    for (let v = 0; v < expected[id]; v += 1) {
      const background = await variants.nth(v).locator('.variant-dot').evaluate((el) => el.style.background);
      expect(background, `${id} dot`).toBeTruthy();
    }
  }
  await page.locator('#object-shelf-close').click();
  expect(errors).toEqual([]);
  // Офлайн: снег процедурный, картинка инлайн-SVG — внешних запросов нет.
  expect(external).toEqual([]);
});

test('переход луг→снег→луг сохраняет обе сцены; снег переживает reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await page.locator('#toggle-motion').click();

  // Луг: своя расстановка.
  const meadowLetter = await letterByChar(page, 'е');
  await dragLetterTo(page, meadowLetter.id, 3.5, 2.5);
  await placeAtFreeSpot(page, 'wildflowers', 'daisy');
  await page.evaluate(() => window.__saveNow());
  const meadowSaved = await meadowState(page);

  // Снег: свежая локация стартует живой — ставим на паузу для чистоты замера.
  await switchAndRender(page, 'snow');
  await page.locator('#toggle-motion').click();
  const snowLetter = await letterByChar(page, 'б');
  await dragLetterTo(page, snowLetter.id, -3.5, 2.5);
  await placeAtFreeSpot(page, 'snow-trees', 'snowman');
  await page.evaluate(() => window.__saveNow());
  const snowSaved = await meadowState(page);
  expect(snowSaved.arena).toBe('snow');
  expect(snowSaved.objects.some((o) => o.variant === 'snowman')).toBe(true);

  await switchAndRender(page, 'meadow');
  expectSceneMatches(await meadowState(page), meadowSaved, 'возврат на луг');
  await switchAndRender(page, 'snow');
  expectSceneMatches(await meadowState(page), snowSaved, 'возврат на снег');

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const restored = await meadowState(page);
  expect(restored.arena).toBe('snow');
  expectSceneMatches(restored, snowSaved, 'reload снега');
  await switchAndRender(page, 'meadow');
  expectSceneMatches(await meadowState(page), meadowSaved, 'луг после reload снега');
  expect(errors).toEqual([]);
});

test('предмет снега: постановка, перенос, поворот и удаление', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await switchAndRender(page, 'snow');
  await page.locator('#toggle-motion').click();

  const added = await placeAtFreeSpot(page, 'snow-trees', 'snowman');
  expect(added.variant).toBe('snowman');
  expect(added.movable).toBe(true);
  await expect(page.locator('#object-toolbar')).toBeVisible();

  // Перенос предмета по снегу с компенсацией параллакса.
  const cur = (await meadowState(page)).objects.find((o) => o.id === added.id);
  const grab = await hitPointForObject(page, cur);
  const goal = await page.evaluate(() => window.__groundScreen(-2.5, -3.5));
  const dx = goal.x - grab.x;
  const dy = goal.y - grab.y;
  const len = Math.hypot(dx, dy) || 1;
  const start = { x: grab.x + (dx / len) * 14, y: grab.y + (dy / len) * 14 };
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y);
  const groundStart = await page.evaluate(([x, y]) => window.__groundAtScreen(x, y), [start.x, start.y]);
  const need = await page.evaluate(([x, z]) => window.__groundScreen(x, z), [-2.5 - cur.x + groundStart.x, -3.5 - cur.z + groundStart.z]);
  await page.mouse.move(need.x, need.y, { steps: 6 });
  await page.mouse.up();
  const moved = (await meadowState(page)).objects.find((o) => o.id === added.id);
  expect(Math.hypot(moved.x - -2.5, moved.z - -3.5)).toBeLessThan(0.4);

  // Поворот и удаление через тулбар предмета.
  const tapPoint = await hitPointForObject(page, moved);
  await tap(page, tapPoint.x, tapPoint.y);
  await expect(page.locator('#object-toolbar')).toBeVisible();
  const beforeHeading = (await meadowState(page)).objects.find((o) => o.id === added.id).heading;
  await page.locator('#rotate-object').click();
  const rotated = (await meadowState(page)).objects.find((o) => o.id === added.id);
  expect(rotated.heading).toBeCloseTo(beforeHeading + Math.PI / 4, 5);
  const countBefore = (await meadowState(page)).objectCount;
  await page.locator('#delete-object').click();
  const after = await meadowState(page);
  expect(after.objectCount).toBe(countBefore - 1);
  expect(after.objects.some((o) => o.id === added.id)).toBe(false);
  expect(errors).toEqual([]);
});

test('скольжение на льду: постановка даёт мягкий glide, касание останавливает, буква не покидает лёд', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await switchAndRenderLive(page, 'snow');
  expect((await meadowState(page)).paused).toBe(false);

  // Перенос буквы на середину льда: после постановки она мягко скользит.
  const letter = await letterByChar(page, 'а');
  await dragLetterTo(page, letter.id, ICE.x, ICE.z);
  await page.waitForFunction((id) => {
    const item = window.__MEADOW_STATE__().letters.find((l) => l.id === id);
    return item && item.sliding === true;
  }, letter.id, { timeout: 5_000 });
  const glideStart = (await meadowState(page)).letters.find((l) => l.id === letter.id);
  expect(inIce(glideStart.x, glideStart.z)).toBe(true);

  // Буква действительно перемещается и остаётся на льду.
  await page.waitForTimeout(350);
  const gliding = (await meadowState(page)).letters.find((l) => l.id === letter.id);
  expect(Math.hypot(gliding.x - glideStart.x, gliding.z - glideStart.z)).toBeGreaterThan(0.04);
  expect(inIce(gliding.x, gliding.z)).toBe(true);
  expect(gliding.sliding).toBe(true);

  // Касание останавливает скольжение: буква замирает на месте.
  const hit = await hitPointFor(page, gliding);
  await tap(page, hit.x, hit.y);
  const stopped = (await meadowState(page)).letters.find((l) => l.id === letter.id);
  expect(stopped.sliding).toBe(false);
  await page.waitForTimeout(400);
  const settled = (await meadowState(page)).letters.find((l) => l.id === letter.id);
  expect(settled.sliding).toBe(false);
  expect(Math.hypot(settled.x - stopped.x, settled.z - stopped.z)).toBeLessThan(0.06);
  expect(inIce(settled.x, settled.z)).toBe(true);

  // Прогулка, начатая на льду, снова даёт мягкое скольжение; тап останавливает.
  const hit2 = await hitPointFor(page, settled);
  await tap(page, hit2.x, hit2.y);
  await page.locator('[data-motion="walk"]').click();
  await page.waitForFunction((id) => {
    const item = window.__MEADOW_STATE__().letters.find((l) => l.id === id);
    return item && item.sliding === true;
  }, letter.id, { timeout: 5_000 });
  const walking = (await meadowState(page)).letters.find((l) => l.id === letter.id);
  expect(inIce(walking.x, walking.z)).toBe(true);
  const hit3 = await hitPointFor(page, walking);
  await tap(page, hit3.x, hit3.y);
  expect((await meadowState(page)).letters.find((l) => l.id === letter.id).sliding).toBe(false);
  expect(errors).toEqual([]);
});

test('закреплённые буква и группа на льду не скользят и не деформируются (A05)', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await switchAndRender(page, 'snow');
  await page.locator('#toggle-motion').click();

  // Одиночная буква на льду, закреплена.
  const single = await letterByChar(page, 'а');
  await dragLetterTo(page, single.id, ICE.x, ICE.z);
  await page.locator('#pin-letter').click();
  expect((await meadowState(page)).letters.find((l) => l.id === single.id).pinned).toBe(true);

  // Группа из двух букв на льду: расставляем, собираем тапами и закрепляем.
  await page.evaluate(() => document.querySelector('#scene canvas')
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  const first = await letterByChar(page, 'г');
  const second = await letterByChar(page, 'д');
  await dragLetterTo(page, first.id, 6.2, 4.3);
  await dragLetterTo(page, second.id, 7.4, 5.1);
  await page.evaluate(() => document.querySelector('#scene canvas')
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  const firstPoint = await hitPointFor(page, (await meadowState(page)).letters.find((l) => l.id === first.id));
  await tap(page, firstPoint.x, firstPoint.y);
  const secondPoint = await hitPointFor(page, (await meadowState(page)).letters.find((l) => l.id === second.id));
  await tap(page, secondPoint.x, secondPoint.y);
  expect((await meadowState(page)).selectedCount).toBe(2);
  await page.locator('#pin-letter').click();

  const before = await meadowState(page);
  const ids = [single.id, first.id, second.id];
  for (const id of ids) {
    const item = before.letters.find((l) => l.id === id);
    expect(item.pinned).toBe(true);
    expect(inIce(item.x, item.z)).toBe(true);
  }
  const a = before.letters.find((l) => l.id === first.id);
  const b = before.letters.find((l) => l.id === second.id);
  const distanceBefore = Math.hypot(a.x - b.x, a.z - b.z);

  // Живой луг вокруг: закреплённые на льду остаются на своих местах.
  await page.evaluate(() => window.__play());
  await page.waitForTimeout(1200);
  const after = await meadowState(page);
  for (const id of ids) {
    const was = before.letters.find((l) => l.id === id);
    const now = after.letters.find((l) => l.id === id);
    expect(now.sliding, `буква ${id} не скользит`).toBe(false);
    expect(Math.hypot(now.x - was.x, now.z - was.z), `буква ${id} на месте`).toBeLessThan(0.05);
  }
  const a2 = after.letters.find((l) => l.id === first.id);
  const b2 = after.letters.find((l) => l.id === second.id);
  expect(Math.hypot(a2.x - b2.x, a2.z - b2.z)).toBeCloseTo(distanceBefore, 2);
  expect(errors).toEqual([]);
});

test('S3: серия Луг→Снег→Луг ×3 не растит GPU-ресурсы, окружение освобождается', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);

  // Прогрев: первый визит на снег загружает кеши снежных предметов. Серия
  // идёт живой; скольжение не создаёт геометрии, только меняет позиции.
  await switchAndRenderLive(page, 'snow');
  const snowBase = await meadowState(page);
  await switchAndRenderLive(page, 'meadow');
  const meadowBase = await meadowState(page);
  const baseline = {
    meadow: { geometries: meadowBase.geometries, textures: meadowBase.textures },
    snow: { geometries: snowBase.geometries, textures: snowBase.textures },
  };
  expect(snowBase.geometries).toBeGreaterThan(0);

  const series = [];
  for (const arenaId of ['snow', 'meadow', 'snow', 'meadow', 'snow', 'meadow']) {
    await switchAndRenderLive(page, arenaId);
    const state = await meadowState(page);
    series.push({ arena: arenaId, geometries: state.geometries, textures: state.textures });
    expect(state.geometries, `geometries после перехода в ${arenaId}`).toBe(baseline[arenaId].geometries);
    expect(state.textures, `textures после перехода в ${arenaId}`).toBe(baseline[arenaId].textures);
    if (arenaId === 'snow') expect(state.sandTracks).toBe(0);
  }
  console.log(`[C2/S3] baseline=${JSON.stringify(baseline)} series=${JSON.stringify(series)}`);
  expect(errors).toEqual([]);
});

test('F3: oversized-сцена снега — рабочая сцена 60, полный оригинал в резерве snow', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const RU = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
  const letters = Array.from({ length: 70 }, (_, i) => ({
    id: i + 1,
    char: RU[i % RU.length],
    color: 0xe98978,
    x: -3 + (i % 10) * 1.1,
    z: -6 + (i % 13),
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
  }));
  const text = JSON.stringify({
    schemaVersion: 3, arena: 'snow', alphabet: 'ru', groupSeq: 1,
    letters, objects: [], word: null, settings: { paused: true }, camera: null,
  });
  // Инъекция до запуска main.js; guard по sessionStorage от повторной инъекции.
  await page.addInitScript((save) => {
    if (sessionStorage.getItem('__snow_injected__')) return;
    localStorage.setItem('letter-meadow:active-arena', 'snow');
    localStorage.setItem('letter-meadow:arena:snow', save);
    sessionStorage.setItem('__snow_injected__', '1');
  }, text);
  await page.goto('/');
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();

  await expect(page.locator('#toast')).toHaveText('Сцена сокращена: показано 60 из 70 букв. Полный оригинал сохранён в резервной копии');
  const state = await meadowState(page);
  expect(state.arena).toBe('snow');
  expect(state.count).toBe(60);
  expect(state.paused).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('letter-meadow:reserve:snow'))).toBe(text);
  expect(await page.evaluate(() => localStorage.getItem('letter-meadow:reserve:meadow'))).toBeNull();

  // Автосейв не заменяет оригинал; reload открывает ту же рабочую сцену.
  await page.evaluate(() => window.__saveNow());
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('letter-meadow:arena:snow')).letters.length)).toBe(60);
  expect(await page.evaluate(() => localStorage.getItem('letter-meadow:reserve:snow'))).toBe(text);
  const reserve = await page.evaluate(() => window.__loadReserve('snow'));
  expect(reserve.ok).toBe(true);
  expect(reserve.data.letters).toHaveLength(70);
  await page.reload();
  await waitSceneReady(page);
  expect((await meadowState(page)).count).toBe(60);
  expect(await page.evaluate(() => localStorage.getItem('letter-meadow:reserve:snow'))).toBe(text);
  expect(errors).toEqual([]);
});
