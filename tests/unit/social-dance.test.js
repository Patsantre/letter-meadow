import { describe, expect, it } from 'vitest';
import {
  KHOROVOD_CLUSTER_RADIUS,
  KHOROVOD_COOLDOWN,
  KHOROVOD_FIRST_DELAY,
  KHOROVOD_LAP_SPEED,
  KHOROVOD_MAX,
  KHOROVOD_MIN,
  WORD_DANCE_COOLDOWN,
  WORD_DANCE_ORBIT_MAX_SPAN,
  buildKhorovod,
  buildWordDance,
  canStartKhorovod,
  canStartWordDance,
  createDanceDirector,
  isFreeSnapshot,
  khorovodPhaseAt,
  khorovodPoseAt,
  khorovodTotal,
  removeKhorovodParticipant,
  removeWordDancer,
  selectKhorovodGroup,
  wordDancePhaseAt,
  wordDancePoseAt,
  wordDanceTotal,
} from '../../src/social-dance.js';
import { captureLetter } from '../../src/state.js';
import { createWordLayout } from '../../src/words.js';
import { GrazingLetter } from '../../src/letter.js';
import { GROUND_Y } from '../../src/config.js';

const TAU = Math.PI * 2;

function snapshot(id, x, z, overrides = {}) {
  return {
    id, x, z,
    pinned: false,
    inWord: false,
    dragged: false,
    busy: false,
    dancing: false,
    readyAt: 0,
    ...overrides,
  };
}

// Плотная компания из n свободных букв вокруг (0,0).
function cluster(n, spacing = 1.2) {
  return Array.from({ length: n }, (_, i) => snapshot(i + 1, (i % 3) * spacing, Math.floor(i / 3) * spacing));
}

function entriesFor(group, snapshots) {
  return group.ids.map((id) => {
    const s = snapshots.find((item) => item.id === id);
    return { id, x: s.x, z: s.z, heading: 0.3, motion: 'walk', autonomous: true, scale: 0.9 };
  });
}

function wordMembers(phrase, pinnedIds = []) {
  return createWordLayout(phrase).map((slot, index) => ({
    id: index + 1,
    pinned: pinnedIds.includes(index + 1),
    x: slot.x,
    z: slot.z,
    heading: slot.heading,
    scale: slot.scale,
  }));
}

