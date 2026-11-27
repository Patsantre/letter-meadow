// Снежная поляна (Р4/C2): процедурное окружение, ограниченная зона льда и
// мягкое скольжение букв. Единый масштаб/свет/стиль с лугом, лесом и берегом:
// та же основа-диорама, те же GROUND_Y и тени. Лёд — небольшой участок в
// стороне от открытого центра: свободные буквы скользят на нём с инерцией,
// закреплённые и участники сборки не скользят (A05).
import * as THREE from 'three';
import { buildYard } from './yard.js';
import { GROUND_Y } from './config.js';
import { clamp, makeRng, material, mesh } from './util.js';
import { roundedRectangle } from './meadow.js';

// Участок гладкого льда: эллипс в правом переднем углу поля, целиком вне
// открытого центра (слова собираются вокруг (0.8, 0.8) и льда не касаются).
export const ICE = { x: 6.8, z: 4.7, rx: 2.0, rz: 1.6 };
// Отступ центра буквы от кромки льда: ноги остаются на льду.
export const ICE_EDGE_MARGIN = 0.15;
// Низкое трение: скорость затухает медленно, буква мягко докатывается.
export const ICE_FRICTION = 0.5;
// Ниже этой скорости скольжение считается завершённым.
export const ICE_STOP_SPEED = 0.025;
// Мягкий импульс при постановке буквы на лёд после переноса.
export const ICE_GLIDE_SPEED = 0.55;
// Предел скорости скольжения (защита от резких бросков).
export const ICE_MAX_GLIDE = 0.9;
// Упругий откат от кромки льда: буква не вылетает за участок.
export const ICE_RESTITUTION = 0.25;
export const ICE_EDGE_DAMP = 0.6;

// Нормированный радиус эллипса: <=1 — точка на льду.
export const iceNorm = (x, z) => Math.hypot((x - ICE.x) / ICE.rx, (z - ICE.z) / ICE.rz);
export const inIce = (x, z) => iceNorm(x, z) <= 1;

// Скольжение доступно только свободной букве: закреплённые (в том числе
// группы), переносимые и участники сборки/перехода не скользят (A05/A06).
// Танцующие буквы (H1) тоже не скользят: их место ведёт расписание танца.
export function canGlide(letter) {
  return !letter.pinned && !letter.isDragged && !letter.inWord && !letter.wordTransition && !letter.danceState;
}

// Чистый шаг скольжения для unit-тестов: затухание скорости, перемещение и
// мягкое удержание внутри льда. Если буква оказалась за кромкой (толчок
// соседа), она возвращается на лёд, а наружная скорость гасится откатом.
export function advanceSlide(x, z, vx, vz, dt) {
  const decay = Math.exp(-ICE_FRICTION * dt);
  let nvx = vx * decay;
  let nvz = vz * decay;
  let nx = x + nvx * dt;
  let nz = z + nvz * dt;
  const rx = ICE.rx - ICE_EDGE_MARGIN;
  const rz = ICE.rz - ICE_EDGE_MARGIN;
  const ex = (nx - ICE.x) / rx;
  const ez = (nz - ICE.z) / rz;
  const norm = Math.hypot(ex, ez);
  if (norm > 1) {
    nx = ICE.x + (ex / norm) * rx;
    nz = ICE.z + (ez / norm) * rz;
    let gx = (nx - ICE.x) / (rx * rx);
    let gz = (nz - ICE.z) / (rz * rz);
    const gl = Math.hypot(gx, gz) || 1;
    gx /= gl;
    gz /= gl;
    const vn = nvx * gx + nvz * gz;
    if (vn > 0) {
      nvx -= (1 + ICE_RESTITUTION) * vn * gx;
      nvz -= (1 + ICE_RESTITUTION) * vn * gz;
      nvx *= ICE_EDGE_DAMP;
      nvz *= ICE_EDGE_DAMP;
    }
  }
  const speed = Math.hypot(nvx, nvz);
  return { x: nx, z: nz, vx: nvx, vz: nvz, speed, stopped: speed < ICE_STOP_SPEED };
}

