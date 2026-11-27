// Процедурные low-poly модели объектов луга (этап Р3).
// Все объекты создаются кодом, без внешних ассетов. Геометрия и материалы
// переиспользуются через кеш; повторяющиеся элементы — InstancedMesh.
// Билдеры детерминированы: seed из каталога (или переданный), без несеянного Math.random.
import * as THREE from 'three';
import { LETTER_HEIGHT, OBJECT_PALETTE as P, getObject } from './object-catalog.js';
import { makeRng, material, mesh, mergeDirectMeshes } from './util.js';

const TAU = Math.PI * 2;

const geometryCache = new Map();
const materialCache = new Map();

function geo(key, make) {
  if (!geometryCache.has(key)) geometryCache.set(key, make());
  return geometryCache.get(key);
}

function surf(color, options = {}) {
  const key = `${color}:${JSON.stringify(options)}`;
  if (!materialCache.has(key)) materialCache.set(key, material(color, options));
  return materialCache.get(key);
}

const flat = { flatShading: true };

function instanced(geometry, surface, transforms, colors) {
  const object = new THREE.InstancedMesh(geometry, surface, transforms.length);
  const dummy = new THREE.Object3D();
  transforms.forEach((t, i) => {
    dummy.position.set(t.x || 0, t.y || 0, t.z || 0);
    dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
    dummy.scale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    dummy.updateMatrix();
    object.setMatrixAt(i, dummy.matrix);
    if (colors) object.setColorAt(i, colors[i]);
  });
  object.instanceMatrix.needsUpdate = true;
  if (object.instanceColor) object.instanceColor.needsUpdate = true;
  object.castShadow = true;
  object.receiveShadow = true;
  object.computeBoundingBox();
  return object;
}

function leafGeometry() {
  return geo('leaf', () => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(0.42, 0.35, 0, 1);
    shape.quadraticCurveTo(-0.42, 0.35, 0, 0);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false, curveSegments: 4 });
    geometry.computeVertexNormals();
    return geometry;
  });
}

function addStem(group, height, color = P.stem, radius = 0.03) {
  const stem = mesh(geo('stem', () => new THREE.CylinderGeometry(0.7, 1, 1, 6)), surf(color), {
    y: height / 2, sx: radius, sy: height, sz: radius,
  });
  group.add(stem);
  return stem;
}

function addLeaf(group, x, y, z, angle, size, color = P.leaf) {
  const leaf = mesh(leafGeometry(), surf(color), { x, y, z, sx: size, sy: size, sz: size });
  leaf.rotation.set(-Math.PI / 2.6, angle, 0);
  group.add(leaf);
  return leaf;
}

function addLeafPair(group, y, size, rng) {
  addLeaf(group, 0.05, y, 0.02, 0.4 + rng() * 0.2, size);
  addLeaf(group, -0.05, y, -0.02, Math.PI - 0.4 - rng() * 0.2, size);
}

// Приводит модель к единому масштабу каталога: высота = size.height * LETTER_HEIGHT,
// основание на y=0, центр пятна в x/z.
function finalize(group, entry) {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const scale = (entry.size.height * LETTER_HEIGHT) / (size.y || 1);
  group.scale.setScalar(scale);
  group.updateMatrixWorld(true);
  const scaled = new THREE.Box3().setFromObject(group);
  const center = scaled.getCenter(new THREE.Vector3());
  group.position.set(-center.x, -scaled.min.y, -center.z);
  group.updateMatrixWorld(true);
  return group;
}

function daisy(rng) {
  const group = new THREE.Group();
  addStem(group, 0.56);
  addLeafPair(group, 0.12, 0.22, rng);
  const petals = [];
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * TAU;
    petals.push({ x: Math.cos(angle) * 0.1, y: 0.6, z: Math.sin(angle) * 0.1, ry: -angle, sx: 0.12, sy: 0.035, sz: 0.07 });
  }
  group.add(instanced(geo('petal', () => new THREE.SphereGeometry(1, 8, 6)), surf(P.petalWhite), petals));
  group.add(mesh(geo('petal'), surf(P.yellow), { y: 0.61, sx: 0.08, sy: 0.05, sz: 0.08 }));
  return group;
}

