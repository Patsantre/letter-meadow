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

async function hitPointFor(page, letter) {
  const offsets = [[0, 0], [0, -12], [0, 12], [-12, 0], [12, 0], [0, -24], [0, 24], [-12, -12], [12, 12]];
  for (const [dx, dy] of offsets) {
    const x = letter.screenX + dx;
    const y = letter.screenY + dy;
    const hit = await page.evaluate(([px, py]) => window.__letterAtScreen(px, py), [x, y]);
    if (hit === letter.char) return { x, y, id: letter.id, char: letter.char };
  }
  return { x: letter.screenX, y: letter.screenY, id: letter.id, char: letter.char };
}

async function tapLetter(page, char) {
  const state = await meadowState(page);
  const letter = state.letters.find((item) => item.char === char) || state.letters[0];
  const pos = await hitPointFor(page, letter);
  await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await page.mouse.up();
  return pos;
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

// Пружинящий характер (cheerful/restless) даёт заметный подъём в статичной позе.
function springyLetter(state) {
  return state.letters.find((letter) => ['cheerful', 'restless'].includes(letter.personality));
}

// Ждём, пока кадры перестанут идти: опрос до стабилизации renderCount.
// Фиксированная пауза ненадёжна под нагрузкой прогона (демпфирование камеры
// в wall-time зависит от частоты кадров), поэтому ждём факт покоя, а не время.
async function waitRenderIdle(page, timeout = 12_000) {
  const start = Date.now();
  let prev = (await meadowState(page)).renderCount;
  while (Date.now() - start < timeout) {
    await page.waitForTimeout(350);
    const cur = (await meadowState(page)).renderCount;
    if (cur === prev) return cur;
    prev = cur;
  }
  throw new Error('кадры не остановились за отведённое время');
}

test('A07: отклик на касание завершается после смены базового движения', async ({ page }) => {
  await startGame(page);
  const pos = await tapLetter(page, 'а');
  expect((await meadowState(page)).letters.find((letter) => letter.id === pos.id).poking).toBe(true);

  // Смена занятия посреди отклика: walk → graze сбрасывала базовые часы.
  await page.locator('[data-motion="walk"]').click();
  await page.locator('[data-motion="graze"]').click();
  await page.waitForFunction((id) => {
    const letter = window.__MEADOW_STATE__().letters.find((item) => item.id === id);
    return letter && !letter.poking;
  }, pos.id, { timeout: 2500 });
  const state = await meadowState(page);
  expect(state.letters.find((letter) => letter.id === pos.id).poking).toBe(false);
});

test('A08: пауза — тап показывает статичный отклик одним кадром', async ({ page }) => {
  await startGame(page);
  await page.locator('#toggle-motion').click();
  await page.waitForTimeout(300);
  const before = await meadowState(page);
  expect(before.paused).toBe(true);

  const springy = springyLetter(before);
  expect(springy).toBeTruthy();
  const pos = await hitPointFor(page, springy);
  await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await page.mouse.up();

  // Статичный пик отклика виден без анимации, и кадр действительно отрендерен.
  await page.waitForFunction((id) => {
    const letter = window.__MEADOW_STATE__().letters.find((item) => item.id === id);
    return letter && letter.poking && letter.y > 0.3 + 0.25;
  }, springy.id, { timeout: 5000 });
  const after = await meadowState(page);
  expect(after.renderCount).toBeGreaterThan(before.renderCount);
  expect(after.elapsed).toBe(before.elapsed);

  // Сцена снова неподвижна: лишних кадров после действия нет.
  await waitRenderIdle(page);
  const settled = await meadowState(page);
  expect(settled.renderCount).toBe(after.renderCount);
});

test('A08: пауза — постановка на пень применяет высоту одним кадром', async ({ page }) => {
  await startGame(page);
  await switchTo(page, 'forest');
  await page.locator('#toggle-motion').click();
  await page.waitForTimeout(300);
  const before = await meadowState(page);
  expect(before.paused).toBe(true);
  const stump = before.objects.find((object) => object.variant === 'stump');
  expect(stump.platform).toBe(true);
  const letter = before.letters.find((item) => item.char === 'а');

  // Точный перенос к центру пня: дельта считается от наземной точки старта drag.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const cur = (await meadowState(page)).letters.find((item) => item.id === letter.id);
    if (Math.hypot(cur.x - stump.x, cur.z - stump.z) < 0.15) break;
    await dragLetterTo(page, letter.id, stump.x, stump.z);
  }

  await page.waitForFunction(([id, lift]) => {
    const item = window.__MEADOW_STATE__().letters.find((l) => l.id === id);
    return item && item.platformHeight > 0 && item.y > 0.3 + lift * 0.8;
  }, [letter.id, stump.platformHeight], { timeout: 10_000 });
  const after = await meadowState(page);
  const placed = after.letters.find((item) => item.id === letter.id);
  expect(placed.platformHeight).toBeCloseTo(stump.platformHeight, 2);
  expect(placed.y).toBeGreaterThan(GROUND_Y + stump.platformHeight * 0.8);
  expect(after.renderCount).toBeGreaterThan(before.renderCount);
  expect(after.paused).toBe(true);
  expect(after.elapsed).toBe(before.elapsed);
});

test('A09: пауза — колесо мыши меняет масштаб и запускает кадр', async ({ page }) => {
  await startGame(page);
  await page.locator('#toggle-motion').click();
  await page.waitForTimeout(300);
  const before = await meadowState(page);
  expect(before.paused).toBe(true);

  const vp = page.viewportSize();
  await page.mouse.move(vp.width * 0.5, vp.height * 0.5);
  await page.mouse.wheel(0, -400);
  await page.waitForFunction((radius0) => {
    const state = window.__MEADOW_STATE__();
    return state.cameraRadius < radius0 - 0.3;
  }, before.cameraRadius, { timeout: 5000 });
  const after = await meadowState(page);
  expect(after.cameraRadius).toBeLessThan(before.cameraRadius - 0.3);
  expect(after.renderCount).toBeGreaterThan(before.renderCount);

  // Камера успокаивается, и кадры снова останавливаются.
  await waitRenderIdle(page);
  const s1 = await meadowState(page);
  await page.waitForTimeout(350);
  const s2 = await meadowState(page);
  expect(s2.renderCount).toBe(s1.renderCount);
  expect(s2.cameraRadius).toBeCloseTo(s1.cameraRadius, 5);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('A08: reduced motion — тап даёт статичный отклик, луг остаётся неподвижным', async ({ page }) => {
    await startGame(page);
    const before = await meadowState(page);
    expect(before.paused).toBe(true);
    expect(before.elapsed).toBe(0);

    const springy = springyLetter(before);
    expect(springy).toBeTruthy();
    const pos = await hitPointFor(page, springy);
    await page.mouse.move(pos.x, pos.y);
    await page.mouse.down();
    await page.mouse.up();

    await page.waitForFunction((id) => {
      const letter = window.__MEADOW_STATE__().letters.find((item) => item.id === id);
      return letter && letter.poking && letter.y > 0.3 + 0.25;
    }, springy.id, { timeout: 5000 });
    const after = await meadowState(page);
    expect(after.paused).toBe(true);
    expect(after.elapsed).toBe(0);
    expect(after.renderCount).toBeGreaterThan(before.renderCount);
  });
});
