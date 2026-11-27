import { describe, it, expect, vi } from 'vitest';
import { advanceBall } from '../../src/ball-invitation.js';

function start(personality = 'curious') {
  const game = { entries: [{ id: 1 }, { id: 2 }, { id: 3, guest: true, personality }], invitedGuest: 3 };
  const caught = vi.fn();
  const step = t => advanceBall(game, t, id => ({ x: id + t, z: 0 }), () => 0, caught);
  return { game, step, caught };
}

describe('приглашение с мячом', () => {
  it('гость отвечает перед броском и после ловли сам зовёт соседа', () => {
    const { step, caught } = start();
    expect(step(0)).toMatchObject({ phase: 'invite', from: 1, to: 3 });
    expect(step(1)).toMatchObject({ phase: 'answer', to: 3 });
    expect(caught).not.toHaveBeenCalled();
    expect(step(1.8).phase).toBe('flight');
    expect(step(2.7)).toMatchObject({ phase: 'invite', from: 3, to: 1 });
    expect(caught).toHaveBeenCalledExactlyOnceWith(1, 3);
  });

  it('перенос до броска отменяет пас, взгляд следует за рукой, затем новое приглашение', () => {
    const { game, step, caught } = start();
    step(0); step(1);
    game.entries.pop();
    expect(step(1.1)).toMatchObject({ phase: 'look', from: 1, to: null });
    expect(step(1.3).target.x).toBe(4.3);
    expect(step(1.7)).toMatchObject({ phase: 'invite', from: 1, to: 2 });
    expect(caught).not.toHaveBeenCalled();
  });

  it('сонный незнакомец может остаться зрителем', () => {
    const { game, step, caught } = start('sleepy');
    step(0);
    expect(step(1).phase).toBe('decline');
    step(1.8);
    expect(game.entries[2].watching).toBe(true);
    expect(step(2.4).to).toBe(2);
    expect(caught).not.toHaveBeenCalled();
  });
});
