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

async function waitWordFormed(page, word) {
  await page.waitForFunction((expected) => {
    const state = window.__MEADOW_STATE__();
    return state.word === expected && !state.forming;
  }, word, { timeout: 20_000 });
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

async function tapLetter(page, char) {
  const pos = await letterPos(page, char);
  await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await page.mouse.up();
  return pos;
}

async function dragLetter(page, char, dx, dy) {
  const pos = await letterPos(page, char);
  await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await page.mouse.move(pos.x + dx, pos.y + dy, { steps: 6 });
  await page.mouse.up();
  return pos;
}

async function pause(page) {
  await page.locator('#toggle-motion').click();
  await expect(page.locator('#toggle-motion')).toHaveAttribute('aria-pressed', 'true');
}

const byId = (state, id) => state.letters.find((letter) => letter.id === id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('закрепление: явное действие, буква остаётся живой на месте, освобождение возвращает прогулку', async ({ page }) => {
  await startGame(page);
  const pos = await tapLetter(page, 'а');
  await expect(page.locator('#selection-toolbar')).toBeVisible();
  await expect(page.locator('#pin-letter')).toHaveAttribute('aria-pressed', 'false');

  await page.locator('#pin-letter').click();
  let state = await meadowState(page);
  const pinned = byId(state, pos.id);
  expect(pinned.pinned).toBe(true);
  expect(pinned.motion).toBe('idle');
  expect(pinned.groupId).toBeTruthy();
  await expect(page.locator('#pin-letter')).toHaveAttribute('aria-pressed', 'true');

  // Закреплённая буква не уходит гулять, пока остальные живут своей жизнью.
  const anchor = { x: pinned.x, z: pinned.z };
  await page.waitForTimeout(900);
  state = await meadowState(page);
  const still = byId(state, pos.id);
  expect(dist(still, anchor)).toBeLessThan(0.05);
  expect(still.pinned).toBe(true);

  await page.locator('#pin-letter').click();
  state = await meadowState(page);
  const released = byId(state, pos.id);
  expect(released.pinned).toBe(false);
  expect(released.groupId).toBeNull();
  expect(released.motion).toBe('graze');
  await expect(page.locator('#pin-letter')).toHaveAttribute('aria-pressed', 'false');
});

test('перенос группы: две выбранные буквы переносятся вместе, расстояние сохраняется', async ({ page }) => {
  await startGame(page);
  await pause(page);
  await tapLetter(page, 'а');
  const posB = await tapLetter(page, 'б');
  let state = await meadowState(page);
  expect(state.selectedCount).toBe(2);
  const a0 = state.letters.find((l) => l.char === 'а');
  const b0 = byId(state, posB.id);
  const gap0 = dist(a0, b0);

  await dragLetter(page, 'а', 120, 40);
  state = await meadowState(page);
  const a1 = state.letters.find((l) => l.char === 'а');
  const b1 = state.letters.find((l) => l.char === 'б');
  expect(dist(a1, a0)).toBeGreaterThan(0.3);
  expect(dist(b1, b0)).toBeGreaterThan(0.3);
  expect(dist(a1, b1)).toBeCloseTo(gap0, 1);
});

test('закреплённая группа переносится целиком и остаётся закреплённой', async ({ page }) => {
  await startGame(page);
  await pause(page);
  await tapLetter(page, 'а');
  const posB = await tapLetter(page, 'б');
  await page.locator('#pin-letter').click();
  let state = await meadowState(page);
  const a0 = state.letters.find((l) => l.char === 'а');
  const b0 = byId(state, posB.id);
  expect(a0.pinned).toBe(true);
  expect(b0.pinned).toBe(true);
  expect(a0.groupId).toBe(b0.groupId);
  const gap0 = dist(a0, b0);

  // Тап по закреплённой букве снимает выбор, но перенос ведёт всю группу.
  await page.locator('#reset-view').click();
  await dragLetter(page, 'а', 110, 35);
  state = await meadowState(page);
  const a1 = state.letters.find((l) => l.char === 'а');
  const b1 = state.letters.find((l) => l.char === 'б');
  expect(dist(a1, a0)).toBeGreaterThan(0.3);
  expect(dist(b1, b0)).toBeGreaterThan(0.3);
  expect(dist(a1, b1)).toBeCloseTo(gap0, 1);
  expect(a1.pinned).toBe(true);
  expect(b1.pinned).toBe(true);
});

test('правка слова: одна буква извлечена, остальные не распались, «Собрано» честно', async ({ page }) => {
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await pause(page);
  const before = await meadowState(page);
  const members = before.letters.filter((l) => l.inWord);
  expect(before.wordLetters).toBe('луг');
  const lug = members.find((l) => l.char === 'у');
  const others = members.filter((l) => l.char !== 'у');

  await dragLetter(page, 'у', 150, 60);
  const after = await meadowState(page);
  expect(after.word).toBe('луг');
  expect(after.wordLetters).toBe('лг');
  await expect(page.locator('#current-word')).toHaveText('«лг»');
  const extracted = byId(after, lug.id);
  expect(extracted.inWord).toBe(false);
  expect(extracted.wordLine).toBeNull();
  expect(extracted.wordColumn).toBeNull();
  for (const other of others) {
    const still = byId(after, other.id);
    expect(still.inWord).toBe(true);
    expect(dist(still, other)).toBeLessThan(0.05);
  }
});

test('удаление буквы слова не разрушает остальную сборку', async ({ page }) => {
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await pause(page);
  const before = await meadowState(page);
  const lug = before.letters.find((l) => l.inWord && l.char === 'у');
  const others = before.letters.filter((l) => l.inWord && l.char !== 'у');

  await tapLetter(page, 'у');
  await page.locator('#delete-letter').click();
  const after = await meadowState(page);
  expect(after.count).toBe(before.count - 1);
  expect(after.letters.some((l) => l.id === lug.id)).toBe(false);
  expect(after.wordLetters).toBe('лг');
  // Метаданные слова только у оставшихся участников; у прочих обнулены.
  const withLine = after.letters.filter((l) => l.wordLine !== null).map((l) => l.id).sort();
  expect(withLine).toEqual(others.map((l) => l.id).sort());
  expect(after.letters.every((l) => l.inWord || (l.wordLine === null && l.wordColumn === null))).toBe(true);
  for (const other of others) {
    const still = byId(after, other.id);
    expect(still.inWord).toBe(true);
    expect(dist(still, other)).toBeLessThan(0.05);
  }
});

test('отмена: удаление буквы возвращается кнопкой отмены', async ({ page }) => {
  await startGame(page);
  await pause(page);
  await expect(page.locator('#undo-action')).toBeDisabled();
  const before = await meadowState(page);
  const pos = await tapLetter(page, 'а');
  const original = byId(before, pos.id);

  await page.locator('#delete-letter').click();
  let state = await meadowState(page);
  expect(state.count).toBe(before.count - 1);
  await expect(page.locator('#undo-action')).toBeEnabled();
  expect(state.undoDepth).toBeGreaterThan(0);

  await page.locator('#undo-action').click();
  state = await meadowState(page);
  expect(state.count).toBe(before.count);
  const restored = byId(state, pos.id);
  expect(restored).toBeTruthy();
  expect(restored.char).toBe('а');
  expect(dist(restored, original)).toBeLessThan(0.05);
});

test('отмена закрепления возвращает букву к прогулке', async ({ page }) => {
  await startGame(page);
  await pause(page);
  const pos = await tapLetter(page, 'а');
  await page.locator('#pin-letter').click();
  expect(byId(await meadowState(page), pos.id).pinned).toBe(true);
  await page.locator('#undo-action').click();
  const state = await meadowState(page);
  expect(byId(state, pos.id).pinned).toBe(false);
});

test('«Разойтись» освобождает сборку, но не разрушает закреплённую композицию', async ({ page }) => {
  await startGame(page);
  await pause(page);
  const posA = await tapLetter(page, 'а');
  await page.locator('#pin-letter').click();
  const pinnedBefore = byId(await meadowState(page), posA.id);

  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  let state = await meadowState(page);
  expect(byId(state, posA.id).pinned).toBe(true);

  await page.locator('#disperse-word').click();
  await page.waitForFunction(() => {
    const s = window.__MEADOW_STATE__();
    return s.word === null && !s.forming;
  }, null, { timeout: 20_000 });
  state = await meadowState(page);
  const pinnedAfter = byId(state, posA.id);
  expect(pinnedAfter.pinned).toBe(true);
  expect(dist(pinnedAfter, pinnedBefore)).toBeLessThan(0.05);
  expect(state.letters.every((l) => l.wordLine === null && l.wordColumn === null)).toBe(true);
  await expect(page.locator('#word-status')).toBeHidden();
});

test('после «Разойтись» служебные метаданные слова обнуляются у бывших участников', async ({ page }) => {
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  const formed = await meadowState(page);
  expect(formed.letters.some((l) => l.wordLine !== null)).toBe(true);

  await page.locator('#disperse-word').click();
  await page.waitForFunction(() => {
    const s = window.__MEADOW_STATE__();
    return s.word === null && !s.forming;
  }, null, { timeout: 20_000 });
  const state = await meadowState(page);
  expect(state.letters.every((l) => l.wordLine === null)).toBe(true);
  expect(state.letters.every((l) => l.wordColumn === null)).toBe(true);
  expect(state.letters.every((l) => !l.inWord)).toBe(true);
});

test('сохранение и восстановление полянки после перезапуска', async ({ page }) => {
  await startGame(page);
  await pause(page);
  const posA = await tapLetter(page, 'а');
  await page.locator('#pin-letter').click();
  await dragLetter(page, 'б', 130, 45);
  await page.evaluate(() => window.__saveNow());
  const saved = await meadowState(page);
  const savedA = byId(saved, posA.id);
  const savedB = saved.letters.find((l) => l.char === 'б');

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const restored = await meadowState(page);
  expect(restored.count).toBe(saved.count);
  expect(restored.alphabet).toBe('ru');
  const restoredA = byId(restored, posA.id);
  expect(restoredA.pinned).toBe(true);
  expect(dist(restoredA, savedA)).toBeLessThan(0.05);
  const restoredB = restored.letters.find((l) => l.char === 'б');
  expect(dist(restoredB, savedB)).toBeLessThan(0.05);
});

test('восстановление сохраняет собранное слово и его состав', async ({ page }) => {
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await page.evaluate(() => window.__saveNow());

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const state = await meadowState(page);
  expect(state.word).toBe('луг');
  expect(state.wordLetters).toBe('луг');
  await expect(page.locator('#word-status')).toBeVisible();
  await expect(page.locator('#current-word')).toHaveText('«луг»');
});

test('A01: греческое слово восстанавливается после перезапуска', async ({ page }) => {
  await startGame(page, 'el');
  await formPresetWord(page, 'γράμμα');
  await waitWordFormed(page, 'γράμμα');
  await page.evaluate(() => window.__saveNow());

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const state = await meadowState(page);
  expect(state.alphabet).toBe('el');
  expect(state.word).toBe('γράμμα');
  expect(state.wordLetters).toBe('γράμμα');
  await expect(page.locator('#current-word')).toHaveText('«γράμμα»');
});

test('A02: автосборка не обходит лимит — заполненная сцена остаётся parseable', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  // 11 → 22 → 44 → 60 копированием всего набора (planCopy соблюдает лимит).
  for (let i = 0; i < 3; i += 1) {
    await page.locator('#select-all').click();
    await page.locator('#duplicate-letter').click();
  }
  await page.waitForFunction(() => window.__MEADOW_STATE__().count === 60, null, { timeout: 10_000 });
  await page.locator('#select-all').click();
  await page.locator('#pin-letter').click();
  let state = await meadowState(page);
  expect(state.count).toBe(60);
  expect(state.letters.every((l) => l.pinned)).toBe(true);

  // «луг» требует 3 новых буквы (все 60 закреплены) → отказ, прежняя сцена цела.
  await formPresetWord(page, 'луг');
  await page.waitForTimeout(500);
  state = await meadowState(page);
  expect(state.count).toBe(60);
  expect(state.word).toBeNull();
  expect(state.letters.every((l) => l.pinned)).toBe(true);

  // Сохранение заполненной сцены всегда parseable: перезапуск восстанавливает 60.
  await page.evaluate(() => window.__saveNow());
  await page.reload();
  await waitSceneReady(page);
  expect((await meadowState(page)).count).toBe(60);
  expect(errors).toEqual([]);
});

test('A03: автосейв в середине сборки восстанавливает законченную композицию', async ({ page }) => {
  await startGame(page);
  await formPresetWord(page, 'луг');
  // Автосейв (350 мс) снимает сцену до окончания перехода (~1.15 с).
  await page.waitForFunction(() => {
    const s = window.__MEADOW_STATE__();
    const raw = localStorage.getItem('letter-meadow:meadow');
    return s.forming && raw && JSON.parse(raw).word?.text === 'луг';
  }, null, { timeout: 10_000 });
  expect((await meadowState(page)).forming).toBe(true);

  await page.reload();
  await waitSceneReady(page);
  const restored = await meadowState(page);
  expect(restored.word).toBe('луг');
  expect(restored.wordLetters).toBe('луг');
  expect(restored.forming).toBe(false);
  const members = restored.letters.filter((l) => l.inWord).sort((a, b) => a.wordColumn - b.wordColumn);
  expect(members).toHaveLength(3);
  // Конечная расстановка: равные шаги и масштаб, а не промежуточные точки.
  for (const member of members) expect(member.scale).toBeCloseTo(0.84, 1);
  const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  expect(gap(members[0], members[1])).toBeCloseTo(1.08, 1);
  expect(gap(members[1], members[2])).toBeCloseTo(1.08, 1);
});

test('A06: подпись многословной фразы верна после restore и удаления буквы', async ({ page }) => {
  await startGame(page);
  await formPresetWord(page, 'мир букв');
  await waitWordFormed(page, 'мир букв');
  await page.evaluate(() => window.__saveNow());

  await page.reload();
  await waitSceneReady(page);
  const restored = await meadowState(page);
  expect(restored.wordLetters).toBe('мир букв');
  await expect(page.locator('#current-word')).toHaveText('«мир букв»');

  await pause(page);
  const before = await meadowState(page);
  const member = before.letters.find((l) => l.inWord && l.char === 'б');
  const pos = await hitPointFor(page, member);
  await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.locator('#delete-letter').click();
  const after = await meadowState(page);
  expect(after.wordLetters).toBe('мир укв');
  await expect(page.locator('#current-word')).toHaveText('«мир укв»');
});

test('A06: многострочная фраза — подпись в порядке чтения, строки разделены', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await page.locator('#word-open').click();
  await expect(page.locator('#word-dialog')).toBeVisible();
  await page.locator('#custom-word').fill('луг\nмир букв');
  await page.locator('#custom-word-form').evaluate((form) => form.requestSubmit());
  await expect(page.locator('#word-dialog')).toBeHidden();
  await waitWordFormed(page, 'луг\nмир букв');

  const state = await meadowState(page);
  expect(state.wordLineCount).toBe(2);
  expect(state.wordLetters).toBe('луг мир букв');
  await expect(page.locator('#current-word')).toHaveText('«луг мир букв»');
  expect(state.letters.filter((l) => l.inWord)).toHaveLength(10);
  expect(errors).toEqual([]);
});

