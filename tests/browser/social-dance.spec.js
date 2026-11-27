import { expect, test } from '@playwright/test';
import { createWordLayout } from '../../src/words.js';

// H1: социальный слой — хоровод свободных букв и круговой танец слова.
// Инварианты: pinned/расстановка не сдвигаются, подпись «Собрано» честна,
// автосейв пишет целевые позиции, reduced motion статичен, 0 ошибок страницы.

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
  const offsets = [[0, 0], [0, -4], [0, 4], [-4, 0], [4, 0], [0, -8], [0, 8], [-8, 0], [8, 0], [0, -12], [0, 12], [0, -24], [0, 24]];
  for (const [dx, dy] of offsets) {
    const x = Math.round(letter.screenX + dx);
    const y = Math.round(letter.screenY + dy);
    const hit = await page.evaluate(([px, py]) => window.__letterAtScreen(px, py), [x, y]);
    if (hit === letter.char) return { x, y, id: letter.id, char: letter.char };
  }
  return { x: Math.round(letter.screenX), y: Math.round(letter.screenY), id: letter.id, char: letter.char };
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

async function dragLetterById(page, id, dx, dy) {
  const state = await meadowState(page);
  const letter = state.letters.find((item) => item.id === id);
  const pos = await hitPointFor(page, letter);
  await page.mouse.move(pos.x, pos.y);
  await page.mouse.down();
  await page.mouse.move(pos.x + dx, pos.y + dy, { steps: 6 });
  await page.mouse.up();
  return pos;
}

const byId = (state, id) => state.letters.find((letter) => letter.id === id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Слоты раскладки слова для сверки позиций (Node-сторона, не предикат браузера).
const slotsFor = (word) => createWordLayout(word);

async function waitKhorovodActive(page) {
  await page.waitForFunction(() => {
    const dance = window.__MEADOW_STATE__().socialDance;
    return dance.khorovod !== null && dance.khorovod.ids.length >= 3;
  }, null, { timeout: 15_000 });
}

async function waitKhorovodDone(page) {
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.socialDance.khorovod === null
      && state.letters.every((letter) => letter.dancing !== 'khorovod');
  }, null, { timeout: 45_000 });
}

async function waitWordDanceActive(page) {
  await page.waitForFunction(() => {
    const dance = window.__MEADOW_STATE__().socialDance.wordDance;
    return dance !== null && dance.phase === 'dance' && dance.remaining > 1.2;
  }, null, { timeout: 10_000 });
}

async function waitWordDanceDone(page) {
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.socialDance.wordDance === null
      && state.letters.every((letter) => letter.dancing !== 'word');
  }, null, { timeout: 12_000 });
}

test('хоровод свободных букв возникает, проходит круг и расходится', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await page.evaluate(() => window.__khorovodNow());
  await waitKhorovodActive(page);

  let state = await meadowState(page);
  const ids = state.socialDance.khorovod.ids;
  expect(ids.length).toBeGreaterThanOrEqual(3);
  expect(ids.length).toBeLessThanOrEqual(6);
  // Участвуют только свободные буквы: не pinned, не в слове, не переносимые.
  for (const id of ids) {
    const letter = byId(state, id);
    expect(letter.dancing).toBe('khorovod');
    expect(letter.pinned).toBe(false);
    // У свежих букв inWord не инициализирован (undefined) — проверяем falsy.
    expect(letter.inWord).toBeFalsy();
    expect(letter.isDragged).toBe(false);
  }

  // Круг: участники на одном радиусе вокруг центра, лицом к центру.
  await page.waitForFunction(() => {
    const dance = window.__MEADOW_STATE__().socialDance.khorovod;
    return dance !== null && dance.phase === 'circle';
  }, null, { timeout: 10_000 });
  state = await meadowState(page);
  const { center, radius } = state.socialDance.khorovod;
  for (const id of state.socialDance.khorovod.ids) {
    const letter = byId(state, id);
    expect(Math.hypot(letter.x - center.x, letter.z - center.z)).toBeCloseTo(radius, 1);
  }

  await waitKhorovodDone(page);
  state = await meadowState(page);
  expect(state.letters.every((letter) => letter.dancing === null)).toBe(true);
  // После расхода буквы снова живут сами: автономность прогулок восстановлена.
  const former = state.letters.filter((letter) => ids.includes(letter.id));
  expect(former.every((letter) => !letter.pinned && !letter.inWord)).toBe(true);
  expect(former.every((letter) => letter.autonomous)).toBe(true);
  expect(errors).toEqual([]);
});