describe('хоровод: выбор участников', () => {
  it('свободная буква — не pinned/inWord/dragged/busy/dancing', () => {
    expect(isFreeSnapshot(snapshot(1, 0, 0))).toBe(true);
    expect(isFreeSnapshot(snapshot(1, 0, 0, { pinned: true }))).toBe(false);
    expect(isFreeSnapshot(snapshot(1, 0, 0, { inWord: true }))).toBe(false);
    expect(isFreeSnapshot(snapshot(1, 0, 0, { dragged: true }))).toBe(false);
    expect(isFreeSnapshot(snapshot(1, 0, 0, { busy: true }))).toBe(false);
    expect(isFreeSnapshot(snapshot(1, 0, 0, { dancing: true }))).toBe(false);
  });

  it('закреплённые, занятые сборкой и танцующие не попадают в компанию', () => {
    const snapshots = [
      ...cluster(4),
      snapshot(10, 0.5, 0.5, { pinned: true }),
      snapshot(11, 0.6, 0.6, { inWord: true }),
      snapshot(12, 0.7, 0.7, { dragged: true }),
      snapshot(13, 0.8, 0.8, { busy: true }),
      snapshot(14, 0.9, 0.9, { dancing: true }),
    ];
    const group = selectKhorovodGroup(snapshots, 20);
    expect(group).toBeTruthy();
    expect(group.ids).toEqual([1, 2, 3, 4]);
  });

  it('меньше трёх свободных — хоровод не собирается', () => {
    expect(selectKhorovodGroup(cluster(2), 20)).toBeNull();
    expect(selectKhorovodGroup([snapshot(1, 0, 0), snapshot(2, 0.5, 0, { pinned: true }), snapshot(3, 1, 0, { inWord: true })], 20)).toBeNull();
  });

  it('компания ограничена максимумом, ближайшие соседи в приоритете', () => {
    const snapshots = cluster(12, 0.8);
    const group = selectKhorovodGroup(snapshots, 20);
    expect(group.ids).toHaveLength(KHOROVOD_MAX);
    expect(group.ids.length).toBeGreaterThanOrEqual(KHOROVOD_MIN);
  });

  it('далёкие буквы не включаются: радиус кластера соблюдается', () => {
    const snapshots = [
      ...cluster(3),
      snapshot(20, KHOROVOD_CLUSTER_RADIUS + 5, KHOROVOD_CLUSTER_RADIUS + 5),
      snapshot(21, KHOROVOD_CLUSTER_RADIUS + 6, KHOROVOD_CLUSTER_RADIUS + 5),
      snapshot(22, KHOROVOD_CLUSTER_RADIUS + 7, KHOROVOD_CLUSTER_RADIUS + 5),
    ];
    const group = selectKhorovodGroup(snapshots, 20);
    expect(group.ids).toEqual([1, 2, 3]);
  });

  it('выбор детерминирован и не зависит от порядка входа', () => {
    const snapshots = cluster(7, 1.1);
    const a = selectKhorovodGroup(snapshots, 20);
    const b = selectKhorovodGroup([...snapshots].reverse(), 20);
    expect(a).toEqual(b);
  });

  it('per-letter cooldown отсеивает недавно танцевавших', () => {
    const snapshots = cluster(5).map((s) => (s.id <= 3 ? { ...s, readyAt: 30 } : s));
    expect(selectKhorovodGroup(snapshots, 20)).toBeNull();
    const group = selectKhorovodGroup(snapshots, 30);
    expect(group.ids).toEqual([1, 2, 3, 4, 5]);
  });

  it('центр — centroid компании, радиус и обороты детерминированы', () => {
    const snapshots = cluster(4);
    const group = selectKhorovodGroup(snapshots, 20);
    const members = snapshots.filter((s) => group.ids.includes(s.id));
    const cx = members.reduce((sum, s) => sum + s.x, 0) / members.length;
    const cz = members.reduce((sum, s) => sum + s.z, 0) / members.length;
    expect(group.center.x).toBeCloseTo(cx, 9);
    expect(group.center.z).toBeCloseTo(cz, 9);
    expect(group.radius).toBeGreaterThan(0);
    expect([1, 2]).toContain(group.laps);
  });
});

