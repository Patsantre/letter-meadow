import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ICE,
  ICE_EDGE_MARGIN,
  ICE_GLIDE_SPEED,
  ICE_MAX_GLIDE,
  advanceSlide,
  buildSnow,
  canGlide,
  iceNorm,
  inIce,
} from '../../src/snow.js';
import { buildMeadow, disposeEnvironment } from '../../src/meadow.js';
import {
  MAX_SCENE_OBJECTS,
  MeadowObject,
  SNOW_CATALOG,
  canPlaceAt,
  clampObjectPosition,
  createSnowObjectMesh,
  isSnowVariant,
  obstaclesFromObjects,
  planInitialObjects,
  resolveObject,
  snowObjectBounds,
} from '../../src/objects.js';
import { createObjectMesh } from '../../src/object-models.js';
import { LETTER_HEIGHT, OBJECT_CATALOG, OBJECT_PALETTE, getObject } from '../../src/object-catalog.js';
import { ARENAS, FIELD_BOUNDS, OPEN_CENTER, getArena } from '../../src/arenas.js';
import { GrazingLetter } from '../../src/letter.js';
import { makeRng } from '../../src/util.js';
import {
  arenaKey,
  captureMeadow,
  loadActiveArena,
  loadMeadow,
  loadReserve,
  migrateSave,
  moveLetters,
  parseMeadow,
  reserveKey,
  saveActiveArena,
  saveMeadow,
  serializeMeadow,
} from '../../src/state.js';

const RU = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';

function makeLetter(id, char, x, z, overrides = {}) {
  return {
    id, char, color: 0xe98978, motion: 'graze', autonomous: true, pinned: false,
    groupId: null, personality: { id: 'curious' }, landSide: 1, inWord: false,
    wordLine: null, wordColumn: null, circleTarget: null,
    root: { position: { x, y: 0.3, z }, rotation: { y: 0.4 }, scale: { x: 0.9 } },
    ...overrides,
  };
}

function makeObject(id, variant, x, z, heading = 0.5) {
  return {
    id, variant, seed: resolveObject(variant).seed,
    root: { position: { x, y: 0.3, z }, rotation: { y: heading } },
  };
}

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    dump: () => map,
  };
}

function collectResources(root) {
  const geometries = new Set();
  const materials = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) {
      const surfaces = Array.isArray(object.material) ? object.material : [object.material];
      for (const surface of surfaces) materials.add(surface);
    }
  });
  return { geometries, materials };
}

function countDisposals(resources) {
  const counts = new Map();
  for (const resource of [...resources.geometries, ...resources.materials]) {
    counts.set(resource, 0);
    resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
  }
  return counts;
}

