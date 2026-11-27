import { expect, test } from '@playwright/test';
import { YARD_LAYOUTS } from '../../src/yard-places.js';

const state = page => page.evaluate(() => window.__MEADOW_STATE__());
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const ordered = ids => [...ids].sort((a, b) => a - b);

async function selectArena(page, arena) {
  await page.locator('#arena-open').click();
  await page.locator('[data-arena="' + arena + '"]').click();
  await page.waitForFunction(id => window.__MEADOW_STATE__().arena === id, arena);
}

async function openMailbox(page, arena, touch = false) {
  const point = await page.evaluate(site => window.__groundScreen(site.x, site.z), YARD_LAYOUTS[arena].mailbox);
  if (touch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  await expect(page.locator('#mail-dialog')).toBeVisible();
}

async function chooseCard(page, activity) {
  await page.locator('#mail-dialog [value="' + activity + '"]').click();
  await expect(page.locator('#mail-card')).toBeVisible();
  return (await state(page)).yard.mail;
}

for (const arena of Object.keys(YARD_LAYOUTS)) {
  test(arena + ' — обе открытки собирают именно приглашённую пару, на двух разных местах', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.locator('#start-play').click();
    if (arena !== 'meadow') await selectArena(page, arena);
    for (const activity of ['ball', 'sandbox']) {
      const before = await state(page);
      await openMailbox(page, arena);
      const mail = await chooseCard(page, activity);
      expect(mail.activity).toBe(activity);
      expect(mail.sender).not.toBe(mail.recipient);
      await expect(page.locator('#mail-glyph')).toHaveText(mail.glyph);
      await expect(page.locator('#mail-stamp')).toHaveAttribute('href', '#mail-' + activity + '-art');
      await page.locator('#mail-card').click();
      await page.locator('#mail-recipient').click();
      const after = await state(page);
      const occupants = activity === 'ball' ? after.yard.players : after.yard.visits.filter(v => v.place === 'sandbox').map(v => v.id);
      expect(ordered(occupants)).toEqual(ordered([mail.sender, mail.recipient]));
      const [a, b] = occupants.map(id => after.letters.find(l => l.id === id));
      expect(distance(a, b)).toBeGreaterThan(activity === 'ball' ? 2.8 : 1.9);
      expect(after.bonds.some(([x, y]) => x === Math.min(a.id, b.id) && y === Math.max(a.id, b.id))).toBe(true);
      if (activity === 'ball') expect(after.yard.pass).toBeTruthy();
      else expect(after.yard.sandBuilt).toBeGreaterThan(0.4);
      await page.evaluate(() => window.__saveNow());
      await page.reload();
      await page.waitForFunction(() => window.__SCENE_READY__);
      const restored = await state(page);
      expect(restored.yard.mail).toBeNull();
      expect(restored.count).toBe(before.count);
      for (const id of occupants) {
        expect(distance(restored.letters.find(l => l.id === id), before.letters.find(l => l.id === id))).toBeLessThan(0.03);
      }
    }
  });
}