describe('хоровод: расписание круга и возврат', () => {
  const snapshots = cluster(4);
  const group = selectKhorovodGroup(snapshots, 20);
  const activity = buildKhorovod(group, entriesFor(group, snapshots), 20);

  it('home хранит прогулочные позицию/занятие участника', () => {
    for (const entry of activity.entries) {
      const source = snapshots.find((s) => s.id === entry.id);
      expect(entry.home.x).toBe(source.x);
      expect(entry.home.z).toBe(source.z);
      expect(entry.home.motion).toBe('walk');
      expect(entry.home.autonomous).toBe(true);
    }
  });

  it('слоты лежат на круге заданного радиуса вокруг центра', () => {
    for (const entry of activity.entries) {
      const d = Math.hypot(entry.slot.x - activity.center.x, entry.slot.z - activity.center.z);
      expect(d).toBeCloseTo(activity.radius, 9);
    }
  });

  it('фаза сбора: старт из текущей позиции, к концу сбора — слот', () => {
    const entry = activity.entries[0];
    const start = khorovodPoseAt(activity, entry, 20);
    expect(start.x).toBeCloseTo(entry.from.x, 9);
    expect(start.z).toBeCloseTo(entry.from.z, 9);
    expect(start.phase).toBe('gather');
    const end = khorovodPoseAt(activity, entry, 20 + activity.gather - 1e-6);
    expect(end.x).toBeCloseTo(entry.slot.x, 3);
    expect(end.z).toBeCloseTo(entry.slot.z, 3);
  });

  it('круг: позиция на радиусе, лицо к центру, полный оборот возвращает угол', () => {
    // Два оборота, чтобы полный оборот укладывался в фазу круга.
    const twoLaps = buildKhorovod({ ...group, laps: 2 }, entriesFor(group, snapshots), 20);
    const entry = twoLaps.entries[1];
    const t0 = 20 + twoLaps.gather + 0.5;
    const pose = khorovodPoseAt(twoLaps, entry, t0);
    expect(pose.phase).toBe('circle');
    const d = Math.hypot(pose.x - twoLaps.center.x, pose.z - twoLaps.center.z);
    expect(d).toBeCloseTo(twoLaps.radius, 9);
    const toCenter = Math.atan2(twoLaps.center.x - pose.x, twoLaps.center.z - pose.z);
    expect(pose.heading).toBeCloseTo(toCenter, 9);
    const lap = TAU / KHOROVOD_LAP_SPEED;
    const next = khorovodPoseAt(twoLaps, entry, t0 + lap);
    expect(next.phase).toBe('circle');
    expect(next.x).toBeCloseTo(pose.x, 6);
    expect(next.z).toBeCloseTo(pose.z, 6);
  });

  it('расход: к концу буква дома, поза обнулена, done', () => {
    const entry = activity.entries[2];
    const total = khorovodTotal(activity);
    expect(khorovodPhaseAt(activity, 20 + total - 0.01)).toBe('disperse');
    const pose = khorovodPoseAt(activity, entry, 20 + total);
    expect(pose.done).toBe(true);
    expect(pose.x).toBe(entry.home.x);
    expect(pose.z).toBe(entry.home.z);
    expect(pose.heading).toBe(entry.home.heading);
    expect(pose.hop).toBe(0);
    expect(pose.legSwing).toBe(0);
  });

  it('1–2 оборота: длительность круга кратна обороту', () => {
    expect(activity.circle).toBeCloseTo(activity.laps * TAU / KHOROVOD_LAP_SPEED, 9);
    expect(activity.laps).toBeGreaterThanOrEqual(1);
    expect(activity.laps).toBeLessThanOrEqual(2);
  });

  it('прерывание участника: остальные продолжают круг, меньше двух — распуск', () => {
    const rest = removeKhorovodParticipant(activity, activity.entries[0].id);
    expect(rest.entries).toHaveLength(activity.entries.length - 1);
    const entry = rest.entries[0];
    const pose = khorovodPoseAt(rest, entry, 20 + activity.gather + 1);
    expect(pose.phase).toBe('circle');
    const d = Math.hypot(pose.x - rest.center.x, pose.z - rest.center.z);
    expect(d).toBeCloseTo(rest.radius, 9);
    const two = { ...activity, entries: activity.entries.slice(0, 2) };
    expect(removeKhorovodParticipant(two, two.entries[0].id)).toBeNull();
  });
});