test('слово танцует по кругу и возвращается в слоты, подпись честна', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await waitWordDanceActive(page);

  // Измеряем смещение после начала поворота, когда буквы уже покинули слоты.
  await page.waitForFunction(() => {
    const dance = window.__MEADOW_STATE__().socialDance.wordDance;
    return dance?.phase === 'dance' && dance.remaining < 2.8;
  });
  const slots = slotsFor('луг');
  let state = await meadowState(page);
  expect(state.socialDance.wordDance.mode).toBe('orbit');
  const members = state.letters.filter((letter) => letter.inWord);
  expect(members).toHaveLength(3);
  let movedCount = 0;
  for (const member of members) {
    const slot = slots[member.wordColumn];
    if (dist(member, slot) > 0.4) movedCount += 1;
  }
  expect(movedCount).toBeGreaterThanOrEqual(2);
  // Подпись «Собрано» во время танца отражает фактический состав.
  expect(state.wordLetters).toBe('луг');
  await expect(page.locator('#current-word')).toHaveText('«луг»');
  await expect(page.locator('#word-status')).toBeVisible();

  await waitWordDanceDone(page);
  state = await meadowState(page);
  expect(state.word).toBe('луг');
  expect(state.wordLetters).toBe('луг');
  await expect(page.locator('#current-word')).toHaveText('«луг»');
  for (const member of state.letters.filter((letter) => letter.inWord)) {
    const slot = slots[member.wordColumn];
    expect(dist(member, slot)).toBeLessThan(0.05);
    expect(member.scale).toBeCloseTo(slot.scale, 2);
    expect(member.dancing).toBeNull();
  }
  expect(errors).toEqual([]);
});

test('перенос участника прерывает его танец, остальные возвращаются в слоты', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await waitWordDanceActive(page);

  const before = await meadowState(page);
  const dancer = before.letters.find((letter) => letter.inWord && letter.char === 'у');
  const others = before.letters.filter((letter) => letter.inWord && letter.id !== dancer.id);
  await dragLetterById(page, dancer.id, 150, 60);

  let state = await meadowState(page);
  const extracted = byId(state, dancer.id);
  expect(extracted.dancing).toBeNull();
  expect(extracted.inWord).toBe(false);
  expect(state.wordLetters).toBe('лг');
  await expect(page.locator('#current-word')).toHaveText('«лг»');

  await waitWordDanceDone(page);
  state = await meadowState(page);
  const slots = slotsFor('луг');
  for (const other of others) {
    const still = byId(state, other.id);
    expect(still.inWord).toBe(true);
    expect(still.dancing).toBeNull();
    expect(dist(still, slots[still.wordColumn])).toBeLessThan(0.05);
  }
  expect(state.wordLetters).toBe('лг');
  expect(errors).toEqual([]);
});

test('«Разойтись» во время танца корректно освобождает сборку', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await waitWordDanceActive(page);

  await page.locator('#disperse-word').click();
  await page.waitForFunction(() => {
    const state = window.__MEADOW_STATE__();
    return state.word === null && !state.forming
      && state.socialDance.wordDance === null
      && state.letters.every((letter) => letter.dancing !== 'word');
  }, null, { timeout: 20_000 });
  const state = await meadowState(page);
  expect(state.letters.every((letter) => letter.wordLine === null && letter.wordColumn === null)).toBe(true);
  expect(state.letters.every((letter) => !letter.inWord)).toBe(true);
  await expect(page.locator('#word-status')).toBeHidden();
  expect(errors).toEqual([]);
});