test('A06: старое сохранение v3 без wordIndex мигрирует при загрузке', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await formPresetWord(page, 'мир букв');
  await waitWordFormed(page, 'мир букв');
  await page.evaluate(() => window.__saveNow());
  // Даунгрейд сохранения до старого формата v3: поля wordIndex ещё не было.
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('letter-meadow:meadow'));
    for (const letter of data.letters) delete letter.wordIndex;
    localStorage.setItem('letter-meadow:meadow', JSON.stringify(data));
  });

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const state = await meadowState(page);
  expect(state.word).toBe('мир букв');
  expect(state.wordLetters).toBe('мир букв');
  await expect(page.locator('#current-word')).toHaveText('«мир букв»');
  const members = state.letters.filter((l) => l.inWord);
  expect(members).toHaveLength(7);
  expect(members.every((l) => Number.isInteger(l.wordIndex))).toBe(true);

  // Повторное сохранение после миграции закрепляет восстановленный порядок.
  await page.evaluate(() => window.__saveNow());
  const resaved = await page.evaluate(() => JSON.parse(localStorage.getItem('letter-meadow:meadow')));
  expect(resaved.letters.filter((l) => l.inWord).every((l) => Number.isInteger(l.wordIndex))).toBe(true);
  expect(errors).toEqual([]);
});