// --- Окружение снежной поляны ---
// Все геометрии/материалы создаются заново на каждый вызов и не делятся с
// кешами букв/предметов: disposeEnvironment освобождает их при смене арены.
function addSnowPatches(group) {
  const patches = [
    { x: -2.2, z: -2.8, sx: 3.8, sz: 2.6, color: 0xfafcf8 },
    { x: 2.6, z: 1.6, sx: 3.0, sz: 2.4, color: 0xe9f0f4 },
    { x: -4.6, z: 2.4, sx: 2.8, sz: 3.0, color: 0xfafcf8 },
    { x: 4.4, z: -3.4, sx: 2.6, sz: 2.2, color: 0xe9f0f4 },
  ];
  for (const patch of patches) {
    const object = mesh(new THREE.CircleGeometry(1, 44), material(patch.color), {
      x: patch.x, y: GROUND_Y + 0.005, z: patch.z, sx: patch.sx, sy: patch.sz,
    });
    object.rotation.x = -Math.PI / 2;
    object.castShadow = false;
    group.add(object);
  }
}

// Участок льда: снежная кромка, гладкая поверхность и мягкий блик. Блик
// медленно дышит; на паузе время стоит, лёд статичен.
function addIce(group) {
  const rim = mesh(new THREE.CircleGeometry(1, 48), material(0xdde7ee), {
    x: ICE.x, y: GROUND_Y + 0.008, z: ICE.z, sx: ICE.rx + 0.18, sy: ICE.rz + 0.18,
  });
  rim.rotation.x = -Math.PI / 2;
  rim.castShadow = false;
  group.add(rim);
  const surface = mesh(new THREE.CircleGeometry(1, 48), material(0xb9d6e2, { roughness: 0.18, metalness: 0.05 }), {
    x: ICE.x, y: GROUND_Y + 0.014, z: ICE.z, sx: ICE.rx, sy: ICE.rz,
  });
  surface.rotation.x = -Math.PI / 2;
  surface.castShadow = false;
  group.add(surface);
  const sheen = mesh(
    new THREE.CircleGeometry(1, 40),
    material(0xe8f4fa, { transparent: true, opacity: 0.5, roughness: 0.25 }),
    { x: ICE.x - 0.3, y: GROUND_Y + 0.02, z: ICE.z - 0.2, sx: ICE.rx * 0.62, sy: ICE.rz * 0.55 },
  );
  sheen.rotation.x = -Math.PI / 2;
  sheen.castShadow = false;
  group.add(sheen);
  // Неглубокие трещины льда — тонкие светлые полосы, без интерактива.
  const crackMaterial = material(0xe8f4fa, { transparent: true, opacity: 0.55, roughness: 0.3 });
  const cracks = [
    { x: ICE.x - 0.9, z: ICE.z + 0.4, len: 1.1, angle: 0.5 },
    { x: ICE.x + 0.7, z: ICE.z - 0.5, len: 0.9, angle: -0.9 },
    { x: ICE.x + 0.2, z: ICE.z + 0.8, len: 0.7, angle: 1.8 },
  ];
  for (const crack of cracks) {
    const line = mesh(new THREE.PlaneGeometry(crack.len, 0.025), crackMaterial, {
      x: crack.x, y: GROUND_Y + 0.022, z: crack.z,
    });
    line.rotation.x = -Math.PI / 2;
    line.rotation.z = crack.angle;
    line.castShadow = false;
    group.add(line);
  }
  return { sheen };
}

// Сугробы по дальним краям основы и ели в снегу за задней кромкой поля:
// буквы туда не заходят (пределы поля), декор не мешает прогулкам.
function addSnowDrifts(group) {
  const rng = makeRng(6101);
  const driftGeometry = new THREE.SphereGeometry(1, 9, 6);
  const drifts = new THREE.InstancedMesh(driftGeometry, material(0xfafcf8, { flatShading: true }), 14);
  drifts.castShadow = true;
  drifts.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const spots = [
    [-9.6, -6.4], [-9.9, 0.8], [-9.4, 6.2], [9.7, -6.0], [9.9, 1.6], [9.5, 6.4],
    [-5.8, -7.6], [0.4, -7.8], [5.6, -7.7], [-2.4, 7.7], [3.2, 7.8],
  ];
  spots.forEach(([x, z], i) => {
    const scale = 0.5 + rng() * 0.5;
    dummy.position.set(x, GROUND_Y + 0.02, z);
    dummy.rotation.set(0, rng() * Math.PI, 0);
    dummy.scale.set(scale * 1.5, scale * 0.42, scale);
    dummy.updateMatrix();
    drifts.setMatrixAt(i, dummy.matrix);
  });
  for (let i = spots.length; i < 14; i += 1) {
    const x = (rng() - 0.5) * 19;
    const z = rng() > 0.5 ? 7.6 + rng() * 0.3 : -7.6 - rng() * 0.3;
    const scale = 0.35 + rng() * 0.4;
    dummy.position.set(x, GROUND_Y + 0.02, z);
    dummy.rotation.set(0, rng() * Math.PI, 0);
    dummy.scale.set(scale * 1.6, scale * 0.4, scale);
    dummy.updateMatrix();
    drifts.setMatrixAt(i, dummy.matrix);
  }
  drifts.instanceMatrix.needsUpdate = true;
  group.add(drifts);
}

