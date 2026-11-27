import { expect, test } from '@playwright/test';

const GROUND_Y = 0.3;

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

async function tap(page, x, y) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
}

async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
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

async function letterByChar(page, char) {
  const state = await meadowState(page);
  return state.letters.find((item) => item.char === char);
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

test('выбор арены по крупной картинке: луг и лес открыты свободно', async ({ page }) => {
  await startGame(page);
  expect((await meadowState(page)).arena).toBe('meadow');

  await page.locator('#arena-open').click();
  await expect(page.locator('#arena-dialog')).toBeVisible();
  const cards = page.locator('[data-arena]');
  await expect(cards).toHaveCount(4);
  await expect(page.locator('[data-arena="meadow"] .arena-picture svg')).toBeVisible();
  await expect(page.locator('[data-arena="forest"] .arena-picture svg')).toBeVisible();
  await expect(page.locator('[data-arena="beach"] .arena-picture svg')).toBeVisible();
  await expect(page.locator('[data-arena="snow"] .arena-picture svg')).toBeVisible();
  for (const id of ['meadow', 'forest', 'beach', 'snow']) {
    const box = await page.locator(`[data-arena="${id}"]`).boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
  }
  await expect(page.locator('[data-arena="meadow"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('[data-arena="forest"]').click();
  await page.waitForFunction(() => window.__MEADOW_STATE__().arena === 'forest', null, { timeout: 10_000 });
  const forest = await meadowState(page);
  expect(forest.arenaName).toBe('Лесная поляна');
  expect(forest.objectCount).toBeGreaterThan(0);
  expect(forest.objects.some((o) => o.variant === 'stump')).toBe(true);
  expect(forest.objects.some((o) => o.platform)).toBe(true);

  // Полка леса — тематические группы, камера работает (сброс вида).
  await page.locator('#object-picker-open').click();
  await expect(page.locator('[data-object-group]')).toHaveCount(3);
  await page.locator('#object-shelf-close').click();
  await page.locator('#reset-view').click();
  expect((await meadowState(page)).cameraRadius).toBeGreaterThan(0);

  await switchTo(page, 'meadow');
  const meadow = await meadowState(page);
  expect(meadow.arena).toBe('meadow');
  expect(meadow.objects.some((o) => o.variant === 'daisy')).toBe(true);
});

test('особое взаимодействие леса: буква ставится на пень-площадку', async ({ page }) => {
  await startGame(page);
  await switchTo(page, 'forest');
  const state = await meadowState(page);
  const stump = state.objects.find((o) => o.variant === 'stump');
  expect(stump.platform).toBe(true);
  expect(stump.platformHeight).toBeGreaterThan(0);

  const letter = await letterByChar(page, 'а');
  // Перенос считается по дельте наземных точек от первого move-пикселя, а хват
  // приподнят над землёй — абсолютная цель неточна. Доводим букву к центру пня
  // несколькими переносами с компенсацией параллакса по фактической позиции.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const cur = (await meadowState(page)).letters.find((l) => l.id === letter.id);
    if (Math.hypot(cur.x - stump.x, cur.z - stump.z) < 0.18) break;
    const grab = await hitPointFor(page, cur);
    const groundStart = await page.evaluate(([x, y]) => window.__groundAtScreen(x, y), [grab.x, grab.y]);
    const need = { x: stump.x - cur.x + groundStart.x, z: stump.z - cur.z + groundStart.z };
    const target = await page.evaluate(([x, z]) => window.__groundScreen(x, z), [need.x, need.z]);
    await drag(page, grab, target);
    await page.waitForTimeout(120);
  }

  await page.waitForFunction(([id, lift]) => {
    const item = window.__MEADOW_STATE__().letters.find((l) => l.id === id);
    return item && item.platformHeight > 0 && item.y > 0.3 + lift * 0.8;
  }, [letter.id, stump.platformHeight], { timeout: 10_000 });
  const placed = (await meadowState(page)).letters.find((l) => l.id === letter.id);
  expect(placed.platformHeight).toBeCloseTo(stump.platformHeight, 2);
  expect(placed.y).toBeGreaterThan(GROUND_Y + stump.platformHeight * 0.8);
  expect(Math.hypot(placed.x - stump.x, placed.z - stump.z)).toBeLessThan(0.4);

  // Перенос буквы с пня возвращает её на землю.
  const vp = page.viewportSize();
  const off = await page.evaluate(([x, z]) => window.__groundScreen(x, z), [0.9, 0.8]);
  const from2 = await hitPointFor(page, placed);
  await drag(page, from2, off);
  await page.waitForFunction((id) => {
    const item = window.__MEADOW_STATE__().letters.find((l) => l.id === id);
    return item && item.platformHeight === 0;
  }, letter.id, { timeout: 10_000 });
  expect((await meadowState(page)).letters.find((l) => l.id === letter.id).platformHeight).toBe(0);
  expect(vp.width).toBeGreaterThan(0);
});

test('переход туда-обратно не теряет расстановку луга', async ({ page }) => {
  await startGame(page);
  // Пауза фиксирует буквы, чтобы сравнивать расстановку без дрейфа прогулок.
  await page.locator('#toggle-motion').click();
  const letter = await letterByChar(page, 'е');
  const from = await hitPointFor(page, letter);
  const target = await page.evaluate(() => window.__groundScreen(3.5, 2.5));
  await drag(page, from, target);
  await page.evaluate(() => window.__saveNow());
  const before = await meadowState(page);
  const movedBefore = before.letters.find((l) => l.id === letter.id);
  expect(Math.hypot(movedBefore.x - 3.5, movedBefore.z - 2.5)).toBeLessThan(0.6);

  await switchTo(page, 'forest');
  expect((await meadowState(page)).arena).toBe('forest');
  await switchTo(page, 'meadow');

  const after = await meadowState(page);
  expect(after.arena).toBe('meadow');
  expect(after.count).toBe(before.count);
  expect(after.objectCount).toBe(before.objectCount);
  const movedAfter = after.letters.find((l) => l.id === letter.id);
  expect(Math.hypot(movedAfter.x - movedBefore.x, movedAfter.z - movedBefore.z)).toBeLessThan(0.05);
  for (const object of before.objects) {
    const back = after.objects.find((o) => o.id === object.id);
    expect(back, `object ${object.id}`).toBeTruthy();
    expect(Math.hypot(back.x - object.x, back.z - object.z)).toBeLessThan(0.05);
  }
});

test('лесная арена восстанавливается после перезапуска: буквы и предметы', async ({ page }) => {
  await startGame(page);
  await switchTo(page, 'forest');
  await page.locator('#toggle-motion').click();
  const added = await placeAtFreeSpot(page, 'forest-floor', 'pinecone');
  const letter = await letterByChar(page, 'б');
  const from = await hitPointFor(page, letter);
  const target = await page.evaluate(() => window.__groundScreen(-3.5, 2.5));
  await drag(page, from, target);
  await page.evaluate(() => window.__saveNow());
  const saved = await meadowState(page);
  expect(saved.arena).toBe('forest');

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const restored = await meadowState(page);
  expect(restored.arena).toBe('forest');
  expect(restored.count).toBe(saved.count);
  expect(restored.objectCount).toBe(saved.objectCount);
  expect(restored.objects.some((o) => o.id === added.id && o.variant === 'pinecone')).toBe(true);
  for (const object of saved.objects) {
    const back = restored.objects.find((o) => o.id === object.id);
    expect(back, `object ${object.id}`).toBeTruthy();
    expect(Math.hypot(back.x - object.x, back.z - object.z)).toBeLessThan(0.05);
  }
  const movedSaved = saved.letters.find((l) => l.id === letter.id);
  const movedBack = restored.letters.find((l) => l.id === letter.id);
  expect(Math.hypot(movedBack.x - movedSaved.x, movedBack.z - movedSaved.z)).toBeLessThan(0.05);
});

test('A04: полка строит карточки вариантов ВСЕХ категорий обеих арен без ошибок страницы', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const expected = {
    meadow: { wildflowers: 4, stones: 5, mushrooms: 4, 'shrubs-herbs': 5 },
    forest: { 'forest-wood': 3, 'forest-floor': 6, 'forest-plants': 6 },
  };

  await startGame(page);
  for (const arena of ['meadow', 'forest']) {
    if (arena === 'forest') await switchTo(page, 'forest');
    await page.locator('#object-picker-open').click();
    await expect(page.locator('#object-shelf')).toBeVisible();
    const groups = page.locator('[data-object-group]');
    await expect(groups).toHaveCount(Object.keys(expected[arena]).length);
    for (let i = 0; i < await groups.count(); i += 1) {
      const group = groups.nth(i);
      const id = await group.getAttribute('data-object-group');
      await group.click();
      const variants = page.locator('[data-object-variant]');
      // Каждая категория строит ПОЛНЫЙ набор карточек, а не обрывается на первой.
      await expect(variants, `${arena}/${id}`).toHaveCount(expected[arena][id]);
      for (let v = 0; v < expected[arena][id]; v += 1) {
        const background = await variants.nth(v).locator('.variant-dot').evaluate((el) => el.style.background);
        expect(background, `${arena}/${id} dot`).toBeTruthy();
      }
    }
    await page.locator('#object-shelf-close').click();
  }
  expect(errors).toEqual([]);
});
