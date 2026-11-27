import * as THREE from 'three';
import { buildYard } from './yard.js';
import { YARD_LAYOUTS } from './yard-places.js';
import { COLORS, GROUND_Y, TREE_POSITIONS, riverX } from './config.js';
import { makeRng, material, mergeDirectMeshes, mesh, ribbonGeometry } from './util.js';

export const pathX = (z) => 4.15 + Math.sin(z * 0.55 + 0.6) * 0.45;

// Общая основа-диорама всех арен (луг/лес/берег строят её одинаково).
export function roundedRectangle(width, height, radius) {
  const x = -width / 2;
  const y = -height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

function curveFrom(points, y) {
  return new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, y, z)));
}

function addRibbon(group, curve, width, color, options = {}) {
  const ribbon = mesh(ribbonGeometry(curve, width), material(color, options));
  ribbon.castShadow = false;
  group.add(ribbon);
  return ribbon;
}

function addFieldPatches(group) {
  const patches = [
    { x: -1.7, z: -3.5, sx: 3.7, sz: 2.4, color: COLORS.grassLight },
    { x: 2.0, z: -0.5, sx: 2.9, sz: 2.3, color: 0x86ad4e },
    { x: -1.7, z: 3.1, sx: 3.2, sz: 2.4, color: 0x9ac05b },
    { x: 6.3, z: 2.0, sx: 2.2, sz: 3.4, color: 0x83aa4b },
  ];
  for (const patch of patches) {
    const object = mesh(new THREE.CircleGeometry(1, 48), material(patch.color), {
      x: patch.x, y: GROUND_Y + 0.006, z: patch.z, sx: patch.sx, sy: patch.sz,
    });
    object.rotation.x = -Math.PI / 2;
    object.castShadow = false;
    group.add(object);
  }
}

function addWater(group) {
  const points = [];
  for (let z = -8; z <= 8.01; z += 1) points.push([riverX(z), z]);
  addRibbon(group, curveFrom(points, GROUND_Y + 0.025), 1.42, COLORS.bank);
  addRibbon(group, curveFrom(points, GROUND_Y + 0.045), 1.08, COLORS.riverDeep, { roughness: 0.32 });
  addRibbon(group, curveFrom(points, GROUND_Y + 0.052), 0.88, COLORS.river, { roughness: 0.25, metalness: 0.04 });
  const rippleMaterial = material(COLORS.riverLight, { transparent: true, opacity: 0.66, roughness: 0.3 });
  const ripples = [];
  for (let i = 0; i < 20; i++) {
    const curve = curveFrom([[0, -0.2], [0.025, 0], [0, 0.2]], GROUND_Y + 0.073);
    const ripple = mesh(new THREE.TubeGeometry(curve, 8, 0.014, 4, false), rippleMaterial);
    ripple.castShadow = false;
    ripple.userData.flowOffset = i * 0.79;
    ripple.userData.lateral = i % 2 ? 0.18 : -0.16;
    group.add(ripple);
    ripples.push(ripple);
  }
  return ripples;
}

function addPath(group) {
  const points = [];
  for (let z = -8; z <= 8.01; z += 1) points.push([pathX(z), z]);
  addRibbon(group, curveFrom(points, GROUND_Y + 0.018), 1.42, COLORS.pathEdge);
  addRibbon(group, curveFrom(points, GROUND_Y + 0.035), 1.18, COLORS.path);
  const rng = makeRng(41);
  const pebbleGeometry = new THREE.CircleGeometry(1, 7);
  const pebbleMaterial = material(0xf2dda3);
  for (let i = 0; i < 45; i++) {
    const z = -6.7 + rng() * 13.4;
    const size = 0.018 + rng() * 0.035;
    const pebble = mesh(pebbleGeometry, pebbleMaterial, {
      x: pathX(z) + (rng() - 0.5) * 0.85, y: GROUND_Y + 0.045, z, sx: size, sy: size * 0.65,
    });
    pebble.rotation.x = -Math.PI / 2;
    pebble.castShadow = false;
    group.add(pebble);
  }
}