describe('снежный каталог и единый резолвер', () => {
  it('базовый каталог T5 не изменился (ровно 18), снег — отдельное дополнение', () => {
    expect(OBJECT_CATALOG).toHaveLength(18);
    expect(getObject('snowman')).toBeUndefined();
    expect(getObject('snow-fir')).toBeUndefined();
    expect(SNOW_CATALOG).toHaveLength(8);
    const ids = SNOW_CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    const seeds = SNOW_CATALOG.map((entry) => entry.seed);
    expect(new Set(seeds).size).toBe(seeds.length);
  });

  it('набор покрывает сугробы, ели, фигуры, льдины и наст; группы полки резолвятся', () => {
    const ids = SNOW_CATALOG.map((entry) => entry.id);
    for (const required of ['snow-drift', 'snow-mound', 'snow-bush', 'snow-fir', 'snowman', 'snow-ball', 'ice-floe', 'snow-crust']) {
      expect(ids).toContain(required);
    }
    const arena = getArena('snow');
    expect(arena.groups.map((group) => group.id)).toEqual(['snow-drifts', 'snow-trees', 'snow-ice']);
    const shelfVariants = arena.groups.flatMap((group) => group.variants);
    expect(shelfVariants.sort()).toEqual([...ids].sort());
    for (const group of arena.groups) {
      expect(Number.isInteger(group.dot)).toBe(true);
      expect(group.dot).toBeGreaterThanOrEqual(0);
      expect(group.dot).toBeLessThanOrEqual(0xffffff);
      for (const variantId of group.variants) expect(resolveObject(variantId)).toBeTruthy();
    }
    expect(arena.groups[0].dot).toBe(OBJECT_PALETTE.ice);
    expect(arena.groups[1].dot).toBe(OBJECT_PALETTE.firSnow);
    expect(arena.groups[2].dot).toBe(OBJECT_PALETTE.iceDeep);
  });

  it('resolveObject объединяет базовые, лесные, береговые и снежные варианты', () => {
    expect(resolveObject('daisy')).toBe(getObject('daisy'));
    expect(resolveObject('stump').theme).toBe('forest');
    expect(resolveObject('shell-scallop').theme).toBe('beach');
    expect(resolveObject('snowman').theme).toBe('snow');
    expect(resolveObject('nope')).toBeUndefined();
    expect(isSnowVariant('snow-fir')).toBe(true);
    expect(isSnowVariant('stump')).toBe(false);
    expect(isSnowVariant('driftwood')).toBe(false);
    expect(isSnowVariant('daisy')).toBe(false);
  });

  it('поля каталога полные: размер, перенос, отклик, размещение, seed', () => {
    for (const entry of SNOW_CATALOG) {
      expect(entry.size.height).toBeGreaterThanOrEqual(0.05);
      expect(entry.size.height).toBeLessThanOrEqual(1.2);
      expect(entry.size.width).toBeGreaterThan(0);
      expect(typeof entry.movable).toBe('boolean');
      expect(['sway', 'decor', 'shelter']).toContain(entry.response);
      expect(entry.placement.cluster[0]).toBeLessThanOrEqual(entry.placement.cluster[1]);
      expect(entry.placement.spacing).toBeGreaterThan(0);
      expect(Number.isInteger(entry.seed)).toBe(true);
    }
    for (const id of ['snow-drift', 'snow-fir', 'snow-bush']) {
      expect(resolveObject(id).movable).toBe(false);
      expect(resolveObject(id).placement.obstacle).toBe(true);
    }
    expect(resolveObject('snowman').movable).toBe(true);
    expect(resolveObject('snow-bush').response).toBe('shelter');
  });

  it('модели снега в едином масштабе, основание на y=0, детерминированы', () => {
    for (const entry of SNOW_CATALOG) {
      const bounds = snowObjectBounds(entry.id);
      expect(bounds.height).toBeCloseTo(entry.size.height * LETTER_HEIGHT, 5);
      expect(bounds.minY).toBeCloseTo(0, 5);
      expect(bounds.width).toBeGreaterThan(0);
      // Пятно модели согласовано с каталогом (ширина не расходится с размером).
      expect(Math.abs(bounds.width - entry.size.width * LETTER_HEIGHT)).toBeLessThan(0.2);
      const a = createSnowObjectMesh(entry.id, { seed: 7 });
      const b = createSnowObjectMesh(entry.id, { seed: 7 });
      expect(a.children.length).toBe(b.children.length);
      expect(a.userData.object.id).toBe(entry.id);
      const c = createSnowObjectMesh(entry.id, { seed: 8 });
      expect(snowObjectBounds(entry.id, { seed: 8 }).height).toBeCloseTo(bounds.height, 5);
      expect(c.children.length).toBe(a.children.length);
    }
    expect(() => createSnowObjectMesh('nope')).toThrow();
  });

  it('начальная расстановка снега: все группы, центр открыт, лёд свободен, детерминирована', () => {
    const records = planInitialObjects(MAX_SCENE_OBJECTS, 'snow');
    const arena = getArena('snow');
    expect(records.length).toBeGreaterThan(0);
    expect(records.length).toBeLessThanOrEqual(MAX_SCENE_OBJECTS);
    expect(records).toEqual(planInitialObjects(MAX_SCENE_OBJECTS, 'snow'));
    const groups = new Set(records.map((record) => resolveObject(record.variant).group));
    for (const group of arena.groups) expect(groups.has(group.id)).toBe(true);
    for (const record of records) {
      expect(inIce(record.x, record.z)).toBe(false);
      expect(Math.hypot(record.x - arena.openCenter.x, record.z - arena.openCenter.z))
        .toBeGreaterThanOrEqual(arena.openCenter.radius);
      expect(canPlaceAt(resolveObject(record.variant), record.x, record.z, [], arena)).toBe(true);
    }
    const obstacles = obstaclesFromObjects(records);
    expect(obstacles.length).toBeGreaterThanOrEqual(3);
    expect(records.every((record) => isSnowVariant(record.variant))).toBe(true);
  });
});

