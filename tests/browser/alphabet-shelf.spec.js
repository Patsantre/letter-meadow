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

test('A11: полка алфавита скрыта по умолчанию и ставит любую букву одним выбором', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await expect(page.locator('#alphabet-shelf')).toBeHidden();

  // Полки не перекрывают друг друга: открытая полка предметов закрывается.
  await page.locator('#object-picker-open').click();
  await expect(page.locator('#object-shelf')).toBeVisible();
  await page.locator('#alphabet-open').click();
  await expect(page.locator('#object-shelf')).toBeHidden();
  await expect(page.locator('#alphabet-shelf')).toBeVisible();
  await expect(page.locator('#alphabet-open')).toHaveAttribute('aria-expanded', 'true');

  // Полный русский алфавит, детские touch-цели.
  const buttons = page.locator('[data-add-letter]');
  await expect(buttons).toHaveCount(33);
  for (let i = 0; i < 33; i += 1) {
    const box = await buttons.nth(i).boundingBox();
    expect(box, `letter ${i}`).not.toBeNull();
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
  }

  // Буква вне стартовых 11 добавляется одним касанием.
  const before = await meadowState(page);
  expect(before.count).toBe(11);
  expect(before.letters.some((letter) => letter.char === 'щ')).toBe(false);
  await page.locator('[data-add-letter="щ"]').click();
  const after = await meadowState(page);
  expect(after.count).toBe(12);
  const added = after.letters.find((letter) => letter.char === 'щ');
  expect(added).toBeTruthy();
  expect(added.y).toBeGreaterThan(0.2);
  expect(after.selected).toBe('щ');
  await expect(page.locator('#alphabet-shelf')).toBeHidden();
  await expect(page.locator('#selection-toolbar')).toBeVisible();
  await expect(page.locator('#letter-count')).toHaveText('12');
  expect(errors).toEqual([]);
});

test('A11: отмена и сохранение добавки единые с другими способами создания', async ({ page }) => {
  await startGame(page);
  await page.locator('#alphabet-open').click();
  await page.locator('[data-add-letter="ъ"]').click();
  expect((await meadowState(page)).count).toBe(12);

  // Отмена возвращает прежнюю сцену целиком.
  await page.locator('#undo-action').click();
  let state = await meadowState(page);
  expect(state.count).toBe(11);
  expect(state.letters.some((letter) => letter.char === 'ъ')).toBe(false);

  // Сохранение восстанавливает добавленную букву после перезапуска.
  await page.locator('#alphabet-open').click();
  await page.locator('[data-add-letter="ъ"]').click();
  await page.evaluate(() => window.__saveNow());
  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  state = await meadowState(page);
  expect(state.count).toBe(12);
  expect(state.letters.some((letter) => letter.char === 'ъ')).toBe(true);
});

test('A11: общий лимит сцены — полная полянка не принимает букву с полки', async ({ page }) => {
  await startGame(page);
  await page.locator('#select-all').click();
  for (let i = 0; i < 10; i += 1) {
    await page.locator('#duplicate-letter').click();
    const state = await meadowState(page);
    if (state.count >= state.maxLetters) break;
  }
  expect((await meadowState(page)).count).toBe(60);

  await page.locator('#alphabet-open').click();
  await page.locator('[data-add-letter="я"]').click();
  const state = await meadowState(page);
  expect(state.count).toBe(60);
  expect(state.letters.some((letter) => letter.char === 'я')).toBe(false);
  await expect(page.locator('#toast')).toHaveText(/Луг полон/);
});

test('A11: полка каждого алфавита полная, добавка работает в греческом', async ({ page }) => {
  await startGame(page);
  await page.locator('#alphabet-open').click();
  await expect(page.locator('[data-add-letter]')).toHaveCount(33);
  await page.locator('#alphabet-shelf-close').click();
  await expect(page.locator('#alphabet-shelf')).toBeHidden();

  for (const [id, count] of [['en', 26], ['el', 24]]) {
    await page.locator('#menu-open').click();
    await page.locator(`[data-alphabet="${id}"]`).click();
    await page.locator('#alphabet-open').click();
    await expect(page.locator('[data-add-letter]')).toHaveCount(count);
    if (id === 'el') {
      await page.locator('[data-add-letter="ω"]').click();
      const state = await meadowState(page);
      expect(state.alphabet).toBe('el');
      expect(state.count).toBe(12);
      expect(state.letters.some((letter) => letter.char === 'ω')).toBe(true);
    } else {
      await page.locator('#alphabet-shelf-close').click();
    }
  }
});
