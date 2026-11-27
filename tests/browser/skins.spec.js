import { expect, test } from '@playwright/test';

// C3: облики букв — авто по арене, скрытая полка выбора, per-arena override
// в сохранении. Материалы проверяются по фактическому цвету лицевой грани
// (skinColor в __MEADOW_STATE__), расстановка — по позициям на паузе.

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

async function openSkinShelf(page) {
  await page.locator('#skin-open').click();
  await expect(page.locator('#skin-shelf')).toBeVisible();
}

async function chooseSkin(page, skinId) {
  await openSkinShelf(page);
  await page.locator(`[data-skin="${skinId}"]`).click();
  if (skinId === 'auto') {
    await page.waitForFunction(() => window.__MEADOW_STATE__().skin === null, null, { timeout: 10_000 });
  } else {
    await page.waitForFunction((id) => window.__MEADOW_STATE__().effectiveSkin === id, skinId, { timeout: 10_000 });
  }
  await page.locator('#skin-shelf-close').click();
  await expect(page.locator('#skin-shelf')).toBeHidden();
}

// Лицевой цвет облика — то же смешение, что в src/skins.js (независимый пересчёт).
const mix = (base, tint, amount) => {
  const ch = (shift) => Math.round(((base >> shift) & 255) + ((((tint >> shift) & 255) - ((base >> shift) & 255)) * amount));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

function rec(id, char, x, z) {
  return {
    id, char, color: 0xe98978, x, z, heading: 0, scale: 0.9, motion: 'idle',
    autonomous: false, pinned: false, groupId: null, personality: 'curious', landSide: 1,
    inWord: false, wordLine: null, wordIndex: null, wordColumn: null, circleTarget: null,
  };
}

// Инъекция сохранения до запуска main.js; guard по sessionStorage не даёт
// повторно инъектировать на последующих reload (там читается уже сейв задачи).
async function injectSave(page, save, guardKey) {
  await page.addInitScript(({ s, key }) => {
    if (sessionStorage.getItem(key)) return;
    localStorage.setItem('letter-meadow:active-arena', s.arena);
    localStorage.setItem(s.arena === 'meadow' ? 'letter-meadow:meadow' : `letter-meadow:arena:${s.arena}`, JSON.stringify(s));
    sessionStorage.setItem(key, '1');
  }, { s: save, key: guardKey });
  await page.goto('/');
  await waitSceneReady(page);
}

test('полка обликов скрыта по умолчанию, 7 крупных опций, полки не перекрывают друг друга', async ({ page }) => {
  const errors = [];
  const external = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('request', (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.startsWith('http://127.0.0.1:4173')) external.push(url);
  });
  await startGame(page);
  await expect(page.locator('#skin-shelf')).toBeHidden();
  await expect(page.locator('#skin-open')).toHaveAttribute('aria-expanded', 'false');

  await openSkinShelf(page);
  await expect(page.locator('#skin-open')).toHaveAttribute('aria-expanded', 'true');
  const options = page.locator('[data-skin]');
  await expect(options).toHaveCount(7);
  await expect(page.locator('[data-skin="auto"]')).toHaveAttribute('aria-pressed', 'true');
  const vp = page.viewportSize();
  const shelfBox = await page.locator('#skin-shelf').boundingBox();
  expect(shelfBox.height).toBeLessThan(vp.height * 0.4);
  for (let i = 0; i < 7; i += 1) {
    const box = await options.nth(i).boundingBox();
    expect(box, `skin option ${i}`).not.toBeNull();
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
    const background = await options.nth(i).locator('.skin-preview').evaluate((el) => el.style.backgroundColor);
    expect(background, `skin preview ${i}`).toBeTruthy();
  }
  await expect(page.locator('[data-skin="spotted"] .skin-preview.spotted')).toBeVisible();

  // Взаимное исключение полок и закрытие кнопкой/Escape.
  await page.locator('#object-picker-open').click();
  await expect(page.locator('#object-shelf')).toBeVisible();
  await expect(page.locator('#skin-shelf')).toBeHidden();
  await openSkinShelf(page);
  await expect(page.locator('#object-shelf')).toBeHidden();
  await page.locator('#alphabet-open').click();
  await expect(page.locator('#alphabet-shelf')).toBeVisible();
  await expect(page.locator('#skin-shelf')).toBeHidden();
  await openSkinShelf(page);
  await expect(page.locator('#alphabet-shelf')).toBeHidden();
  await page.locator('#skin-shelf-close').click();
  await expect(page.locator('#skin-shelf')).toBeHidden();
  await openSkinShelf(page);
  await page.locator('#scene canvas').press('Escape');
  await expect(page.locator('#skin-shelf')).toBeHidden();
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('выбор облика переодевает все буквы сцены: цвет материалов, позиции целы, отмена и «Авто»', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  // Пауза фиксирует расстановку: облик не должен двигать буквы.
  await page.locator('#toggle-motion').click();
  const before = await meadowState(page);
  expect(before.skin).toBeNull();
  expect(before.effectiveSkin).toBe('candy');
  expect(before.letters.every((letter) => letter.skin === 'candy')).toBe(true);
  const baseColors = before.letters.map((letter) => letter.skinColor);

  await chooseSkin(page, 'wood');
  const wood = await meadowState(page);
  expect(wood.skin).toBe('wood');
  expect(wood.effectiveSkin).toBe('wood');
  expect(wood.letters.every((letter) => letter.skin === 'wood')).toBe(true);
  wood.letters.forEach((letter, i) => {
    expect(letter.skinColor, `letter ${letter.id}`).toBe(mix(baseColors[i], 0x8a6a48, 0.3));
    expect(letter.x).toBeCloseTo(before.letters[i].x, 6);
    expect(letter.z).toBeCloseTo(before.letters[i].z, 6);
  });

  // Отмена возвращает прежний облик, «Авто» — облик локации.
  await page.locator('#undo-action').click();
  const undone = await meadowState(page);
  expect(undone.skin).toBeNull();
  expect(undone.effectiveSkin).toBe('candy');
  expect(undone.letters.every((letter) => letter.skin === 'candy')).toBe(true);
  await chooseSkin(page, 'stone');
  expect((await meadowState(page)).skin).toBe('stone');
  await chooseSkin(page, 'auto');
  const auto = await meadowState(page);
  expect(auto.skin).toBeNull();
  expect(auto.effectiveSkin).toBe('candy');
  expect(auto.letters.every((letter) => letter.skin === 'candy')).toBe(true);
  expect(errors).toEqual([]);
});

test('авто-дефолт по арене без override: луг candy, лес wood, берег shell, снег ice', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  const expected = { meadow: 'candy', forest: 'wood', beach: 'shell', snow: 'ice' };
  expect((await meadowState(page)).effectiveSkin).toBe('candy');
  for (const arenaId of ['forest', 'beach', 'snow', 'meadow']) {
    await switchTo(page, arenaId);
    const state = await meadowState(page);
    expect(state.skin, arenaId).toBeNull();
    expect(state.effectiveSkin, arenaId).toBe(expected[arenaId]);
    expect(state.defaultSkin, arenaId).toBe(expected[arenaId]);
    expect(state.letters.length, arenaId).toBeGreaterThan(0);
    expect(state.letters.every((letter) => letter.skin === expected[arenaId]), arenaId).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('per-arena override переживает переходы и перезапуск, чужая арена остаётся авто', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await chooseSkin(page, 'stone');
  await page.evaluate(() => window.__saveNow());

  await switchTo(page, 'forest');
  const forest = await meadowState(page);
  expect(forest.skin).toBeNull();
  expect(forest.effectiveSkin).toBe('wood');
  expect(forest.letters.every((letter) => letter.skin === 'wood')).toBe(true);

  await switchTo(page, 'meadow');
  const back = await meadowState(page);
  expect(back.skin).toBe('stone');
  expect(back.letters.every((letter) => letter.skin === 'stone')).toBe(true);

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const restored = await meadowState(page);
  expect(restored.arena).toBe('meadow');
  expect(restored.skin).toBe('stone');
  expect(restored.effectiveSkin).toBe('stone');
  expect(restored.letters.every((letter) => letter.skin === 'stone')).toBe(true);

  await switchTo(page, 'forest');
  expect((await meadowState(page)).effectiveSkin).toBe('wood');
  expect(errors).toEqual([]);
});

test('миграция в браузере: старое v3 без облика → авто, сохранение становится v5', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const save = {
    schemaVersion: 3, arena: 'meadow', alphabet: 'ru', groupSeq: 1,
    letters: [rec(1, 'а', -2, -3), rec(2, 'б', 1, 2)],
    objects: [], word: null, settings: { paused: true }, camera: null,
  };
  await injectSave(page, save, '__c3_v3_injected__');
  await expect(page.locator('#start-dialog')).toBeHidden();
  const state = await meadowState(page);
  expect(state.count).toBe(2);
  expect(state.skin).toBeNull();
  expect(state.effectiveSkin).toBe('candy');
  expect(state.letters.every((letter) => letter.skin === 'candy')).toBe(true);
  await page.evaluate(() => window.__saveNow());
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('letter-meadow:meadow')));
  expect(stored.schemaVersion).toBe(5);
  expect(stored.skin).toBeNull();
  expect(errors).toEqual([]);
});

