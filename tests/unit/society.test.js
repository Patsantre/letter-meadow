import { describe, expect, it } from 'vitest';
import { LetterSociety, validBonds } from '../../src/society.js';
import { selectKhorovodGroup } from '../../src/social-dance.js';

const resident = (id, x = 0, bank = 1) => ({ id, x, z: 0, bank, personality: 'gentle' });

describe('жители поляны', () => {
  it('приветствие взаимно, учитывает расстояние, берег и время отдыха', () => {
    const society = new LetterSociety();
    const residents = [resident(1), resident(2, 2), resident(3, 1, -1), resident(4, 9)];
    expect(society.greetings(residents, 4)).toEqual([[1, 2]]);
    expect(society.familiarity(2, 1)).toBe(1);
    expect(society.greetings(residents, 18)).toEqual([]);
    expect(society.greetings(residents, 24)).toEqual([[1, 2]]);
    expect(society.friendOf(1, residents)?.id).toBe(2);
  });

  it('знакомого приглашают в компанию, даже если другой сосед чуть ближе', () => {
    const society = new LetterSociety();
    const residents = [resident(1), resident(2, 0.9), resident(3, 1), resident(4, 1.1)];
    society.meet(1, 4);
    const group = selectKhorovodGroup(residents, 5, { max: 3, society });
    expect(group.ids).toEqual([1, 2, 4]);
    society.sharedActivity(group.ids, 10);
    expect(society.familiarity(4, 1)).toBe(2);
    expect(selectKhorovodGroup(residents, 20, { max: 3, society }).ids).toContain(3);
  });

  it('после удаления одноимённая новая буква начинает знакомиться заново', () => {
    const society = new LetterSociety([[1, 2, 4], [2, 3, 6]]);
    society.forget([1]);
    expect(society.familiarity(1, 2)).toBe(0);
    expect(society.familiarity(2, 3)).toBe(6);
  });

  it('старые и неполные сохранения открываются с действительными связями', () => {
    const ids = new Set([1, 2]);
    expect(validBonds(undefined, ids)).toEqual([]);
    expect(validBonds([[1, 2, 3], [1, 9, 1], [1, 1, 2], [1, 2, 40], null], ids)).toEqual([[1, 2, 3]]);
  });
});
