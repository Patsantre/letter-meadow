import { expect, test } from '@playwright/test';
import { SAND_TRACK_LIFE, SEA_BANK, seaX } from '../../src/beach.js';

// C1: песчаный берег — карточка, переходы с сохранением, предметы, следы на
// песке, кромка моря как ограничение, освобождение ресурсов и резерв F3.
// Предикаты page.waitForFunction используют литералы/аргументы: Node-константы
// внутри браузера не видны; ожидания покоя — адаптивные по renderCount.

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

// Паузные сцены: счётчик читается ДО перехода — пока сцена на паузе, кадров
// во время работы с диалогом нет, и единственный кадр восстановления гарантированно
// даёт прирост. (Читать после нельзя: этот кадр может проскочить до чтения.)
async function switchAndRender(page, arenaId) {
  const before = (await meadowState(page)).renderCount;
  await switchTo(page, arenaId);
  await page.waitForFunction((n) => window.__MEADOW_STATE__().renderCount > n, before, { timeout: 10_000 });
}

// Живые сцены: счётчик читается ПОСЛЕ подтверждённого перехода — иначе ожидание
// удовлетворилось бы кадрами прежней арены во время диалога, и замер попал бы
// до первого кадра нового окружения.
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

// Плоские предметы (звезда, рябь) ниже проекции root+0.4: хват ищем смещениями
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

test('карточка берега: крупная картинка, свободный доступ, тематическая полка без ошибок', async ({ page }) => {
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
  await expect(page.locator('[data-arena="beach"] .arena-picture svg')).toBeVisible();
  const box = await page.locator('[data-arena="beach"]').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(48);
  expect(box.height).toBeGreaterThanOrEqual(48);
  await page.locator('[data-arena="beach"]').click();
  await page.waitForFunction(() => window.__MEADOW_STATE__().arena === 'beach', null, { timeout: 10_000 });

  const state = await meadowState(page);
  expect(state.arenaName).toBe('Песчаный берег');
  expect(state.objectCount).toBeGreaterThan(0);
  expect(state.objects.some((o) => o.variant === 'shell-scallop')).toBe(true);
  expect(state.objects.some((o) => o.variant === 'driftwood')).toBe(true);
  expect(state.objects.some((o) => o.variant === 'beach-rock')).toBe(true);
  await expect(page.locator('.scene-title span')).toHaveText('ПЕСЧАНЫЙ БЕРЕГ · 003');
  await expect(page.locator('.live-pill')).toContainText('БЕРЕГ');

  // Полка берега: три тематические группы, все варианты с цветными точками.
  const expected = { 'beach-shells': 4, 'beach-stones': 2, 'beach-wood': 2 };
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
  // Офлайн: берег процедурный, картинка инлайн-SVG — внешних запросов нет.
  expect(external).toEqual([]);
});

test('переход луг→берег→луг сохраняет обе сцены; берег переживает reload', async ({ page }) => {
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

  // Берег: свежая локация стартует живой — ставим на паузу для чистоты замера.
  await switchAndRender(page, 'beach');
  await page.locator('#toggle-motion').click();
  const beachLetter = await letterByChar(page, 'б');
  await dragLetterTo(page, beachLetter.id, -3.5, 2.5);
  await placeAtFreeSpot(page, 'beach-shells', 'shell-scallop');
  await page.evaluate(() => window.__saveNow());
  const beachSaved = await meadowState(page);
  expect(beachSaved.arena).toBe('beach');
  expect(beachSaved.objects.some((o) => o.variant === 'shell-scallop')).toBe(true);

  await switchAndRender(page, 'meadow');
  expectSceneMatches(await meadowState(page), meadowSaved, 'возврат на луг');
  await switchAndRender(page, 'beach');
  expectSceneMatches(await meadowState(page), beachSaved, 'возврат на берег');

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const restored = await meadowState(page);
  expect(restored.arena).toBe('beach');
  expectSceneMatches(restored, beachSaved, 'reload берега');
  await switchAndRender(page, 'meadow');
  expectSceneMatches(await meadowState(page), meadowSaved, 'луг после reload берега');
  expect(errors).toEqual([]);
});