function addSnowFirs(group) {
  const spots = [
    { x: -8.6, z: -7.2, scale: 1.1 },
    { x: -1.8, z: -7.5, scale: 0.85 },
    { x: 3.6, z: -7.4, scale: 1.0 },
    { x: 8.8, z: -6.8, scale: 1.2 },
    { x: -10.0, z: 3.4, scale: 0.95 },
    { x: 10.1, z: 4.2, scale: 1.05 },
  ];
  const trunkMaterial = material(0x72553a, { flatShading: true });
  const greens = [0x40584a, 0x4c6656, 0x567261];
  const snowMaterial = material(0xfafcf8, { flatShading: true, roughness: 0.95 });
  spots.forEach((spot, index) => {
    const tree = new THREE.Group();
    tree.position.set(spot.x, GROUND_Y, spot.z);
    tree.scale.setScalar(spot.scale);
    tree.add(mesh(new THREE.CylinderGeometry(0.09, 0.15, 1.0, 7), trunkMaterial, { y: 0.45 }));
    const layers = [[0.95, 0.9, 1.35], [1.45, 0.72, 1.15], [1.9, 0.52, 0.95]];
    layers.forEach(([y, radius, height], i) => {
      const cone = mesh(new THREE.ConeGeometry(radius, height, 8), material(greens[i % greens.length], { roughness: 0.95, flatShading: true }), { y });
      cone.rotation.y = index * 0.5 + i * 0.4;
      tree.add(cone);
      const cap = mesh(new THREE.ConeGeometry(radius * 0.72, height * 0.42, 8), snowMaterial, { y: y + height * 0.3 });
      cap.rotation.y = cone.rotation.y;
      tree.add(cap);
    });
    group.add(tree);
  });
}

// Мелкие снежные искры на поле — декор без интерактива, instancing.
function addSnowSparkles(group) {
  const rng = makeRng(6202);
  const geometry = new THREE.CircleGeometry(1, 6);
  const sparkles = new THREE.InstancedMesh(geometry, material(0xffffff, { transparent: true, opacity: 0.5 }), 60);
  sparkles.castShadow = false;
  sparkles.receiveShadow = false;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 60; i += 1) {
    const x = (rng() - 0.5) * 18.6;
    const z = (rng() - 0.5) * 14.2;
    const size = 0.02 + rng() * 0.035;
    dummy.position.set(x, GROUND_Y + 0.012, z);
    dummy.rotation.set(-Math.PI / 2, 0, rng() * Math.PI);
    dummy.scale.set(size, size * 0.7, 1);
    dummy.updateMatrix();
    sparkles.setMatrixAt(i, dummy.matrix);
  }
  sparkles.instanceMatrix.needsUpdate = true;
  group.add(sparkles);
}

export function buildSnow(scene) {
  const group = new THREE.Group();
  group.name = 'snow-clearing';
  const baseGeometry = new THREE.ExtrudeGeometry(roundedRectangle(20.5, 16, 0.7), {
    depth: 0.45, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.12, bevelThickness: 0.12,
  });
  const base = mesh(baseGeometry, material(0xf2f5f0), { y: GROUND_Y - 0.12 });
  base.rotation.x = Math.PI / 2;
  group.add(base);
  addSnowPatches(group);
  const ice = addIce(group);
  addSnowDrifts(group);
  addSnowFirs(group);
  addSnowSparkles(group);
  const floor = mesh(new THREE.PlaneGeometry(200, 200), material(0xf1f4f6), { y: -0.39 });
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  group.add(floor);
  scene.add(group);
  // Спокойный темп: блик льда медленно дышит, больше ничего не движется.
  return {
    group, yard: buildYard(group, 'snow'),
    update(time) {
      ice.sheen.material.opacity = clamp(0.42 + Math.sin(time * 0.4) * 0.12, 0, 1);
    },
  };
}
