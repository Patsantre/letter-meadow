import { expect, test } from '@playwright/test';

// G1: детский интерфейс без чтения. Крупные кнопки-пиктограммы (≥56dp) с
// русскими aria-label, полки/старт/панель буквы иконками, жестовая подсказка
// без слов «колесо/мышь». Игровая логика не меняется — проверяется UI-слой.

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
  const offsets = [[0, 0], [0, -4], [0, 4], [-4, 0], [4, 0], [0, -8], [0, 8], [-8, 0], [8, 0], [0, -12], [0, 12], [-12, 0], [12, 0], [0, -24], [0, 24]];
  for (const [dx, dy] of offsets) {
    const x = Math.round(letter.screenX + dx);
    const y = Math.round(letter.screenY + dy);
    const hit = await page.evaluate(([px, py]) => window.__letterAtScreen(px, py), [x, y]);
    if (hit === letter.char) return { x, y };
  }
  return { x: Math.round(letter.screenX), y: Math.round(letter.screenY) };
}

async function tapLetter(page, char) {
  const state = await meadowState(page);
  const letter = state.letters.find((item) => item.char === char);
  const point = await hitPointFor(page, letter);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
  return letter;
}

// Кнопка-иконка: есть SVG и aria-label, нет прямого текстового узла-подписи
// (буква внутри пиктограммы — часть SVG, а не видимая надпись кнопки).
async function expectIconButton(page, selector, minSize) {
  const locator = page.locator(selector);
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${selector} box`).not.toBeNull();
  expect(box.width, `${selector} width`).toBeGreaterThanOrEqual(minSize);
  expect(box.height, `${selector} height`).toBeGreaterThanOrEqual(minSize);
  const info = await locator.evaluate((el) => ({
    label: el.getAttribute('aria-label') || '',
    hasSvg: Boolean(el.querySelector('svg')),
    hasTextNode: Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0),
  }));
  expect(info.hasSvg, `${selector} svg`).toBe(true);
  expect(info.label.length, `${selector} aria-label`).toBeGreaterThan(0);
  expect(info.hasTextNode, `${selector} без видимой подписи`).toBe(false);
}

const HUD_BUTTONS = [
  '#alphabet-open', '#word-open', '#object-picker-open', '#skin-open', '#arena-open',
  '#select-all', '#pin-action', '#undo-action', '#reset-view', '#toggle-motion',
];

test('детский HUD: круглые кнопки-иконки ≥56dp с aria-label, без видимого текста', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  for (const selector of HUD_BUTTONS) {
    await expectIconButton(page, selector, 56);
  }
  // Взрослый гейт (гамбургер) — текстовое меню, цель ≥48dp.
  const menuBox = await page.locator('#menu-open').boundingBox();
  expect(menuBox.width).toBeGreaterThanOrEqual(48);
  expect(menuBox.height).toBeGreaterThanOrEqual(48);
  // Видимых текстовых подписей у детских кнопок нет (слово «Собрать слова» убрано).
  await expect(page.locator('.word-open-text')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('полки скрыты по умолчанию и открываются по иконке, выбор картинкой', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await expect(page.locator('#object-shelf')).toBeHidden();
  await expect(page.locator('#alphabet-shelf')).toBeHidden();
  await expect(page.locator('#skin-shelf')).toBeHidden();

  // Предметы: мини-превью объекта вместо текстовой карточки.
  await page.locator('#object-picker-open').click();
  await expect(page.locator('#object-shelf')).toBeVisible();
  const variant = page.locator('[data-object-variant="daisy"]');
  await expect(variant.locator('.variant-picture svg')).toBeVisible();
  const groupBox = await page.locator('[data-object-group="wildflowers"]').boundingBox();
  expect(groupBox.height).toBeGreaterThanOrEqual(56);
  await expect(page.locator('[data-object-group="wildflowers"] .group-picture svg')).toBeVisible();
  await variant.click();
  expect((await meadowState(page)).armedVariant).toBe('daisy');
  await page.locator('#object-shelf-close').click();

  // Алфавит: крупные буквы-цели.
  await page.locator('#alphabet-open').click();
  await expect(page.locator('#alphabet-shelf')).toBeVisible();
  const letterBox = await page.locator('[data-add-letter="а"]').boundingBox();
  expect(letterBox.width).toBeGreaterThanOrEqual(56);
  expect(letterBox.height).toBeGreaterThanOrEqual(56);
  await page.locator('#alphabet-shelf-close').click();

  // Облики: превью облика (цветная буква), а не только название.
  await page.locator('#skin-open').click();
  await expect(page.locator('#skin-shelf')).toBeVisible();
  await expect(page.locator('[data-skin="candy"] .skin-preview')).toBeVisible();
  await page.locator('#skin-shelf-close').click();
  expect(errors).toEqual([]);
});

test('старт: крупная кнопка «Играть» с пиктограммой play и большие родные буквы', async ({ page }) => {
  await page.goto('/');
  await waitSceneReady(page);
  const play = page.locator('#start-play');
  await expect(play).toBeVisible();
  await expect(play.locator('svg')).toBeVisible();
  const playBox = await play.boundingBox();
  expect(playBox.height).toBeGreaterThanOrEqual(56);
  // Нативные буквы алфавита крупнее названия — ребёнок выбирает картинкой.
  const lettersSize = await page.locator('[data-start-alphabet="ru"] .start-letters').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const nameSize = await page.locator('[data-start-alphabet="ru"] strong').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(lettersSize).toBeGreaterThanOrEqual(28);
  expect(lettersSize).toBeGreaterThan(nameSize);
  await play.click();
  await expect(page.locator('#start-dialog')).toBeHidden();
  expect((await meadowState(page)).startMenuOpen).toBe(false);
});

test('панель выбранной буквы: поворот/копия/закрепить/удалить иконками ≥56dp', async ({ page }) => {
  await startGame(page);
  await tapLetter(page, 'а');
  await expect(page.locator('#selection-toolbar')).toBeVisible();
  for (const selector of ['#rotate-letter', '#duplicate-letter', '#pin-letter', '#delete-letter']) {
    await expectIconButton(page, selector, 56);
  }
  for (const motion of ['idle', 'graze', 'walk', 'jump']) {
    await expectIconButton(page, `[data-motion="${motion}"]`, 56);
  }
});

test('закрепление из детского HUD: pin-action закрепляет и освобождает выбранное', async ({ page }) => {
  await startGame(page);
  // Без выбора кнопка приглушена.
  await expect(page.locator('#pin-action')).toBeDisabled();
  const letter = await tapLetter(page, 'а');
  await expect(page.locator('#pin-action')).toBeEnabled();
  await page.locator('#pin-action').click();
  let state = await meadowState(page);
  expect(state.letters.find((l) => l.id === letter.id).pinned).toBe(true);
  await expect(page.locator('#pin-action')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#pin-action').click();
  state = await meadowState(page);
  expect(state.letters.find((l) => l.id === letter.id).pinned).toBe(false);
});

test('нижняя подсказка: жестовые пиктограммы без «колесо/мышь», автоскрытие', async ({ page }) => {
  await startGame(page);
  const hint = page.locator('.hint');
  await expect(hint).toBeVisible();
  await expect(hint.locator('.gesture')).toHaveCount(3);
  const hintText = (await hint.textContent()) || '';
  expect(hintText.toLowerCase()).not.toContain('колесо');
  expect(hintText.toLowerCase()).not.toContain('мышь');
  // Подсказка не перехватывает касания луга.
  const pointerEvents = await hint.evaluate((el) => getComputedStyle(el).pointerEvents);
  expect(pointerEvents).toBe('none');
  // После трёх взаимодействий с лугом подсказка прячется.
  const vp = page.viewportSize();
  for (let i = 0; i < 3; i += 1) {
    await page.mouse.click(Math.round(vp.width * 0.5), Math.round(vp.height * 0.9));
  }
  await expect(hint).toHaveClass(/hint--hidden/);
});

test('портрет: HUD читаем (≥56dp), луг не перекрыт постоянно, полки скрыты', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.setViewportSize({ width: 390, height: 844 });
  await startGame(page);
  for (const selector of HUD_BUTTONS) {
    const box = await page.locator(selector).boundingBox();
    expect(box, `${selector} portrait box`).not.toBeNull();
    expect(box.width, `${selector} portrait width`).toBeGreaterThanOrEqual(56);
    expect(box.height, `${selector} portrait height`).toBeGreaterThanOrEqual(56);
  }
  // HUD занимает меньше 40% высоты — луг остаётся главным.
  const vp = page.viewportSize();
  const topbarBox = await page.locator('.topbar').boundingBox();
  expect(topbarBox.height).toBeLessThan(vp.height * 0.4);
  await expect(page.locator('#object-shelf')).toBeHidden();
  await expect(page.locator('#scene canvas')).toBeVisible();
  // Тап по букве работает и в портрете: пауза фиксирует жителей, целимся в
  // букву открытой зоны луга (не под HUD и не под нижней панелью).
  await page.locator('#toggle-motion').click();
  const state = await meadowState(page);
  const target = state.letters.find((l) =>
    l.screenY > topbarBox.height + 24 && l.screenY < vp.height - 130
    && l.screenX > vp.width * 0.15 && l.screenX < vp.width * 0.85);
  expect(target, 'буква в открытой зоне портрета').toBeTruthy();
  const point = await hitPointFor(page, target);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
  expect((await meadowState(page)).selected).toBe(target.char);
  expect(errors).toEqual([]);
});
