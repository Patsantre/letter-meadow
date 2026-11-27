import { expect, test } from '@playwright/test';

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

async function openShelf(page) {
  await page.locator('#object-picker-open').click();
  await expect(page.locator('#object-shelf')).toBeVisible();
}

async function pickVariant(page, group, variant) {
  await page.locator(`[data-object-group="${group}"]`).click();
  await page.locator(`[data-object-variant="${variant}"]`).click();
}

async function tap(page, x, y) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
}

async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

// Ставит предмет касанием свободного места; пробует несколько точек, пока
// касание не окажется постановкой (а не выбором уже стоящего предмета/буквы).
async function placeAtFreeSpot(page, group, variant) {
  const vp = page.viewportSize();
  const before = await meadowState(page);
  const spots = [[0.78, 0.32], [0.82, 0.42], [0.75, 0.25], [0.85, 0.5], [0.7, 0.2]];
  await pickVariant(page, group, variant);
  for (const [fx, fy] of spots) {
    const point = { x: vp.width * fx, y: vp.height * fy };
    await tap(page, point.x, point.y);
    const after = await meadowState(page);
    if (after.objectCount > before.objectCount) {
      const added = after.objects.find((object) => !before.objects.some((old) => old.id === object.id));
      return { point, object: added, before, after };
    }
  }
  throw new Error(`не удалось поставить ${variant} на свободное место`);
}

async function letterScreen(page, char) {
  const state = await meadowState(page);
  const letter = state.letters.find((item) => item.char === char);
  return { x: letter.screenX, y: letter.screenY, id: letter.id };
}