function bellflower(rng) {
  const group = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.02, 0.4, 0),
    new THREE.Vector3(0.12, 0.62, 0), new THREE.Vector3(0.2, 0.66, 0),
  ]);
  group.add(mesh(new THREE.TubeGeometry(curve, 12, 0.024, 5, false), surf(P.stem)));
  addLeafPair(group, 0.1, 0.24, rng);
  const bellGeo = geo('bell', () => new THREE.ConeGeometry(0.09, 0.15, 7));
  const bell1 = mesh(bellGeo, surf(P.lilac, flat), { x: 0.2, y: 0.58, z: 0 });
  bell1.rotation.x = Math.PI;
  group.add(bell1);
  const bell2 = mesh(bellGeo, surf(P.lilac, flat), { x: 0.32, y: 0.4, z: 0.02, sx: 0.7, sy: 0.7, sz: 0.7 });
  bell2.rotation.x = Math.PI;
  group.add(bell2);
  return group;
}

function cloverFlower(rng) {
  const group = new THREE.Group();
  addStem(group, 0.34);
  const puffs = [];
  for (let i = 0; i < 14; i++) {
    const a = rng() * TAU;
    const r = 0.12 * Math.sqrt(rng());
    puffs.push({ x: Math.cos(a) * r, y: 0.4 + rng() * 0.08, z: Math.sin(a) * r, sx: 0.06, sy: 0.07, sz: 0.06 });
  }
  group.add(instanced(geo('petal'), surf(P.cloverPink), puffs));
  for (let i = 0; i < 3; i++) addLeaf(group, Math.cos(i / 3 * TAU) * 0.1, 0.06, Math.sin(i / 3 * TAU) * 0.1, i / 3 * TAU, 0.2, P.leaf);
  return group;
}

function buttercup(rng) {
  const group = new THREE.Group();
  addStem(group, 0.42);
  addLeafPair(group, 0.1, 0.2, rng);
  const petals = [];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * TAU;
    petals.push({ x: Math.cos(angle) * 0.09, y: 0.46, z: Math.sin(angle) * 0.09, ry: -angle, sx: 0.11, sy: 0.03, sz: 0.08 });
  }
  group.add(instanced(geo('petal'), surf(P.yellow), petals));
  group.add(mesh(geo('petal'), surf(P.mushroomOchre), { y: 0.47, sx: 0.05, sy: 0.04, sz: 0.05 }));
  group.add(mesh(geo('petal'), surf(P.yellow), { x: 0.14, y: 0.3, z: 0.02, sx: 0.05, sy: 0.05, sz: 0.05 }));
  return group;
}

function boulder(rng) {
  const group = new THREE.Group();
  const rock = mesh(geo('rock', () => new THREE.IcosahedronGeometry(1, 0)), surf(P.stoneGrey, flat), { y: 0.36, sx: 0.45, sy: 0.4, sz: 0.4 });
  rock.rotation.y = rng() * TAU;
  group.add(rock);
  return group;
}

function pebble(rng) {
  const group = new THREE.Group();
  const stone = mesh(geo('pebble', () => new THREE.SphereGeometry(1, 9, 7)), surf(P.stoneSage, flat), { y: 0.09, sx: 0.22, sy: 0.1, sz: 0.16 });
  stone.rotation.y = rng() * TAU;
  group.add(stone);
  return group;
}

function stoneCluster(rng) {
  const group = new THREE.Group();
  const rockGeo = geo('rock');
  const stones = [
    { x: -0.2, y: 0.12, z: 0.05, s: 0.16, c: P.stoneCream },
    { x: 0.05, y: 0.16, z: -0.08, s: 0.2, c: P.stoneGrey },
    { x: 0.24, y: 0.09, z: 0.08, s: 0.12, c: P.stoneSage },
  ];
  for (const s of stones) {
    const rock = mesh(rockGeo, surf(s.c, flat), { x: s.x, y: s.y, z: s.z, sx: s.s, sy: s.s * 0.85, sz: s.s });
    rock.rotation.y = rng() * TAU;
    group.add(rock);
  }
  return group;
}