test('друг из сохранения получает письмо, перетащенное мимо его тёзки', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const letters = [[1, 'м', 0, -2.6], [7, 'а', -2, 0.8], [8, 'а', 4, 1]].map(([id, char, x, z]) => ({
    id, char, x, z, heading: 0, color: 0x99ba88, scale: 0.9, motion: 'idle', autonomous: false, landSide: 1,
    pinned: false, inWord: false, groupId: null, wordLine: null, wordColumn: null,
  }));
  await page.addInitScript(items => {
    if (sessionStorage.getItem('mail-twins')) return;
    localStorage.setItem('letter-meadow:meadow', JSON.stringify({ schemaVersion: 5, arena: 'meadow',
      alphabet: 'ru', letters: items, residentId: 1, bonds: [[1, 8, 3]], objects: [], settings: { paused: true } }));
    sessionStorage.setItem('mail-twins', '1');
  }, letters);
  await page.goto('/');
  await page.waitForFunction(() => window.__SCENE_READY__);
  await openMailbox(page, 'meadow');
  expect(await chooseCard(page, 'sandbox')).toMatchObject({ sender: 1, recipient: 8, glyph: 'а' });
  const card = page.locator('#mail-card');
  await card.click();
  const wrong = (await state(page)).letters.find(l => l.id === 7);
  const wrongPoint = await page.evaluate(l => {
    for (const dy of [0, -4, 4, -8, 8]) for (const dx of [0, -4, 4, -8, 8]) {
      if (window.__letterAtScreen(l.screenX + dx, l.screenY + dy) === 'а') return { x: l.screenX + dx, y: l.screenY + dy };
    }
    throw new Error('Не видно букву-двойника');
  }, wrong);
  await page.mouse.click(wrongPoint.x, wrongPoint.y);
  expect((await state(page)).yard.mail).toMatchObject({ held: true, recipient: 8 });
  expect((await state(page)).bonds).toEqual([[1, 8, 3]]);
  await expect(page.locator('#mail-recipient')).toBeVisible();
  const start = await card.boundingBox();
  const target = await page.locator('#mail-recipient').boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
  await page.mouse.up();
  expect(ordered((await state(page)).yard.visits.map(v => v.id))).toEqual([1, 8]);
  await page.evaluate(() => window.__saveNow());
  await page.reload();
  await page.waitForFunction(() => window.__SCENE_READY__);
  expect((await state(page)).bonds[0][2]).toBeGreaterThan(3);
  expect((await state(page)).bonds).toHaveLength(1);
});

test('ожидающая открытка оставляет песочницу свободной для пары, сборка слова освобождает обе буквы', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('#start-play').click();
  const canvas = page.locator('#scene canvas');
  await canvas.press('m');
  await chooseCard(page, 'sandbox');
  await canvas.press('6');
  expect((await state(page)).yard.visits).toEqual([]);
  const card = page.locator('#mail-card');
  await card.press('Enter');
  await expect(page.locator('#mail-recipient')).toBeVisible();
  await card.press('Escape');
  await expect(page.locator('#mail-recipient')).toBeHidden();
  await page.locator('#word-open').click();
  await page.locator('[data-word="дом"]').click();
  await expect(card).toBeHidden();
  const after = await state(page);
  expect(after.wordLetters).toBe('дом');
  expect(after.yard.mail).toBeNull();
  expect(after.yard.visits).toEqual([]);
});

test.describe('телефон', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  test('касания, возврат открытки отправителю и смена двора', async ({ page }) => {
    await page.goto('/');
    await page.locator('#start-play').tap();
    await openMailbox(page, 'meadow', true);
    await page.locator('#mail-dialog [value="ball"]').tap();
    const card = page.locator('#mail-card'), recipient = page.locator('#mail-recipient');
    await card.tap();
    await expect(recipient).toBeVisible();
    await card.tap();
    await expect(recipient).toBeHidden();
    await card.tap();
    await selectArena(page, 'snow');
    await expect(card).toBeHidden();
    expect((await state(page)).yard.mail).toBeNull();
    await openMailbox(page, 'snow', true);
    await page.locator('#mail-dialog [value="sandbox"]').tap();
    await card.tap();
    await recipient.tap();
    expect((await state(page)).yard.visits.filter(v => v.place === 'sandbox')).toHaveLength(2);
  });
});

test('без касаний буква сама пишет, доставляет открытку, и адресат вступает в игру', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 840, height: 640 });
  await page.goto('/');
  await page.locator('#start-play').click();
  await page.waitForFunction(() => Boolean(window.__MEADOW_STATE__().yard.mail), null, { timeout: 135_000 });
  const mail = (await state(page)).yard.mail;
  await page.waitForFunction(() => window.__MEADOW_STATE__().yard.mail?.phase === 'carrying');
  await page.waitForFunction(({ activity, sender, recipient }) => {
    const yard = window.__MEADOW_STATE__().yard;
    const ids = activity === 'ball' ? yard.players : yard.visits.filter(v => v.place === 'sandbox').map(v => v.id);
    return !yard.mail && ids.includes(sender) && ids.includes(recipient);
  }, mail);
  const after = await state(page);
  expect(after.bonds.some(([a, b, level]) => a === Math.min(mail.sender, mail.recipient)
    && b === Math.max(mail.sender, mail.recipient) && level > 0)).toBe(true);
});
