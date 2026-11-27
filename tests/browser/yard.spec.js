import { expect, test } from '@playwright/test';
import { ARENA_IDS } from '../../src/arenas.js';
import { YARD_LAYOUTS } from '../../src/yard-places.js';

const state = page => page.evaluate(() => window.__MEADOW_STATE__());
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

async function switchTo(page, arenaId) {
  await page.locator('#arena-open').click();
  await page.locator('[data-arena="' + arenaId + '"]').click();
  await page.waitForFunction(id => window.__MEADOW_STATE__().arena === id, arenaId);
}

async function play(page, arenaId) {
  await page.goto('/');
  await page.locator('#start-play').click();
  if (arenaId !== 'meadow') await switchTo(page, arenaId);
}

async function tapPlace(page, point) {
  const p = await page.evaluate(({ x, z }) => window.__groundScreen(x, z), point);
  await page.mouse.click(p.x, p.y);
}

// Тапаем доступную часть снаряда, в том числе когда на сиденье уже буква.
async function tapEquipment(page, site, place) {
  const target = await page.evaluate(({ site, place }) => {
    for (const dx of [0, 0.4, -0.4, 0.8, -0.8]) {
      for (const dz of [0, 0.5, -0.5, 0.72, -0.72]) {
        const p = window.__groundScreen(site.x + dx, site.z + dz);
        if (window.__yardAtScreen(p.x, p.y) === place && !window.__letterAtScreen(p.x, p.y)
          && !window.__objectAtScreen(p.x, p.y) && document.elementFromPoint(p.x, p.y)?.tagName === 'CANVAS') return p;
      }
    }
    throw Error('Нет доступного места для касания ' + place);
  }, { site, place });
  await page.mouse.click(target.x, target.y);
}

// Берём свободную часть круга за пределами самого предмета, как при касании пальцем.
async function circlePoint(page, arena, place) {
  const layout = YARD_LAYOUTS[arena], pad = layout.pads[place], candidates = [];
  for (const radius of [0.83, 0.92, 0.97]) {
    for (let i = 0; i < 40; i++) {
      const a = i * Math.PI / 20;
      const x = pad.x + radius * pad.rx * Math.cos(a), z = pad.z + radius * pad.rz * Math.sin(a);
      if (layout.fixtureAt(x, z) === null || place === 'court') candidates.push({ x, z });
    }
  }
  return page.evaluate(({ candidates, place }) => {
    for (const point of candidates) {
      const screen = window.__groundScreen(point.x, point.z);
      const p = { x: Math.round(screen.x), y: Math.round(screen.y) };
      if (window.__yardAtScreen(p.x, p.y) === place && !window.__letterAtScreen(p.x, p.y)
        && !window.__objectAtScreen(p.x, p.y) && document.elementFromPoint(p.x, p.y)?.tagName === 'CANVAS') return p;
    }
    throw Error('Не видно свободного края круга ' + place);
  }, { candidates, place });
}

// Захват буквы несколько выше земли. Игрок несёт её с первоначальным смещением от пальца.
async function dragTo(page, id, destination) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const drag = await page.evaluate(({ id, destination }) => {
    const letter = window.__MEADOW_STATE__().letters.find(l => l.id === id);
    let grab;
    for (let radius = 0; radius <= 22 && !grab; radius += 3) {
      for (let n = 0; n < 12; n++) {
        const x = letter.screenX + radius * Math.cos(n * Math.PI / 6);
        const y = letter.screenY + radius * Math.sin(n * Math.PI / 6);
        if (window.__letterAtScreen(x, y) === letter.char && document.elementFromPoint(x, y)?.tagName === 'CANVAS') {
          grab = { x, y }; break;
        }
      }
    }
    if (!grab) throw Error('Не видна буква «' + letter.char + '»');
    const start = { x: grab.x + 15, y: grab.y };
    const ground = window.__groundAtScreen(start.x, start.y);
    const end = window.__groundScreen(ground.x + destination.x - letter.x, ground.z + destination.z - letter.z);
    return { grab, start, end };
  }, { id, destination });
  await page.mouse.move(drag.grab.x, drag.grab.y);
  await page.mouse.down();
  await page.mouse.move(drag.start.x, drag.start.y);
  await page.mouse.move(drag.end.x, drag.end.y, { steps: 4 });
  await page.mouse.up();
}