function addTree(group, data, index) {
  const tree = new THREE.Group();
  tree.position.set(data.x, GROUND_Y, data.z);
  tree.scale.setScalar(data.scale);
  const trunk = mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.4, 7), material(COLORS.trunk), { y: 0.67 });
  tree.add(trunk);
  const crownMaterial = material(data.color, { roughness: 0.95 });
  const crownGeometry = new THREE.SphereGeometry(1, 10, 8);
  const puffs = [
    [0, 1.65, 0, 0.75], [-0.43, 1.55, 0.03, 0.55], [0.42, 1.55, 0.08, 0.58],
    [-0.18, 2.02, 0, 0.56], [0.26, 1.98, -0.12, 0.52], [0.02, 1.55, 0.42, 0.52],
    [0.03, 1.63, -0.4, 0.5],
  ];
  puffs.forEach(([x, y, z, size], i) => {
    const puff = mesh(crownGeometry, crownMaterial, { x, y, z, sx: size, sy: size * (i === 0 ? 1.05 : 1), sz: size });
    puff.rotation.y = i * 0.7 + index;
    tree.add(puff);
  });
  mergeDirectMeshes(tree, crownMaterial);
  group.add(tree);
}

function addGrass(group) {
  const rng = makeRng(1701);
  const geometry = new THREE.ConeGeometry(0.026, 0.14, 3);
  const grassMaterial = material(0x6f9944);
  const count = 1400;
  const grass = new THREE.InstancedMesh(geometry, grassMaterial, count);
  grass.castShadow = false;
  grass.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  while (placed < count) {
    const x = (rng() - 0.5) * 19.3;
    const z = (rng() - 0.5) * 14.9;
    if (Math.abs(x - riverX(z)) < 0.82 || Math.abs(x - pathX(z)) < 0.77 || YARD_LAYOUTS.meadow.placeAt(x, z)) continue;
    const scale = 0.55 + rng() * 0.85;
    dummy.position.set(x, GROUND_Y + 0.065 * scale, z);
    dummy.rotation.set((rng() - 0.5) * 0.2, rng() * Math.PI, (rng() - 0.5) * 0.2);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    grass.setMatrixAt(placed, dummy.matrix);
    color.setHSL(0.23 + rng() * 0.035, 0.35 + rng() * 0.18, 0.37 + rng() * 0.16);
    grass.setColorAt(placed, color);
    placed++;
  }
  grass.instanceMatrix.needsUpdate = true;
  group.add(grass);
}

export function buildMeadow(scene) {
  const group = new THREE.Group();
  group.name = 'little-meadow';
  const baseGeometry = new THREE.ExtrudeGeometry(roundedRectangle(20.5, 16, 0.7), {
    depth: 0.45, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.12, bevelThickness: 0.12,
  });
  const base = mesh(baseGeometry, material(COLORS.grass), { y: GROUND_Y - 0.12 });
  base.rotation.x = Math.PI / 2;
  group.add(base);
  addFieldPatches(group);
  const ripples = addWater(group);
  addPath(group);
  const yard = buildYard(group, 'meadow');
  TREE_POSITIONS.forEach((tree, index) => addTree(group, tree, index));
  addGrass(group);
  //_floor внутри группы: переключение арены убирает окружение одним scene.remove.
  const floor = mesh(new THREE.PlaneGeometry(200, 200), material(0xf3f0e7), { y: -0.39 });
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  group.add(floor);
  scene.add(group);
  return {
    group, yard,
    update(time) {
      ripples.forEach((ripple) => {
        const z = (time * 15.2 / 20 + ripple.userData.flowOffset) % 15.2 - 7.6;
        const slope = 0.294 * Math.cos(z * 0.7) + 0.256 * Math.cos(z * 1.6);
        ripple.position.set(riverX(z) + ripple.userData.lateral, 0, z);
        ripple.rotation.y = Math.atan(slope);
      });
    },
  };
}

