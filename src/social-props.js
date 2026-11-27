// Декорации общей сценки переиспользуются на всех аренах.
import * as THREE from 'three';
import { GROUND_Y } from './config.js';

function mesh(geometry, color) {
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, flatShading: true }));
}

export function createSocialProps(scene) {
  const fire = new THREE.Group();
  const wood = mesh(new THREE.CylinderGeometry(0.1, 0.12, 1, 7), 0x80543b);
  wood.rotation.z = Math.PI / 2;
  fire.add(wood);
  const cross = wood.clone();
  cross.rotation.y = Math.PI / 2;
  fire.add(cross);
  const flame = mesh(new THREE.ConeGeometry(0.38, 0.84, 7), 0xff822f);
  flame.position.y = 0.48;
  fire.add(flame);
  const ember = mesh(new THREE.ConeGeometry(0.21, 0.52, 6), 0xffce4f);
  ember.position.set(0.18, 0.32, 0.16);
  fire.add(ember);
  const ball = mesh(new THREE.IcosahedronGeometry(0.24, 1), 0xe65775);
  const chalk = new THREE.RingGeometry(0.957, 1, 64).rotateX(-Math.PI / 2);
  const groupRing = mesh(chalk, 0xffe4a4), wordRing = mesh(chalk, 0xffe4a4);
  groupRing.name = 'company-circle';
  wordRing.name = 'word-circle';
  fire.visible = ball.visible = groupRing.visible = wordRing.visible = false;
  scene.add(fire, ball, groupRing, wordRing);
  function showRing(ring, center, radius) {
    ring.position.set(center.x, GROUND_Y + 0.078, center.z);
    ring.scale.set(radius, 1, radius);
  }
  return (activity, now, letterById, word) => {
    const age = activity ? now - activity.startTime : 0;
    const playing = activity && age < activity.gather + activity.circle;
    groupRing.visible = Boolean(playing);
    if (groupRing.visible) showRing(groupRing, activity.center, activity.radius);
    const wordRadius = word?.mode === 'orbit' && now - word.startTime < word.duration
      ? word.entries.reduce((r, entry) => entry.orbit ? Math.max(r, entry.radius) : r, 0) : 0;
    wordRing.visible = wordRadius > 0;
    if (wordRing.visible) showRing(wordRing, word.center, wordRadius);
    fire.visible = Boolean(playing && activity.scene === 'camp');
    ball.visible = Boolean(playing && activity.scene === 'ball' && age >= activity.gather);
    if (fire.visible) {
      fire.position.set(activity.center.x, GROUND_Y, activity.center.z);
      flame.scale.y = 1 + 0.12 * Math.sin(age * 6) + 0.04 * Math.sin(age * 13);
    }
    if (ball.visible) {
      ball.visible = positionPassBall(ball, activity.pass, letterById);
    }
  };
}

// Общая траектория для мяча на площадке и в спонтанной игре.
export function positionPassBall(ball, pass, letterById) {
  const from = pass && letterById(pass.from)?.root.position;
  if (!from) return false;
  const to = pass.target ?? from;
  const length = Math.hypot(to.x - from.x, to.z - from.z) || 1;
  const dx = (to.x - from.x) / length * 0.36, dz = (to.z - from.z) / length * 0.36;
  const p = pass.phase === 'flight' ? pass.progress : 0;
  const offer = pass.phase === 'invite' ? Math.sin(pass.progress * Math.PI) * 0.25 : 0;
  ball.position.set(from.x + dx + (to.x - from.x - 2 * dx) * p,
    GROUND_Y + 0.70 + offer + 3.6 * p * (1 - p),
    from.z + dz + (to.z - from.z - 2 * dz) * p);
  return true;
}
