import { describe, expect, it } from 'vitest';
import { createMail, handOverMail, mailPair, mailPose, meetingPlaces } from '../../src/mail.js';

const post = { x: 0, z: 0 };
const sender = { id: 1, char: 'м', root: { position: { x: -5.3, z: 0 } } };
const friend = { id: 8, char: 'а' };
const meeting = { x: 5.3, z: 0 };
const make = (still = false) => createMail('ball', sender, friend, post, meeting, still);

describe('почта друзей', () => {
  it('жилец приглашает знакомую букву, даже если одноимённая незнакомая ближе', () => {
    const letters = [{ id: 7, char: 'а', x: 0, z: 0 }, { id: 8, char: 'а', x: 4, z: 1 },
      { id: 1, char: 'м', x: 1, z: 1, atHome: true }];
    const familiarity = (a, b) => a === 1 && b === 8 ? 3 : 0;
    expect(mailPair(letters, 1, post, familiarity)).toEqual([1, 8]);
    expect(mailPair(letters, null, post, () => 0)).toEqual([7, 8]);
    expect(letters.map(l => l.id)).toEqual([7, 8, 1]);
  });

  it('для отправки нужны двое, а адресат должен быть во дворе', () => {
    const a = { id: 1, x: 0, z: 0, atHome: true };
    expect(mailPair([a], null, post, () => 0)).toBeNull();
    expect(mailPair([a, { ...a, id: 2 }], 1, post, () => 0)).toBeNull();
  });

  it('для встречи есть несколько подходов с одинаковым личным пространством', () => {
    const recipient = { x: 2, z: 1 };
    const places = meetingPlaces(recipient, post);
    expect(places[0].x).toBeLessThan(recipient.x);
    expect(places.some(p => p.x > recipient.x)).toBe(true);
    for (const p of places) expect(Math.hypot(p.x - recipient.x, p.z - recipient.z)).toBeCloseTo(1.95);
  });

  it('отправитель доходит до ящика, пишет открытку, несёт и вручает её', () => {
    const mail = make();
    for (const [time, phase, x] of [[0, 'toBox', -5.3], [1, 'toBox', -2.65], [2, 'writing', 0],
      [5.5, 'carrying', 0], [6.5, 'carrying', 2.65], [7.5, 'greeting', 5.3], [8.5, 'arrived', 5.3]]) {
      mail.age = time;
      expect(mailPose(mail)).toMatchObject({ phase, x });
    }
  });

  it('после вручения ребёнком отправитель подходит со своего текущего места', () => {
    const mail = make();
    mail.held = true;
    handOverMail(mail, { x: 0, z: -5.3 }, false);
    expect(mail).toMatchObject({ delivered: true, held: false, recipientId: 8 });
    expect(mailPose(mail)).toMatchObject({ phase: 'joining', x: 0, z: -5.3 });
    mail.age = mail.toFriend;
    expect(mailPose(mail)).toMatchObject({ phase: 'together', ...meeting });
  });

  it('на паузе открытка сразу у ящика, а вручение сразу собирает пару', () => {
    const mail = make(true);
    expect(mailPose(mail)).toMatchObject({ phase: 'writing', ...post });
    handOverMail(mail, post, true);
    expect(mailPose(mail)).toMatchObject({ phase: 'together', ...meeting });
  });
});