function mossyStone(rng) {
  const group = new THREE.Group();
  const rock = mesh(geo('rock'), surf(P.stoneGrey, flat), { y: 0.16, sx: 0.28, sy: 0.2, sz: 0.24 });
  rock.rotation.y = rng() * TAU;
  group.add(rock);
  group.add(mesh(geo('pebble'), surf(P.moss, flat), { y: 0.3, sx: 0.24, sy: 0.08, sz: 0.2 }));
  return group;
}

function limestone(rng) {
  const group = new THREE.Group();
  const rock = mesh(geo('rock'), surf(P.limestone, flat), { y: 0.28, sx: 0.36, sy: 0.3, sz: 0.3 });
  rock.rotation.y = rng() * TAU;
  rock.rotation.z = 0.1;
  group.add(rock);
  return group;
}

function mushroom(capColor, height, capRadius) {
  const group = new THREE.Group();
  const stemH = height * 0.5;
  group.add(mesh(geo('mstem', () => new THREE.CylinderGeometry(0.16, 0.22, 1, 7)), surf(P.mushroomCream), { y: stemH / 2, sx: 0.5, sy: stemH, sz: 0.5 }));
  group.add(mesh(geo('cap', () => new THREE.SphereGeometry(1, 9, 5, 0, TAU, 0, Math.PI * 0.55)), surf(capColor, flat), { y: stemH, sx: capRadius, sy: capRadius * 0.75, sz: capRadius }));
  return group;
}

const mushroomCream = () => mushroom(P.mushroomCream, 0.45, 0.21);
const mushroomOchre = () => mushroom(P.mushroomOchre, 0.42, 0.2);
const mushroomTerracotta = () => mushroom(P.mushroomTerracotta, 0.4, 0.25);

function mushroomCluster(rng) {
  const group = new THREE.Group();
  const parts = [
    { make: mushroomCream, x: -0.14, z: 0.04, s: 0.8 },
    { make: mushroomOchre, x: 0.08, z: -0.06, s: 1 },
    { make: mushroomCream, x: 0.16, z: 0.1, s: 0.55 },
  ];
  for (const p of parts) {
    const m = p.make();
    m.position.set(p.x, 0, p.z);
    m.scale.setScalar(p.s);
    m.rotation.y = rng() * TAU;
    group.add(m);
  }
  return group;
}

function shrub(rng) {
  const group = new THREE.Group();
  const puffGeo = geo('puff', () => new THREE.SphereGeometry(1, 10, 8));
  const greens = [P.grass, P.leafLight, P.leafDark];
  const puffs = [
    [0, 0.5, 0, 0.42], [-0.3, 0.42, 0.05, 0.3], [0.3, 0.42, 0.06, 0.32],
    [-0.12, 0.72, 0, 0.3], [0.16, 0.7, -0.08, 0.28], [0.02, 0.45, 0.3, 0.28], [0.02, 0.46, -0.28, 0.26],
  ];
  puffs.forEach(([x, y, z, s], i) => {
    const puff = mesh(puffGeo, surf(greens[i % greens.length], { roughness: 0.95 }), { x, y, z, sx: s, sy: s, sz: s });
    puff.rotation.y = rng() * TAU;
    group.add(puff);
  });
  mergeDirectMeshes(group, surf(P.grass, { roughness: 0.95 }));
  return group;
}

function fern(rng) {
  const group = new THREE.Group();
  const pinnae = [];
  const fronds = 5;
  for (let f = 0; f < fronds; f++) {
    const angle = (f / fronds) * TAU + rng() * 0.3;
    const lean = 0.5 + rng() * 0.2;
    for (let i = 0; i < 7; i++) {
      const t = i / 7;
      const r = t * 0.3;
      const y = 0.1 + t * 0.45;
      const side = i % 2 ? 1 : -1;
      pinnae.push({
        x: Math.cos(angle) * r + Math.cos(angle + Math.PI / 2) * side * 0.06,
        y, z: Math.sin(angle) * r + Math.sin(angle + Math.PI / 2) * side * 0.06,
        ry: -angle, rz: side * lean, sx: 0.12 * (1 - t * 0.5), sy: 0.02, sz: 0.05,
      });
    }
  }
  group.add(instanced(leafGeometry(), surf(P.leaf), pinnae));
  return group;
}

