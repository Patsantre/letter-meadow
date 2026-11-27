import { YARD_LAYOUTS } from './yard-places.js';
// Интеграция объектов луга (этап Р3b): начальная расстановка, отклики, укрытие
// за кустом и обход крупных препятствий гуляющими буквами.
// Чистые правила размещения/обхода/укрытия отделены от Three.js-обёртки, поэтому
// unit-тесты проверяют их без рендера и WebGL. Геометрия и материалы моделей
// переиспользуются через кеш object-models.js (T5).
import * as THREE from 'three';
import { COLORS, GROUND_Y, riverX } from './config.js';
import { pathX } from './meadow.js';
import { SEA_OBJECT_HALF, inSea, seaX } from './beach.js';
import { FIELD_BOUNDS, OPEN_CENTER, getArena } from './arenas.js';
import { LETTER_HEIGHT, OBJECT_PALETTE, getObject } from './object-catalog.js';
import { createObjectMesh } from './object-models.js';
import { clamp, makeRng, material, mergeDirectMeshes, mesh } from './util.js';

// FIELD_BOUNDS и OPEN_CENTER теперь общие для арен (источник — arenas.js);
// реэкспорт сохраняет прежние импорты из objects.js/state.js.
export { FIELD_BOUNDS, OPEN_CENTER };

const TAU = Math.PI * 2;

// Бюджет сцены: предметов не больше лимита, одновременных покачиваний — тоже.
export const MAX_SCENE_OBJECTS = 40;
export const MAX_ACTIVE_SWAY = 6;

const RIVER_HALF = 0.95;
const PATH_HALF = 0.85;

export const footprintRadius = (entry) => entry.size.width * LETTER_HEIGHT * 0.5;
export const obstacleRadius = (entry) => footprintRadius(entry) + 0.18;
export const shelterRadius = (entry) => footprintRadius(entry) + 0.35;

export const inRiver = (x, z) => Math.abs(x - riverX(z)) < RIVER_HALF;
export const inPath = (x, z) => Math.abs(x - pathX(z)) < PATH_HALF;
export const inOpenCenter = (x, z, extra = 0) => Math.hypot(x - OPEN_CENTER.x, z - OPEN_CENTER.z) < OPEN_CENTER.radius + extra;

// Предмет ставится вне зон арены (река/дорожка у луга) и открытого центра,
// с зазором до соседей. Арена по умолчанию — луг, поэтому прежнее поведение
// и вызовы с четырьмя аргументами сохраняются.
export function canPlaceAt(entry, x, z, existing = [], arena = getArena('meadow')) {
  if (Math.abs(x) > FIELD_BOUNDS.x || Math.abs(z) > FIELD_BOUNDS.z) return false;
  if (arena.zones.river && inRiver(x, z)) return false;
  if (arena.zones.path && inPath(x, z)) return false;
  if (arena.zones.sea && inSea(x, z)) return false;
  const radius = footprintRadius(entry);
  if (YARD_LAYOUTS[arena.id].placeAt(x, z, radius)) return false;
  const center = arena.openCenter || OPEN_CENTER;
  if (Math.hypot(x - center.x, z - center.z) < center.radius + radius + 0.2) return false;
  for (const other of existing) {
    const otherEntry = resolveObject(other.variant);
    if (!otherEntry) continue;
    const gap = radius + footprintRadius(otherEntry)
      + Math.max(entry.placement.spacing, otherEntry.placement.spacing) * LETTER_HEIGHT * 0.5;
    if (Math.hypot(x - other.x, z - other.z) < gap) return false;
  }
  return true;
}

// Перенос предмета ограничен полем; реку (только у луга) предмет не пересекает.
export function clampObjectPosition(x, z, arena = getArena('meadow')) {
  let cx = clamp(x, -FIELD_BOUNDS.x, FIELD_BOUNDS.x);
  const cz = clamp(z, -FIELD_BOUNDS.z, FIELD_BOUNDS.z);
  if (arena.zones.river && inRiver(cx, cz)) {
    const bank = riverX(cz);
    cx = clamp(cx < bank ? bank - RIVER_HALF : bank + RIVER_HALF, -FIELD_BOUNDS.x, FIELD_BOUNDS.x);
  }
  // Море слева: предмет из воды выталкивается на песок к кромке.
  if (arena.zones.sea && inSea(cx, cz)) {
    cx = clamp(seaX(cz) + SEA_OBJECT_HALF, -FIELD_BOUNDS.x, FIELD_BOUNDS.x);
  }
  return { x: cx, z: cz };
}

// Начальная расстановка: представители всех четырёх групп по краям луга,
// центр и передний план (жесты камеры по пустому полю) остаются открытыми.
// Кандидаты детерминированы; нарушающие правила размещения отсеиваются,
// поэтому расстановка всегда корректна.
const INITIAL_CANDIDATES = [
  { variant: 'daisy', x: -7.6, z: -2.2, heading: 0.4 },
  { variant: 'daisy', x: -7.2, z: -1.6, heading: 1.7 },
  { variant: 'bellflower', x: 6.4, z: -3.4, heading: 2.2 },
  { variant: 'clover-flower', x: -7.8, z: 2.6, heading: 0.9 },
  { variant: 'buttercup', x: 6.6, z: 2.6, heading: 1.3 },
  { variant: 'boulder', x: -8.0, z: 0.4, heading: 0.6 },
  { variant: 'pebble', x: -4.6, z: 6.3, heading: 0.2 },
  { variant: 'pebble', x: -4.0, z: 6.5, heading: 1.1 },
  { variant: 'stone-cluster', x: 6.6, z: 0.6, heading: 0.8 },
  { variant: 'mossy-stone', x: -2.6, z: -5.8, heading: 2.4 },
  { variant: 'limestone', x: 7.6, z: -1.4, heading: 1.9 },
  { variant: 'mushroom-cream', x: -7.4, z: 3.4, heading: 0.5 },
  { variant: 'mushroom-ochre', x: 6.0, z: 3.6, heading: 2.8 },
  { variant: 'mushroom-terracotta', x: 2.2, z: -5.9, heading: 1.4 },
  { variant: 'mushroom-cluster', x: -3.2, z: 5.9, heading: 0.7 },
  { variant: 'shrub', x: -6.9, z: -3.6, heading: 0.3 },
  { variant: 'fern', x: 7.4, z: 1.6, heading: 1.6 },
  { variant: 'broad-leaves', x: 6.3, z: 5.6, heading: 2.1 },
  { variant: 'grasses', x: -1.4, z: -6.0, heading: 0.9 },
  { variant: 'clover-mat', x: -6.6, z: 5.6, heading: 1.2 },
];