for (const arenaId of ARENA_IDS) {
  test.describe(arenaId, () => {
    const { house, room, host, guest, court, bench } = YARD_LAYOUTS[arenaId];

    test('горка, качели и песочница доступны на паузе, у каждого своё место', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await play(page, arenaId);
      const { playground } = YARD_LAYOUTS[arenaId];
      const initial = await state(page);
      for (const place of ['slide', 'swing', 'sandbox', 'sandbox', 'sandbox']) {
        await tapEquipment(page, playground[place], place);
      }
      const s = await state(page);
      const visits = s.yard.visits;
      expect(visits).toHaveLength(4);
      expect(new Set(visits.map(v => v.id)).size).toBe(4);
      const actor = visit => s.letters.find(l => l.id === visit.id);
      expect(visits.every(v => actor(v).dancing === null)).toBe(true);
      expect(actor(visits.find(v => v.place === 'slide')).y).toBeCloseTo(1.75, 1);
      expect(actor(visits.find(v => v.place === 'swing')).y).toBeCloseTo(0.90, 1);
      const builders = visits.filter(v => v.place === 'sandbox').map(actor);
      expect(distance(builders[0], builders[1])).toBeGreaterThan(1.9);
      expect(s.yard.sandBuilt).toBeGreaterThan(0.4);
      expect(s.bonds.some(([a, b]) => builders.some(l => l.id === a) && builders.some(l => l.id === b))).toBe(true);
      const extra = s.letters.find(l => !visits.some(v => v.id === l.id) && l.char === 'д')
        ?? s.letters.find(l => !visits.some(v => v.id === l.id));
      await dragTo(page, extra.id, playground.sandbox);
      const refused = await state(page);
      expect(refused.yard.visits).toHaveLength(4);
      expect(distance(refused.letters.find(l => l.id === extra.id), extra)).toBeLessThan(0.10);
      await page.evaluate(() => window.__saveNow());
      await page.reload();
      await page.waitForFunction(() => window.__SCENE_READY__);
      const loaded = await state(page);
      expect(loaded.yard.visits).toEqual([]);
      expect(loaded.count).toBe(initial.count);
      for (const v of visits) {
        expect(distance(loaded.letters.find(l => l.id === v.id), initial.letters.find(l => l.id === v.id))).toBeLessThan(0.03);
      }
    });

    test('стук, гости, следы, смена жильца и восстановление его дома', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await play(page, arenaId);
      const initial = await state(page);
      await tapPlace(page, house);
      let s = await state(page);
      expect(s.yard.open).toBe(true);
      const owner = s.letters.find(l => l.id === s.yard.residentId);
      expect(owner.char).toBe('м');
      expect(distance(owner, host)).toBeLessThan(0.05);
      expect(s.count).toBe(initial.count + 1);
      const visitor = s.letters.find(l => l.char === 'д');
      await dragTo(page, visitor.id, guest);
      s = await state(page);
      expect(distance(s.letters.find(l => l.id === visitor.id), guest)).toBeLessThan(0.05);
      expect(distance(owner, guest)).toBeGreaterThan(1.4);
      expect(s.bonds.some(([a, b]) => [a, b].includes(visitor.id) && [a, b].includes(owner.id))).toBe(true);

      const away = { x: 1.4, z: 2.5 };
      await dragTo(page, owner.id, away);
      await tapPlace(page, house);
      await expect.poll(async () => (await state(page)).yard.trailCount).toBeGreaterThan(3);
      s = await state(page);
      expect(distance(s.letters.find(l => l.id === owner.id), away)).toBeLessThan(0.1);
      await dragTo(page, visitor.id, room);
      s = await state(page);
      expect(s.yard.residentId).toBe(visitor.id);
      expect(s.yard.glyph).toBe('д');
      await page.reload();
      await page.waitForFunction(() => window.__SCENE_READY__);
      s = await state(page);
      expect(s.yard.residentId).toBe(visitor.id);
      expect(s.yard.open).toBe(false);
      expect(s.count).toBe(initial.count + 1);
      await tapPlace(page, house);
      expect(distance((await state(page)).letters.find(l => l.id === visitor.id), host)).toBeLessThan(0.05);
      await dragTo(page, visitor.id, away);
      await page.locator('#delete-letter').click();
      expect((await state(page)).yard.glyph).toBe('+');
      await page.locator('#undo-action').click();
      expect((await state(page)).yard.residentId).toBe(visitor.id);
      const other = arenaId === 'meadow' ? 'forest' : 'meadow';
      await switchTo(page, other);
      expect((await state(page)).yard.residentId).toBeNull();
      await tapPlace(page, YARD_LAYOUTS[other].house);
      expect((await state(page)).yard.glyph).toBe('м');
      await switchTo(page, arenaId);
      expect((await state(page)).yard.residentId).toBe(visitor.id);
    });

    test('на площадке два игрока держат дистанцию, а зритель смотрит со скамейки', async ({ page }) => {
      await play(page, arenaId);
      await page.locator('#toggle-motion').click();
      const watcher = (await state(page)).letters.find(l => l.char === 'д');
      await dragTo(page, watcher.id, bench);
      let s = await state(page);
      expect(distance(s.letters.find(l => l.id === watcher.id), bench)).toBeLessThan(0.05);
      await page.locator('#toggle-motion').click();
      await tapPlace(page, court);
      await page.waitForFunction(() => window.__MEADOW_STATE__().yard.pass === 'flight');
      s = await state(page);
      expect(s.yard.players).toHaveLength(2);
      expect(s.yard.players).not.toContain(watcher.id);
      const [a, b] = s.yard.players.map(id => s.letters.find(l => l.id === id));
      expect(distance(a, b)).toBeGreaterThan(2.8);
      expect(distance(a, court)).toBeLessThan(1.6);
      expect(distance(s.letters.find(l => l.id === watcher.id), bench)).toBeLessThan(0.05);
      await page.locator('#toggle-motion').click();
      expect((await state(page)).yard.players).toEqual([]);
    });

    test('собранные слова зажигают окно и подбрасывают мяч', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await play(page, arenaId);
      const height = (await state(page)).yard.ballHeight;
      for (const word of ['дом', 'мяч']) {
        await page.locator('#word-open').click();
        await page.locator('[data-word="' + word + '"]').click();
        const s = await state(page);
        expect(s.wordLetters).toBe(word);
        if (word === 'дом') expect(s.yard.windowLit).toBe(true);
        else expect(s.yard.ballHeight).toBeGreaterThan(height + 0.2);
      }
    });
  });
}