// --- Лесная поляна (Р4): то же освещение и масштаб, своё окружение ---
// Камерные уголки между деревьями по краям; центр открыт для слов и букв.
const FOREST_TREES = [
  { x: -7.8, z: -5.4, scale: 1.15, kind: 'conifer' },
  { x: -2.46, z: -7.14, scale: 0.9, kind: 'conifer' },
  { x: 0.6, z: -6.2, scale: 1.0, kind: 'conifer' },
  { x: 6.0, z: -7.30, scale: 0.85, kind: 'conifer' },
  { x: 7.9, z: -5.0, scale: 1.2, kind: 'conifer' },
  { x: 9.25, z: -2.25, scale: 1.0, kind: 'conifer' },
  { x: 7.6, z: 5.2, scale: 1.1, kind: 'conifer' },
  { x: 3.4, z: 6.1, scale: 0.8, kind: 'leafy', color: 0x5c963f },
  { x: -2.65, z: 6.95, scale: 0.9, kind: 'conifer' },
  { x: -5.80, z: 6.85, scale: 1.05, kind: 'conifer' },
  { x: -8.2, z: 1.4, scale: 1.15, kind: 'conifer' },
  { x: -8.0, z: -2.0, scale: 0.9, kind: 'leafy', color: 0x6e9e45 },
];

function addConifer(group, data, index) {
  const tree = new THREE.Group();
  tree.position.set(data.x, GROUND_Y, data.z);
  tree.scale.setScalar(data.scale);
  tree.add(mesh(new THREE.CylinderGeometry(0.1, 0.16, 1.1, 7), material(COLORS.trunk), { y: 0.5 }));
  const greens = [0x28372b, 0x33472f, 0x3d5438];
  const layers = [[1.0, 0.95, 1.5], [1.5, 0.78, 1.25], [2.0, 0.58, 1.05]];
  layers.forEach(([y, radius, height], i) => {
    const cone = mesh(new THREE.ConeGeometry(radius, height, 8), material(greens[i % greens.length], { roughness: 0.95, flatShading: true }), { y });
    cone.rotation.y = index * 0.5 + i * 0.4;
    tree.add(cone);
  });
  group.add(tree);
}

function addForestFloor(group) {
  const patches = [
    { x: -2.0, z: -3.2, sx: 3.6, sz: 2.6, color: 0x86ad4e },
    { x: 2.4, z: 1.0, sx: 3.0, sz: 2.4, color: 0x7fa05a },
    { x: -1.6, z: 3.4, sx: 3.2, sz: 2.2, color: 0x8fbf4d },
    { x: 6.0, z: -2.0, sx: 2.0, sz: 3.0, color: 0x6f9944 },
    { x: -6.2, z: 0.6, sx: 2.2, sz: 3.2, color: 0x729a45 },
  ];
  for (const patch of patches) {
    const object = mesh(new THREE.CircleGeometry(1, 40), material(patch.color), {
      x: patch.x, y: GROUND_Y + 0.006, z: patch.z, sx: patch.sx, sy: patch.sz,
    });
    object.rotation.x = -Math.PI / 2;
    object.castShadow = false;
    group.add(object);
  }
}

function addForestGrass(group) {
  const rng = makeRng(2701);
  const geometry = new THREE.ConeGeometry(0.026, 0.16, 3);
  const grassMaterial = material(0x527d3d);
  const count = 1100;
  const grass = new THREE.InstancedMesh(geometry, grassMaterial, count);
  grass.castShadow = false;
  grass.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  while (placed < count) {
    const x = (rng() - 0.5) * 19.3;
    const z = (rng() - 0.5) * 14.9;
    if (YARD_LAYOUTS.forest.placeAt(x, z)) continue;
    const scale = 0.55 + rng() * 0.9;
    dummy.position.set(x, GROUND_Y + 0.07 * scale, z);
    dummy.rotation.set((rng() - 0.5) * 0.2, rng() * Math.PI, (rng() - 0.5) * 0.2);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    grass.setMatrixAt(placed, dummy.matrix);
    color.setHSL(0.26 + rng() * 0.04, 0.34 + rng() * 0.16, 0.3 + rng() * 0.14);
    grass.setColorAt(placed, color);
    placed++;
  }
  grass.instanceMatrix.needsUpdate = true;
  group.add(grass);
}

