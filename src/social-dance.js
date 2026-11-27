// Социальные взаимодействия (H1): хоровод свободных букв и круговой танец слова.
// Чистый модуль без THREE и DOM: выбор участников, расписание круга/орбиты,
// возврат в слоты, cooldown и лимиты проверяются unit-тестами в node.
// Позиции и позы вычисляются здесь; применяет их main.js поверх базового
// движения буквы (аддитивный оверлей, как react). Временное поведение не
// попадает в сохранение: снапшот пишет целевые позиции (state.js, danceHome).

const TAU = Math.PI * 2;
// --- Хоровод свободных букв ---
export const KHOROVOD_MIN = 3;
export const KHOROVOD_MAX = 6;
// Пауза между хороводами (глобальная и на букву) — не чаще одного за раз.
export const KHOROVOD_COOLDOWN = 10;
// Первый хоровод не сразу после старта: луг успевает пожить своей жизнью.
export const KHOROVOD_FIRST_DELAY = 8;
// Радиус, в котором ищем соседей для компании.
export const KHOROVOD_CLUSTER_RADIUS = 3.4;
export const KHOROVOD_GATHER_TIME = 1.8;
// Угловая скорость круга: спокойный шаг, 1 оборот ≈ 10.5 с.
export const KHOROVOD_LAP_SPEED = 0.6;
export const KHOROVOD_DISPERSE_TIME = 1.4;

// --- Танец слова ---
export const WORD_DANCE_TIME = 2.8;
export const WORD_DANCE_RETURN_TIME = 0.8;
export const WORD_DANCE_COOLDOWN = 8;
// Дуга орбиты за время танца: слово поворачивается вокруг центра и возвращается.
export const WORD_DANCE_SWEEP = Math.PI * 0.8;
// Слова шире этого размаха танцуют на месте: орбита не уводит буквы далеко.
export const WORD_DANCE_ORBIT_MAX_SPAN = 2.5;
// Короткое вступление: буква плавно выходит из слота на орбиту, без скачка.
export const WORD_DANCE_JOIN_TIME = 0.35;