test.describe('Касание кругов', () => {
  test.use({ hasTouch: true, reducedMotion: 'reduce' });
  for (const arena of ARENA_IDS) {
    test(arena + ' — свободный край каждого круга запускает своё занятие', async ({ page }) => {
      if (arena === 'meadow') await page.setViewportSize({ width: 390, height: 844 });
      if (arena === 'beach') await page.setViewportSize({ width: 800, height: 1280 });
      await play(page, arena);
      const tap = async place => {
        const point = await circlePoint(page, arena, place);
        await page.touchscreen.tap(point.x, point.y);
      };
      const before = await state(page);
      await tap('court');
      await expect.poll(async () => (await state(page)).yard.ballHeight).toBeGreaterThan(before.yard.ballHeight);
      await tap('porch');
      expect((await state(page)).yard.open).toBe(true);
      await tap('mailbox');
      await expect(page.locator('#mail-dialog')).toBeVisible();
      await page.locator('#mail-dialog [value="close"]').tap();
      await tap('bench');
      const watcher = (await state(page)).letters.find(l => distance(l, YARD_LAYOUTS[arena].bench) < 0.1);
      expect(watcher).toBeDefined();
      for (const place of ['slide', 'swing', 'sandbox']) {
        await tap(place);
        expect((await state(page)).yard.visits).toContainEqual(expect.objectContaining({ place }));
      }
    });
  }
});

test('перенос буквы в круг почты выбирает именно её отправителем', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await play(page, 'meadow');
  const d = (await state(page)).letters.find(l => l.char === 'д');
  const p = YARD_LAYOUTS.meadow.pads.mailbox;
  await dragTo(page, d.id, { x: p.x + p.rx * 0.9, z: p.z });
  await expect(page.locator('#mail-dialog')).toBeVisible();
  await page.locator('#mail-dialog [value="sandbox"]').click();
  await expect.poll(async () => (await state(page)).yard.mail?.sender).toBe(d.id);
});

test('перенос на качели, пауза и перенос на горку отдают одно место следующей букве', async ({ page }) => {
  await play(page, 'beach');
  await page.locator('#toggle-motion').click();
  const { swing, slide } = YARD_LAYOUTS.beach.playground;
  const { id } = (await state(page)).letters.find(l => l.char === 'д');
  await dragTo(page, id, swing);
  expect((await state(page)).yard.visits).toContainEqual({ id, place: 'swing', slot: 0, phase: 'play' });
  await page.locator('#toggle-motion').click();
  await page.waitForFunction(() => Math.abs(window.__MEADOW_STATE__().yard.swingAngle) > 0.28);
  await page.locator('#toggle-motion').click();
  const still = await state(page);
  await page.waitForTimeout(140);
  expect((await state(page)).yard.swingAngle).toBe(still.yard.swingAngle);
  await dragTo(page, id, slide);
  const moved = await state(page);
  expect(moved.yard.visits).toEqual([{ id, place: 'slide', slot: 0, phase: 'play' }]);
  expect(moved.yard.swingAngle).toBe(0);
  await tapEquipment(page, swing, 'swing');
  expect((await state(page)).yard.visits.filter(v => v.place === 'swing' && v.id !== id)).toHaveLength(1);
  await dragTo(page, id, { x: 0.5, z: 1.7 });
  const released = await state(page);
  expect(released.yard.visits.some(v => v.id === id)).toBe(false);
  expect(distance(released.letters.find(l => l.id === id), { x: 0.5, z: 1.7 })).toBeLessThan(0.15);
});