export function planInitialObjects(limit = MAX_SCENE_OBJECTS, arenaId = 'meadow') {
  const arena = getArena(arenaId);
  const candidates = arenaId === 'meadow' ? INITIAL_CANDIDATES : (arena.initialCandidates || []);
  const records = [];
  let id = 1;
  for (const candidate of candidates) {
    if (records.length >= limit) break;
    const entry = resolveObject(candidate.variant);
    if (!entry || !canPlaceAt(entry, candidate.x, candidate.z, records, arena)) continue;
    records.push({
      id: id++,
      variant: candidate.variant,
      x: candidate.x,
      z: candidate.z,
      heading: candidate.heading,
      seed: entry.seed,
    });
  }
  return records;
}

// Крупные препятствия (валун, известняк, куст) как круги обхода.
export function obstaclesFromObjects(objects) {
  const obstacles = [];
  for (const object of objects) {
    const entry = resolveObject(object.variant);
    if (entry?.placement.obstacle) {
      obstacles.push({ x: object.x, z: object.z, radius: obstacleRadius(entry) });
    }
  }
  return obstacles;
}

// Выталкивание точки из круга препятствия по радиусу (обход, а не проход сквозь).
export function deflectAroundObstacles(x, z, radius, obstacles) {
  let px = x;
  let pz = z;
  let moved = false;
  for (const obstacle of obstacles) {
    const minimum = radius + obstacle.radius;
    let dx = px - obstacle.x;
    let dz = pz - obstacle.z;
    let distance = Math.hypot(dx, dz);
    if (distance >= minimum) continue;
    if (distance < 0.0001) {
      const angle = (obstacle.x * 0.73 + obstacle.z * 1.17) % TAU;
      dx = Math.cos(angle);
      dz = Math.sin(angle);
      distance = 1;
    } else {
      dx /= distance;
      dz /= distance;
    }
    px = obstacle.x + dx * minimum;
    pz = obstacle.z + dz * minimum;
    moved = true;
  }
  return { x: px, z: pz, moved };
}

function canAvoid(letter) {
  return letter.motion === 'walk' && !letter.pinned && !letter.isDragged && !letter.inWord && !letter.wordTransition;
}

// Обход препятствий гуляющими буквами. Закреплённые, переносимые и участники
// сборки не трогаются — композиции ребёнка сохраняются. Возвращает правки id→x/z.
export function resolveObstacleAvoidance(letters, obstacles) {
  const corrections = new Map();
  if (!obstacles.length) return corrections;
  for (const letter of letters) {
    if (!canAvoid(letter)) continue;
    const result = deflectAroundObstacles(letter.x, letter.z, letter.radius, obstacles);
    if (result.moved) corrections.set(letter.id, { x: result.x, z: result.z });
  }
  return corrections;
}

// Кусты, дающие букве укрытие в своей тени (буква остаётся доступной для выбора).
export function shelteringObjectIds(x, z, objects) {
  const ids = [];
  for (const object of objects) {
    const entry = resolveObject(object.variant);
    if (entry?.response !== 'shelter') continue;
    if (Math.hypot(x - object.x, z - object.z) < shelterRadius(entry)) ids.push(object.id);
  }
  return ids;
}

export const canTriggerSway = (activeCount, limit = MAX_ACTIVE_SWAY) => activeCount < limit;

// Затухающее покачивание цветка/травы при касании.
export function swayAngle(progress) {
  const p = clamp(progress, 0, 1);
  return Math.sin(p * Math.PI * 3) * 0.16 * (1 - p);
}

// object-models.js (T5, заморожен) в части билдеров берёт геометрию из кеша без
// функции-создателя (geo('stem'), geo('petal'), geo('rock'), geo('pebble')),
// рассчитывая, что ключи уже заполнены раньше. Луг заполняет их ромашкой/валуном,
// но лесная арена может строиться первой (после перезапуска) — тогда кеш пуст.
// Прогреваем кеш через публичный createObjectMesh один раз, чтобы порядок арен
// и расстановки не влиял на сборку моделей.
let baseObjectCacheWarmed = false;
function ensureBaseObjectCache() {
  if (baseObjectCacheWarmed) return;
  createObjectMesh('daisy');
  createObjectMesh('boulder');
  createObjectMesh('pebble');
  baseObjectCacheWarmed = true;
}

// Ресурсы модели делятся на разделяемый кеш (T5/лесной) и собственные ресурсы
// экземпляра: mergeDirectMeshes создаёт новую геометрию на каждый вызов, а
// shelter клонирует материалы. Кеш заморожен и не экспортирует свой состав,
// поэтому общее определяется сравнением двух сборок одного варианта:
// совпадающее по идентичности — кеш (не освобождать), уникальное — своё.
const sharedModelResources = new Map();

function modelResourceSet(root) {
  const set = new Set();
  root.traverse((child) => {
    if (child.geometry) set.add(child.geometry);
    if (child.material) {
      const surfaces = Array.isArray(child.material) ? child.material : [child.material];
      for (const surface of surfaces) set.add(surface);
    }
  });
  return set;
}

function sharedResourcesFor(variantId, seed) {
  let shared = sharedModelResources.get(variantId);
  if (shared) return shared;
  const create = isForestVariant(variantId) ? createForestObjectMesh
    : isBeachVariant(variantId) ? createBeachObjectMesh
      : isSnowVariant(variantId) ? createSnowObjectMesh
        : createObjectMesh;
  const first = modelResourceSet(create(variantId, { seed }));
  const second = modelResourceSet(create(variantId, { seed }));
  shared = new Set();
  for (const resource of first) if (second.has(resource)) shared.add(resource);
  sharedModelResources.set(variantId, shared);
  return shared;
}

// Живой предмет на лугу. Обёртка над процедурной моделью T5: место и поворот
// хранятся здесь, покачивание и прозрачность укрытия — тоже, без правки кеша.
export class MeadowObject {
  constructor(record, id = record.id) {
    ensureBaseObjectCache();
    this.id = id;
    this.variant = record.variant;
    this.entry = resolveObject(record.variant);
    this.seed = record.seed ?? this.entry.seed;
    this.heading = record.heading || 0;
    this.isDragged = false;
    this.swayState = null;
    this.sheltered = false;
    this.materials = [];

    this.root = new THREE.Group();
    this.root.name = `object-${this.variant}-${id}`;
    this.root.position.set(record.x, GROUND_Y, record.z);
    this.root.rotation.y = this.heading;
    this.root.userData.object = this;
    // Тематические варианты (лес/берег/снег) строятся своими билдерами,
    // базовые — кешем T5; масштаб единый.
    this.model = isForestVariant(this.variant)
      ? createForestObjectMesh(this.variant, { seed: this.seed })
      : isBeachVariant(this.variant)
        ? createBeachObjectMesh(this.variant, { seed: this.seed })
        : isSnowVariant(this.variant)
          ? createSnowObjectMesh(this.variant, { seed: this.seed })
          : createObjectMesh(this.variant, { seed: this.seed });
    // createObjectMesh кладёт в userData.object метаданные каталога; для выбора
    // и переноса нужен живой экземпляр, иначе луч вернёт метаданные без movable.
    this.model.userData.object = this;
    this.root.add(this.model);

    // Собственные ресурсы экземпляра (вне разделяемого кеша): их освобождает
    // dispose() при безвозвратном удалении предмета, кеш не затрагивается.
    const shared = sharedResourcesFor(this.variant, this.seed);
    this.ownedGeometries = new Set();
    this.ownedMaterials = new Set();
    this.instancedMeshes = [];
    this.model.traverse((child) => {
      if (child.isInstancedMesh) this.instancedMeshes.push(child);
      if (child.geometry && !shared.has(child.geometry)) this.ownedGeometries.add(child.geometry);
      if (child.material) {
        const surfaces = Array.isArray(child.material) ? child.material : [child.material];
        for (const surface of surfaces) if (!shared.has(surface)) this.ownedMaterials.add(surface);
      }
    });

    // Укрытие требует собственной прозрачности у куста: материалы клонируются
    // только для shelter-вариантов, геометрия остаётся общей из кеша T5.
    if (this.entry.response === 'shelter') {
      this.model.traverse((child) => {
        if (child.isMesh) {
          child.material = child.material.clone();
          this.materials.push(child.material);
          this.ownedMaterials.add(child.material);
        }
      });
    }
  }

