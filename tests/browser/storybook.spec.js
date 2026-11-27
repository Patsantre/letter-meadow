import { expect, test } from '@playwright/test';

const state = page => page.evaluate(() => window.__MEADOW_STATE__());

for (const [width, height] of [[320, 568], [390, 844], [667, 375], [800, 1280], [1280, 800]]) {
  test(`обложка ${width}×${height} — иллюстрация, три алфавита и «Играть» помещаются сразу`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.locator('#start-dialog')).toBeVisible();
    await page.locator('.cover-picture img').evaluate(img => img.decode());
    for (const selector of ['.cover-title', '.cover-picture', '[data-start-alphabet="ru"]',
      '[data-start-alphabet="en"]', '[data-start-alphabet="el"]', '#start-play']) {
      const box = await page.locator(selector).boundingBox();
      expect(box).not.toBeNull();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
      if (selector.startsWith('[data') || selector === '#start-play') {
        expect(box.height).toBeGreaterThanOrEqual(56);
        expect(box.width).toBeGreaterThanOrEqual(56);
      }
    }
    await page.locator('[data-start-alphabet="el"]').click();
    await expect(page.locator('[data-start-alphabet="el"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#start-play').click();
    expect((await state(page)).alphabet).toBe('el');
  });
}

test('все шесть картинок меню открывают свои занятия касанием', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  await page.goto(test.info().project.use.baseURL);
  await page.locator('#start-play').tap();
  for (const [button, panel, close] of [
    ['[data-menu-target="alphabet-open"]', '#alphabet-shelf', '#alphabet-shelf-close'],
    ['#menu-word', '#word-dialog', '#word-close'],
    ['#menu-mail', '#mail-dialog', '#mail-dialog [value="close"]'],
    ['[data-menu-target="arena-open"]', '#arena-dialog', '#arena-close'],
    ['[data-menu-target="object-picker-open"]', '#object-shelf', '#object-shelf-close'],
    ['[data-menu-target="skin-open"]', '#skin-shelf', '#skin-shelf-close'],
  ]) {
    await page.locator('#menu-open').tap();
    await expect(page.locator('#menu-dialog')).toBeVisible();
    const artwork = await page.locator(button + ' use').getAttribute('href');
    expect(await page.locator(artwork).count()).toBe(1);
    await page.locator(button).tap();
    await expect(page.locator('#menu-dialog')).toBeHidden();
    await expect(page.locator(panel)).toBeVisible();
    await page.locator(close).tap();
  }
  await page.close();
});

test('возврат на обложку, отмена выбора и запуск Android с сохранением', async ({ page }) => {
  await page.goto('/');
  await page.locator('#start-play').click();
  await page.locator('#alphabet-open').click();
  await page.locator('[data-add-letter="я"]').click();
  await expect(page.locator('#alphabet-shelf')).toBeHidden();
  await page.evaluate(() => window.__saveNow());
  const original = await state(page);
  await page.locator('#menu-open').click();
  await page.locator('#menu-cover').click();
  await expect(page.locator('#start-play')).toHaveText('Продолжить');
  const time = (await state(page)).elapsed;
  await page.waitForTimeout(240);
  expect((await state(page)).elapsed).toBe(time);
  await page.locator('[data-start-alphabet="en"]').click();
  await expect(page.locator('#cover-change-note')).toBeVisible();
  await page.keyboard.press('Escape');
  expect((await state(page)).alphabet).toBe('ru');
  await page.goto('/?cover=1');
  await expect(page.locator('#start-play')).toHaveText('Продолжить');
  await page.locator('#start-play').click();
  await page.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true }; });
  await page.goto('/');
  await expect(page.locator('#start-play')).toHaveText('Продолжить');
  await page.locator('#start-play').click();
  const restored = await state(page);
  expect(restored.letters.map(l => [l.id, l.char])).toEqual(original.letters.map(l => [l.id, l.char]));
  expect(restored.paused).toBe(original.paused);
  await page.waitForFunction(t => window.__MEADOW_STATE__().elapsed > t, restored.elapsed);
});
