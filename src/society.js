// Знакомства принадлежат конкретным экземплярам букв на одной поляне.
const bondKey = (a, b) => a < b ? a + '/' + b : b + '/' + a;
const greetingInterval = { curious: 9, cheerful: 10, restless: 11, dreamy: 16, gentle: 19, sleepy: 22 };

export function validBonds(rows, ids) {
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => Array.isArray(row) && row.length === 3
    && ids.has(row[0]) && ids.has(row[1]) && row[0] < row[1]
    && Number.isInteger(row[2]) && row[2] >= 1 && row[2] <= 8);
}

export class LetterSociety {
  constructor(rows = []) {
    this.bonds = new Map(rows.map(row => [bondKey(row[0], row[1]), row]));
    this.ready = new Map();
    this.lastGroup = new Map();
  }

  forget(ids) {
    for (const id of ids) {
      this.ready.delete(id);
      this.lastGroup.delete(id);
    }
    for (const [key, [a, b]] of this.bonds) {
      if (ids.includes(a) || ids.includes(b)) this.bonds.delete(key);
    }
  }

  familiarity(a, b) {
    return this.bonds.get(bondKey(a, b))?.[2] ?? 0;
  }

  meet(a, b) {
    const level = this.familiarity(a, b);
    this.bonds.set(bondKey(a, b), [Math.min(a, b), Math.max(a, b), Math.min(8, level + 1)]);
  }

  sharedActivity(ids, now) {
    ids.forEach((id, i) => {
      this.lastGroup.set(id, now);
      for (const partner of ids.slice(0, i)) this.meet(id, partner);
    });
  }

  friendOf(id, letters) {
    let friend = null;
    let strongest = 0;
    for (const letter of letters) {
      const level = this.familiarity(id, letter.id);
      if (level > strongest) {
        friend = letter;
        strongest = level;
      }
    }
    return friend;
  }

  greetings(free, now) {
    // Сначала дают слово тем, кто дольше молчал. Один участник — одна пара.
    const available = free.filter(a => now >= (this.ready.get(a.id) ?? 0));
    available.sort((a, b) => (this.ready.get(a.id) ?? 0) - (this.ready.get(b.id) ?? 0) || a.id - b.id);
    const used = new Set();
    const pairs = [];
    for (const a of available) {
      if (used.has(a.id)) continue;
      let best = null;
      let bestScore = Infinity;
      for (const b of available) {
        if (a.id === b.id || used.has(b.id) || a.bank !== b.bank) continue;
        const distance = Math.hypot(a.x - b.x, a.z - b.z);
        if (distance > 3.4) continue;
        const familiarity = this.familiarity(a.id, b.id);
        const score = distance - Math.min(familiarity, 4) * 0.22;
        if (score < bestScore) { best = b; bestScore = score; }
      }
      if (!best) continue;
      this.meet(a.id, best.id);
      for (const member of [a, best]) {
        used.add(member.id);
        this.ready.set(member.id, now + (greetingInterval[member.personality] ?? 14));
      }
      pairs.push([a.id, best.id]);
      if (pairs.length === 2) break;
    }
    return pairs;
  }
}