  // Освобождение только собственных ресурсов экземпляра: instance-буферы,
  // геометрии слияния и клоны материалов укрытия. Разделяемый кеш T5/лесной
  // и ресурсы букв не трогаются — они живут дольше отдельного предмета.
  dispose() {
    for (const instanced of this.instancedMeshes) instanced.dispose();
    for (const geometry of this.ownedGeometries) geometry.dispose();
    for (const surface of this.ownedMaterials) surface.dispose();
  }

  get response() { return this.entry.response; }
  get movable() { return this.entry.movable; }
  get group() { return this.entry.group; }
  get platform() { return Boolean(this.entry.platform); }
  get platformHeight() { return platformTopHeight(this.entry); }

  setPosition(x, z) {
    this.root.position.x = x;
    this.root.position.z = z;
  }

  rotate() {
    this.heading += Math.PI / 4;
    this.root.rotation.y = this.heading;
  }

  poke(now, hold = false) {
    if (this.entry.response !== 'sway') return false;
    this.swayState = { start: hold ? now - 0.45 : now, duration: 0.9 };
    return true;
  }

  setSheltered(value) {
    if (this.sheltered === value) return;
    this.sheltered = value;
    for (const surface of this.materials) {
      surface.transparent = value;
      surface.opacity = value ? 0.45 : 1;
      surface.needsUpdate = true;
    }
  }

  update(now) {
    if (!this.swayState) {
      this.model.rotation.z = 0;
      this.model.rotation.x = 0;
      return false;
    }
    const progress = (now - this.swayState.start) / this.swayState.duration;
    if (progress >= 1) {
      this.swayState = null;
      this.model.rotation.z = 0;
      this.model.rotation.x = 0;
      return false;
    }
    const angle = swayAngle(Math.max(0, progress));
    this.model.rotation.z = angle;
    this.model.rotation.x = angle * 0.5;
    return true;
  }

  capture() {
    return {
      id: this.id,
      variant: this.variant,
      x: this.root.position.x,
      z: this.root.position.z,
      heading: this.root.rotation.y,
      seed: this.seed,
    };
  }
}

// --- Лесной тематический набор (Р4) ---
// Дополнение к общему каталогу T5, который заморожен (ровно 18 вариантов).
// Лесные варианты живут здесь и резолвятся вместе с базовыми через resolveObject;
// масштаб, палитра и стиль единые с лугом. Пни — площадки для букв (platform).
export const FOREST_CATALOG = [
  {
    id: 'stump', group: 'forest-wood', variant: 'Пень', theme: 'forest',
    size: { height: 0.42, width: 0.72 }, movable: true, response: 'decor', platform: true,
    placement: { cluster: [1, 3], spacing: 0.5, avoid: ['river', 'path'], obstacle: false },
    seed: 201,
  },
  {
    id: 'stump-wide', group: 'forest-wood', variant: 'Широкий пень', theme: 'forest',
    size: { height: 0.5, width: 1.05 }, movable: true, response: 'decor', platform: true,
    placement: { cluster: [1, 2], spacing: 0.6, avoid: ['river', 'path'], obstacle: false },
    seed: 202,
  },
  {
    id: 'log', group: 'forest-wood', variant: 'Бревно', theme: 'forest',
    size: { height: 0.34, width: 1.15 }, movable: true, response: 'decor',
    placement: { cluster: [1, 2], spacing: 0.5, avoid: ['river', 'path'], obstacle: false },
    seed: 203,
  },
  {
    id: 'pinecone', group: 'forest-floor', variant: 'Шишка', theme: 'forest',
    size: { height: 0.3, width: 0.3 }, movable: true, response: 'decor',
    placement: { cluster: [2, 6], spacing: 0.2, avoid: ['river', 'path'], obstacle: false },
    seed: 204,
  },
  {
    id: 'pinecone-cluster', group: 'forest-floor', variant: 'Группа шишек', theme: 'forest',
    size: { height: 0.3, width: 0.6 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.3, avoid: ['river', 'path'], obstacle: false },
    seed: 205,
  },
  {
    id: 'forest-bush', group: 'forest-plants', variant: 'Лесной куст', theme: 'forest',
    size: { height: 1.05, width: 1.0 }, movable: false, response: 'shelter',
    placement: { cluster: [1, 2], spacing: 0.7, avoid: ['river', 'path'], obstacle: true },
    seed: 206,
  },
  {
    id: 'moss-mound', group: 'forest-plants', variant: 'Моховая кочка', theme: 'forest',
    size: { height: 0.24, width: 0.62 }, movable: true, response: 'decor',
    placement: { cluster: [1, 4], spacing: 0.3, avoid: ['river', 'path'], obstacle: false },
    seed: 207,
  },
];

const FOREST_BY_ID = new Map(FOREST_CATALOG.map((entry) => [entry.id, entry]));

// Единый резолвер: базовый каталог T5 + лесное, береговое и снежное дополнения.
// Им пользуются state.js (разбор сохранения), объекты и полка, чтобы варианты
// любой арены проходили одинаковую проверку и масштаб.
export function resolveObject(variantId) {
  return getObject(variantId) || FOREST_BY_ID.get(variantId) || BEACH_BY_ID.get(variantId) || SNOW_BY_ID.get(variantId);
}

export function isForestVariant(variantId) {
  return FOREST_BY_ID.has(variantId);
}

export function isBeachVariant(variantId) {
  return BEACH_BY_ID.has(variantId);
}

export function isSnowVariant(variantId) {
  return SNOW_BY_ID.has(variantId);
}