describe('зона льда: границы и чистая физика скольжения', () => {
  it('лёд — ограниченный участок внутри поля, вне открытого центра', () => {
    expect(inIce(ICE.x, ICE.z)).toBe(true);
    expect(iceNorm(ICE.x, ICE.z)).toBe(0);
    expect(inIce(ICE.x + ICE.rx - 0.01, ICE.z)).toBe(true);
    expect(inIce(ICE.x + ICE.rx + 0.2, ICE.z)).toBe(false);
    expect(inIce(0, 0)).toBe(false);
    expect(ICE.x + ICE.rx).toBeLessThanOrEqual(FIELD_BOUNDS.x);
    expect(ICE.z + ICE.rz).toBeLessThanOrEqual(FIELD_BOUNDS.z);
    expect(ICE.x - ICE.rx).toBeGreaterThanOrEqual(-FIELD_BOUNDS.x);
    expect(ICE.z - ICE.rz).toBeGreaterThanOrEqual(-FIELD_BOUNDS.z);
    // Кромка льда не заходит на открытую площадку для слов.
    for (let i = 0; i < 32; i += 1) {
      const angle = (i / 32) * Math.PI * 2;
      const x = ICE.x + Math.cos(angle) * ICE.rx;
      const z = ICE.z + Math.sin(angle) * ICE.rz;
      expect(Math.hypot(x - OPEN_CENTER.x, z - OPEN_CENTER.z)).toBeGreaterThanOrEqual(OPEN_CENTER.radius);
    }
  });

  it('canGlide: скользят только свободные буквы (A05/A06)', () => {
    const free = { pinned: false, isDragged: false, inWord: false, wordTransition: null };
    expect(canGlide(free)).toBe(true);
    expect(canGlide({ ...free, pinned: true })).toBe(false);
    expect(canGlide({ ...free, isDragged: true })).toBe(false);
    expect(canGlide({ ...free, inWord: true })).toBe(false);
    expect(canGlide({ ...free, wordTransition: { target: {} } })).toBe(false);
  });

  it('advanceSlide: низкое трение медленно гасит скорость, буква докатывается до остановки', () => {
    let state = { x: ICE.x - 1, z: ICE.z, vx: ICE_GLIDE_SPEED, vz: 0 };
    let previousSpeed = ICE_GLIDE_SPEED;
    let steps = 0;
    while (!state.stopped && steps < 2000) {
      const result = advanceSlide(state.x, state.z, state.vx, state.vz, 1 / 60);
      expect(result.speed).toBeLessThanOrEqual(previousSpeed + 1e-9);
      previousSpeed = result.speed;
      state = result;
      steps += 1;
    }
    expect(state.stopped).toBe(true);
    expect(state.speed).toBeLessThan(0.025);
    expect(steps).toBeGreaterThan(60);
    expect(inIce(state.x, state.z)).toBe(true);
  });

  it('advanceSlide: кромка льда удерживает букву и гасит наружную скорость откатом', () => {
    const edgeX = ICE.x + ICE.rx - ICE_EDGE_MARGIN - 0.01;
    const result = advanceSlide(edgeX, ICE.z, 2, 0, 1 / 60);
    expect(iceNorm(result.x, result.z)).toBeLessThanOrEqual(1);
    expect(result.x).toBeLessThanOrEqual(ICE.x + ICE.rx - ICE_EDGE_MARGIN + 1e-9);
    expect(result.vx).toBeLessThan(0);
  });

  it('advanceSlide: толчок за пределы льда возвращает букву на участок', () => {
    const result = advanceSlide(ICE.x + ICE.rx + 0.5, ICE.z, 0.4, 0, 1 / 60);
    expect(inIce(result.x, result.z)).toBe(true);
    const huge = advanceSlide(ICE.x, ICE.z, 100, -100, 1 / 60);
    expect(inIce(huge.x, huge.z)).toBe(true);
  });

  it('advanceSlide: серия импульсов не выталкивает за лёд и не разгоняет скорость', () => {
    // Предел скорости задаёт main.js при инициализации скольжения; чистый шаг
    // только гасит скорость трением — импульсы здесь не выше предела.
    const rng = makeRng(4242);
    let state = { x: ICE.x, z: ICE.z, vx: 0, vz: 0 };
    for (let step = 0; step < 1200; step += 1) {
      if (step % 90 === 0) {
        const angle = rng() * Math.PI * 2;
        const speed = ICE_MAX_GLIDE * (0.4 + rng() * 0.6);
        state.vx = Math.cos(angle) * speed;
        state.vz = Math.sin(angle) * speed;
      }
      state = advanceSlide(state.x, state.z, state.vx, state.vz, 1 / 60);
      expect(inIce(state.x, state.z)).toBe(true);
      expect(Math.hypot(state.vx, state.vz)).toBeLessThanOrEqual(ICE_MAX_GLIDE + 1e-9);
    }
  });

  it('advanceSlide: нулевой шаг не двигает букву и не гасит скорость', () => {
    const result = advanceSlide(ICE.x, ICE.z, 0.5, 0.2, 0);
    expect(result.x).toBe(ICE.x);
    expect(result.z).toBe(ICE.z);
    expect(result.vx).toBe(0.5);
    expect(result.vz).toBe(0.2);
    expect(result.stopped).toBe(false);
  });
});

