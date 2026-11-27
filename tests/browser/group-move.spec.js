import { expect, test } from '@playwright/test';

// A05: перенос закреплённой группы при конфликте изгиба берега и противоположного
// края поля. Проверяем сохранение взаимных координат не только сразу после
// переноса, но и после шага симуляции, продолжения с паузы и восстановления.

const riverX = (z) => -5.25 + Math.sin(z * 0.7) * 0.42 + Math.sin(z * 1.6) * 0.16;
const BANK = 0.88;

async function waitSceneReady(page) {
  await page.waitForFunction(() => window.__SCENE_READY__ === true, null, { timeout: 30_000 });
}

async function meadowState(page) {
  return page.evaluate(() => window.__MEADOW_STATE__());
}

const byId = (state, id) => state.letters.find((letter) => letter.id === id);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const onLand = (letter) => letter.x >= riverX(letter.z) + BANK - 1e-6;

function rec(id, char, x, z) {
  return {
    id, char, color: 0xe98978, x, z, heading: 0, scale: 0.9, motion: 'idle',
    autonomous: false, pinned: true, groupId: 'g1', personality: 'curious', landSide: 1,
    inWord: false, wordLine: null, wordIndex: null, wordColumn: null, circleTarget: null,
  };
}

// Точная сцена на паузе через сохранение: две закреплённые буквы одной группы.
// Инъекция до запуска main.js (addInitScript): иначе pagehide→saveNow старой
// страницы перезаписал бы localStorage своей сценой перед перезагрузкой.
// Guard по sessionStorage не даёт повторно инъектировать на последующих reload —
// там должно читаться уже сохранённое состояние самой задачи.
async function injectScene(page, letters) {
  const save = {
    schemaVersion: 3, arena: 'meadow', alphabet: 'ru', groupSeq: 2,
    letters, objects: [], word: null, settings: { paused: true }, camera: null,
  };
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('__gm_injected__')) return;
    localStorage.setItem('letter-meadow:active-arena', 'meadow');
    localStorage.setItem('letter-meadow:meadow', JSON.stringify(s));
    sessionStorage.setItem('__gm_injected__', '1');
  }, save);
  await page.goto('/');
  await waitSceneReady(page);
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

// Точный перенос в мировую точку: дельта считается от наземной точки старта drag.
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

async function advanceSim(page, elapsed0) {
  await page.evaluate(() => window.__play());
  await page.waitForFunction((e0) => window.__MEADOW_STATE__().elapsed > e0 + 0.1, elapsed0, { timeout: 15_000 });
}

test('A05: берег+край — конфликтный перенос не деформирует группу (sim/pause/restore)', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const x1 = riverX(-2) + BANK;
  await injectScene(page, [rec(1, 'а', x1, -2), rec(2, 'б', 9.25, -2)]);
  await expect(page.locator('#start-dialog')).toBeHidden();

  let state = await meadowState(page);
  expect(state.paused).toBe(true);
  const a0 = byId(state, 1);
  const b0 = byId(state, 2);
  const gap0 = dist(a0, b0);
  expect(gap0).toBeCloseTo(14.02454902364674, 4);

  // Желаемый перенос (0,+2) несовместим с берегом и правым краем: группа цела.
  await dragLetterTo(page, 1, a0.x, a0.z + 2);
  state = await meadowState(page);
  expect(dist(byId(state, 1), byId(state, 2))).toBeCloseTo(gap0, 4); // (1) сразу
  expect(onLand(byId(state, 1))).toBe(true);
  expect(onLand(byId(state, 2))).toBe(true);

  // (2) следующий настоящий шаг симуляции
  await advanceSim(page, state.elapsed);
  state = await meadowState(page);
  expect(dist(byId(state, 1), byId(state, 2))).toBeCloseTo(gap0, 4);
  expect(onLand(byId(state, 1))).toBe(true);
  expect(onLand(byId(state, 2))).toBe(true);

  // (3) пауза и продолжение
  await page.locator('#toggle-motion').click();
  await expect(page.locator('#toggle-motion')).toHaveAttribute('aria-pressed', 'true');
  const pausedElapsed = (await meadowState(page)).elapsed;
  await page.locator('#toggle-motion').click();
  await advanceSim(page, pausedElapsed);
  state = await meadowState(page);
  expect(dist(byId(state, 1), byId(state, 2))).toBeCloseTo(gap0, 4);

  // (4) сохранение и восстановление
  await page.evaluate(() => window.__saveNow());
  await page.reload();
  await waitSceneReady(page);
  state = await meadowState(page);
  const ra = byId(state, 1);
  const rb = byId(state, 2);
  expect(dist(ra, rb)).toBeCloseTo(gap0, 4);
  expect(ra.pinned && rb.pinned).toBe(true);
  expect(onLand(ra)).toBe(true);
  expect(onLand(rb)).toBe(true);
  expect(errors).toEqual([]);
});

test('A05: обычный перенос группы у берега сохраняется после sim и restore', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await injectScene(page, [rec(1, 'а', 0, -2), rec(2, 'б', 1.5, -2)]);
  let state = await meadowState(page);
  const a0 = byId(state, 1);
  const gap0 = dist(a0, byId(state, 2));

  // Допустимый перенос (0,+2): группа переезжает целиком, расстояние сохранено.
  await dragLetterTo(page, 1, 0, 0);
  state = await meadowState(page);
  expect(dist(byId(state, 1), a0)).toBeGreaterThan(0.3);
  expect(dist(byId(state, 1), byId(state, 2))).toBeCloseTo(gap0, 4);
  expect(onLand(byId(state, 1))).toBe(true);
  expect(onLand(byId(state, 2))).toBe(true);

  await advanceSim(page, state.elapsed);
  state = await meadowState(page);
  expect(dist(byId(state, 1), byId(state, 2))).toBeCloseTo(gap0, 4);

  await page.evaluate(() => window.__saveNow());
  await page.reload();
  await waitSceneReady(page);
  state = await meadowState(page);
  expect(dist(byId(state, 1), byId(state, 2))).toBeCloseTo(gap0, 4);
  expect(byId(state, 1).pinned && byId(state, 2).pinned).toBe(true);
  expect(errors).toEqual([]);
});