describe('танец слова: орбита, на месте, pinned, возврат в слоты', () => {
  it('короткое слово танцует по кругу и возвращается точно в слоты', () => {
    const members = wordMembers('луг');
    const activity = buildWordDance('луг', members, 10);
    expect(activity.mode).toBe('orbit');
    const entry = activity.entries[0];
    const mid = wordDancePoseAt(activity, entry, 10 + activity.duration * 0.6);
    expect(mid.phase).toBe('dance');
    const moved = Math.hypot(mid.x - entry.slot.x, mid.z - entry.slot.z);
    expect(moved).toBeGreaterThan(0.4);
    const d = Math.hypot(mid.x - activity.center.x, mid.z - activity.center.z);
    expect(d).toBeCloseTo(entry.radius, 6);
    const done = wordDancePoseAt(activity, entry, 10 + wordDanceTotal(activity));
    expect(done.done).toBe(true);
    expect(done.x).toBe(entry.slot.x);
    expect(done.z).toBe(entry.slot.z);
    expect(done.heading).toBe(entry.slot.heading);
  });

  it('возврат плавный: фаза return между танцем и слотом', () => {
    const activity = buildWordDance('луг', wordMembers('луг'), 10);
    const entry = activity.entries[0];
    expect(wordDancePhaseAt(activity, 10 + activity.duration + 0.01)).toBe('return');
    const endDance = wordDancePoseAt(activity, entry, 10 + activity.duration);
    const mid = wordDancePoseAt(activity, entry, 10 + activity.duration + activity.returnTime * 0.5);
    const end = wordDancePoseAt(activity, entry, 10 + wordDanceTotal(activity));
    const endDist = Math.hypot(endDance.x - entry.slot.x, endDance.z - entry.slot.z);
    const midDist = Math.hypot(mid.x - entry.slot.x, mid.z - entry.slot.z);
    expect(midDist).toBeGreaterThan(0);
    expect(midDist).toBeLessThan(endDist);
    expect(end.x).toBe(entry.slot.x);
  });

  it('широкое слово танцует на месте: x/z всегда равны слоту', () => {
    const members = wordMembers('абвгде ёжзийк');
    const activity = buildWordDance('абвгде ёжзийк', members, 10);
    expect(activity.mode).toBe('inplace');
    const span = Math.max(...members.map((m) => Math.hypot(m.x - activity.center.x, m.z - activity.center.z)));
    expect(span).toBeGreaterThan(WORD_DANCE_ORBIT_MAX_SPAN);
    for (const entry of activity.entries) {
      for (let t = 0; t <= wordDanceTotal(activity); t += 0.2) {
        const pose = wordDancePoseAt(activity, entry, 10 + t);
        expect(pose.x).toBe(entry.slot.x);
        expect(pose.z).toBe(entry.slot.z);
      }
    }
  });

  it('pinned-участник танцует на месте БЕЗ сдвига даже в орбитальном слове', () => {
    const members = wordMembers('луг', [2]);
    const activity = buildWordDance('луг', members, 10);
    expect(activity.mode).toBe('orbit');
    const pinned = activity.entries.find((entry) => entry.id === 2);
    expect(pinned.orbit).toBe(false);
    let lifted = false;
    for (let t = 0; t <= wordDanceTotal(activity); t += 0.1) {
      const pose = wordDancePoseAt(activity, pinned, 10 + t);
      expect(pose.x).toBe(pinned.slot.x);
      expect(pose.z).toBe(pinned.slot.z);
      if (pose.hop > 0.05) lifted = true;
    }
    expect(lifted).toBe(true); // праздничная поза была видна
    const free = activity.entries.find((entry) => entry.id === 1);
    const mid = wordDancePoseAt(activity, free, 10 + activity.duration * 0.6);
    expect(Math.hypot(mid.x - free.slot.x, mid.z - free.slot.z)).toBeGreaterThan(0.4);
  });

  it('танец на месте: подскок и временный поворот, heading возвращается', () => {
    const members = wordMembers('абвгде ёжзийк');
    const activity = buildWordDance('абвгде ёжзийк', members, 10);
    const entry = activity.entries[0];
    let lifted = false;
    let turned = false;
    for (let t = 0.05; t < activity.duration; t += 0.1) {
      const pose = wordDancePoseAt(activity, entry, 10 + t);
      if (pose.hop > 0.05) lifted = true;
      if (Math.abs(pose.heading - entry.slot.heading) > 0.05) turned = true;
    }
    expect(lifted).toBe(true);
    expect(turned).toBe(true);
    const done = wordDancePoseAt(activity, entry, 10 + wordDanceTotal(activity));
    expect(done.heading).toBe(entry.slot.heading);
  });

  it('прерывание танцора: остальные танцуют, пустой танец распускается', () => {
    const activity = buildWordDance('луг', wordMembers('луг'), 10);
    const rest = removeWordDancer(activity, activity.entries[0].id);
    expect(rest.entries).toHaveLength(2);
    const pose = wordDancePoseAt(rest, rest.entries[0], 10 + 1);
    expect(pose.done).toBe(false);
    const single = { ...activity, entries: activity.entries.slice(0, 1) };
    expect(removeWordDancer(single, single.entries[0].id)).toBeNull();
  });

  it('пустой список участников не даёт танца', () => {
    expect(buildWordDance('луг', [], 10)).toBeNull();
  });
});