describe('размещение и перенос на снегу', () => {
  it('на снегу нет реки и моря: предмет ставится там, где луг бы отверг', () => {
    const snow = getArena('snow');
    const entry = resolveObject('snow-ball');
    expect(canPlaceAt(entry, -5.25, -3, [], snow)).toBe(true);
    expect(canPlaceAt(entry, -5.25, -3, [], getArena('meadow'))).toBe(false);
    const spot = clampObjectPosition(-5.25, -3, snow);
    expect(spot.x).toBeCloseTo(-5.25, 5);
    expect(spot.z).toBe(-3);
  });

  it('перенос предмета ограничен только полем', () => {
    const snow = getArena('snow');
    const spot = clampObjectPosition(50, 50, snow);
    expect(spot.x).toBe(FIELD_BOUNDS.x);
    expect(spot.z).toBe(FIELD_BOUNDS.z);
  });

  it('перенос группы на снегу: общее смещение, взаимные координаты целы (A05)', () => {
    const snow = getArena('snow');
    const records = [
      { id: 1, char: 'а', x: 6.3, z: 4.3, landSide: 1 },
      { id: 2, char: 'б', x: 7.3, z: 5.1, landSide: 1 },
    ];
    const moved = moveLetters(records, [1, 2], 0.4, -0.3, snow);
    expect(moved[0].x).toBeCloseTo(6.7, 5);
    expect(moved[0].z).toBeCloseTo(4.0, 5);
    expect(moved[1].x - moved[0].x).toBeCloseTo(1.0, 5);
    expect(moved[1].z - moved[0].z).toBeCloseTo(0.8, 5);
    const blocked = moveLetters(records, [1, 2], 20, 0, snow);
    expect(blocked[1].x - blocked[0].x).toBeCloseTo(1.0, 5);
    expect(blocked[0].x).toBeLessThanOrEqual(FIELD_BOUNDS.x - 1.0 + 1e-9);
  });
});