// Площадка-пень: высота верха над землёй и радиус, в котором буква стоит сверху.
export const platformTopHeight = (entry) => (entry?.platform ? entry.size.height * LETTER_HEIGHT : 0);
export const platformRadius = (entry) => (entry?.platform ? entry.size.width * LETTER_HEIGHT * 0.5 * 0.82 : 0);

// Ближайшая площадка под точкой (или null). Буква над пнём стоит на его верху.
export function platformAt(x, z, objects) {
  let best = null;
  for (const object of objects) {
    const entry = resolveObject(object.variant);
    if (!entry?.platform) continue;
    const radius = platformRadius(entry);
    if (Math.hypot(x - object.x, z - object.z) > radius) continue;
    const height = platformTopHeight(entry);
    if (!best || height > best.height) best = { id: object.id, x: object.x, z: object.z, height, radius };
  }
  return best;
}

export function letterPlatformHeight(x, z, objects) {
  return platformAt(x, z, objects)?.height ?? 0;
}

// --- Процедурные модели лесных предметов (детерминированы, кеш геометрии) ---
const P = OBJECT_PALETTE;
const forestGeometryCache = new Map();
const forestMaterialCache = new Map();
const flat = { flatShading: true };

function fgeo(key, make) {
  if (!forestGeometryCache.has(key)) forestGeometryCache.set(key, make());
  return forestGeometryCache.get(key);
}

function fsurf(color, options = {}) {
  const key = `${color}:${JSON.stringify(options)}`;
  if (!forestMaterialCache.has(key)) forestMaterialCache.set(key, material(color, options));
  return forestMaterialCache.get(key);
}

function finstanced(geometry, surface, transforms) {
  const object = new THREE.InstancedMesh(geometry, surface, transforms.length);
  const dummy = new THREE.Object3D();
  transforms.forEach((t, i) => {
    dummy.position.set(t.x || 0, t.y || 0, t.z || 0);
    dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
    dummy.scale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
    dummy.updateMatrix();
    object.setMatrixAt(i, dummy.matrix);
  });
  object.instanceMatrix.needsUpdate = true;
  object.castShadow = true;
  object.receiveShadow = true;
  return object;
}

// Единый масштаб каталога: высота = size.height * LETTER_HEIGHT, основание на y=0.
function ffinalize(group, entry) {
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

function stumpModel(rng, radius, height) {
  const group = new THREE.Group();
  const trunk = mesh(fgeo(`stump-trunk-${radius}`, () => new THREE.CylinderGeometry(radius * 0.92, radius, height, 10)), fsurf(COLORS.trunk, flat), { y: height / 2 });
  trunk.rotation.y = rng() * TAU;
  group.add(trunk);
  group.add(mesh(fgeo(`stump-top-${radius}`, () => new THREE.CylinderGeometry(radius * 0.94, radius * 0.94, 0.05, 10)), fsurf(P.stoneCream, flat), { y: height }));
  group.add(mesh(fgeo(`stump-ring-${radius}`, () => new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, 0.052, 10)), fsurf(P.limestone, flat), { y: height + 0.002 }));
  const roots = [];
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * TAU + rng() * 0.4;
    roots.push({ x: Math.cos(angle) * radius * 0.9, y: 0.05, z: Math.sin(angle) * radius * 0.9, ry: -angle, sx: radius * 0.3, sy: 0.1, sz: radius * 0.22 });
  }
  group.add(finstanced(fgeo('stump-root', () => new THREE.SphereGeometry(1, 7, 5)), fsurf(COLORS.trunk, flat), roots));
  return group;
}

const stump = (rng) => stumpModel(rng, 0.34, 0.42);
const stumpWide = (rng) => stumpModel(rng, 0.5, 0.5);

function logModel(rng) {
  const group = new THREE.Group();
  const body = mesh(fgeo('log-body', () => new THREE.CylinderGeometry(0.16, 0.17, 1.05, 9)), fsurf(COLORS.trunk, flat), { y: 0.17 });
  body.rotation.z = Math.PI / 2;
  body.rotation.y = rng() * 0.2;
  group.add(body);
  for (const side of [-1, 1]) {
    const end = mesh(fgeo('log-end', () => new THREE.CylinderGeometry(0.16, 0.16, 0.03, 9)), fsurf(P.stoneCream, flat), { x: side * 0.53, y: 0.17 });
    end.rotation.z = Math.PI / 2;
    group.add(end);
  }
  const stub = mesh(fgeo('log-stub', () => new THREE.CylinderGeometry(0.04, 0.05, 0.18, 6)), fsurf(COLORS.trunk, flat), { x: 0.2, y: 0.3 });
  stub.rotation.z = -0.5;
  group.add(stub);
  return group;
}

function pineconeModel(rng) {
  const group = new THREE.Group();
  const body = mesh(fgeo('cone-body', () => new THREE.SphereGeometry(1, 8, 6)), fsurf(0x8a6f4d, flat), { y: 0.15, sx: 0.12, sy: 0.16, sz: 0.12 });
  body.rotation.y = rng() * TAU;
  group.add(body);
  const scales = [];
  for (let i = 0; i < 16; i++) {
    const angle = rng() * TAU;
    const y = 0.05 + rng() * 0.22;
    const r = 0.11 * (1 - Math.abs(y - 0.15) / 0.2);
    scales.push({ x: Math.cos(angle) * r, y, z: Math.sin(angle) * r, ry: -angle, sx: 0.05, sy: 0.035, sz: 0.05 });
  }
  group.add(finstanced(fgeo('cone-scale', () => new THREE.SphereGeometry(1, 6, 4)), fsurf(COLORS.trunk, flat), scales));
  return group;
}

function pineconeCluster(rng) {
  const group = new THREE.Group();
  const parts = [[-0.13, 0.04, 0.9], [0.06, -0.06, 1], [0.16, 0.08, 0.7]];
  for (const [x, z, s] of parts) {
    const cone = pineconeModel(rng);
    cone.position.set(x, 0, z);
    cone.scale.setScalar(s);
    cone.rotation.y = rng() * TAU;
    group.add(cone);
  }
  return group;
}

function forestBush(rng) {
  const group = new THREE.Group();
  const puffGeo = fgeo('forest-puff', () => new THREE.SphereGeometry(1, 10, 8));
  const greens = [P.forest, P.conifer, P.leafDark];
  const puffs = [
    [0, 0.5, 0, 0.42], [-0.3, 0.42, 0.05, 0.3], [0.3, 0.42, 0.06, 0.32],
    [-0.12, 0.72, 0, 0.3], [0.16, 0.7, -0.08, 0.28], [0.02, 0.45, 0.3, 0.28], [0.02, 0.46, -0.28, 0.26],
  ];
  puffs.forEach(([x, y, z, s], i) => {
    const puff = mesh(puffGeo, fsurf(greens[i % greens.length], { roughness: 0.95 }), { x, y, z, sx: s, sy: s, sz: s });
    puff.rotation.y = rng() * TAU;
    group.add(puff);
  });
  mergeDirectMeshes(group, fsurf(P.forest, { roughness: 0.95 }));
  return group;
}