export function createDanceDirector() {
  return {
    khorovod: null,
    wordDance: null,
    khorovodReadyAt: KHOROVOD_FIRST_DELAY,
    // Cooldown повторного танца одного слова: ключ — текст сборки.
    wordDanceReadyAt: new Map(),
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const lerp = (from, to, p) => from + (to - from) * p;
function lerpAngle(from, to, p) {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * p;
}
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Свободная буква: не закреплена, не в слове, не переносится, не в переходе
// сборки и уже не танцует. busy отмечает занятых сборкой (переход/кольцо
// зрителей), dancing — участников текущего хоровода/танца.
export function isFreeSnapshot(s) {
  return !s.pinned && !s.inWord && !s.dragged && !s.busy && !s.dancing;
}

// Детерминированный выбор компании: seed — свободная буква с наибольшим числом
// свободных соседей в радиусе (при равенстве — меньший id), вокруг неё ближайшие
// соседи до максимума. Меньше минимума — хоровод не собирается.
export function selectKhorovodGroup(snapshots, now, opts = {}) {
  const min = opts.min ?? KHOROVOD_MIN;
  const max = opts.max ?? KHOROVOD_MAX;
  const radius = opts.radius ?? KHOROVOD_CLUSTER_RADIUS;
  const eligible = snapshots.filter((s) => isFreeSnapshot(s) && now >= (s.readyAt ?? 0));
  if (eligible.length < min) return null;
  let best = null;
  for (const seed of eligible) {
    const near = eligible.filter((other) => other.id !== seed.id && other.bank === seed.bank && dist(other, seed) <= radius);
    if (near.length + 1 < min) continue;
    const lastGroup = opts.society?.lastGroup.get(seed.id) ?? -Infinity;
    if (!best || lastGroup < best.lastGroup || (lastGroup === best.lastGroup && (near.length > best.near.length
      || (near.length === best.near.length && seed.id < best.seed.id)))) {
      best = { seed, near, lastGroup };
    }
  }
  if (!best) return null;
  const invitationCost = s => dist(s, best.seed) - 0.28 * (opts.society?.familiarity(s.id, best.seed.id) ?? 0);
  best.near.sort((a, b) => invitationCost(a) - invitationCost(b) || a.id - b.id);
  const group = [best.seed, ...best.near.slice(0, max - 1)].sort((a, b) => a.id - b.id);
  const center = {
    x: group.reduce((sum, s) => sum + s.x, 0) / group.length,
    z: group.reduce((sum, s) => sum + s.z, 0) / group.length,
  };
  const idSum = group.reduce((sum, s) => sum + s.id, 0);
  return {
    ids: group.map((s) => s.id),
    center,
    radius: Math.max(1.85, group.length * 0.51),
    laps: 1 + (idSum % 2),
  };
}

// Обе буквы идут по прямым с одинаковым easing. Ближайшая точка на
// относительном отрезке даёт зазор за весь путь, включая обратный ход.
function routeGap(a, b, targetA, targetB) {
  const x = a.x - b.x;
  const z = a.z - b.z;
  const dx = targetA.x - targetB.x - x;
  const dz = targetA.z - targetB.z - z;
  const t = clamp(-(x * dx + z * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x + dx * t, z + dz * t);
}

function groupSlots(group, entries, stationary) {
  const { center, radius } = group;
  const bearing = e => Math.atan2(e.z - center.z, e.x - center.x);
  const ordered = [...entries].sort((a, b) => bearing(a) - bearing(b) || a.id - b.id);
  const observer = ordered.find(e => e.personality === 'gentle' || e.personality === 'sleepy') ?? ordered[ordered.length - 1];
  let best;
  // Сохраняем порядок соседей и выбираем поворот круга с самым свободным подходом.
  for (let turn = 0; turn < 36; turn += group.court ? 18 : 1) {
    const slots = ordered.map((entry, i) => {
      const angle = TAU * (turn / 36 + i / ordered.length);
      const watching = stationary && ordered.length >= 4 && entry === observer;
      const r = radius + (watching ? 0.85 : 0);
      const slot = { x: center.x + r * Math.cos(angle), z: center.z + r * Math.sin(angle) };
      return { entry, angle, watching, slot };
    });
    let clearance = 1;
    let travel = 0;
    for (const [i, a] of slots.entries()) {
      travel += dist(a.entry, a.slot);
      for (let j = 0; j < i; j++) {
        const b = slots[j];
        const desired = Math.min(dist(a.entry, b.entry), 1.6);
        if (desired > 0) clearance = Math.min(clearance, routeGap(a.entry, b.entry, a.slot, b.slot) / desired);
      }
    }
    if (!best || clearance > best.clearance || (clearance === best.clearance && travel < best.travel)) {
      best = { slots, clearance, travel };
    }
  }
  return best;
}

// Расписание хоровода. entries — живые данные участников на момент старта:
// {id, x, z, heading, motion, autonomous, scale}. home — цель возврата и
// одновременно целевая позиция для снапшота (прогулочная, не круг).
export function buildKhorovod(group, entries, now) {
  const stationary = group.scene === 'camp' || group.scene === 'ball';
  const layout = groupSlots(group, entries, stationary);
  const circle = stationary ? (group.scene === 'ball' ? 12.4 : 8.05) : group.laps * TAU / KHOROVOD_LAP_SPEED;
  return {
    kind: 'khorovod',
    scene: group.scene ?? 'circle',
    startTime: now,
    center: group.center,
    radius: group.radius,
    laps: group.laps,
    gather: KHOROVOD_GATHER_TIME,
    circle,
    disperse: KHOROVOD_DISPERSE_TIME,
    clearance: layout.clearance,
    entries: layout.slots.map(({ entry, angle, watching, slot }) => {
      const home = {
        x: entry.x,
        z: entry.z,
        heading: entry.heading,
        motion: entry.motion,
        autonomous: entry.autonomous,
        scale: entry.scale,
      };
      return {
        id: entry.id,
        from: { x: entry.x, z: entry.z, heading: entry.heading },
        home,
        angle, watching,
        slot,
      };
    }),
  };
}

export const khorovodTotal = (activity) => activity.gather + activity.circle + activity.disperse;

export function khorovodPhaseAt(activity, now) {
  const t = now - activity.startTime;
  if (t < activity.gather) return 'gather';
  if (t < activity.gather + activity.circle) return 'circle';
  if (t < khorovodTotal(activity)) return 'disperse';
  return 'done';
}

// Позиция и поза участника хоровода в момент now. Лицом к центру, шаг в сторону
// с покачиванием; сбор и расход — плавные, без рывков. done=true — буква дома.
export function khorovodPoseAt(activity, entry, now, pass = null) {
  const t = now - activity.startTime;
  const { center, radius } = activity;
  const faceCenter = (x, z) => Math.atan2(center.x - x, center.z - z);
  if (t < activity.gather) {
    const p = easeOut(clamp(t / activity.gather, 0, 1));
    const x = lerp(entry.from.x, entry.slot.x, p);
    const z = lerp(entry.from.z, entry.slot.z, p);
    const step = t * 5.2;
    return {
      x, z,
      heading: faceCenter(x, z),
      hop: 0,
      tiltX: 0.09 * p,
      tiltZ: Math.sin(step) * 0.05 * p,
      legSwing: Math.sin(step) * 0.38 * p,
      phase: 'gather',
      done: false,
    };
  }
  const circleEnd = activity.gather + activity.circle;
  const stationary = activity.scene === 'camp' || activity.scene === 'ball';
  if (stationary && t < circleEnd) {
    const age = t - activity.gather;
    const answering = pass?.to === entry.id && pass.phase === 'answer';
    const reach = answering ? Math.sin(pass.progress * Math.PI) : 0;
    const declining = pass?.phase === 'decline' && pass.to === entry.id;
    let heading = faceCenter(entry.slot.x, entry.slot.z);
    const focus = pass?.from === entry.id ? pass.target
      : pass?.to === entry.id ? activity.entries.find(e => e.id === pass.from)?.slot : null;
    if (focus) heading = Math.atan2(focus.x - entry.slot.x, focus.z - entry.slot.z);
    const seated = activity.scene === 'camp' && !entry.watching;
    const blend = Math.min(1, age * 3, (circleEnd - t) * 3);
    return { ...entry.slot, heading,
      hop: blend * (seated ? -0.16 : reach * 0.46),
      tiltX: blend * (seated ? 0.19 : reach * -0.14),
      tiltZ: declining ? 0.14 * Math.sin(pass.progress * TAU) : Math.sin(age * 2 + entry.angle) * 0.055 * blend,
      legSwing: seated ? 0.65 * blend : reach * 0.32, phase: 'circle', done: false };
  }
  const endAngle = entry.angle + KHOROVOD_LAP_SPEED * activity.circle;
  const endX = stationary ? entry.slot.x : center.x + Math.cos(endAngle) * radius;
  const endZ = stationary ? entry.slot.z : center.z + Math.sin(endAngle) * radius;
  if (t < circleEnd) {
    const angle = entry.angle + KHOROVOD_LAP_SPEED * (t - activity.gather);
    const x = center.x + Math.cos(angle) * radius;
    const z = center.z + Math.sin(angle) * radius;
    const step = (t - activity.gather) * 3.1;
    return {
      x, z,
      heading: faceCenter(x, z),
      hop: Math.abs(Math.sin(step)) * 0.05,
      tiltX: 0.1 + Math.sin(step) * 0.03,
      tiltZ: Math.sin(step) * 0.09,
      legSwing: Math.sin(step) * 0.4,
      phase: 'circle',
      done: false,
    };
  }
  const total = khorovodTotal(activity);
  if (t < total) {
    const p = easeOut(clamp((t - circleEnd) / activity.disperse, 0, 1));
    const x = lerp(endX, entry.home.x, p);
    const z = lerp(endZ, entry.home.z, p);
    const fade = 1 - p;
    const step = t * 3.1;
    return {
      x, z,
      heading: lerpAngle(faceCenter(endX, endZ), entry.home.heading, p),
      hop: Math.abs(Math.sin(step)) * 0.05 * fade,
      tiltX: (0.1 + Math.sin(step) * 0.03) * fade,
      tiltZ: Math.sin(step) * 0.09 * fade,
      legSwing: Math.sin(step) * 0.4 * fade,
      phase: 'disperse',
      done: false,
    };
  }
  return {
    x: entry.home.x, z: entry.home.z, heading: entry.home.heading,
    hop: 0, tiltX: 0, tiltZ: 0, legSwing: 0, phase: 'done', done: true,
  };
}

// Танец слова. members — фактические участники сборки: {id, pinned, x, z,
// heading, scale}. Короткое слово танцует по кругу вокруг центра (орбита),
// широкое — на месте; закреплённые всегда на месте, БЕЗ сдвига позиции.
// Возврат в слоты обязателен: позиции слова — цель, танец временный.
export function buildWordDance(wordKey, members, now) {
  if (!members.length) return null;
  const center = {
    x: members.reduce((sum, m) => sum + m.x, 0) / members.length,
    z: members.reduce((sum, m) => sum + m.z, 0) / members.length,
  };
  const span = members.reduce((max, m) => Math.max(max, Math.hypot(m.x - center.x, m.z - center.z)), 0);
  const mode = span <= WORD_DANCE_ORBIT_MAX_SPAN && members.length >= 2 ? 'orbit' : 'inplace';

  return {
    kind: 'word',
    wordKey,
    startTime: now,
    duration: WORD_DANCE_TIME,
    returnTime: WORD_DANCE_RETURN_TIME,
    center,
    mode,

    entries: members.map((member) => ({
      id: member.id,
      pinned: Boolean(member.pinned),
      orbit: mode === 'orbit' && !member.pinned,
      slot: { x: member.x, z: member.z, heading: member.heading, scale: member.scale },
      radius: dist(member, center),
      angle0: Math.atan2(member.z - center.z, member.x - center.x),
    })),
  };
}

export const wordDanceTotal = (activity) => activity.duration + activity.returnTime;

export function wordDancePhaseAt(activity, now) {
  const t = now - activity.startTime;
  if (t < activity.duration) return 'dance';
  if (t < wordDanceTotal(activity)) return 'return';
  return 'done';
}

// Позиция и поза участника танца слова. Орбита — жёсткий поворот слова вокруг
// центра с подскоком; на месте — подскок/поворот/покачивание без сдвига x/z.
// В фазе возврата позиция и heading плавно приходят точно в слот.
export function wordDancePoseAt(activity, entry, now) {
  const t = now - activity.startTime;
  const { center, duration, returnTime } = activity;
  const slot = entry.slot;
  const orbitAt = (time) => {
    const angle = entry.angle0 + WORD_DANCE_SWEEP * (time / duration);
    return {
      x: center.x + Math.cos(angle) * entry.radius,
      z: center.z + Math.sin(angle) * entry.radius,
      heading: slot.heading + WORD_DANCE_SWEEP * (time / duration),
    };
  };
  const festive = (time, scale) => ({
    hop: Math.abs(Math.sin(time * TAU / 0.7)) * 0.2 * scale,
    tiltX: -Math.abs(Math.sin(time * TAU / 0.7)) * 0.05 * scale,
    tiltZ: Math.sin(time * TAU / 1.4) * 0.1 * scale,
    legSwing: Math.sin(time * TAU / 0.7) * 0.22 * scale,
  });
  const inplace = (time, scale) => ({
    hop: Math.abs(Math.sin(time * TAU / 0.9)) * 0.26 * scale,
    tiltX: -Math.abs(Math.sin(time * TAU / 0.9)) * 0.05 * scale,
    tiltZ: Math.sin(time * TAU / 1.3) * 0.12 * scale,
    legSwing: Math.sin(time * TAU / 0.9) * 0.18 * scale,
  });
  if (t < duration) {
    if (entry.orbit) {
      const join = easeOut(clamp(t / WORD_DANCE_JOIN_TIME, 0, 1));
      const target = orbitAt(t);
      const pose = festive(t, join);
      return {
        x: lerp(slot.x, target.x, join),
        z: lerp(slot.z, target.z, join),
        heading: lerpAngle(slot.heading, target.heading, join),
        ...pose,
        phase: 'dance',
        done: false,
      };
    }
    const pose = inplace(t, 1);
    return {
      x: slot.x,
      z: slot.z,
      heading: slot.heading + Math.sin(t * TAU / 1.3) * 0.22,
      ...pose,
      phase: 'dance',
      done: false,
    };
  }
  const total = wordDanceTotal(activity);
  if (t < total) {
    const p = easeOut(clamp((t - duration) / returnTime, 0, 1));
    const fade = 1 - p;
    if (entry.orbit) {
      const end = orbitAt(duration * fade);
      const pose = festive(duration, fade);
      return {
        x: end.x,
        z: end.z,
        heading: end.heading,
        ...pose,
        phase: 'return',
        done: false,
      };
    }
    const pose = inplace(duration, fade);
    const swing = Math.sin(duration * TAU / 1.3) * 0.22;
    return {
      x: slot.x,
      z: slot.z,
      heading: lerpAngle(slot.heading + swing, slot.heading, p),
      ...pose,
      phase: 'return',
      done: false,
    };
  }
  return {
    x: slot.x, z: slot.z, heading: slot.heading,
    hop: 0, tiltX: 0, tiltZ: 0, legSwing: 0, phase: 'done', done: true,
  };
}

// Прерывание участника: остальные доходят круг или расходятся. Хоровод меньше
// двух участников не имеет смысла — вызывающий код расходует остаток.
export function removeKhorovodParticipant(activity, id) {
  const entries = activity.entries.filter((entry) => entry.id !== id);
  if (entries.length < 2) return null;
  return { ...activity, entries };
}

export function removeWordDancer(activity, id) {
  const entries = activity.entries.filter((entry) => entry.id !== id);
  if (!entries.length) return null;
  return { ...activity, entries };
}

// Лимиты: одновременно не больше одного хоровода и одного танца слова;
// повторный танец того же слова — только после cooldown.
export function canStartKhorovod(director, now) {
  return !director.khorovod && now >= director.khorovodReadyAt;
}

export function canStartWordDance(director, wordKey, now) {
  return !director.wordDance && now >= (director.wordDanceReadyAt.get(wordKey) ?? 0);
}
