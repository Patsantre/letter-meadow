import { expect, test } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:4173';

async function waitSceneReady(page) {
  await page.waitForFunction(() => window.__SCENE_READY__ === true, null, { timeout: 30_000 });
}

async function meadowState(page) {
  return page.evaluate(() => window.__MEADOW_STATE__());
}

async function startGame(page, alphabet = 'ru') {
  await page.goto('/');
  await waitSceneReady(page);
  const startDialog = page.locator('#start-dialog');
  await expect(startDialog).toBeVisible();
  await page.locator(`[data-start-alphabet="${alphabet}"]`).click();
  await page.locator('#start-play').click();
  await expect(startDialog).toBeHidden();
}

async function formPresetWord(page, word) {
  await page.locator('#word-open').click();
  await expect(page.locator('#word-dialog')).toBeVisible();
  await page.locator(`#preset-words [data-word="${word}"]`).click();
  await expect(page.locator('#word-dialog')).toBeHidden();
}

test('старт: стартовый экран, выбор русского алфавита, сцена готова', async ({ page }) => {
  const externalRequests = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(BASE_URL) && !url.startsWith('data:')) externalRequests.push(url);
  });

  await page.goto('/');
  await waitSceneReady(page);

  const startDialog = page.locator('#start-dialog');
  await expect(startDialog).toBeVisible();
  await expect(startDialog.locator('[data-start-alphabet]')).toHaveCount(3);
  await expect(startDialog.locator('#start-play')).toBeVisible();

  await page.locator('[data-start-alphabet="ru"]').click();
  await page.locator('#start-play').click();
  await expect(startDialog).toBeHidden();

  const state = await meadowState(page);
  expect(state.alphabet).toBe('ru');
  expect(state.count).toBe(11);
  expect(state.startMenuOpen).toBe(false);
  expect(state.paused).toBe(false);
  expect(state.letters).toHaveLength(11);
  for (const letter of state.letters) {
    expect(letter.personality).toBeTruthy();
  }
  await expect(page.locator('#letter-count')).toHaveText('11');
  expect(externalRequests).toEqual([]);
});

test('сбор слова «луг»: счётчик букв 11 → 13', async ({ page }) => {
  await startGame(page);
  expect((await meadowState(page)).count).toBe(11);

  await formPresetWord(page, 'луг');
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.word === 'луг' && state.count === 13 && !state.forming && state.wordLetters === 'луг';
  }, null, { timeout: 20_000 });

  const state = await meadowState(page);
  expect(state.count).toBe(13);
  expect(state.wordLetters).toBe('луг');
  expect(state.wordLineCount).toBe(1);
  expect(state.bystanderCount).toBe(10);
  await expect(page.locator('#letter-count')).toHaveText('13');
  await expect(page.locator('#word-status')).toBeVisible();
  await expect(page.locator('#current-word')).toHaveText('«луг»');
});

test('«Разойтись» возвращает буквы к свободному пастбищу', async ({ page }) => {
  await startGame(page);
  await formPresetWord(page, 'луг');
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.word === 'луг' && !state.forming;
  }, null, { timeout: 20_000 });
  const formed = await meadowState(page);

  await page.locator('#disperse-word').click();
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.word === null && !state.forming
      && state.letters.every((letter) => !letter.inWord && !letter.isBystander);
  }, null, { timeout: 20_000 });

  const state = await meadowState(page);
  expect(state.count).toBe(13);
  expect(state.word).toBeNull();
  expect(state.letters.every((letter) => letter.motion === 'walk' || letter.motion === 'graze')).toBe(true);
  const moved = state.letters.map((letter) => {
    const before = formed.letters.find((item) => item.id === letter.id);
    return Math.hypot(letter.x - before.x, letter.z - before.z);
  });
  expect(moved.every((distance) => distance > 0.3)).toBe(true);
  await expect(page.locator('#word-status')).toBeHidden();
  await expect(page.locator('#letter-count')).toHaveText('13');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('анимация остановлена при системной настройке «уменьшить движение»', async ({ page }) => {
    await page.goto('/');
    await waitSceneReady(page);
    await page.locator('[data-start-alphabet="ru"]').click();
    await page.locator('#start-play').click();
    await expect(page.locator('#start-dialog')).toBeHidden();

    const before = await meadowState(page);
    expect(before.paused).toBe(true);
    expect(before.elapsed).toBe(0);
    await expect(page.locator('#toggle-motion')).toHaveAttribute('aria-pressed', 'true');

    await page.waitForTimeout(1200);
    const after = await meadowState(page);
    expect(after.paused).toBe(true);
    expect(after.elapsed).toBe(0);
    expect(after.letters.map((letter) => [letter.x, letter.z]))
      .toEqual(before.letters.map((letter) => [letter.x, letter.z]));

    await formPresetWord(page, 'луг');
    await page.waitForFunction(() => {
      const state = window.__MEADOW_STATE__();
      return state.word === 'луг' && !state.forming && state.count === 13;
    }, null, { timeout: 20_000 });

    const formed = await meadowState(page);
    expect(formed.paused).toBe(true);
    expect(formed.elapsed).toBe(0);
    expect(formed.wordLetters).toBe('луг');
  });
});