function mossMound(rng) {
  const group = new THREE.Group();
  const mound = mesh(fgeo('moss-mound', () => new THREE.SphereGeometry(1, 10, 7)), fsurf(P.moss, flat), { y: 0.08, sx: 0.3, sy: 0.12, sz: 0.24 });
  mound.rotation.y = rng() * TAU;
  group.add(mound);
  const blades = [];
  for (let i = 0; i < 8; i++) {
    const angle = rng() * TAU;
    const r = rng() * 0.2;
    blades.push({ x: Math.cos(angle) * r, y: 0.16, z: Math.sin(angle) * r, rz: (rng() - 0.5) * 0.4, sx: 1, sy: 0.5 + rng() * 0.5, sz: 1 });
  }
  group.add(finstanced(fgeo('moss-blade', () => new THREE.ConeGeometry(0.02, 0.12, 3)), fsurf(P.leafDark), blades));
  return group;
}

const FOREST_BUILDERS = {
  stump, 'stump-wide': stumpWide, log: logModel, pinecone: pineconeModel,
  'pinecone-cluster': pineconeCluster, 'forest-bush': forestBush, 'moss-mound': mossMound,
};

export function createForestObjectMesh(variantId, { seed } = {}) {
  const entry = FOREST_BY_ID.get(variantId);
  if (!entry) throw new Error(`Неизвестный лесной вариант: ${variantId}`);
  const rng = makeRng(seed ?? entry.seed);
  const group = FOREST_BUILDERS[entry.id](rng);
  group.name = `object-${entry.id}`;
  group.userData.object = { id: entry.id, group: entry.group, variant: entry.variant };
  return ffinalize(group, entry);
}

export function forestObjectBounds(variantId, options) {
  const group = createForestObjectMesh(variantId, options);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  return { width: size.x, height: size.y, depth: size.z, minY: box.min.y };
}

// --- Тематический набор песчаного берега (Р4/C1) ---
// Дополнение к замороженному каталогу T5, как и лесной набор: ракушки, галька,
// коряги, песчаные ряби и морская звезда. Масштаб, палитра и стиль единые.
// Крупный береговой камень — препятствие для гуляющих букв, остальные предметы
// можно переносить и выкладывать узоры.
export const BEACH_CATALOG = [
  {
    id: 'shell-scallop', group: 'beach-shells', variant: 'Ракушка-гребешок', theme: 'beach',
    size: { height: 0.12, width: 0.42 }, movable: true, response: 'decor',
    placement: { cluster: [2, 6], spacing: 0.2, avoid: ['sea'], obstacle: false },
    seed: 301,
  },
  {
    id: 'shell-spiral', group: 'beach-shells', variant: 'Ракушка-улитка', theme: 'beach',
    size: { height: 0.24, width: 0.3 }, movable: true, response: 'decor',
    placement: { cluster: [1, 4], spacing: 0.22, avoid: ['sea'], obstacle: false },
    seed: 302,
  },
  {
    id: 'shell-cluster', group: 'beach-shells', variant: 'Группа ракушек', theme: 'beach',
    size: { height: 0.14, width: 0.52 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.3, avoid: ['sea'], obstacle: false },
    seed: 303,
  },
  {
    id: 'starfish', group: 'beach-shells', variant: 'Морская звезда', theme: 'beach',
    size: { height: 0.08, width: 0.5 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.28, avoid: ['sea'], obstacle: false },
    seed: 304,
  },
  {
    id: 'beach-pebble', group: 'beach-stones', variant: 'Галька берега', theme: 'beach',
    size: { height: 0.12, width: 0.47 }, movable: true, response: 'decor',
    placement: { cluster: [3, 8], spacing: 0.18, avoid: ['sea'], obstacle: false },
    seed: 305,
  },
  {
    id: 'beach-rock', group: 'beach-stones', variant: 'Камень берега', theme: 'beach',
    size: { height: 0.5, width: 0.95 }, movable: false, response: 'decor',
    placement: { cluster: [1, 1], spacing: 0.6, avoid: ['sea'], obstacle: true },
    seed: 306,
  },
  {
    id: 'driftwood', group: 'beach-wood', variant: 'Коряга', theme: 'beach',
    size: { height: 0.22, width: 1.2 }, movable: true, response: 'decor',
    placement: { cluster: [1, 2], spacing: 0.45, avoid: ['sea'], obstacle: false },
    seed: 307,
  },
  {
    id: 'sand-ripple', group: 'beach-wood', variant: 'Песчаная рябь', theme: 'beach',
    size: { height: 0.14, width: 0.9 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.3, avoid: ['sea'], obstacle: false },
    seed: 308,
  },
];

const BEACH_BY_ID = new Map(BEACH_CATALOG.map((entry) => [entry.id, entry]));

// --- Процедурные модели берега (детерминированы, кеш геометрии/материалов) ---
// Общие помощники лесного набора (fgeo/fsurf/finstanced/ffinalize) работают с
// любыми ключами кеша; береговые ключи уникальны, наборы не пересекаются.
function scallopShell(rng, scale = 1) {
  const group = new THREE.Group();
  const body = mesh(
    fgeo('shell-fan', () => new THREE.SphereGeometry(1, 10, 6, 0, TAU, 0, Math.PI / 2)),
    fsurf(P.shellPink, flat),
    { sx: 0.16 * scale, sy: 0.09 * scale, sz: 0.14 * scale },
  );
  body.rotation.y = rng() * TAU;
  group.add(body);
  const ridges = [];
  for (let i = 0; i < 7; i += 1) {
    const angle = -Math.PI * 0.4 + (i / 6) * Math.PI * 0.8;
    ridges.push({
      x: Math.sin(angle) * 0.09 * scale, y: 0.05 * scale, z: Math.cos(angle) * 0.08 * scale,
      ry: Math.PI / 2 - angle, sx: 0.016 * scale, sy: 0.026 * scale, sz: 0.09 * scale,
    });
  }
  group.add(finstanced(fgeo('shell-ridge', () => new THREE.SphereGeometry(1, 5, 4)), fsurf(0xdba08c, flat), ridges));
  group.add(mesh(
    fgeo('shell-hinge', () => new THREE.SphereGeometry(1, 6, 5)),
    fsurf(P.stoneCream, flat),
    { y: 0.028 * scale, z: -0.12 * scale, sx: 0.042 * scale, sy: 0.036 * scale, sz: 0.032 * scale },
  ));
  return group;
}