describe('cooldown и лимиты', () => {
  it('первый хоровод не раньше стартовой задержки, повтор — после cooldown', () => {
    const director = createDanceDirector();
    expect(director.khorovodReadyAt).toBe(KHOROVOD_FIRST_DELAY);
    expect(canStartKhorovod(director, 0)).toBe(false);
    expect(canStartKhorovod(director, KHOROVOD_FIRST_DELAY)).toBe(true);
    director.khorovod = { kind: 'khorovod' };
    expect(canStartKhorovod(director, 100)).toBe(false); // лимит 1 одновременно
    director.khorovod = null;
    // readyAt — абсолютное время следующего разрешённого хоровода (конец + cooldown).
    director.khorovodReadyAt = 50 + KHOROVOD_COOLDOWN;
    expect(canStartKhorovod(director, 50 + KHOROVOD_COOLDOWN - 1)).toBe(false);
    expect(canStartKhorovod(director, 50 + KHOROVOD_COOLDOWN)).toBe(true);
  });

  it('танец слова: лимит 1, cooldown на то же слово, другое слово независимо', () => {
    const director = createDanceDirector();
    expect(canStartWordDance(director, 'луг', 10)).toBe(true);
    director.wordDance = { kind: 'word' };
    expect(canStartWordDance(director, 'мир', 10)).toBe(false);
    director.wordDance = null;
    director.wordDanceReadyAt.set('луг', 10 + WORD_DANCE_COOLDOWN);
    expect(canStartWordDance(director, 'луг', 10 + WORD_DANCE_COOLDOWN - 0.5)).toBe(false);
    expect(canStartWordDance(director, 'луг', 10 + WORD_DANCE_COOLDOWN)).toBe(true);
    expect(canStartWordDance(director, 'мир', 11)).toBe(true);
  });
});

describe('снапшот во время танца пишет целевые позиции (A03)', () => {
  function fakeLetter(id, x, z, overrides = {}) {
    return {
      id,
      char: 'а',
      color: 0xe98978,
      motion: 'idle',
      autonomous: false,
      pinned: false,
      groupId: null,
      personality: { id: 'curious' },
      landSide: 1,
      inWord: false,
      wordLine: null,
      wordIndex: null,
      wordColumn: null,
      circleTarget: null,
      root: { position: { x, y: GROUND_Y, z }, rotation: { y: 0.4 }, scale: { x: 0.9 } },
      ...overrides,
    };
  }

  it('хоровод: снимок хранит прогулочную позицию, не круг', () => {
    const home = { x: -2, z: -3, heading: 0.7, scale: 0.9, motion: 'walk', autonomous: true, inWord: false, circle: false };
    const letter = fakeLetter(1, 5.5, 6.6, { danceState: { kind: 'khorovod' }, danceHome: home });
    const record = captureLetter(letter);
    expect(record.x).toBe(-2);
    expect(record.z).toBe(-3);
    expect(record.heading).toBe(0.7);
    expect(record.motion).toBe('walk');
    expect(record.autonomous).toBe(true);
    expect(record.inWord).toBe(false);
    expect(record.circleTarget).toBeNull();
  });

  it('танец слова: снимок хранит слот, не орбиту; inWord сохраняется', () => {
    const home = { x: 0.8, z: 0.8, heading: 0.58, scale: 0.84, motion: 'idle', autonomous: false, inWord: true, circle: false };
    const letter = fakeLetter(2, 3.3, -1.1, {
      inWord: true, wordLine: 0, wordIndex: 0, wordColumn: 1,
      danceState: { kind: 'word' }, danceHome: home,
    });
    const record = captureLetter(letter);
    expect(record.x).toBe(0.8);
    expect(record.z).toBe(0.8);
    expect(record.inWord).toBe(true);
    expect(record.wordColumn).toBe(1);
    expect(record.motion).toBe('idle');
    expect(record.autonomous).toBe(false);
  });

  it('переход сборки приоритетнее танца; без танца снимок как прежде', () => {
    const letter = fakeLetter(3, 1, 1, {
      danceState: { kind: 'word' },
      danceHome: { x: 9, z: 9, heading: 0, scale: 0.9, motion: 'idle', autonomous: false, inWord: true, circle: false },
      wordTransition: { target: { x: 2, z: 3, heading: 0.5, scale: 0.84, motion: 'idle', autonomous: false, inWord: true } },
    });
    expect(captureLetter(letter).x).toBe(2);
    const plain = fakeLetter(4, -1.5, 2.5);
    expect(captureLetter(plain).x).toBe(-1.5);
    expect(captureLetter(plain).z).toBe(2.5);
  });
});

