// Песчаный берег (Р4/C1): процедурное окружение, зона моря и временные следы
// букв на песке. Единый масштаб/свет/стиль с лугом и лесом: та же основа-диорама,
// те же GROUND_Y и тени. Море — ограничение слева (аналог берега реки, но буквы
// всегда на одной стороне): буквы и предметы не заходят в воду.
import * as THREE from 'three';
import { buildYard } from './yard.js';
import { COLORS, GROUND_Y } from './config.js';
import { clamp, makeRng, material, mesh, ribbonGeometry } from './util.js';
import { roundedRectangle } from './meadow.js';

// Кромка воды: пологая дуга слева от поля; буквы держатся правее seaX + SEA_BANK.
export const seaX = (z) => -6.3 + Math.sin(z * 0.5 + 0.4) * 0.5 + Math.sin(z * 1.4) * 0.15;
// Отступ буквы от кромки (аналог 0.88 у берега реки): ноги остаются на сухом песке.
export const SEA_BANK = 0.62;
// Отступ центра предмета: мокрая полоса и вода не застраиваются.
export const SEA_OBJECT_HALF = 0.4;
export const inSea = (x, z) => x < seaX(z) + SEA_OBJECT_HALF;

// --- Следы на песке ---
// Особое взаимодействие берега: перенос и прогулка буквы оставляют временные
// отпечатки, которые плавно исчезают. Пул фиксированного размера: новый след
// занимает свободный слот, при заполнении вытесняется самый старый — ресурсы
// не растут (инвариант S3). Следы — отдельная группа сцены: в выборке букв и
// предметов не участвуют и на расстановку не влияют.
export const MAX_SAND_TRACKS = 40;
export const SAND_TRACK_LIFE = 6;
export const SAND_TRACK_OPACITY = 0.5;

// Затухание следа: чистая функция для unit-тестов, квадратичный спад к нулю.
export function trackOpacity(progress) {
  const p = clamp(progress, 0, 1);
  return SAND_TRACK_OPACITY * (1 - p) * (1 - p);
}

export class SandTracks {
  constructor(scene, { limit = MAX_SAND_TRACKS, life = SAND_TRACK_LIFE } = {}) {
    this.limit = limit;
    this.life = life;
    this.geometry = new THREE.CircleGeometry(1, 12);
    this.geometry.rotateX(-Math.PI / 2);
    this.group = new THREE.Group();
    this.group.name = 'sand-tracks';
    this.slots = [];
    for (let i = 0; i < limit; i += 1) {
      const surface = new THREE.MeshBasicMaterial({
        color: 0xb9a276, transparent: true, opacity: 0, depthWrite: false,
      });
      const mark = new THREE.Mesh(this.geometry, surface);
      mark.visible = false;
      mark.renderOrder = 2;
      mark.castShadow = false;
      mark.receiveShadow = false;
      this.group.add(mark);
      this.slots.push({ mark, surface, active: false, born: 0, seq: 0 });
    }
    this.seq = 0;
    scene.add(this.group);
  }

  add(x, z, heading, now, size = 1) {
    let slot = this.slots.find((item) => !item.active);
    if (!slot) {
      slot = this.slots[0];
      for (const item of this.slots) {
        if (item.born < slot.born || (item.born === slot.born && item.seq < slot.seq)) slot = item;
      }
    }
    slot.active = true;
    slot.born = now;
    slot.seq = this.seq;
    this.seq += 1;
    slot.mark.visible = true;
    slot.mark.position.set(x, GROUND_Y + 0.014, z);
    slot.mark.rotation.y = heading;
    slot.mark.scale.set(0.15 * size, 1, 0.23 * size);
    slot.surface.opacity = trackOpacity(0);
    return slot;
  }

  // Вызывается с elapsed: на паузе время стоит, следы статичны; при reduced
  // motion новые не создаются (main.js), а существующие не затухают.
  update(now) {
    let active = 0;
    for (const slot of this.slots) {
      if (!slot.active) continue;
      const progress = (now - slot.born) / this.life;
      if (progress >= 1) {
        slot.active = false;
        slot.mark.visible = false;
        slot.surface.opacity = 0;
        continue;
      }
      slot.surface.opacity = trackOpacity(Math.max(0, progress));
      active += 1;
    }
    return active;
  }

  get activeCount() {
    return this.slots.reduce((count, slot) => count + (slot.active ? 1 : 0), 0);
  }