function broadLeaves(rng) {
  const group = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * TAU + rng() * 0.2;
    const leaf = mesh(leafGeometry(), surf(i % 2 ? P.leafLight : P.leaf), {
      x: Math.cos(angle) * 0.1, y: 0.05, z: Math.sin(angle) * 0.1, sx: 0.28, sy: 0.28, sz: 0.28,
    });
    leaf.rotation.set(-Math.PI / 3, -angle + Math.PI / 2, 0);
    group.add(leaf);
  }
  return group;
}

function grasses(rng) {
  const group = new THREE.Group();
  const blades = [];
  const colors = [];
  const color = new THREE.Color();
  for (let i = 0; i < 22; i++) {
    const angle = rng() * TAU;
    const r = rng() * 0.16;
    const h = 0.3 + rng() * 0.3;
    blades.push({ x: Math.cos(angle) * r, y: h / 2, z: Math.sin(angle) * r, rz: (rng() - 0.5) * 0.4, rx: (rng() - 0.5) * 0.4, sx: 1, sy: h / 0.22, sz: 1 });
    color.setHSL(0.24 + rng() * 0.04, 0.4, 0.35 + rng() * 0.15);
    colors.push(color.clone());
  }
  group.add(instanced(geo('blade', () => new THREE.ConeGeometry(0.026, 0.22, 3)), surf(0xffffff), blades, colors));
  for (let i = 0; i < 3; i++) {
    const angle = rng() * TAU;
    const x = Math.cos(angle) * 0.1;
    const z = Math.sin(angle) * 0.1;
    group.add(mesh(geo('stem'), surf(P.leafLight), { x, y: 0.3, z, sx: 0.012, sy: 0.6, sz: 0.012 }));
    group.add(mesh(geo('petal'), surf(P.path), { x, y: 0.62, z, sx: 0.03, sy: 0.07, sz: 0.03 }));
  }
  return group;
}

function cloverMat(rng) {
  const group = new THREE.Group();
  const leaflets = [];
  const colors = [];
  const color = new THREE.Color();
  const greens = [P.leafDark, P.leaf, P.grass];
  for (let c = 0; c < 12; c++) {
    const cx = (rng() - 0.5) * 0.5;
    const cz = (rng() - 0.5) * 0.35;
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * TAU + rng() * 0.4;
      leaflets.push({ x: cx + Math.cos(angle) * 0.05, y: 0.05 + rng() * 0.04, z: cz + Math.sin(angle) * 0.05, ry: -angle, sx: 0.07, sy: 0.03, sz: 0.06 });
      color.set(greens[Math.floor(rng() * greens.length)]);
      colors.push(color.clone());
    }
  }
  group.add(instanced(geo('petal'), surf(0xffffff), leaflets, colors));
  return group;
}

const BUILDERS = {
  daisy, bellflower, 'clover-flower': cloverFlower, buttercup,
  boulder, pebble, 'stone-cluster': stoneCluster, 'mossy-stone': mossyStone, limestone,
  'mushroom-cream': mushroomCream, 'mushroom-ochre': mushroomOchre, 'mushroom-terracotta': mushroomTerracotta, 'mushroom-cluster': mushroomCluster,
  shrub, fern, 'broad-leaves': broadLeaves, grasses, 'clover-mat': cloverMat,
};

export function createObjectMesh(variantId, { seed } = {}) {
  const entry = getObject(variantId);
  if (!entry) throw new Error(`Неизвестный вариант объекта: ${variantId}`);
  const builder = BUILDERS[entry.id];
  const rng = makeRng(seed ?? entry.seed);
  const group = builder(rng);
  group.name = `object-${entry.id}`;
  group.userData.object = { id: entry.id, group: entry.group, variant: entry.variant };
  return finalize(group, entry);
}

export function objectBounds(variantId, options) {
  const group = createObjectMesh(variantId, options);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  return { width: size.x, height: size.y, depth: size.z, minY: box.min.y };
}