test('предмет берега: постановка, перенос, поворот и удаление', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await switchAndRender(page, 'beach');
  await page.locator('#toggle-motion').click();

  const added = await placeAtFreeSpot(page, 'beach-shells', 'starfish');
  expect(added.variant).toBe('starfish');
  expect(added.movable).toBe(true);
  await expect(page.locator('#object-toolbar')).toBeVisible();

  // Перенос предмета по песку с компенсацией параллакса.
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

test('следы на песке: появляются от переноса и прогулки, затухают, лимит и пауза', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await switchAndRender(page, 'beach');
  // Свежая арена живая: гуляющие буквы уже оставляют первые следы — это
  // штатное поведение; лимит соблюдается с самого начала.
  const initial = await meadowState(page);
  expect(initial.paused).toBe(false);
  expect(initial.sandTracks).toBeLessThanOrEqual(initial.maxSandTracks);

  // Перенос буквы по песку оставляет следы.
  const letter = await letterByChar(page, 'а');
  await dragLetterTo(page, letter.id, 4, 3);
  const afterDrag = await meadowState(page);
  expect(afterDrag.sandTracks).toBeGreaterThan(0);
  expect(afterDrag.sandTracks).toBeLessThanOrEqual(afterDrag.maxSandTracks);

  // Серия длинных переносов: лимит следов не превышается, пул не растёт.
  for (let i = 0; i < 8; i += 1) {
    const target = i % 2 === 0 ? { x: -3, z: -4 } : { x: 5, z: 4 };
    await dragLetterTo(page, letter.id, target.x, target.z);
    const state = await meadowState(page);
    expect(state.sandTracks).toBeLessThanOrEqual(state.maxSandTracks);
  }
  expect((await meadowState(page)).sandTracks).toBeGreaterThan(0);

  // Следы плавно исчезают: после жизни следа активных не остаётся.
  const elapsed = (await meadowState(page)).elapsed;
  await page.evaluate((t) => window.__seek(t), elapsed + SAND_TRACK_LIFE + 2);
  await page.waitForFunction(() => window.__MEADOW_STATE__().sandTracks === 0, null, { timeout: 10_000 });

  // На паузе новые следы не создаются.
  expect((await meadowState(page)).paused).toBe(true);
  await dragLetterTo(page, letter.id, 1, 1);
  expect((await meadowState(page)).sandTracks).toBe(0);

  // Прогулка буквы снова оставляет следы после продолжения.
  await page.evaluate(() => window.__play());
  await page.waitForFunction(() => window.__MEADOW_STATE__().sandTracks > 0, null, { timeout: 15_000 });
  const walking = await meadowState(page);
  expect(walking.sandTracks).toBeLessThanOrEqual(walking.maxSandTracks);
  expect(errors).toEqual([]);
});

test('кромка моря: буква и закреплённая группа не заходят в воду (A05)', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await switchAndRender(page, 'beach');
  await page.locator('#toggle-motion').click();

  // Одиночный перенос к воде: буква остаётся на dry-песке у кромки.
  const letter = await letterByChar(page, 'а');
  await dragLetterTo(page, letter.id, -8.5, 0);
  const placed = (await meadowState(page)).letters.find((l) => l.id === letter.id);
  const bank = seaX(placed.z) + SEA_BANK;
  expect(placed.x).toBeGreaterThanOrEqual(bank - 0.05);
  expect(placed.x).toBeLessThan(-4.5);

  // Группа из двух букв: общий перенос к морю сохраняет взаимные координаты.
  // Перенос оставил букву выбранной — сбрасываем выбор, тапы собирают компанию.
  await page.evaluate(() => document.querySelector('#scene canvas')
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect((await meadowState(page)).selectedCount).toBe(0);
  const first = await letterByChar(page, 'г');
  const second = await letterByChar(page, 'д');
  const firstPoint = await hitPointFor(page, first);
  await tap(page, firstPoint.x, firstPoint.y);
  const secondPoint = await hitPointFor(page, second);
  await tap(page, secondPoint.x, secondPoint.y);
  expect((await meadowState(page)).selectedCount).toBe(2);
  const before = await meadowState(page);
  const a = before.letters.find((l) => l.id === first.id);
  const b = before.letters.find((l) => l.id === second.id);
  const distanceBefore = Math.hypot(a.x - b.x, a.z - b.z);
  await dragLetterTo(page, second.id, -8, 2);
  const after = await meadowState(page);
  const a2 = after.letters.find((l) => l.id === first.id);
  const b2 = after.letters.find((l) => l.id === second.id);
  expect(Math.hypot(a2.x - b2.x, a2.z - b2.z)).toBeCloseTo(distanceBefore, 2);
  for (const item of [a2, b2]) {
    expect(item.x).toBeGreaterThanOrEqual(seaX(item.z) + SEA_BANK - 0.05);
  }
  // Все буквы сцены на песке.
  for (const item of after.letters) {
    expect(item.x).toBeGreaterThanOrEqual(seaX(item.z) + SEA_BANK - 0.05);
  }
  expect(errors).toEqual([]);
});