function spiralShell(rng) {
  const group = new THREE.Group();
  const steps = 6;
  for (let i = 0; i < steps; i += 1) {
    const t = i / (steps - 1);
    const angle = t * Math.PI * 2.4;
    const radius = 0.1 * (1 - t * 0.72);
    group.add(mesh(
      fgeo('shell-bead', () => new THREE.SphereGeometry(1, 8, 6)),
      fsurf(i % 2 ? P.stoneCream : P.mushroomCream, flat),
      {
        x: Math.cos(angle) * radius * 0.55, y: 0.045 + t * 0.075, z: Math.sin(angle) * radius * 0.55,
        sx: radius, sy: radius * 0.82, sz: radius,
      },
    ));
  }
  const tip = mesh(fgeo('shell-tip', () => new THREE.ConeGeometry(0.032, 0.08, 6)), fsurf(P.shellPink, flat), { y: 0.16 });
  tip.rotation.z = 0.3;
  group.add(tip);
  group.rotation.y = rng() * TAU;
  return group;
}

function shellCluster(rng) {
  const group = new THREE.Group();
  const parts = [
    { shell: scallopShell(rng, 0.9), x: -0.13, z: 0.04, scale: 1 },
    { shell: scallopShell(rng, 0.7), x: 0.12, z: -0.06, scale: 0.85 },
    { shell: spiralShell(rng), x: 0.02, z: 0.13, scale: 0.7 },
  ];
  for (const part of parts) {
    part.shell.position.set(part.x, 0, part.z);
    part.shell.scale.setScalar(part.scale);
    part.shell.rotation.y = rng() * TAU;
    group.add(part.shell);
  }
  return group;
}

function starfishModel(rng) {
  const group = new THREE.Group();
  group.add(mesh(
    fgeo('star-center', () => new THREE.SphereGeometry(1, 8, 6)),
    fsurf(P.starfish, flat),
    { y: 0.03, sx: 0.06, sy: 0.035, sz: 0.06 },
  ));
  const arms = [];
  const bumps = [];
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * TAU + rng() * 0.12;
    arms.push({
      x: Math.cos(angle) * 0.1, y: 0.022, z: Math.sin(angle) * 0.1,
      ry: Math.PI / 2 - angle, sx: 0.045, sy: 0.026, sz: 0.12,
    });
    bumps.push({ x: Math.cos(angle) * 0.16, y: 0.036, z: Math.sin(angle) * 0.16, sx: 0.013, sy: 0.011, sz: 0.013 });
  }
  group.add(finstanced(fgeo('star-arm', () => new THREE.SphereGeometry(1, 6, 5)), fsurf(P.starfish, flat), arms));
  group.add(finstanced(fgeo('star-bump', () => new THREE.SphereGeometry(1, 5, 4)), fsurf(0xe8a98e, flat), bumps));
  return group;
}

function beachPebbles(rng) {
  const group = new THREE.Group();
  const tones = [P.stoneGrey, P.stoneSage, P.stoneCream];
  const parts = [[-0.1, 0.05, 0.9], [0.08, -0.04, 1], [0.02, 0.12, 0.7]];
  parts.forEach(([x, z, scale], i) => {
    const pebble = mesh(
      fgeo('beach-pebble', () => new THREE.SphereGeometry(1, 8, 6)),
      fsurf(tones[i % tones.length], flat),
      { x, y: 0.045 * scale, z, sx: 0.085 * scale, sy: 0.045 * scale, sz: 0.065 * scale },
    );
    pebble.rotation.y = rng() * TAU;
    group.add(pebble);
  });
  return group;
}

function beachRock(rng) {
  const group = new THREE.Group();
  const body = mesh(fgeo('beach-rock', () => new THREE.DodecahedronGeometry(0.34, 0)), fsurf(P.stoneGrey, flat), {
    y: 0.2, sx: 1.15, sy: 0.72, sz: 0.95,
  });
  body.rotation.y = rng() * TAU;
  group.add(body);
  const cap = mesh(fgeo('beach-rock-cap', () => new THREE.DodecahedronGeometry(0.2, 0)), fsurf(P.stoneSage, flat), {
    x: 0.06, y: 0.36, z: -0.02, sx: 1, sy: 0.5, sz: 0.9,
  });
  cap.rotation.y = rng() * TAU;
  group.add(cap);
  return group;
}

function driftwoodModel(rng) {
  const group = new THREE.Group();
  const trunk = mesh(fgeo('drift-body', () => new THREE.CylinderGeometry(0.07, 0.09, 1.25, 8)), fsurf(P.driftwood, flat), { y: 0.09 });
  trunk.rotation.z = Math.PI / 2;
  trunk.rotation.y = rng() * 0.25;
  group.add(trunk);
  const branch = mesh(fgeo('drift-branch', () => new THREE.CylinderGeometry(0.035, 0.05, 0.26, 6)), fsurf(P.driftwood, flat), { x: 0.22, y: 0.12, z: 0.05 });
  branch.rotation.z = -1.05;
  branch.rotation.x = 0.3;
  group.add(branch);
  for (const side of [-1, 1]) {
    const end = mesh(fgeo('drift-end', () => new THREE.CylinderGeometry(0.07, 0.07, 0.025, 8)), fsurf(P.stoneCream, flat), { x: side * 0.63, y: 0.09 });
    end.rotation.z = Math.PI / 2;
    group.add(end);
  }
  const stub = mesh(fgeo('drift-stub', () => new THREE.CylinderGeometry(0.025, 0.035, 0.12, 5)), fsurf(0x9a8a72, flat), { x: -0.22, y: 0.14 });
  stub.rotation.z = 0.6;
  group.add(stub);
  return group;
}

function sandRipple(rng) {
  const group = new THREE.Group();
  const ridges = [[-0.07, 0.85], [0, 1], [0.07, 0.8]];
  ridges.forEach(([z, scale], i) => {
    const ridge = mesh(
      fgeo('sand-ridge', () => new THREE.SphereGeometry(1, 10, 5, 0, TAU, 0, Math.PI / 2)),
      fsurf(i === 1 ? P.sandLight : P.sandWet, flat),
      { z, sx: 0.145 * scale, sy: 0.05, sz: 0.032 },
    );
    ridge.rotation.y = (rng() - 0.5) * 0.2;
    group.add(ridge);
  });
  return group;
}

const BEACH_BUILDERS = {
  'shell-scallop': (rng) => scallopShell(rng),
  'shell-spiral': spiralShell,
  'shell-cluster': shellCluster,
  starfish: starfishModel,
  'beach-pebble': beachPebbles,
  'beach-rock': beachRock,
  driftwood: driftwoodModel,
  'sand-ripple': sandRipple,
};

export function createBeachObjectMesh(variantId, { seed } = {}) {
  const entry = BEACH_BY_ID.get(variantId);
  if (!entry) throw new Error(`Неизвестный береговой вариант: ${variantId}`);
  const rng = makeRng(seed ?? entry.seed);
  const group = BEACH_BUILDERS[entry.id](rng);
  group.name = `object-${entry.id}`;
  group.userData.object = { id: entry.id, group: entry.group, variant: entry.variant };
  return ffinalize(group, entry);
}