  clear() {
    for (const slot of this.slots) {
      slot.active = false;
      slot.mark.visible = false;
      slot.surface.opacity = 0;
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const slot of this.slots) slot.surface.dispose();
    this.geometry.dispose();
  }
}

// --- Окружение берега ---
// Все геометрии/материалы создаются заново на каждый вызов и не делятся с
// кешами букв/предметов: disposeEnvironment освобождает их при смене арены.
function curveFrom(points, y) {
  return new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, y, z)));
}

// Полоса воды между левой кромкой основы и линией берега (с отступом внутрь).
function waterStrip(y, inset = 0) {
  const positions = [];
  const indices = [];
  const steps = 32;
  for (let i = 0; i <= steps; i += 1) {
    const z = -8 + (16 * i) / steps;
    positions.push(-10.45, y, z, seaX(z) - inset, y, z);
    if (i < steps) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function addSea(group) {
  const shore = [];
  for (let z = -8; z <= 8.01; z += 1) shore.push([seaX(z), z]);
  const deep = mesh(waterStrip(GROUND_Y + 0.012), material(COLORS.riverDeep, { roughness: 0.32 }));
  deep.castShadow = false;
  group.add(deep);
  const shallow = mesh(waterStrip(GROUND_Y + 0.02, 1.7), material(COLORS.river, { roughness: 0.25, metalness: 0.04 }));
  shallow.castShadow = false;
  group.add(shallow);
  // Мокрый песок у кромки и пена: спокойная, едва заметная зыбь.
  const wet = mesh(
    ribbonGeometry(curveFrom(shore.map(([x, z]) => [x + 0.5, z]), GROUND_Y + 0.008), 1.05),
    material(0xcdb98b),
  );
  wet.castShadow = false;
  group.add(wet);
  const foam = mesh(
    ribbonGeometry(curveFrom(shore, GROUND_Y + 0.03), 0.22),
    material(0xf2f6ef, { transparent: true, opacity: 0.85, roughness: 0.4 }),
  );
  foam.castShadow = false;
  group.add(foam);
  const backwash = mesh(
    ribbonGeometry(curveFrom(shore.map(([x, z]) => [x + 0.34, z]), GROUND_Y + 0.026), 0.1),
    material(0xf2f6ef, { transparent: true, opacity: 0.4, roughness: 0.4 }),
  );
  backwash.castShadow = false;
  group.add(backwash);
  const rippleMaterial = material(COLORS.riverLight, { transparent: true, opacity: 0.55, roughness: 0.3 });
  const ripples = [];
  for (let i = 0; i < 8; i += 1) {
    const curve = curveFrom([[0, -0.16], [0.02, 0], [0, 0.16]], GROUND_Y + 0.036);
    const ripple = mesh(new THREE.TubeGeometry(curve, 6, 0.012, 4, false), rippleMaterial);
    ripple.castShadow = false;
    ripple.userData.driftOffset = i * 1.97;
    ripple.userData.lateral = 0.55 + (i % 3) * 0.34;
    group.add(ripple);
    ripples.push(ripple);
  }
  return { foam, backwash, ripples };
}

function addSandPatches(group) {
  const patches = [
    { x: 1.6, z: -2.4, sx: 3.6, sz: 2.6, color: 0xefe2bb },
    { x: -1.4, z: 2.8, sx: 3.2, sz: 2.4, color: 0xead9ac },
    { x: 5.8, z: 1.4, sx: 2.6, sz: 3.4, color: 0xefe2bb },
    { x: 3.2, z: 5.2, sx: 3.0, sz: 2.0, color: 0xe0cda0 },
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

// Ветровые ряби на песке и галька у кромки — декор, без интерактива.
function addSandMarks(group) {
  const rng = makeRng(5101);
  const ridgeGeometry = new THREE.TorusGeometry(0.42, 0.016, 4, 12, Math.PI * 0.62);
  ridgeGeometry.rotateX(-Math.PI / 2);
  const ridges = new THREE.InstancedMesh(ridgeGeometry, material(0xdcc79a), 26);
  ridges.castShadow = false;
  ridges.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let placed = 0;
  while (placed < 26) {
    const x = -5.2 + rng() * 14.6;
    const z = -7 + rng() * 14;
    if (inSea(x + 0.5, z)) continue;
    const scale = 0.6 + rng() * 0.9;
    dummy.position.set(x, GROUND_Y + 0.01, z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(scale, 1, scale * 0.7);
    dummy.updateMatrix();
    ridges.setMatrixAt(placed, dummy.matrix);
    placed += 1;
  }
  ridges.instanceMatrix.needsUpdate = true;
  group.add(ridges);

  const pebbleGeometry = new THREE.SphereGeometry(1, 7, 5);
  const pebbles = new THREE.InstancedMesh(pebbleGeometry, material(0xffffff, { flatShading: true }), 70);
  pebbles.castShadow = false;
  pebbles.receiveShadow = true;
  const color = new THREE.Color();
  const tones = [0x9a968c, 0xa9b1a1, 0xe9dcc3];
  for (let i = 0; i < 70; i += 1) {
    const z = -7.4 + rng() * 14.8;
    const x = seaX(z) + 0.55 + rng() * 1.3;
    const size = 0.03 + rng() * 0.055;
    dummy.position.set(x, GROUND_Y + size * 0.4, z);
    dummy.rotation.set(0, rng() * Math.PI, 0);
    dummy.scale.set(size, size * 0.5, size * 0.75);
    dummy.updateMatrix();
    pebbles.setMatrixAt(i, dummy.matrix);
    color.set(tones[Math.floor(rng() * tones.length)]);
    pebbles.setColorAt(i, color);
  }
  pebbles.instanceMatrix.needsUpdate = true;
  group.add(pebbles);
}

// Крупные камни у дальних углов и коряга за задней кромкой поля: буквы туда
// не заходят (пределы поля), поэтому декор не мешает прогулкам.
function addShoreRocks(group) {
  const rockMaterial = material(0x9a968c, { flatShading: true, roughness: 0.95 });
  const spots = [
    { x: 9.8, z: 5.9, scale: 1.0 },
    { x: -7.7, z: -5.9, scale: 0.8 },
  ];
  const rng = makeRng(5202);
  for (const spot of spots) {
    const rock = mesh(new THREE.DodecahedronGeometry(0.42, 0), rockMaterial, {
      x: spot.x, y: GROUND_Y + 0.1, z: spot.z, sx: spot.scale * 1.2, sy: spot.scale * 0.7, sz: spot.scale,
    });
    rock.rotation.y = rng() * Math.PI;
    group.add(rock);
    const buddy = mesh(new THREE.DodecahedronGeometry(0.24, 0), rockMaterial, {
      x: spot.x + 0.55, y: GROUND_Y + 0.05, z: spot.z + 0.3, sx: spot.scale, sy: spot.scale * 0.6, sz: spot.scale * 0.9,
    });
    buddy.rotation.y = rng() * Math.PI;
    group.add(buddy);
  }
  const driftwood = mesh(new THREE.CylinderGeometry(0.09, 0.12, 1.6, 8), material(0x8a7a63, { flatShading: true }), {
    x: 2.6, y: GROUND_Y + 0.1, z: -7.75,
  });
  driftwood.rotation.z = Math.PI / 2;
  driftwood.rotation.y = 0.18;
  group.add(driftwood);
}

export function buildBeach(scene) {
  const group = new THREE.Group();
  group.name = 'sandy-shore';
  const baseGeometry = new THREE.ExtrudeGeometry(roundedRectangle(20.5, 16, 0.7), {
    depth: 0.45, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.12, bevelThickness: 0.12,
  });
  const base = mesh(baseGeometry, material(0xe6d3a3), { y: GROUND_Y - 0.12 });
  base.rotation.x = Math.PI / 2;
  group.add(base);
  addSandPatches(group);
  const sea = addSea(group);
  addSandMarks(group);
  addShoreRocks(group);
  const floor = mesh(new THREE.PlaneGeometry(200, 200), material(0xf3efe4), { y: -0.39 });
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  group.add(floor);
  scene.add(group);
  // Спокойная кромка воды: медленный набег пены и дрейф ряби, без спешки.
  return {
    group, yard: buildYard(group, 'beach'),
    update(time) {
      sea.foam.position.x = Math.sin(time * 0.35) * 0.07;
      sea.foam.material.opacity = 0.72 + Math.sin(time * 0.5) * 0.13;
      sea.backwash.position.x = Math.sin(time * 0.35 - 0.9) * 0.1;
      sea.backwash.material.opacity = 0.28 + Math.max(0, Math.sin(time * 0.35 - 0.9)) * 0.2;
      sea.ripples.forEach((ripple) => {
        const z = (time * 0.55 + ripple.userData.driftOffset) % 15.2 - 7.6;
        ripple.position.set(seaX(z) - ripple.userData.lateral, 0, z);
        ripple.rotation.y = Math.PI / 2 + Math.cos(z * 0.5 + 0.4) * 0.25;
      });
    },
  };
}