describe('окружение снега: ресурсы принадлежат арене (A10/S3)', () => {
  it('окружение снега не пересекается с разделяемыми кешами предметов и букв', () => {
    const scene = new THREE.Scene();
    const sharedRoots = [
      createObjectMesh('daisy'),
      createObjectMesh('boulder'),
      createSnowObjectMesh('snowman'),
      createSnowObjectMesh('snow-fir'),
      new GrazingLetter({ char: 'а', color: 0xe98978, x: 1, z: 1 }, 1).root,
    ];
    const shared = new Set();
    for (const root of sharedRoots) {
      const { geometries, materials } = collectResources(root);
      for (const resource of [...geometries, ...materials]) shared.add(resource);
    }
    const environment = buildSnow(scene);
    const { geometries, materials } = collectResources(environment.group);
    expect(geometries.size).toBeGreaterThan(0);
    expect(materials.size).toBeGreaterThan(0);
    for (const resource of [...geometries, ...materials]) {
      expect(shared.has(resource), 'ресурс окружения не должен быть общим').toBe(false);
    }
    scene.remove(environment.group);
    disposeEnvironment(environment.group);
  });

  it('disposeEnvironment освобождает каждый ресурс снега ровно один раз', () => {
    const scene = new THREE.Scene();
    const environment = buildSnow(scene);
    const counts = countDisposals(collectResources(environment.group));
    const instanced = [];
    environment.group.traverse((object) => {
      if (!object.isInstancedMesh) return;
      const entry = { disposed: 0 };
      object.addEventListener('dispose', () => { entry.disposed += 1; });
      instanced.push(entry);
    });
    expect(instanced.length).toBeGreaterThan(0);
    disposeEnvironment(environment.group);
    for (const count of counts.values()) expect(count).toBe(1);
    for (const entry of instanced) expect(entry.disposed).toBe(1);
  });

  it('серия из 6 переходов Луг↔Снег: живые ресурсы ограничены одним окружением', () => {
    const scene = new THREE.Scene();
    const seen = new Map();
    const register = (group) => {
      for (const geometry of collectResources(group).geometries) {
        if (seen.has(geometry)) continue;
        seen.set(geometry, false);
        geometry.addEventListener('dispose', () => seen.set(geometry, true));
      }
    };
    const liveCount = () => [...seen.values()].filter((disposed) => !disposed).length;
    const builders = { meadow: buildMeadow, snow: buildSnow };
    let environment = buildMeadow(scene);
    register(environment.group);
    const baseline = { meadow: liveCount() };
    for (const arenaId of ['snow', 'meadow', 'snow', 'meadow', 'snow', 'meadow']) {
      scene.remove(environment.group);
      disposeEnvironment(environment.group);
      environment = builders[arenaId](scene);
      register(environment.group);
      if (baseline[arenaId] === undefined) baseline[arenaId] = liveCount();
      expect(liveCount(), `после перехода в ${arenaId}`).toBe(baseline[arenaId]);
    }
    expect(liveCount()).toBe(baseline.meadow);
  });

  it('освобождение снега не трогает кеши букв и предметов', () => {
    const scene = new THREE.Scene();
    const environment = buildSnow(scene);
    const snowman = new MeadowObject({ id: 1, variant: 'snowman', x: -4.6, z: 5.6, heading: 0.6, seed: 405 });
    const letter = new GrazingLetter({ char: 'б', color: 0x6c9fc4, x: 2, z: 2 }, 2);
    scene.add(snowman.root, letter.root);
    const sharedCounts = [snowman.model, letter.root].map((root) => countDisposals(collectResources(root)));
    disposeEnvironment(environment.group);
    for (const counts of sharedCounts) {
      for (const count of counts.values()) expect(count).toBe(0);
    }
    snowman.dispose();
  });

  it('собственные ресурсы снежного предмета освобождаются, кеш жив', () => {
    const record = { id: 1, variant: 'snowman', x: -4.6, z: 5.6, heading: 0.6, seed: 405 };
    const snowman = new MeadowObject(record);
    const again = new MeadowObject({ ...record, id: 2 });
    expect(snowman.instancedMeshes.length).toBeGreaterThan(0);
    const events = snowman.instancedMeshes.map((instanced) => {
      const entry = { disposed: 0 };
      instanced.addEventListener('dispose', () => { entry.disposed += 1; });
      return entry;
    });
    const cached = [];
    snowman.model.traverse((child) => {
      if (child.geometry && !snowman.ownedGeometries.has(child.geometry)) cached.push(child.geometry);
    });
    let cachedDisposed = 0;
    for (const geometry of cached) geometry.addEventListener('dispose', () => { cachedDisposed += 1; });
    snowman.dispose();
    for (const entry of events) expect(entry.disposed).toBe(1);
    expect(cachedDisposed).toBe(0);
    let neighborDisposed = 0;
    again.model.traverse((child) => {
      if (child.geometry) child.geometry.addEventListener('dispose', () => { neighborDisposed += 1; });
    });
    expect(neighborDisposed).toBe(0);
    again.dispose();
  });
});