export function beachObjectBounds(variantId, options) {
  const group = createBeachObjectMesh(variantId, options);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  return { width: size.x, height: size.y, depth: size.z, minY: box.min.y };
}

// --- Тематический набор снежной поляны (Р4/C2) ---
// Дополнение к замороженному каталогу T5, как лесной и береговой наборы:
// сугробы, ели в снегу, снежные фигуры, льдины и наст. Масштаб, палитра и
// стиль единые. Сугроб, ель и снежный куст — препятствия для гуляющих букв;
// снеговик, ком, льдины и наст можно переносить и выкладывать узоры.
export const SNOW_CATALOG = [
  {
    id: 'snow-drift', group: 'snow-drifts', variant: 'Сугроб', theme: 'snow',
    size: { height: 0.5, width: 1.1 }, movable: false, response: 'decor',
    placement: { cluster: [1, 2], spacing: 0.6, avoid: [], obstacle: true },
    seed: 401,
  },
  {
    id: 'snow-mound', group: 'snow-drifts', variant: 'Снежная кочка', theme: 'snow',
    size: { height: 0.24, width: 0.6 }, movable: true, response: 'decor',
    placement: { cluster: [1, 4], spacing: 0.3, avoid: [], obstacle: false },
    seed: 402,
  },
  {
    id: 'snow-bush', group: 'snow-drifts', variant: 'Снежный куст', theme: 'snow',
    size: { height: 0.95, width: 0.95 }, movable: false, response: 'shelter',
    placement: { cluster: [1, 2], spacing: 0.7, avoid: [], obstacle: true },
    seed: 403,
  },
  {
    id: 'snow-fir', group: 'snow-trees', variant: 'Ель в снегу', theme: 'snow',
    size: { height: 1.15, width: 0.85 }, movable: false, response: 'decor',
    placement: { cluster: [1, 2], spacing: 0.6, avoid: [], obstacle: true },
    seed: 404,
  },
  {
    id: 'snowman', group: 'snow-trees', variant: 'Снеговик', theme: 'snow',
    size: { height: 0.85, width: 0.55 }, movable: true, response: 'decor',
    placement: { cluster: [1, 2], spacing: 0.3, avoid: [], obstacle: false },
    seed: 405,
  },
  {
    id: 'snow-ball', group: 'snow-trees', variant: 'Снежный ком', theme: 'snow',
    size: { height: 0.3, width: 0.34 }, movable: true, response: 'decor',
    placement: { cluster: [2, 6], spacing: 0.2, avoid: [], obstacle: false },
    seed: 406,
  },
  {
    id: 'ice-floe', group: 'snow-ice', variant: 'Льдина', theme: 'snow',
    size: { height: 0.1, width: 0.8 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.3, avoid: [], obstacle: false },
    seed: 407,
  },
  {
    id: 'snow-crust', group: 'snow-ice', variant: 'Снежный наст', theme: 'snow',
    size: { height: 0.12, width: 0.9 }, movable: true, response: 'decor',
    placement: { cluster: [1, 3], spacing: 0.35, avoid: [], obstacle: false },
    seed: 408,
  },
];

const SNOW_BY_ID = new Map(SNOW_CATALOG.map((entry) => [entry.id, entry]));

// --- Процедурные модели снега (детерминированы, кеш геометрии/материалов) ---
// Общие помощники лесного набора (fgeo/fsurf/finstanced/ffinalize) работают с
// любыми ключами кеша; снежные ключи уникальны, наборы не пересекаются.
function snowDrift(rng) {
  const group = new THREE.Group();
  const body = mesh(fgeo('snow-drift', () => new THREE.SphereGeometry(1, 10, 7)), fsurf(P.snowLight, flat), {
    y: 0.1, sx: 0.5, sy: 0.22, sz: 0.32,
  });
  body.rotation.y = rng() * TAU;
  group.add(body);
  const humps = [
    [-0.28, 0.06, 0.1, 0.2], [0.3, 0.05, -0.06, 0.17], [0.05, 0.12, 0.16, 0.15],
  ];
  humps.forEach(([x, y, z, s]) => {
    const hump = mesh(fgeo('snow-hump', () => new THREE.SphereGeometry(1, 8, 6)), fsurf(P.snow, flat), {
      x, y, z, sx: s, sy: s * 0.6, sz: s * 0.8,
    });
    hump.rotation.y = rng() * TAU;
    group.add(hump);
  });
  return group;
}

function snowMound(rng) {
  const group = new THREE.Group();
  const mound = mesh(fgeo('snow-mound', () => new THREE.SphereGeometry(1, 9, 6)), fsurf(P.snowLight, flat), {
    y: 0.07, sx: 0.26, sy: 0.11, sz: 0.2,
  });
  mound.rotation.y = rng() * TAU;
  group.add(mound);
  const balls = [];
  for (let i = 0; i < 3; i += 1) {
    const angle = rng() * TAU;
    const r = 0.16 + rng() * 0.08;
    balls.push({ x: Math.cos(angle) * r, y: 0.03, z: Math.sin(angle) * r, sx: 0.05, sy: 0.04, sz: 0.05 });
  }
  group.add(finstanced(fgeo('snow-mound-ball', () => new THREE.SphereGeometry(1, 6, 5)), fsurf(P.snow, flat), balls));
  return group;
}

function snowBush(rng) {
  const group = new THREE.Group();
  const puffGeo = fgeo('snow-puff', () => new THREE.SphereGeometry(1, 10, 8));
  const tones = [P.snowLight, P.snow, P.snowShade];
  const puffs = [
    [0, 0.52, 0, 0.34], [-0.16, 0.44, 0.05, 0.24], [0.16, 0.44, 0.06, 0.25],
    [-0.06, 0.76, 0, 0.24], [0.1, 0.74, -0.08, 0.22], [0.02, 0.46, 0.2, 0.22], [0.02, 0.48, -0.2, 0.2],
  ];
  puffs.forEach(([x, y, z, s], i) => {
    const puff = mesh(puffGeo, fsurf(tones[i % tones.length], { roughness: 0.95 }), { x, y, z, sx: s, sy: s, sz: s });
    puff.rotation.y = rng() * TAU;
    group.add(puff);
  });
  // Сквозь снег проглядывают тёмные веточки — куст узнаётся и в снегу.
  const tips = [];
  for (let i = 0; i < 5; i += 1) {
    const angle = rng() * TAU;
    tips.push({ x: Math.cos(angle) * 0.3, y: 0.5 + rng() * 0.2, z: Math.sin(angle) * 0.3, rz: (rng() - 0.5) * 0.6, sx: 1, sy: 1, sz: 1 });
  }
  group.add(finstanced(fgeo('snow-bush-tip', () => new THREE.ConeGeometry(0.02, 0.14, 3)), fsurf(P.firSnow), tips));
  mergeDirectMeshes(group, fsurf(P.snowLight, { roughness: 0.95 }));
  return group;
}