test('закреплённая буква не сдвигается хороводом и не участвует в нём', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  const pos = await tapLetter(page, 'а');
  await page.locator('#pin-letter').click();
  const pinnedBefore = byId(await meadowState(page), pos.id);
  expect(pinnedBefore.pinned).toBe(true);
  const anchor = { x: pinnedBefore.x, z: pinnedBefore.z, heading: pinnedBefore.heading };

  await page.evaluate(() => window.__khorovodNow());
  await waitKhorovodActive(page);
  await page.waitForFunction(() => {
    const dance = window.__MEADOW_STATE__().socialDance.khorovod;
    return dance !== null && dance.phase === 'circle';
  }, null, { timeout: 10_000 });

  let state = await meadowState(page);
  expect(state.socialDance.khorovod.ids).not.toContain(pos.id);
  let pinned = byId(state, pos.id);
  expect(pinned.dancing).toBeNull();
  expect(dist(pinned, anchor)).toBeLessThan(0.001);
  expect(pinned.heading).toBe(anchor.heading);

  await waitKhorovodDone(page);
  state = await meadowState(page);
  pinned = byId(state, pos.id);
  expect(pinned.pinned).toBe(true);
  expect(dist(pinned, anchor)).toBeLessThan(0.001);
  expect(pinned.heading).toBe(anchor.heading);
  expect(errors).toEqual([]);
});

test('автосейв во время танца пишет слоты, после перезапуска слово стоит в слотах', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await waitWordDanceActive(page);
  await page.evaluate(() => window.__saveNow());

  // Снимок во время орбиты хранит целевые слоты, не временные позиции.
  const slots = slotsFor('луг');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('letter-meadow:meadow')));
  const savedMembers = saved.letters.filter((letter) => letter.inWord);
  expect(savedMembers).toHaveLength(3);
  for (const member of savedMembers) {
    const slot = slots[member.wordColumn];
    expect(Math.abs(member.x - slot.x)).toBeLessThan(1e-6);
    expect(Math.abs(member.z - slot.z)).toBeLessThan(1e-6);
  }

  await page.reload();
  await waitSceneReady(page);
  await expect(page.locator('#start-dialog')).toBeHidden();
  const state = await meadowState(page);
  expect(state.word).toBe('луг');
  expect(state.wordLetters).toBe('луг');
  expect(state.forming).toBe(false);
  // Танец после восстановления не обязателен и не воспроизводится.
  expect(state.socialDance.wordDance).toBeNull();
  for (const member of state.letters.filter((letter) => letter.inWord)) {
    expect(dist(member, slots[member.wordColumn])).toBeLessThan(0.05);
    expect(member.dancing).toBeNull();
  }
  expect(errors).toEqual([]);
});

test('хоровод не трогает участников слова и зрителей сборки', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await waitWordDanceDone(page);

  // Все буквы заняты сборкой (участники/зрители) — свободных для хоровода нет.
  await page.evaluate(() => window.__khorovodNow());
  await page.waitForTimeout(1200);
  const state = await meadowState(page);
  expect(state.socialDance.khorovod).toBeNull();
  expect(state.word).toBe('луг');
  expect(state.letters.every((letter) => letter.inWord || letter.isBystander)).toBe(true);
  expect(state.letters.every((letter) => letter.dancing === null)).toBe(true);
  expect(errors).toEqual([]);
});

test('пауза во время танца фиксирует слово в слотах, танец не продолжается', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await startGame(page);
  await formPresetWord(page, 'луг');
  await waitWordFormed(page, 'луг');
  await waitWordDanceActive(page);

  await page.locator('#toggle-motion').click();
  await expect(page.locator('#toggle-motion')).toHaveAttribute('aria-pressed', 'true');
  const slots = slotsFor('луг');
  const state = await meadowState(page);
  expect(state.paused).toBe(true);
  expect(state.socialDance.wordDance).toBeNull();
  expect(state.wordLetters).toBe('луг');
  for (const member of state.letters.filter((letter) => letter.inWord)) {
    expect(dist(member, slots[member.wordColumn])).toBeLessThan(0.05);
    expect(member.dancing).toBeNull();
  }
  await expect(page.locator('#current-word')).toHaveText('«луг»');
  expect(errors).toEqual([]);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('танцы статичны: слово стоит в слотах, хоровод не запускается', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await startGame(page);
    expect((await meadowState(page)).paused).toBe(true);

    await formPresetWord(page, 'луг');
    await waitWordFormed(page, 'луг');
    let state = await meadowState(page);
    expect(state.paused).toBe(true);
    expect(state.socialDance.wordDance).toBeNull();
    const slots = slotsFor('луг');
    for (const member of state.letters.filter((letter) => letter.inWord)) {
      expect(dist(member, slots[member.wordColumn])).toBeLessThan(0.05);
    }

    await page.evaluate(() => window.__khorovodNow());
    await page.waitForTimeout(900);
    state = await meadowState(page);
    expect(state.socialDance.khorovod).toBeNull();
    expect(state.letters.every((letter) => letter.dancing === null)).toBe(true);
    expect(state.paused).toBe(true);
    expect(errors).toEqual([]);
  });
});