test('сохранение v4 с выбранным обликом восстанавливается после перезапуска', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const save = {
    schemaVersion: 4, arena: 'meadow', alphabet: 'ru', groupSeq: 1,
    letters: [rec(1, 'а', -2, -3), rec(2, 'б', 1, 2)],
    objects: [], word: null, settings: { paused: true }, camera: null, skin: 'ice',
  };
  await injectSave(page, save, '__c3_v4_injected__');
  await expect(page.locator('#start-dialog')).toBeHidden();
  const state = await meadowState(page);
  expect(state.skin).toBe('ice');
  expect(state.effectiveSkin).toBe('ice');
  expect(state.letters.every((letter) => letter.skin === 'ice')).toBe(true);
  state.letters.forEach((letter) => {
    expect(letter.skinColor).toBe(mix(0xe98978, 0xdceef5, 0.45));
  });
  await page.reload();
  await waitSceneReady(page);
  const restored = await meadowState(page);
  expect(restored.skin).toBe('ice');
  expect(restored.letters.every((letter) => letter.skin === 'ice')).toBe(true);
  expect(errors).toEqual([]);
});

test('облик не разрушает подпись слова и закреплённую группу (A06/A05), ресурсы стабильны', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await page.locator('#word-open').click();
  await page.locator('[data-word="луг"]').click();
  await page.waitForFunction(() => window.__MEADOW_STATE__().forming === false, null, { timeout: 15_000 });
  await page.locator('#toggle-motion').click();
  const before = await meadowState(page);
  expect(before.wordLetters).toBe('луг');
  const membersBefore = before.letters.filter((letter) => letter.inWord);
  expect(membersBefore).toHaveLength(3);

  await chooseSkin(page, 'ice');
  const dressed = await meadowState(page);
  expect(dressed.wordLetters).toBe('луг');
  expect(dressed.letters.every((letter) => letter.skin === 'ice')).toBe(true);
  const membersAfter = dressed.letters.filter((letter) => letter.inWord);
  expect(membersAfter).toHaveLength(3);
  membersAfter.forEach((letter, i) => {
    expect(letter.x).toBeCloseTo(membersBefore[i].x, 6);
    expect(letter.z).toBeCloseTo(membersBefore[i].z, 6);
  });

  // Закреплённая группа переодевается без смещения мест.
  await page.locator('#select-all').click();
  await page.locator('#pin-letter').click();
  const pinned = await meadowState(page);
  expect(pinned.letters.every((letter) => letter.pinned)).toBe(true);
  await chooseSkin(page, 'stone');
  const pinnedDressed = await meadowState(page);
  expect(pinnedDressed.wordLetters).toBe('луг');
  expect(pinnedDressed.letters.every((letter) => letter.pinned && letter.skin === 'stone')).toBe(true);
  pinnedDressed.letters.forEach((letter, i) => {
    expect(letter.x).toBeCloseTo(pinned.letters[i].x, 6);
    expect(letter.z).toBeCloseTo(pinned.letters[i].z, 6);
  });

  // Серия переодеваний не растит GPU-ресурсы; текстура крапинок одна на всех.
  const baseline = { geometries: pinnedDressed.geometries, textures: pinnedDressed.textures };
  for (const skinId of ['candy', 'wood', 'shell', 'ice', 'stone', 'spotted', 'candy', 'spotted']) {
    await chooseSkin(page, skinId);
    const state = await meadowState(page);
    expect(state.geometries).toBe(baseline.geometries);
    expect(state.textures).toBeLessThanOrEqual(baseline.textures + 1);
  }
  await page.waitForFunction((base) => window.__MEADOW_STATE__().textures === base + 1, baseline.textures, { timeout: 10_000 });
  const final = await meadowState(page);
  expect(final.geometries).toBe(baseline.geometries);
  expect(final.textures).toBe(baseline.textures + 1);
  expect(errors).toEqual([]);
});