test('S3: серия Луг→Берег→Луг ×3 не растит GPU-ресурсы, следы освобождаются', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);

  // Прогрев: первый визит на берег загружает кеши береговых предметов. Серия
  // идёт живой: гуляющие буквы сразу делают следы видимыми, и геометрия пула
  // загружается в GPU на каждом визите одинаково (на паузе следов нет).
  await switchAndRenderLive(page, 'beach');
  const beachBase = await meadowState(page);
  expect(beachBase.sandTracks).toBeGreaterThan(0);
  await switchAndRenderLive(page, 'meadow');
  const meadowBase = await meadowState(page);
  const baseline = {
    meadow: { geometries: meadowBase.geometries, textures: meadowBase.textures },
    beach: { geometries: beachBase.geometries, textures: beachBase.textures },
  };
  expect(beachBase.geometries).toBeGreaterThan(0);

  const series = [];
  for (const arenaId of ['beach', 'meadow', 'beach', 'meadow', 'beach', 'meadow']) {
    await switchAndRenderLive(page, arenaId);
    const state = await meadowState(page);
    series.push({ arena: arenaId, geometries: state.geometries, textures: state.textures });
    expect(state.geometries, `geometries после перехода в ${arenaId}`).toBe(baseline[arenaId].geometries);
    expect(state.textures, `textures после перехода в ${arenaId}`).toBe(baseline[arenaId].textures);
    if (arenaId === 'meadow') expect(state.sandTracks).toBe(0);
  }
  console.log(`[C1/S3] baseline=${JSON.stringify(baseline)} series=${JSON.stringify(series)}`);
  expect(errors).toEqual([]);
});

test('F3: oversized-сцена берега — рабочая сцена 60, полный оригинал в резерве beach', async ({ page }) => {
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
    schemaVersion: 3, arena: 'beach', alphabet: 'ru', groupSeq: 1,
    letters, objects: [], word: null, settings: { paused: true }, camera: null,
  });
  // Инъекция до запуска main.js; guard по sessionStorage от повторной инъекции.
  await page.addInitScript((save) => {
    if (sessionStorage.getItem('__beach_injected__')) return;
    localStorage.setItem('letter-meadow:active-arena', 'beach');
    localStorage.setItem('letter-meadow:arena:beach', save);
    sessionStorage.setItem('__beach_injected__', '1');
  }, text);
  await page.goto('/');
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();

  await expect(page.locator('#toast')).toHaveText('Сцена сокращена: показано 60 из 70 букв. Полный оригинал сохранён в резервной копии');
  const state = await meadowState(page);
  expect(state.arena).toBe('beach');
  expect(state.count).toBe(60);
  expect(state.paused).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('letter-meadow:reserve:beach'))).toBe(text);
  expect(await page.evaluate(() => localStorage.getItem('letter-meadow:reserve:meadow'))).toBeNull();

  // Автосейв не заменяет оригинал; reload открывает ту же рабочую сцену.
  await page.evaluate(() => window.__saveNow());
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('letter-meadow:arena:beach')).letters.length)).toBe(60);
  expect(await page.evaluate(() => localStorage.getItem('letter-meadow:reserve:beach'))).toBe(text);
  const reserve = await page.evaluate(() => window.__loadReserve('beach'));
  expect(reserve.ok).toBe(true);
  expect(reserve.data.letters).toHaveLength(70);
  await page.reload();
  await waitSceneReady(page);
  expect((await meadowState(page)).count).toBe(60);
  expect(await page.evaluate(() => localStorage.getItem('letter-meadow:reserve:beach'))).toBe(text);
  expect(errors).toEqual([]);
});