test('буквы сами пробуют все три занятия, строят вместе и освобождают места', async ({ page }) => {
  test.setTimeout(150_000);
  await play(page, 'forest');
  const seen = await page.evaluate(() => new Promise(resolve => {
    const places = new Set(), slide = [], angles = [], builders = new Set();
    let sandBuilt = 0, pairDistance = null, firstSlider = null, exitedSlide = false;
    const read = () => {
      const s = window.__MEADOW_STATE__();
      const playing = s.yard.visits.filter(v => v.phase === 'play');
      for (const v of playing) {
        places.add(v.place);
        const l = s.letters.find(l => l.id === v.id);
        if (v.place === 'slide') { firstSlider ??= v.id; slide.push(l.y); }
        if (v.place === 'swing') angles.push(s.yard.swingAngle);
      }
      if (firstSlider && !s.yard.visits.some(v => v.id === firstSlider && v.place === 'slide')) exitedSlide = true;
      const pair = playing.filter(v => v.place === 'sandbox');
      if (pair.length === 2) {
        const [a, b] = pair.map(v => s.letters.find(l => l.id === v.id));
        builders.add(a.id); builders.add(b.id);
        pairDistance = Math.hypot(a.x - b.x, a.z - b.z);
      }
      sandBuilt = Math.max(sandBuilt, s.yard.sandBuilt);
      const sawAll = places.size === 3 && Math.min(...angles) < -0.3 && Math.max(...angles) > 0.3 && exitedSlide;
      if (sawAll || s.elapsed > 65) {
        resolve({ places: [...places], high: Math.max(...slide), low: Math.min(...slide), sandBuilt, pairDistance,
          builders: builders.size, exitedSlide, angles: [Math.min(...angles), Math.max(...angles)] });
      } else setTimeout(read, 90);
    };
    read();
  }));
  expect(seen.places.sort()).toEqual(['sandbox', 'slide', 'swing']);
  expect(seen.high - seen.low).toBeGreaterThan(1);
  expect(seen.exitedSlide).toBe(true);
  expect(seen.builders).toBeGreaterThanOrEqual(2);
  expect(seen.pairDistance).toBeGreaterThan(1.9);
  expect(seen.sandBuilt).toBeGreaterThan(0.9);
  expect(seen.angles[0]).toBeLessThan(-0.3);
  expect(seen.angles[1]).toBeGreaterThan(0.3);
});

for (const arenaId of ['forest', 'beach', 'snow']) {
  test(arenaId + ' — гость из старого сохранения может войти с левой стороны поля', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const variant = { forest: 'stump', beach: 'driftwood', snow: 'snow-fir' }[arenaId];
    const object = { id: 1, variant, x: -5.0, z: -4.65, heading: 0.55, seed: 5 };
    const letter = { id: 7, char: 'л', color: 0xe98978, x: -5.10, z: 2.60, heading: 0.3, scale: 0.9,
      motion: 'idle', autonomous: false, pinned: false, inWord: false, groupId: null, landSide: -1,
      wordLine: null, wordColumn: null, circleTarget: null };
    // v4: у арены ещё не было дома. Номер берега в этих сценах также встречался вне луга.
    await page.addInitScript(save => {
      if (sessionStorage.getItem('yard-legacy')) return;
      localStorage.setItem('letter-meadow:active-arena', save.arena);
      localStorage.setItem('letter-meadow:arena:' + save.arena, JSON.stringify(save));
      sessionStorage.setItem('yard-legacy', '1');
    }, { schemaVersion: 4, arena: arenaId, alphabet: 'ru', groupSeq: 1,
      letters: [letter], objects: [object], settings: { paused: true }, word: null });
    await page.goto('/');
    await page.waitForFunction(() => window.__SCENE_READY__);
    const initial = await state(page);
    expect(initial.count).toBe(1);
    expect(initial.arena).toBe(arenaId);
    const layout = YARD_LAYOUTS[arenaId];
    await dragTo(page, letter.id, layout.guest);
    const after = await state(page);
    expect(after.yard.open).toBe(true);
    expect(after.bonds.some(([a, b]) => a === letter.id && b === after.yard.residentId)).toBe(true);
    expect(distance(after.letters.find(l => l.id === letter.id), layout.guest)).toBeLessThan(0.05);
    await page.reload();
    await page.waitForFunction(() => window.__SCENE_READY__);
    const restored = await state(page);
    expect(restored.yard.residentId).toBe(after.yard.residentId);
    expect(restored.objects[0]).toMatchObject({ id: object.id, variant, x: object.x, z: object.z, heading: object.heading });
  });
}
