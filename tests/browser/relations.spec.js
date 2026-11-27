import { expect, test } from '@playwright/test';

const REACTION_STYLES = ['sway', 'turn', 'stretch', 'spring', 'fidget', 'nod'];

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

const byId = (state, id) => state.letters.find((letter) => letter.id === id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('появление копии: соседняя буква реагирует по характеру', async ({ page }) => {
  await startGame(page);
  const before = await meadowState(page);
  expect(before.letters.every((letter) => letter.reactionCount === 0)).toBe(true);

  await tapLetter(page, 'а');
  await page.locator('#duplicate-letter').click();

  // Копия появляется рядом — соседи откликаются короткой реакцией по характеру.
  const style = await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    const reacting = state.letters.find((letter) => letter.reacting);
    return reacting ? reacting.reactionStyle : null;
  }, null, { timeout: 10_000 });
  expect(REACTION_STYLES).toContain(await style.jsonValue());

  const after = await meadowState(page);
  expect(after.count).toBe(before.count + 1);
  expect(after.letters.some((letter) => letter.reactionCount > 0)).toBe(true);
  // Сохранность расстановки реакцией проверяется на закреплённой букве ниже:
  // свободные буквы гуляют сами, их обычное движение не является сдвигом.
});

test('закреплённая буква откликается, но место и heading не сдвигаются', async ({ page }) => {
  await startGame(page);
  const pos = await tapLetter(page, 'а');
  await page.locator('#pin-letter').click();
  const pinnedBefore = byId(await meadowState(page), pos.id);
  expect(pinnedBefore.pinned).toBe(true);
  const anchor = { x: pinnedBefore.x, z: pinnedBefore.z, heading: pinnedBefore.heading };
  expect(pinnedBefore.reactionCount).toBe(0);

  // Копия закреплённой буквы появляется рядом и привлекает её внимание.
  await page.locator('#duplicate-letter').click();
  await page.waitForFunction((id) => {
    const letter = window.__MEADOW_STATE__().letters.find((item) => item.id === id);
    return letter && letter.reactionCount > 0;
  }, pos.id, { timeout: 10_000 });

  const after = await meadowState(page);
  const pinnedAfter = byId(after, pos.id);
  expect(pinnedAfter.pinned).toBe(true);
  expect(pinnedAfter.reactionCount).toBeGreaterThan(0);
  expect(dist(pinnedAfter, anchor)).toBeLessThan(0.001);
  expect(pinnedAfter.heading).toBe(anchor.heading);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('при системной настройке реакции отключены, луг статичен', async ({ page }) => {
    await startGame(page);
    expect((await meadowState(page)).paused).toBe(true);

    await tapLetter(page, 'а');
    await page.locator('#duplicate-letter').click();
    await page.waitForTimeout(600);

    const state = await meadowState(page);
    expect(state.paused).toBe(true);
    expect(state.count).toBe(12);
    expect(state.letters.every((letter) => letter.reactionCount === 0)).toBe(true);
    expect(state.letters.every((letter) => !letter.reacting)).toBe(true);
  });
});