for (const sceneName of ['camp', 'ball']) {
  test(`компания собирается, начинает ${sceneName} и отпускает букву при переносе`, async ({ page }) => {
    await startGame(page);
    await page.evaluate(name => window.__khorovodNow(name), sceneName);
    await page.waitForFunction(name => {
      const group = window.__MEADOW_STATE__().socialDance.khorovod;
      return group?.scene === name && group.phase === 'circle';
    }, sceneName);
    const group = (await meadowState(page)).socialDance.khorovod;
    await dragLetterById(page, group.ids[0], 90, 60);
    expect(byId(await meadowState(page), group.ids[0]).dancing).toBeNull();
  });
}

for (const takeAway of [false, true]) {
  test(takeAway ? 'игрок уносит гостя до паса' : 'поставленная рядом буква принимает приглашение с мячом', async ({ page }) => {
    await startGame(page);
    await page.evaluate(() => window.__khorovodNow('ball'));
    await page.waitForFunction(() => window.__MEADOW_STATE__().socialDance.khorovod?.pass?.phase === 'invite');
    const state = await meadowState(page);
    const game = state.socialDance.khorovod;
    const guest = state.letters.find(l => !game.ids.includes(l.id) && l.personality !== 'sleepy' && l.x > -4);
    const origin = await hitPointFor(page, guest);
    await page.mouse.move(origin.x, origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x + 16, origin.y);
    // Выбираем свободное место с внешней стороны кольца на этом берегу.
    const point = await page.evaluate(({ origin, guestId }) => {
      const state = window.__MEADOW_STATE__();
      const guest = state.letters.find(l => l.id === guestId);
      const game = state.socialDance.khorovod;
      const ground = window.__groundAtScreen(origin.x + 16, origin.y);
      const players = [game.pass.from, game.pass.to];
      for (const id of players) {
        const member = state.letters.find(l => l.id === id);
        const dx = member.x - game.center.x;
        const dz = member.z - game.center.z;
        const r = Math.hypot(dx, dz);
        for (const angle of [0, Math.PI / 6, -Math.PI / 6, Math.PI / 3, -Math.PI / 3]) {
          const x = member.x + 2.1 * (dx * Math.cos(angle) - dz * Math.sin(angle)) / r;
          const z = member.z + 2.1 * (dz * Math.cos(angle) + dx * Math.sin(angle)) / r;
          if (x <= -3.7 || Math.abs(z) >= 6.8 || x >= 8.8) continue;
          if (state.letters.some(l => game.ids.includes(l.id) && Math.hypot(l.x - x, l.z - z) < 1.55)) continue;
          const feet = window.__groundScreen(x, z);
          const pointer = window.__groundScreen(ground.x + x - guest.x, ground.z + z - guest.z);
          // Палец держит букву выше её ног. Оба должны попасть в свободное
          // место рядом с игроками, иначе жест справедливо выберет соседнее занятие.
          if (!window.__yardAtScreen(feet.x, feet.y) && !window.__yardAtScreen(pointer.x, pointer.y)) return pointer;
        }
      }
      throw Error('нет подходящего места для жеста');
    }, { origin, guestId: guest.id });
    await page.mouse.move(point.x, point.y);
    await page.mouse.up();
    await page.waitForFunction(id => {
      const pass = window.__MEADOW_STATE__().socialDance.khorovod?.pass;
      return pass?.phase === 'invite' && pass.to === id;
    }, guest.id);
    if (takeAway) {
      await dragLetterById(page, guest.id, 120, 25);
      await page.waitForFunction(id => {
        const game = window.__MEADOW_STATE__().socialDance.khorovod;
        return game?.pass?.phase === 'invite' && game.pass.to !== id && !game.ids.includes(id);
      }, guest.id);
    } else {
      for (const phase of ['answer', 'flight']) {
        await page.waitForFunction(({ id, phase }) => {
          const pass = window.__MEADOW_STATE__().socialDance.khorovod?.pass;
          return pass?.phase === phase && pass.to === id;
        }, { id: guest.id, phase });
      }
      await page.waitForFunction(id => window.__MEADOW_STATE__().socialDance.khorovod?.pass?.from === id, guest.id);
    }
  });
}
