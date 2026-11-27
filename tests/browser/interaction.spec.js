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

async function formPresetWord(page, word) {
  await page.locator('#word-open').click();
  await expect(page.locator('#word-dialog')).toBeVisible();
  await page.locator(`#preset-words [data-word="${word}"]`).click();
  await expect(page.locator('#word-dialog')).toBeHidden();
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

async function letterPos(page, char) {
  const state = await meadowState(page);
  const letter = state.letters.find((item) => item.char === char) || state.letters[0];
  return hitPointFor(page, letter);
}

function emptyPoint(page) {
  const vp = page.viewportSize();
  return { x: vp.width * 0.5, y: vp.height * 0.92 };
}

async function tapLetter(page, char) {
  const pos = await letterPos(page, char);
  await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await page.mouse.up();
  return pos;
}

async function touch(cdp, type, points) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id })),
  });
}

test('тап: выбор и короткая реакция по характеру', async ({ page }) => {
  await startGame(page);
  const pos = await tapLetter(page, 'а');
  const state = await meadowState(page);
  expect(state.selected).toBe('а');
  expect(state.selectedCount).toBe(1);
  const tapped = state.letters.find((letter) => letter.id === pos.id);
  expect(tapped.poking).toBe(true);
  expect(tapped.isDragged).toBe(false);
  await expect(page.locator('#selection-toolbar')).toBeVisible();
});

test('тап не вырывает букву из собранного слова', async ({ page }) => {
  await startGame(page);
  await formPresetWord(page, 'луг');
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.word === 'луг' && !state.forming && state.wordLetters === 'луг';
  }, null, { timeout: 20_000 });

  // H1: после сборки слово танцует; пауза завершает танец в слотах —
  // тап проверяется по стационарной цели (смысл проверки прежний).
  await page.locator('#toggle-motion').click();
  await expect(page.locator('#toggle-motion')).toHaveAttribute('aria-pressed', 'true');
  const before = await meadowState(page);
  const member = before.letters.find((letter) => letter.inWord);
  expect(member).toBeTruthy();
  const point = await hitPointFor(page, member);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();

  const after = await meadowState(page);
  expect(after.word).toBe('луг');
  expect(after.wordLetters).toBe('луг');
  const stillMember = after.letters.find((letter) => letter.id === member.id);
  expect(stillMember.inWord).toBe(true);
  expect(stillMember.isDragged).toBe(false);
  expect(after.selected).toBe(member.char);
});

test('перенос: движение выше порога перемещает букву и не оставляет её застрявшей', async ({ page }) => {
  await startGame(page);
  const before = await meadowState(page);
  const pos = await letterPos(page, 'а');
  const original = before.letters.find((letter) => letter.id === pos.id);

  await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await page.mouse.move(pos.x + 130, pos.y + 45, { steps: 6 });
  await page.mouse.up();

  const after = await meadowState(page);
  const moved = after.letters.find((letter) => letter.id === pos.id);
  expect(Math.hypot(moved.x - original.x, moved.z - original.z)).toBeGreaterThan(0.3);
  expect(moved.isDragged).toBe(false);
  expect(after.letters.every((letter) => !letter.isDragged)).toBe(true);
  expect(after.selected).toBe('а');
});

test('два пальца: перенос буквы + второй палец ведёт камеру, никто не застрял', async ({ page }) => {
  await startGame(page);
  const cdp = await page.context().newCDPSession(page);
  const before = await meadowState(page);
  const pos = await letterPos(page, 'а');
  const original = before.letters.find((letter) => letter.id === pos.id);
  const empty = emptyPoint(page);
  const theta0 = before.cameraTheta;

  await touch(cdp, 'touchStart', [{ x: pos.x, y: pos.y, id: 1 }]);
  await touch(cdp, 'touchMove', [{ x: pos.x + 30, y: pos.y + 20, id: 1 }]);
  await touch(cdp, 'touchStart', [
    { x: pos.x + 30, y: pos.y + 20, id: 1 },
    { x: empty.x, y: empty.y, id: 2 },
  ]);
  await touch(cdp, 'touchMove', [
    { x: pos.x + 70, y: pos.y + 40, id: 1 },
    { x: empty.x + 40, y: empty.y - 30, id: 2 },
  ]);
  await touch(cdp, 'touchEnd', []);

  const after = await meadowState(page);
  expect(after.letters.every((letter) => !letter.isDragged)).toBe(true);
  const moved = after.letters.find((letter) => letter.id === pos.id);
  expect(Math.hypot(moved.x - original.x, moved.z - original.z)).toBeGreaterThan(0.3);
  expect(Math.abs(after.cameraTheta - theta0)).toBeGreaterThan(0.01);
});

test('pinch двумя пальцами по пустому полю масштабирует камеру и не захватывает букву', async ({ page }) => {
  await startGame(page);
  const cdp = await page.context().newCDPSession(page);
  const vp = page.viewportSize();
  const y = vp.height * 0.85;
  const radius0 = (await meadowState(page)).cameraRadius;

  await touch(cdp, 'touchStart', [
    { x: vp.width * 0.42, y, id: 1 },
    { x: vp.width * 0.58, y, id: 2 },
  ]);
  await touch(cdp, 'touchMove', [
    { x: vp.width * 0.30, y, id: 1 },
    { x: vp.width * 0.70, y, id: 2 },
  ]);
  await touch(cdp, 'touchEnd', []);
  await page.waitForTimeout(300);

  const after = await meadowState(page);
  expect(Math.abs(after.cameraRadius - radius0)).toBeGreaterThan(0.2);
  expect(after.letters.every((letter) => !letter.isDragged)).toBe(true);
  expect(after.selectedCount).toBe(0);
});