// Опавшая листва и мелкие веточки — декор пола, без интерактива.
function addForestLitter(group) {
  const rng = makeRng(3301);
  const leafGeometry = new THREE.CircleGeometry(1, 6);
  const colors = [0xc77d6c, 0xd9a05b, 0x8a6f4d];
  const leaves = new THREE.InstancedMesh(leafGeometry, material(0xffffff), 90);
  leaves.castShadow = false;
  leaves.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < 90; i++) {
    const x = (rng() - 0.5) * 18.6;
    const z = (rng() - 0.5) * 14.2;
    const size = 0.04 + rng() * 0.06;
    dummy.position.set(x, GROUND_Y + 0.012, z);
    dummy.rotation.set(-Math.PI / 2, 0, rng() * Math.PI);
    dummy.scale.set(size, size * 0.7, 1);
    dummy.updateMatrix();
    leaves.setMatrixAt(i, dummy.matrix);
    color.set(colors[Math.floor(rng() * colors.length)]);
    leaves.setColorAt(i, color);
  }
  leaves.instanceMatrix.needsUpdate = true;
  group.add(leaves);
}

export function buildForest(scene) {
  const group = new THREE.Group();
  group.name = 'forest-clearing';
  const baseGeometry = new THREE.ExtrudeGeometry(roundedRectangle(20.5, 16, 0.7), {
    depth: 0.45, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.12, bevelThickness: 0.12,
  });
  const base = mesh(baseGeometry, material(0x7fa05a), { y: GROUND_Y - 0.12 });
  base.rotation.x = Math.PI / 2;
  group.add(base);
  addForestFloor(group);
  FOREST_TREES.forEach((tree, index) => {
    if (tree.kind === 'conifer') addConifer(group, tree, index);
    else addTree(group, tree, index);
  });
  addForestGrass(group);
  addForestLitter(group);
  const floor = mesh(new THREE.PlaneGeometry(200, 200), material(0xeef1e6), { y: -0.39 });
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  group.add(floor);
  scene.add(group);
  // Лес статичен: покачиваний нет, спокойный темп сохраняется.
  return { group, yard: buildYard(group, 'forest'), update() {} };
}

// Освобождение ресурсов окружения при смене арены (A10). Билдеры выше создают
// все геометрии/материалы группы заново на каждый вызов и не делят их с кешами
// букв (letter.js) и предметов (object-models.js, лесной кеш objects.js),
// поэтому обход группы освобождает только environment-owned ресурсы.
export function disposeEnvironment(group) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  group.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) {
      const surfaces = Array.isArray(object.material) ? object.material : [object.material];
      for (const surface of surfaces) materials.add(surface);
    }
    // instance-буферы InstancedMesh живут вне geometry и освобождаются отдельно.
    if (object.isInstancedMesh) object.dispose();
  });
  for (const surface of materials) {
    for (const value of Object.values(surface)) {
      if (value && value.isTexture) textures.add(value);
    }
    surface.dispose();
  }
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
}

export function setupLighting(scene, renderer) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const hemisphere = new THREE.HemisphereLight(0xeef5ff, 0x758154, 2.0);
  scene.add(hemisphere);
  const key = new THREE.DirectionalLight(0xfff4dc, 3.1);
  key.position.set(-9, 18, 11);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -15;
  key.shadow.camera.right = 15;
  key.shadow.camera.top = 15;
  key.shadow.camera.bottom = -15;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 55;
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.035;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xe4efff, 0.65);
  fill.position.set(10, 8, -9);
  scene.add(fill);
}