describe('оверлей позы буквы (letter.js)', () => {
  function makeLetter(data = {}) {
    return new GrazingLetter({
      char: 'а', color: 0xe98978, x: 1.5, z: -2.25, heading: 0.7,
      motion: 'idle', autonomous: false, ...data,
    }, 3);
  }

  it('dancePose добавляет подскок и наклоны, не трогая x/z', () => {
    const letter = makeLetter();
    letter.dancePose = { hop: 0.35, tiltX: 0.1, tiltZ: 0.08, legSwing: 0.2 };
    let lifted = false;
    for (let i = 0; i < 90; i += 1) {
      letter.update(1 / 60, false);
      expect(letter.root.position.x).toBe(1.5);
      expect(letter.root.position.z).toBe(-2.25);
      if (letter.root.position.y > GROUND_Y + 0.15) lifted = true;
    }
    expect(lifted).toBe(true);
  });

  it('закреплённая буква с dancePose не сдвигается и не поворачивается', () => {
    const letter = makeLetter({ pinned: true });
    letter.dancePose = { hop: 0.3, tiltX: 0.1, tiltZ: 0.1, legSwing: 0.2 };
    for (let i = 0; i < 90; i += 1) {
      letter.update(1 / 60, false);
      expect(letter.root.position.x).toBe(1.5);
      expect(letter.root.position.z).toBe(-2.25);
      expect(letter.root.rotation.y).toBe(0.7);
    }
  });

  it('seek сбрасывает танец: поза и целевая позиция не переживают перемотку', () => {
    const letter = makeLetter();
    letter.danceState = { kind: 'khorovod' };
    letter.danceHome = { x: 0, z: 0 };
    letter.dancePose = { hop: 0.3 };
    letter.seek(5);
    expect(letter.danceState).toBeNull();
    expect(letter.danceHome).toBeNull();
    expect(letter.dancePose).toBeNull();
  });
});

describe('расстояния во время движения', () => {
  for (const scene of ['camp', 'ball', 'circle']) {
    it(`буквы сохраняют просвет на всём пути: ${scene}`, () => {
      const points = [[1.5, 1.5], [-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5]];
      const members = points.map(([x, z], i) => snapshot(i + 1, x, z));
      const group = selectKhorovodGroup(members, 20, { radius: 5 });
      expect(group.ids).toHaveLength(4);
      const activity = buildKhorovod({ ...group, scene }, entriesFor(group, members), 0);
      for (let t = 0; t <= khorovodTotal(activity); t += 0.08) {
        const positions = activity.entries.map(e => khorovodPoseAt(activity, e, t));
        for (const [i, a] of positions.entries()) {
          for (const b of positions.slice(i + 1)) {
            expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.6);
          }
        }
      }
    });
  }

  it('четыре буквы слова остаются различимы на орбите и при возврате', () => {
    const activity = buildWordDance('мама', wordMembers('мама'), 0);
    for (let t = 0; t <= wordDanceTotal(activity); t += 0.06) {
      const positions = activity.entries.map(e => wordDancePoseAt(activity, e, t));
      for (const [i, a] of positions.entries()) {
        for (const b of positions.slice(i + 1)) {
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.95);
        }
      }
    }
  });
});
