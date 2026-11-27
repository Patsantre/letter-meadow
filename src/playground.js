// Координаты относительно центра снаряда. Модель и движение буквы используют
// один и тот же профиль горки и одну длину подвеса качелей.
export const PLAY_PLACES = ['slide', 'sandbox', 'swing'];
export const PLAY_SPACE = {
  slide: { halfX: 0.76, halfZ: 1.60, slots: 1, duration: 5 },
  sandbox: { halfX: 1.62, halfZ: 0.83, slots: 2, duration: 10 },
  swing: { halfX: 1.22, halfZ: 1.0, slots: 1, duration: 8 },
};
export const SLIDE_TRACK = [[-0.70, 1.45], [-0.32, 1.45], [0.10, 1.23], [0.72, 0.54], [1.16, 0.23], [1.52, 0.18]];
export const SWING_PIVOT = 2.45;
export const SWING_ROPE = 1.93;
const clamp01 = n => Math.min(1, Math.max(0, n));
const mix = (a, b, t) => a + (b - a) * t;
const ease = n => n * n * (3 - 2 * n);

function slideHeight(z) {
  for (let i = 1; i < SLIDE_TRACK.length; i++) {
    const [end, high] = SLIDE_TRACK[i];
    if (z <= end) {
      const [start, low] = SLIDE_TRACK[i - 1];
      return mix(low, high, clamp01((z - start) / (end - start)));
    }
  }
  return SLIDE_TRACK.at(-1)[1];
}

export function playEntry(place, site, slot) {
  if (place === 'slide') return { x: site.x, z: site.z - 1.40 };
  if (place === 'sandbox') return { x: site.x + (slot === 0 ? -0.98 : 0.98), z: site.z + 0.06 };
  return { x: site.x, z: site.z };
}

// В начале и в конце прогулочный шаг связывает настоящее исходное место
// буквы с площадкой. Во время игры координаты привязаны к снаряду.
export function playPose(place, site, slot, age) {
  if (place === 'slide') {
    const climb = clamp01(age / 2);
    const descent = ease(clamp01((age - 2.65) / 1.75));
    const z = age < 2 ? mix(-1.40, -0.70, climb) : mix(-0.70, 1.52, descent);
    const lift = age < 2 ? 1.45 * climb : slideHeight(z);
    return { x: site.x, z: site.z + z, lift, heading: 0,
      tiltX: age < 2 ? 0.15 : -0.18 * Math.sin(descent * Math.PI),
      legSwing: age < 2 ? Math.sin(climb * 8 * Math.PI) * 0.48 : 0 };
  }
  if (place === 'swing') {
    const envelope = Math.min(1, clamp01(age / 0.85), clamp01((PLAY_SPACE.swing.duration - age) / 1.25));
    const angle = 0.52 * Math.sin(age * 2.7) * envelope;
    return { x: site.x, z: site.z - SWING_ROPE * Math.sin(angle),
      lift: SWING_PIVOT - SWING_ROPE * Math.cos(angle) + 0.075, heading: 0.15,
      tiltX: angle * 0.55, legSwing: -angle * 0.9, angle };
  }
  const dig = Math.sin(age * 3.8 + slot * Math.PI);
  return { ...playEntry(place, site, slot), lift: 0.13, heading: slot === 0 ? 1.37 : -1.37,
    tiltX: 0.14 + 0.25 * dig, legSwing: 0.10 * dig };
}

export function playgroundPoseAt(visit, site, now) {
  const { place, slot, from, home, approach, start } = visit;
  const age = now - start - approach;
  const duration = PLAY_SPACE[place].duration;
  if (age >= 0 && age < duration) return { ...playPose(place, site, slot, age), phase: 'play' };
  const going = age < 0;
  const edge = playPose(place, site, slot, going ? 0 : duration);
  const a = going ? from : edge;
  const b = going ? edge : home;
  const seconds = going ? approach : Math.max(0.55, Math.hypot(b.x - a.x, b.z - a.z) / 3.15);
  const raw = clamp01((going ? now - start : age - duration) / Math.max(0.001, seconds));
  const t = ease(raw);
  return { x: mix(a.x, b.x, t), z: mix(a.z, b.z, t), lift: (going ? t : 1 - t) * edge.lift,
    heading: Math.atan2(b.x - a.x, b.z - a.z), legSwing: 0.38 * Math.sin(raw * seconds * 10),
    phase: going ? 'approach' : raw < 1 ? 'leave' : 'done' };
}