describe('отдельное сохранение снега и миграция', () => {
  it('ключ сцены и резерва выводятся из арены snow', () => {
    expect(arenaKey('snow')).toBe('letter-meadow:arena:snow');
    expect(arenaKey('snow')).not.toBe(arenaKey('meadow'));
    expect(arenaKey('snow')).not.toBe(arenaKey('beach'));
    expect(reserveKey('snow')).toBe('letter-meadow:reserve:snow');
  });

  it('сцены четырёх арен хранятся и восстанавливаются раздельно', () => {
    const storage = fakeStorage();
    const meadow = captureMeadow({
      arena: 'meadow', alphabet: 'ru', letters: [makeLetter(1, 'а', -2, -3)],
      objects: [makeObject(1, 'daisy', -7.6, -2.2)],
    });
    const forest = captureMeadow({
      arena: 'forest', alphabet: 'ru', letters: [makeLetter(1, 'б', 2, 3)],
      objects: [makeObject(1, 'stump', -6.8, -3.4)],
    });
    const beach = captureMeadow({
      arena: 'beach', alphabet: 'ru', letters: [makeLetter(1, 'в', 1, 2)],
      objects: [makeObject(1, 'shell-scallop', -4.7, 0.2)],
    });
    const snow = captureMeadow({
      arena: 'snow', alphabet: 'ru', letters: [makeLetter(1, 'г', 6.5, 4.5), makeLetter(2, 'д', -4.5, 0)],
      objects: [makeObject(1, 'snowman', -4.6, 5.6), makeObject(2, 'ice-floe', 3.0, 6.5)],
    });
    expect(saveMeadow(storage, meadow)).toBe(true);
    expect(saveMeadow(storage, forest)).toBe(true);
    expect(saveMeadow(storage, beach)).toBe(true);
    expect(saveMeadow(storage, snow)).toBe(true);
    const back = loadMeadow(storage, 'snow');
    expect(back.ok).toBe(true);
    expect(back.meadow.arena).toBe('snow');
    expect(back.meadow.letters).toHaveLength(2);
    expect(back.meadow.objects.map((object) => object.variant)).toEqual(['snowman', 'ice-floe']);
    expect(loadMeadow(storage, 'meadow').meadow.objects[0].variant).toBe('daisy');
    expect(loadMeadow(storage, 'forest').meadow.objects[0].variant).toBe('stump');
    expect(loadMeadow(storage, 'beach').meadow.objects[0].variant).toBe('shell-scallop');
  });

  it('снежные предметы проходят разбор сохранения; повреждённый снег не ломает луг', () => {
    const model = captureMeadow({
      arena: 'snow', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)],
      objects: [makeObject(1, 'snow-fir', -7.4, -4.8, 0.3), makeObject(2, 'snow-crust', 1.4, 6.4, 0.1)],
    });
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.objects[0]).toMatchObject({ id: 1, variant: 'snow-fir', heading: 0.3 });
    expect(parsed.meadow.objects[1].variant).toBe('snow-crust');
    const storage = fakeStorage();
    saveMeadow(storage, model);
    storage.setItem(arenaKey('snow'), 'сломано');
    expect(loadMeadow(storage, 'snow').ok).toBe(false);
    saveMeadow(storage, captureMeadow({ arena: 'meadow', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] }));
    expect(loadMeadow(storage, 'meadow').ok).toBe(true);
  });

  it('активная арена snow запоминается и восстанавливается', () => {
    const storage = fakeStorage();
    expect(saveActiveArena(storage, 'snow')).toBe(true);
    expect(loadActiveArena(storage)).toBe('snow');
  });

  it('миграция v1/v2 по-прежнему ведёт в луг, а не на снег', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', -2, -3)] });
    const old = JSON.parse(serializeMeadow(model));
    old.schemaVersion = 1;
    delete old.objects;
    delete old.arena;
    const migrated = migrateSave(old);
    expect(migrated.arena).toBe('meadow');
    expect(parseMeadow(JSON.stringify(old)).meadow.arena).toBe('meadow');
  });

  it('F3: oversized-сцена снега усекается до 60, полный оригинал в резерве snow', () => {
    const storage = fakeStorage();
    const letters = Array.from({ length: 70 }, (_, i) => ({
      id: i + 1, char: RU[i % RU.length], color: 0xe98978,
      x: -3 + (i % 10) * 1.1, z: -6 + (i % 13), heading: 0.4, scale: 0.9,
      motion: 'graze', autonomous: true, pinned: false, groupId: null, personality: 'curious',
      landSide: 1, inWord: false, wordLine: null, wordIndex: null, wordColumn: null, circleTarget: null,
    }));
    const text = JSON.stringify({
      schemaVersion: 3, arena: 'snow', alphabet: 'ru', groupSeq: 1,
      letters, objects: [], word: null, settings: { paused: true }, camera: null,
    });
    storage.setItem(arenaKey('snow'), text);
    const loaded = loadMeadow(storage, 'snow');
    expect(loaded.ok).toBe(true);
    expect(loaded.truncated).toBe(true);
    expect(loaded.originalCount).toBe(70);
    expect(loaded.keptCount).toBe(60);
    expect(storage.dump().get(reserveKey('snow'))).toBe(text);
    const reserve = loadReserve(storage, 'snow');
    expect(reserve.ok).toBe(true);
    expect(reserve.data.letters).toHaveLength(70);
    // Повторная загрузка и автосейв не заменяют оригинал.
    expect(loadMeadow(storage, 'snow').keptCount).toBe(60);
    saveMeadow(storage, loaded.meadow);
    expect(storage.dump().get(reserveKey('snow'))).toBe(text);
    expect(JSON.parse(storage.dump().get(arenaKey('snow'))).letters).toHaveLength(60);
  });

  it('F3: отказ резерва снега оставляет исходное сохранение нетронутым', () => {
    const map = new Map();
    const storage = {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => {
        if (String(key).startsWith('letter-meadow:reserve:')) throw new Error('quota');
        map.set(key, String(value));
      },
    };
    const letters = Array.from({ length: 65 }, (_, i) => ({
      id: i + 1, char: RU[i % RU.length], color: 0xe98978, x: 0, z: 0, heading: 0, scale: 0.9,
      motion: 'idle', autonomous: false, pinned: false, groupId: null, personality: null,
      landSide: 1, inWord: false, wordLine: null, wordIndex: null, wordColumn: null, circleTarget: null,
    }));
    const text = JSON.stringify({
      schemaVersion: 3, arena: 'snow', alphabet: 'ru', groupSeq: 1,
      letters, objects: [], word: null, settings: { paused: true }, camera: null,
    });
    map.set(arenaKey('snow'), text);
    expect(loadMeadow(storage, 'snow')).toEqual({ ok: false, error: 'reserve-failed' });
    expect(map.get(arenaKey('snow'))).toBe(text);
    const model = captureMeadow({ arena: 'snow', alphabet: 'ru', letters: letters.slice(0, 65).map((l) => makeLetter(l.id, l.char, 0, 0)) });
    expect(saveMeadow(storage, model)).toBe(false);
    expect(map.get(arenaKey('snow'))).toBe(text);
    expect(map.has(reserveKey('snow'))).toBe(false);
  });
});

describe('целостность категорий полки снега (A04)', () => {
  it('все арены по-прежнему имеют определённые цвета категорий и полный набор вариантов', () => {
    for (const arena of ARENAS) {
      for (const group of arena.groups) {
        expect(Number.isInteger(group.dot), `${arena.id}/${group.id}`).toBe(true);
        expect(group.variants.length).toBeGreaterThan(0);
        for (const variantId of group.variants) {
          expect(resolveObject(variantId), `${arena.id}/${group.id}/${variantId}`).toBeTruthy();
        }
      }
    }
    const snowVariants = getArena('snow').groups.flatMap((group) => group.variants);
    for (const entry of SNOW_CATALOG) expect(snowVariants).toContain(entry.id);
  });
});