function snowFir(rng) {
  const group = new THREE.Group();
  group.add(mesh(fgeo('snow-fir-trunk', () => new THREE.CylinderGeometry(0.05, 0.08, 0.3, 7)), fsurf(COLORS.trunk, flat), { y: 0.12 }));
  const layers = [[0.42, 0.34, 0.5], [0.66, 0.27, 0.44], [0.88, 0.19, 0.38]];
  const greens = [P.firSnow, P.firSnowLight, P.firSnow];
  layers.forEach(([y, radius, height], i) => {
    const cone = mesh(fgeo(`snow-fir-layer-${i}`, () => new THREE.ConeGeometry(radius, height, 8)), fsurf(greens[i], flat), { y });
    cone.rotation.y = rng() * TAU;
    group.add(cone);
    const cap = mesh(fgeo(`snow-fir-cap-${i}`, () => new THREE.ConeGeometry(radius * 0.7, height * 0.4, 8)), fsurf(P.snowLight, flat), { y: y + height * 0.3 });
    cap.rotation.y = cone.rotation.y;
    group.add(cap);
  });
  return group;
}

function snowmanModel(rng) {
  const group = new THREE.Group();
  const body = fgeo('snowman-body', () => new THREE.SphereGeometry(1, 10, 8));
  group.add(mesh(body, fsurf(P.snowLight, flat), { y: 0.14, sx: 0.16, sy: 0.15, sz: 0.15 }));
  group.add(mesh(body, fsurf(P.snow, flat), { y: 0.36, sx: 0.12, sy: 0.115, sz: 0.115 }));
  group.add(mesh(body, fsurf(P.snowLight, flat), { y: 0.53, sx: 0.09, sy: 0.088, sz: 0.088 }));
  const face = [];
  face.push({ x: -0.032, y: 0.56, z: 0.078, sx: 0.012, sy: 0.012, sz: 0.012 });
  face.push({ x: 0.032, y: 0.56, z: 0.078, sx: 0.012, sy: 0.012, sz: 0.012 });
  face.push({ x: 0, y: 0.36, z: 0.112, sx: 0.014, sy: 0.014, sz: 0.014 });
  face.push({ x: 0, y: 0.31, z: 0.118, sx: 0.014, sy: 0.014, sz: 0.014 });
  group.add(finstanced(fgeo('snowman-dot', () => new THREE.SphereGeometry(1, 5, 4)), fsurf(COLORS.legs, flat), face));
  const nose = mesh(fgeo('snowman-nose', () => new THREE.ConeGeometry(0.02, 0.09, 6)), fsurf(P.mushroomTerracotta, flat), { y: 0.525, z: 0.11 });
  nose.rotation.x = Math.PI / 2;
  group.add(nose);
  for (const side of [-1, 1]) {
    const arm = mesh(fgeo('snowman-arm', () => new THREE.CylinderGeometry(0.012, 0.018, 0.22, 5)), fsurf(COLORS.trunk, flat), { x: side * 0.17, y: 0.4 });
    arm.rotation.z = side * -1.1;
    group.add(arm);
  }
  group.rotation.y = rng() * TAU;
  return group;
}

function snowBall(rng) {
  const group = new THREE.Group();
  const ball = mesh(fgeo('snow-ball', () => new THREE.SphereGeometry(1, 9, 7)), fsurf(P.snowLight, flat), {
    y: 0.13, sx: 0.15, sy: 0.14, sz: 0.15,
  });
  ball.rotation.y = rng() * TAU;
  group.add(ball);
  const bumps = [];
  for (let i = 0; i < 4; i += 1) {
    const angle = rng() * TAU;
    bumps.push({ x: Math.cos(angle) * 0.1, y: 0.18 + rng() * 0.06, z: Math.sin(angle) * 0.1, sx: 0.035, sy: 0.03, sz: 0.035 });
  }
  group.add(finstanced(fgeo('snow-ball-bump', () => new THREE.SphereGeometry(1, 5, 4)), fsurf(P.snow, flat), bumps));
  return group;
}

function iceFloe(rng) {
  const group = new THREE.Group();
  const slab = mesh(fgeo('ice-floe', () => new THREE.CylinderGeometry(0.34, 0.38, 0.08, 7)), fsurf(P.ice, { flatShading: true, roughness: 0.25 }), { y: 0.04 });
  slab.rotation.y = rng() * TAU;
  group.add(slab);
  const top = mesh(fgeo('ice-floe-top', () => new THREE.CylinderGeometry(0.27, 0.31, 0.025, 7)), fsurf(P.snowLight, { flatShading: true, roughness: 0.4 }), { y: 0.09 });
  top.rotation.y = slab.rotation.y + 0.3;
  group.add(top);
  const chip = mesh(fgeo('ice-chip', () => new THREE.CylinderGeometry(0.07, 0.09, 0.045, 6)), fsurf(P.iceDeep, { flatShading: true, roughness: 0.3 }), { x: 0.32, y: 0.0225, z: 0.1 });
  chip.rotation.y = rng() * TAU;
  group.add(chip);
  return group;
}

function snowCrust(rng) {
  const group = new THREE.Group();
  const slab = mesh(fgeo('snow-crust', () => new THREE.SphereGeometry(1, 10, 5, 0, TAU, 0, Math.PI / 2)), fsurf(P.snowLight, flat), {
    sx: 0.42, sy: 0.11, sz: 0.2,
  });
  slab.rotation.y = rng() * 0.4;
  group.add(slab);
  const ridge = mesh(fgeo('snow-crust-ridge', () => new THREE.SphereGeometry(1, 8, 4, 0, TAU, 0, Math.PI / 2)), fsurf(P.snowShade, flat), {
    z: 0.08, sx: 0.3, sy: 0.06, sz: 0.06,
  });
  ridge.rotation.y = (rng() - 0.5) * 0.3;
  group.add(ridge);
  return group;
}

const SNOW_BUILDERS = {
  'snow-drift': snowDrift,
  'snow-mound': snowMound,
  'snow-bush': snowBush,
  'snow-fir': snowFir,
  snowman: snowmanModel,
  'snow-ball': snowBall,
  'ice-floe': iceFloe,
  'snow-crust': snowCrust,
};

export function createSnowObjectMesh(variantId, { seed } = {}) {
  const entry = SNOW_BY_ID.get(variantId);
  if (!entry) throw new Error(`Неизвестный снежный вариант: ${variantId}`);
  const rng = makeRng(seed ?? entry.seed);
  const group = SNOW_BUILDERS[entry.id](rng);
  group.name = `object-${entry.id}`;
  group.userData.object = { id: entry.id, group: entry.group, variant: entry.variant };
  return ffinalize(group, entry);
}

export function snowObjectBounds(variantId, options) {
  const group = createSnowObjectMesh(variantId, options);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  return { width: size.x, height: size.y, depth: size.z, minY: box.min.y };
}