async function objectHitPoint(page, object) {
  const offsets = [[0, 0], [0, 8], [0, 16], [0, -8], [8, 8], [-8, 8], [0, 24], [8, 16], [-8, 16]];
  for (const [dx, dy] of offsets) {
    const x = object.screenX + dx;
    const y = object.screenY + dy;
    const hit = await page.evaluate(([px, py]) => window.__objectAtScreen(px, py), [x, y]);
    if (hit === object.variant) return { x, y };
  }
  return { x: object.screenX, y: object.screenY + 12 };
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

test('полка предметов компактная: скрыта по умолчанию, все 4 группы, не перекрывает луг постоянно', async ({ page }) => {
  await startGame(page);
  await expect(page.locator('#object-shelf')).toBeHidden();
  const initial = await meadowState(page);
  expect(initial.objectCount).toBeGreaterThan(0);
  expect(initial.objectCount).toBeLessThanOrEqual(initial.maxObjects);
  const groups = new Set(initial.objects.map((object) => object.group));
  expect(groups.size).toBe(4);

  await openShelf(page);
  await expect(page.locator('[data-object-group]')).toHaveCount(4);
  await expect(page.locator('[data-object-variant]')).toHaveCount(4); // wildflowers по умолчанию
  for (const selector of ['[data-object-group="stones"]', '[data-object-variant="daisy"]', '#object-shelf-close']) {
    const box = await page.locator(selector).boundingBox();
    expect(box.width, selector).toBeGreaterThanOrEqual(48);
    expect(box.height, selector).toBeGreaterThanOrEqual(48);
  }
  await page.locator('[data-object-group="stones"]').click();
  await expect(page.locator('[data-object-variant]')).toHaveCount(5);

  await page.locator('#object-shelf-close').click();
  await expect(page.locator('#object-shelf')).toBeHidden();
  expect((await meadowState(page)).armedVariant).toBeNull();
});

test('постановка предмета: выбор на полке и касание луга ставят предмет', async ({ page }) => {
  await startGame(page);
  await openShelf(page);
  const { object, before, after } = await placeAtFreeSpot(page, 'wildflowers', 'daisy');
  expect(object.variant).toBe('daisy');
  expect(after.objectCount).toBe(before.objectCount + 1);
  expect(after.selectedObject).toBe('daisy');
  await expect(page.locator('#object-toolbar')).toBeVisible();
  await expect(page.locator('#object-name')).toHaveText('РОМАШКА');
  // предмет можно покачать касанием (sway-отклик): ждём конца покачивания от
  // постановки, чтобы проверить именно отклик на касание.
  await page.waitForFunction((id) => {
    const object = window.__MEADOW_STATE__().objects.find((item) => item.id === id);
    return object && !object.swaying;
  }, object.id, { timeout: 5000 });
  const swayPoint = await objectHitPoint(page, object);
  await tap(page, swayPoint.x, swayPoint.y);
  const tapped = await meadowState(page);
  expect(tapped.objects.find((o) => o.id === object.id).swaying).toBe(true);
});

test('перенос и удаление предмета, отмена возвращает предмет на место', async ({ page }) => {
  await startGame(page);
  await openShelf(page);
  const { object } = await placeAtFreeSpot(page, 'stones', 'pebble');
  await page.locator('#object-shelf-close').click();

  const vp = page.viewportSize();
  const target = { x: vp.width * 0.6, y: vp.height * 0.25 };
  const start = await objectHitPoint(page, object);
  await drag(page, start, target);
  let state = await meadowState(page);
  const moved = state.objects.find((o) => o.id === object.id);
  expect(Math.hypot(moved.x - object.x, moved.z - object.z)).toBeGreaterThan(0.3);
  expect(moved.isDragged).toBe(false);
  const countBeforeDelete = state.objectCount;

  await page.locator('#delete-object').click();
  state = await meadowState(page);
  expect(state.objectCount).toBe(countBeforeDelete - 1);
  expect(state.objects.some((o) => o.id === object.id)).toBe(false);
  await expect(page.locator('#object-toolbar')).toBeHidden();

  await page.locator('#undo-action').click();
  state = await meadowState(page);
  const restored = state.objects.find((o) => o.id === object.id);
  expect(restored).toBeTruthy();
  expect(Math.hypot(restored.x - moved.x, restored.z - moved.z)).toBeLessThan(0.05);
});

test('укрытие за кустом: буква остаётся различимой и доступной для выбора', async ({ page }) => {
  await startGame(page);
  await openShelf(page);
  const { object: shrub, point } = await placeAtFreeSpot(page, 'shrubs-herbs', 'shrub');
  await page.locator('#object-shelf-close').click();
  expect(shrub.response).toBe('shelter');

  // Переносим букву правого берега точно в место куста — буква оказывается за кустом.
  const from = await letterScreen(page, 'е');
  await drag(page, from, point);
  const state = await meadowState(page);
  const shelter = state.objects.find((o) => o.id === shrub.id);
  expect(shelter.sheltered).toBe(true);
  const letter = state.letters.find((l) => l.id === from.id);
  expect(Math.hypot(letter.x - shelter.x, letter.z - shelter.z)).toBeLessThan(1.0);

  // Буква за кустом всё ещё выбирается лучом (буквы проверяются первыми).
  const hit = await hitPointFor(page, letter);
  const picked = await page.evaluate(([x, y]) => window.__letterAtScreen(x, y), [hit.x, hit.y]);
  expect(picked).toBe('е');
});

test('восстановление предметов после перезапуска: типы, места и повороты сохраняются', async ({ page }) => {
  await startGame(page);
  // Пауза фиксирует буквы: свободные точки и хват предмета детерминированы,
  // иначе гуляющие жители иногда перехватывают касание/перенос (флейк).
  await page.locator('#toggle-motion').click();
  await openShelf(page);
  const first = await placeAtFreeSpot(page, 'wildflowers', 'daisy');
  const second = await placeAtFreeSpot(page, 'mushrooms', 'mushroom-cream');
  await page.locator('#object-shelf-close').click();

  // поворот одного предмета и перенос другого
  const rotatePoint = await objectHitPoint(page, first.object);
  await tap(page, rotatePoint.x, rotatePoint.y);
  await page.locator('#rotate-object').click();
  const vp = page.viewportSize();
  const moveStart = await objectHitPoint(page, second.object);
  await drag(page, moveStart, { x: vp.width * 0.62, y: vp.height * 0.3 });
  const changed = await meadowState(page);
  const rotated = changed.objects.find((o) => o.id === first.object.id);
  const dragged = changed.objects.find((o) => o.id === second.object.id);
  expect(Math.abs(rotated.heading - first.object.heading)).toBeGreaterThan(0.3);
  expect(Math.hypot(dragged.x - second.object.x, dragged.z - second.object.z)).toBeGreaterThan(0.3);
  await page.evaluate(() => window.__saveNow());
  const saved = await meadowState(page);

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const restored = await meadowState(page);
  expect(restored.objectCount).toBe(saved.objectCount);
  for (const object of saved.objects) {
    const back = restored.objects.find((o) => o.id === object.id);
    expect(back, `object ${object.id}`).toBeTruthy();
    expect(back.variant).toBe(object.variant);
    expect(Math.hypot(back.x - object.x, back.z - object.z)).toBeLessThan(0.05);
    expect(back.heading).toBeCloseTo(object.heading, 3);
  }
});