test('вращение камеры только за пустое поле', async ({ page }) => {
  await startGame(page);
  const empty = emptyPoint(page);
  const theta0 = (await meadowState(page)).cameraTheta;
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x + 120, empty.y - 40, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(200);

  const after = await meadowState(page);
  expect(Math.abs(after.cameraTheta - theta0)).toBeGreaterThan(0.05);
  expect(after.letters.every((letter) => !letter.isDragged)).toBe(true);
  expect(after.selectedCount).toBe(0);

  await page.locator('#reset-view').click();
  await page.waitForTimeout(200);
  const reset = await meadowState(page);
  expect(Math.abs(reset.cameraTheta - theta0)).toBeLessThan(0.01);
});

test('выбрать все буквы и копирование с разумным лимитом сцены', async ({ page }) => {
  await startGame(page);
  expect((await meadowState(page)).count).toBe(11);

  await page.locator('#select-all').click();
  let state = await meadowState(page);
  expect(state.selectedCount).toBe(11);
  await expect(page.locator('#select-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#letter-name')).toHaveText('11 БУКВ');

  await page.locator('#duplicate-letter').click();
  state = await meadowState(page);
  expect(state.count).toBe(22);
  expect(state.selectedCount).toBe(11);

  for (let i = 0; i < 8; i += 1) {
    await page.locator('#duplicate-letter').click();
    state = await meadowState(page);
    if (state.count >= state.maxLetters) break;
  }
  expect(state.count).toBe(state.maxLetters);
  expect(state.count).toBeLessThanOrEqual(60);

  await page.locator('#duplicate-letter').click();
  state = await meadowState(page);
  expect(state.count).toBe(state.maxLetters);

  await page.locator('#select-all').click();
  expect((await meadowState(page)).selectedCount).toBe(state.maxLetters);
  await page.locator('#select-all').click();
  expect((await meadowState(page)).selectedCount).toBe(0);
});

test('пауза: неизменная сцена не перерисовывается', async ({ page }) => {
  await startGame(page);
  await page.locator('#toggle-motion').click();
  await expect(page.locator('#toggle-motion')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(250);

  const before = await meadowState(page);
  expect(before.paused).toBe(true);
  await page.waitForTimeout(700);
  const after = await meadowState(page);
  expect(after.elapsed).toBe(before.elapsed);
  expect(after.renderCount).toBe(before.renderCount);
  expect(after.letters.map((letter) => [letter.x, letter.z]))
    .toEqual(before.letters.map((letter) => [letter.x, letter.z]));
});

test('уход в фон останавливает работу, возврат продолжает', async ({ page }) => {
  await startGame(page);
  const e1 = (await meadowState(page)).elapsed;
  await page.waitForTimeout(350);
  // Снимок elapsed и уход в фон — в одном синхронном блоке: RAF не вклинивается
  // между ними, поэтому допуск заморозки не зависит от нагрузки прогона.
  const e2 = await page.evaluate(() => {
    const elapsed = window.__MEADOW_STATE__().elapsed;
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    return elapsed;
  });
  expect(e2).toBeGreaterThan(e1);

  await page.waitForTimeout(450);
  const e3 = (await meadowState(page)).elapsed;
  expect(e3 - e2).toBeLessThan(0.05);

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(450);
  const e4 = (await meadowState(page)).elapsed;
  expect(e4).toBeGreaterThan(e3 + 0.1);
});

test('потеря и восстановление WebGL-контекста без чёрного экрана', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => {
    const canvas = document.querySelector('#scene canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    window.__loseExt = gl.getExtension('WEBGL_lose_context');
    window.__loseExt.loseContext();
  });
  await page.waitForFunction(() => window.__MEADOW_STATE__().contextLost === true, null, { timeout: 10_000 });

  await page.evaluate(() => {
    window.__loseExt.restoreContext();
  });
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return !state.contextLost && state.drawCalls > 0 && state.triangles > 0;
  }, null, { timeout: 15_000 });

  const state = await meadowState(page);
  expect(state.contextLost).toBe(false);
  expect(state.count).toBe(11);
  expect(state.drawCalls).toBeGreaterThan(0);
  expect(state.triangles).toBeGreaterThan(0);
});

test('основные действия имеют touch-цели не меньше 48px', async ({ page }) => {
  await startGame(page);
  await tapLetter(page, 'а');
  const selectors = [
    '#select-all', '#toggle-motion', '#reset-view', '#word-open', '#menu-open',
    '#duplicate-letter', '#rotate-letter', '#delete-letter', '[data-motion="idle"]',
  ];
  for (const selector of selectors) {
    const box = await page.locator(selector).boundingBox();
    expect(box, selector).not.toBeNull();
    expect(box.width, `${selector} width`).toBeGreaterThanOrEqual(48);
    expect(box.height, `${selector} height`).toBeGreaterThanOrEqual(48);
  }
});
