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

async function switchTo(page, arenaId) {
  await page.locator('#arena-open').click();
  await expect(page.locator('#arena-dialog')).toBeVisible();
  await page.locator(`[data-arena="${arenaId}"]`).click();
  await expect(page.locator('#arena-dialog')).toBeHidden();
  await page.waitForFunction((id) => window.__MEADOW_STATE__().arena === id, arenaId, { timeout: 10_000 });
}

// Переход + факт кадра: renderer.info.memory отражает новое окружение только
// после рендера, а на паузе кадр единичный — ждём прирост renderCount.
async function switchAndRender(page, arenaId) {
  const before = (await meadowState(page)).renderCount;
  await switchTo(page, arenaId);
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

// Точный перенос буквы в мировую точку: первый ход за порог drag фиксирует
// наземную точку старта (как в beginLetterDrag), от неё и считается дельта.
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
  await page.mouse.move(target.x, target.y, { steps: 4 });
  await page.mouse.up();
}

async function tap(page, x, y) {
  await page.mouse.move(x, y);
  await page.mouse.down();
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

test('A10: серия Луг→Лес→Луг ×3 не растит GPU-ресурсы окружения', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await page.locator('#toggle-motion').click();

  // Прогрев: первый визит в лес загружает кеши лесных предметов. Дальше
  // уровень каждой арены обязан быть стабильным — окружение освобождается.
  await switchAndRender(page, 'forest');
  // Свежая локация стартует живой; пауза фиксирует сцену для чистоты замера.
  await page.locator('#toggle-motion').click();
  const forestBase = await meadowState(page);
  await switchAndRender(page, 'meadow');
  const meadowBase = await meadowState(page);
  expect(meadowBase.geometries).toBeGreaterThan(0);
  const baseline = {
    meadow: { geometries: meadowBase.geometries, textures: meadowBase.textures },
    forest: { geometries: forestBase.geometries, textures: forestBase.textures },
  };

  const series = [];
  for (const arenaId of ['forest', 'meadow', 'forest', 'meadow', 'forest', 'meadow']) {
    await switchAndRender(page, arenaId);
    const state = await meadowState(page);
    series.push({ arena: arenaId, geometries: state.geometries, textures: state.textures });
    expect(state.geometries, `geometries после перехода в ${arenaId}`).toBe(baseline[arenaId].geometries);
    expect(state.textures, `textures после перехода в ${arenaId}`).toBe(baseline[arenaId].textures);
  }
  console.log(`[A10] baseline=${JSON.stringify(baseline)} series=${JSON.stringify(series)}`);
  expect(errors).toEqual([]);
});

test('серия переходов сохраняет расстановку каждой арены и переживает reload', async ({ page }) => {
  await startGame(page);
  await page.locator('#toggle-motion').click();

  // Луг: своя расстановка — перенесённая буква и добавленный предмет.
  const meadowLetter = await letterByChar(page, 'е');
  await dragLetterTo(page, meadowLetter.id, 3.5, 2.5);
  await placeAtFreeSpot(page, 'wildflowers', 'daisy');
  await page.evaluate(() => window.__saveNow());
  const meadowSaved = await meadowState(page);

  // Лес: своя расстановка, отдельная от луга. Свежая локация стартует живой —
  // ставим на паузу, чтобы расстановка не дрейфовала между сохранениями.
  await switchAndRender(page, 'forest');
  await page.locator('#toggle-motion').click();
  const forestLetter = await letterByChar(page, 'б');
  await dragLetterTo(page, forestLetter.id, -3.5, 2.5);
  await placeAtFreeSpot(page, 'forest-floor', 'pinecone');
  await page.evaluate(() => window.__saveNow());
  const forestSaved = await meadowState(page);
  expect(forestSaved.objects.some((o) => o.variant === 'pinecone')).toBe(true);

  for (const arenaId of ['meadow', 'forest', 'meadow', 'forest', 'meadow', 'forest']) {
    await switchAndRender(page, arenaId);
    const state = await meadowState(page);
    expectSceneMatches(state, arenaId === 'meadow' ? meadowSaved : forestSaved, `переход в ${arenaId}`);
  }

  // Reload: открывается та же арена, обе сцены восстанавливаются полностью.
  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const restored = await meadowState(page);
  expect(restored.arena).toBe('forest');
  expectSceneMatches(restored, forestSaved, 'reload леса');
  await switchAndRender(page, 'meadow');
  expectSceneMatches(await meadowState(page), meadowSaved, 'возврат на луг после reload');
});
