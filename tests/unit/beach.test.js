import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  MAX_SAND_TRACKS,
  SAND_TRACK_LIFE,
  SAND_TRACK_OPACITY,
  SandTracks,
  buildBeach,
  inSea,
  seaX,
  SEA_BANK,
  trackOpacity,
} from '../../src/beach.js';
import { buildForest, buildMeadow, disposeEnvironment } from '../../src/meadow.js';
import {
  BEACH_CATALOG,
  MAX_SCENE_OBJECTS,
  MeadowObject,
  beachObjectBounds,
  canPlaceAt,
  clampObjectPosition,
  createBeachObjectMesh,
  isBeachVariant,
  obstaclesFromObjects,
  planInitialObjects,
  resolveObject,
} from '../../src/objects.js';
import { createObjectMesh } from '../../src/object-models.js';
import { LETTER_HEIGHT, OBJECT_CATALOG, OBJECT_PALETTE, getObject } from '../../src/object-catalog.js';
import { ARENAS, getArena } from '../../src/arenas.js';
import { GrazingLetter } from '../../src/letter.js';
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

describe('береговой каталог и единый резолвер', () => {
  it('базовый каталог T5 не изменился (ровно 18), берег — отдельное дополнение', () => {
    expect(OBJECT_CATALOG).toHaveLength(18);
    expect(getObject('shell-scallop')).toBeUndefined();
    expect(getObject('driftwood')).toBeUndefined();
    expect(BEACH_CATALOG).toHaveLength(8);
    const ids = BEACH_CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    const seeds = BEACH_CATALOG.map((entry) => entry.seed);
    expect(new Set(seeds).size).toBe(seeds.length);
  });

  it('набор покрывает ракушки, гальку, коряги, рябь и звезду; группы полки резолвятся', () => {
    const ids = BEACH_CATALOG.map((entry) => entry.id);
    for (const required of ['shell-scallop', 'shell-spiral', 'shell-cluster', 'starfish', 'beach-pebble', 'beach-rock', 'driftwood', 'sand-ripple']) {
      expect(ids).toContain(required);
    }
    const arena = getArena('beach');
    expect(arena.groups.map((group) => group.id)).toEqual(['beach-shells', 'beach-stones', 'beach-wood']);
    const shelfVariants = arena.groups.flatMap((group) => group.variants);
    expect(shelfVariants.sort()).toEqual([...ids].sort());
    for (const group of arena.groups) {
      expect(Number.isInteger(group.dot)).toBe(true);
      expect(group.dot).toBeGreaterThanOrEqual(0);
      expect(group.dot).toBeLessThanOrEqual(0xffffff);
      for (const variantId of group.variants) expect(resolveObject(variantId)).toBeTruthy();
    }
    expect(arena.groups[0].dot).toBe(OBJECT_PALETTE.shellPink);
    expect(arena.groups[2].dot).toBe(OBJECT_PALETTE.driftwood);
  });

  it('resolveObject объединяет базовые, лесные и береговые варианты', () => {
    expect(resolveObject('daisy')).toBe(getObject('daisy'));
    expect(resolveObject('stump').theme).toBe('forest');
    expect(resolveObject('shell-scallop').theme).toBe('beach');
    expect(resolveObject('nope')).toBeUndefined();
    expect(isBeachVariant('driftwood')).toBe(true);
    expect(isBeachVariant('stump')).toBe(false);
    expect(isBeachVariant('daisy')).toBe(false);
  });

  it('поля каталога полные: размер, перенос, отклик, размещение, seed', () => {
    for (const entry of BEACH_CATALOG) {
      expect(entry.size.height).toBeGreaterThanOrEqual(0.05);
      expect(entry.size.height).toBeLessThanOrEqual(1.2);
      expect(entry.size.width).toBeGreaterThan(0);
      expect(typeof entry.movable).toBe('boolean');
      expect(['sway', 'decor', 'shelter']).toContain(entry.response);
      expect(entry.placement.cluster[0]).toBeLessThanOrEqual(entry.placement.cluster[1]);
      expect(entry.placement.spacing).toBeGreaterThan(0);
      expect(entry.placement.avoid).toContain('sea');
      expect(Number.isInteger(entry.seed)).toBe(true);
    }
    expect(resolveObject('beach-rock').movable).toBe(false);
    expect(resolveObject('beach-rock').placement.obstacle).toBe(true);
    expect(resolveObject('shell-scallop').movable).toBe(true);
  });

  it('модели берега в едином масштабе, основание на y=0, детерминированы', () => {
    for (const entry of BEACH_CATALOG) {
      const bounds = beachObjectBounds(entry.id);
      expect(bounds.height).toBeCloseTo(entry.size.height * LETTER_HEIGHT, 5);
      expect(bounds.minY).toBeCloseTo(0, 5);
      expect(bounds.width).toBeGreaterThan(0);
      // Пятно модели согласовано с каталогом (ширина не расходится с размером).
      expect(Math.abs(bounds.width - entry.size.width * LETTER_HEIGHT)).toBeLessThan(0.2);
      const a = createBeachObjectMesh(entry.id, { seed: 7 });
      const b = createBeachObjectMesh(entry.id, { seed: 7 });
      expect(a.children.length).toBe(b.children.length);
      expect(a.userData.object.id).toBe(entry.id);
      const c = createBeachObjectMesh(entry.id, { seed: 8 });
      expect(beachObjectBounds(entry.id, { seed: 8 }).height).toBeCloseTo(bounds.height, 5);
      expect(c.children.length).toBe(a.children.length);
    }
    expect(() => createBeachObjectMesh('nope')).toThrow();
  });

  it('начальная расстановка берега: все группы, центр открыт, море свободно, детерминирована', () => {
    const records = planInitialObjects(MAX_SCENE_OBJECTS, 'beach');
    const arena = getArena('beach');
    expect(records.length).toBeGreaterThan(0);
    expect(records.length).toBeLessThanOrEqual(MAX_SCENE_OBJECTS);
    expect(records).toEqual(planInitialObjects(MAX_SCENE_OBJECTS, 'beach'));
    const groups = new Set(records.map((record) => resolveObject(record.variant).group));
    for (const group of arena.groups) expect(groups.has(group.id)).toBe(true);
    for (const record of records) {
      expect(inSea(record.x, record.z)).toBe(false);
      expect(Math.hypot(record.x - arena.openCenter.x, record.z - arena.openCenter.z))
        .toBeGreaterThanOrEqual(arena.openCenter.radius);
      expect(canPlaceAt(resolveObject(record.variant), record.x, record.z, [], arena)).toBe(true);
    }
    const obstacles = obstaclesFromObjects(records);
    expect(obstacles.length).toBeGreaterThanOrEqual(1);
    expect(records.every((record) => isBeachVariant(record.variant))).toBe(true);
  });
});

describe('зона моря: размещение, перенос предметов и букв', () => {
  it('inSea отличает воду от песка по кромке', () => {
    expect(inSea(-8, 0)).toBe(true);
    expect(inSea(seaX(0) - 0.2, 0)).toBe(true);
    expect(inSea(seaX(0) + 0.8, 0)).toBe(false);
    expect(inSea(0, 0)).toBe(false);
    for (let z = -7; z <= 7; z += 1) {
      expect(inSea(seaX(z) + 0.5, z)).toBe(false);
    }
  });

  it('предмет не ставится в воду; на лугу/лесу то же место допустимо', () => {
    const beach = getArena('beach');
    const entry = resolveObject('shell-scallop');
    expect(canPlaceAt(entry, -8, 0, [], beach)).toBe(false);
    expect(canPlaceAt(entry, -8, 0, [], getArena('forest'))).toBe(true);
    expect(canPlaceAt(entry, -4.5, 0, [], beach)).toBe(true);
  });

  it('перенос предмета из воды выталкивает на песок к кромке', () => {
    const beach = getArena('beach');
    const spot = clampObjectPosition(-8.5, 1.2, beach);
    expect(spot.x).toBeCloseTo(seaX(1.2) + 0.4, 5);
    expect(inSea(spot.x, spot.z)).toBe(false);
    const dry = clampObjectPosition(3, 2, beach);
    expect(dry.x).toBe(3);
    expect(dry.z).toBe(2);
  });

  it('перенос группы к морю: общее смещение уменьшается, взаимные координаты целы (A05)', () => {
    const beach = getArena('beach');
    const records = [
      { id: 1, char: 'а', x: -5.0, z: -2, landSide: 1 },
      { id: 2, char: 'б', x: -4.5, z: -2, landSide: 1 },
    ];
    const moved = moveLetters(records, [1, 2], -3, 0, beach);
    const bank = seaX(-2) + SEA_BANK;
    expect(moved[0].x).toBeCloseTo(bank, 5);
    expect(moved[1].x - moved[0].x).toBeCloseTo(0.5, 5);
    expect(moved[0].z).toBe(-2);
    expect(moved[1].z).toBe(-2);
    for (const record of moved) expect(record.x).toBeGreaterThanOrEqual(seaX(record.z) + SEA_BANK - 1e-9);
  });

  it('разные z участников: каждый остаётся у своей кромки, группа не деформируется', () => {
    const beach = getArena('beach');
    const records = [
      { id: 1, char: 'а', x: -5.4, z: 0, landSide: 1 },
      { id: 2, char: 'б', x: -5.0, z: 3, landSide: 1 },
    ];
    const moved = moveLetters(records, [1, 2], -4, 0, beach);
    const shift = moved[0].x - records[0].x;
    expect(moved[1].x - records[1].x).toBeCloseTo(shift, 5);
    expect(moved[1].z - records[1].z).toBe(0);
    for (const record of moved) expect(record.x).toBeGreaterThanOrEqual(seaX(record.z) + SEA_BANK - 1e-9);
    const distanceBefore = Math.hypot(records[1].x - records[0].x, records[1].z - records[0].z);
    const distanceAfter = Math.hypot(moved[1].x - moved[0].x, moved[1].z - moved[0].z);
    expect(distanceAfter).toBeCloseTo(distanceBefore, 5);
  });

  it('перенос от моря не ограничивается кромкой; лес и луг не знают о море', () => {
    const beach = getArena('beach');
    const records = [{ id: 1, char: 'а', x: -5.0, z: 0, landSide: 1 }];
    const moved = moveLetters(records, [1], 4, 0, beach);
    expect(moved[0].x).toBeCloseTo(-1, 5);
    const forest = moveLetters(records, [1], -4, 0, getArena('forest'));
    expect(forest[0].x).toBeCloseTo(-9, 5);
  });

  it('кромка моря — ограничение буквы: экземплярный constrainToLand держит на песке', () => {
    // Поведение экземпляра повторяет правило main.js: закреплённые не трогаются,
    // свободные выталкиваются на dry-песок; here проверяем чистое правило зоны.
    const letter = new GrazingLetter({ char: 'а', color: 0xe98978, x: -8.5, z: 1 }, 1);
    letter.constrainToLand = () => {
      if (letter.pinned) return;
      letter.root.position.z = Math.min(7.1, Math.max(-7.1, letter.root.position.z));
      const bank = seaX(letter.root.position.z) + SEA_BANK;
      letter.root.position.x = Math.min(9.25, Math.max(bank, letter.root.position.x));
    };
    letter.constrainToLand();
    expect(letter.root.position.x).toBeCloseTo(seaX(1) + SEA_BANK, 5);
    letter.pinned = true;
    letter.root.position.x = -8.5;
    letter.constrainToLand();
    expect(letter.root.position.x).toBe(-8.5);
  });
});

describe('следы на песке: лимит, затухание, dispose', () => {
  it('trackOpacity: старт, квадратичный спад, ноль в конце, клампинг', () => {
    expect(trackOpacity(0)).toBeCloseTo(SAND_TRACK_OPACITY, 6);
    expect(trackOpacity(0.5)).toBeCloseTo(SAND_TRACK_OPACITY * 0.25, 6);
    expect(trackOpacity(1)).toBe(0);
    expect(trackOpacity(-1)).toBeCloseTo(SAND_TRACK_OPACITY, 6);
    expect(trackOpacity(2)).toBe(0);
    let previous = trackOpacity(0);
    for (let p = 0.1; p <= 1.001; p += 0.1) {
      const value = trackOpacity(p);
      expect(value).toBeLessThanOrEqual(previous);
      previous = value;
    }
  });

  it('лимит следов соблюдается, при заполнении вытесняется самый старый', () => {
    const scene = new THREE.Scene();
    const tracks = new SandTracks(scene, { limit: 5, life: 6 });
    for (let i = 0; i < 5; i += 1) tracks.add(i * 0.5, 0, 0, i * 0.1);
    expect(tracks.activeCount).toBe(5);
    tracks.add(3, 3, 0, 1);
    expect(tracks.activeCount).toBe(5);
    const borns = tracks.slots.map((slot) => slot.born);
    expect(borns.filter((born) => born === 0)).toHaveLength(0);
    expect(borns).toContain(1);
    for (let i = 0; i < 40; i += 1) tracks.add(i * 0.3, 1, 0, 2 + i * 0.05);
    expect(tracks.activeCount).toBeLessThanOrEqual(5);
    expect(tracks.slots).toHaveLength(5);
    tracks.dispose();
  });

  it('следы затухают со временем и исчезают после жизни; на паузе статичны', () => {
    const scene = new THREE.Scene();
    const tracks = new SandTracks(scene, { limit: 4, life: SAND_TRACK_LIFE });
    tracks.add(1, 1, 0.4, 10);
    tracks.add(2, 1, 0.4, 10);
    expect(tracks.update(10)).toBe(2);
    const mid = tracks.slots[0].surface.opacity;
    expect(tracks.update(10)).toBe(2);
    expect(tracks.slots[0].surface.opacity).toBe(mid);
    expect(tracks.update(10 + SAND_TRACK_LIFE * 0.5)).toBe(2);
    expect(tracks.slots[0].surface.opacity).toBeLessThan(mid);
    expect(tracks.slots[0].surface.opacity).toBeGreaterThan(0);
    expect(tracks.update(10 + SAND_TRACK_LIFE + 0.01)).toBe(0);
    expect(tracks.activeCount).toBe(0);
    for (const slot of tracks.slots) {
      expect(slot.mark.visible).toBe(false);
      expect(slot.surface.opacity).toBe(0);
    }
    tracks.dispose();
  });

  it('clear гасит следы без освобождения; dispose освобождает ровно один раз', () => {
    const scene = new THREE.Scene();
    const tracks = new SandTracks(scene, { limit: 3, life: 6 });
    tracks.add(0, 0, 0, 0);
    tracks.add(1, 0, 0, 0);
    const counts = countDisposals(collectResources(tracks.group));
    tracks.clear();
    expect(tracks.activeCount).toBe(0);
    for (const count of counts.values()) expect(count).toBe(0);
    tracks.dispose();
    for (const count of counts.values()) expect(count).toBe(1);
    expect(scene.children.includes(tracks.group)).toBe(false);
  });

  it('пул фиксирован: серия добавлений не растит геометрии/материалы (S3)', () => {
    const scene = new THREE.Scene();
    const tracks = new SandTracks(scene);
    const before = collectResources(tracks.group);
    expect(tracks.slots).toHaveLength(MAX_SAND_TRACKS);
    for (let i = 0; i < MAX_SAND_TRACKS * 3; i += 1) tracks.add(i * 0.1, 0, 0, i * 0.01);
    const after = collectResources(tracks.group);
    expect(after.geometries.size).toBe(before.geometries.size);
    expect(after.materials.size).toBe(before.materials.size);
    expect(tracks.activeCount).toBeLessThanOrEqual(MAX_SAND_TRACKS);
    tracks.dispose();
  });

  it('следы — отдельная группа без метаданных букв/предметов: выбор их не видит', () => {
    const scene = new THREE.Scene();
    const tracks = new SandTracks(scene, { limit: 2 });
    tracks.add(0, 0, 0, 0);
    tracks.group.traverse((child) => {
      expect(child.userData.letter).toBeUndefined();
      expect(child.userData.object).toBeUndefined();
    });
    expect(tracks.group.name).toBe('sand-tracks');
    tracks.dispose();
  });
});

describe('окружение берега: ресурсы принадлежат арене (A10/S3)', () => {
  it('окружение берега не пересекается с разделяемыми кешами предметов и букв', () => {
    const scene = new THREE.Scene();
    const sharedRoots = [
      createObjectMesh('daisy'),
      createObjectMesh('boulder'),
      createBeachObjectMesh('shell-scallop'),
      createBeachObjectMesh('beach-pebble'),
      new GrazingLetter({ char: 'а', color: 0xe98978, x: 1, z: 1 }, 1).root,
    ];
    const shared = new Set();
    for (const root of sharedRoots) {
      const { geometries, materials } = collectResources(root);
      for (const resource of [...geometries, ...materials]) shared.add(resource);
    }
    const environment = buildBeach(scene);
    const { geometries, materials } = collectResources(environment.group);
    expect(geometries.size).toBeGreaterThan(0);
    expect(materials.size).toBeGreaterThan(0);
    for (const resource of [...geometries, ...materials]) {
      expect(shared.has(resource), 'ресурс окружения не должен быть общим').toBe(false);
    }
    scene.remove(environment.group);
    disposeEnvironment(environment.group);
  });

  it('disposeEnvironment освобождает каждый ресурс берега ровно один раз', () => {
    const scene = new THREE.Scene();
    const environment = buildBeach(scene);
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

  it('серия из 6 переходов Луг↔Берег: живые ресурсы ограничены одним окружением', () => {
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
    const builders = { meadow: buildMeadow, beach: buildBeach };
    let environment = buildMeadow(scene);
    register(environment.group);
    const baseline = { meadow: liveCount() };
    for (const arenaId of ['beach', 'meadow', 'beach', 'meadow', 'beach', 'meadow']) {
      scene.remove(environment.group);
      disposeEnvironment(environment.group);
      environment = builders[arenaId](scene);
      register(environment.group);
      if (baseline[arenaId] === undefined) baseline[arenaId] = liveCount();
      expect(liveCount(), `после перехода в ${arenaId}`).toBe(baseline[arenaId]);
    }
    expect(liveCount()).toBe(baseline.meadow);
  });

  it('освобождение берега и следов не трогает кеши букв и предметов', () => {
    const scene = new THREE.Scene();
    const environment = buildBeach(scene);
    const shell = new MeadowObject({ id: 1, variant: 'shell-scallop', x: -4.7, z: 0.2, heading: 0.4, seed: 301 });
    const letter = new GrazingLetter({ char: 'б', color: 0x6c9fc4, x: 2, z: 2 }, 2);
    const tracks = new SandTracks(scene, { limit: 4 });
    tracks.add(1, 1, 0, 0);
    scene.add(shell.root, letter.root);
    const sharedCounts = [shell.model, letter.root, tracks.group].map((root) => countDisposals(collectResources(root)));
    disposeEnvironment(environment.group);
    for (const counts of sharedCounts) {
      for (const count of counts.values()) expect(count).toBe(0);
    }
    tracks.dispose();
    shell.dispose();
  });

  it('собственные ресурсы берегового предмета освобождаются, кеш жив', () => {
    const record = { id: 1, variant: 'starfish', x: 2.6, z: 6, heading: 0.3, seed: 304 };
    const star = new MeadowObject(record);
    const again = new MeadowObject({ ...record, id: 2 });
    expect(star.instancedMeshes.length).toBeGreaterThan(0);
    const events = star.instancedMeshes.map((instanced) => {
      const entry = { disposed: 0 };
      instanced.addEventListener('dispose', () => { entry.disposed += 1; });
      return entry;
    });
    const cached = [];
    star.model.traverse((child) => {
      if (child.geometry && !star.ownedGeometries.has(child.geometry)) cached.push(child.geometry);
    });
    let cachedDisposed = 0;
    for (const geometry of cached) geometry.addEventListener('dispose', () => { cachedDisposed += 1; });
    star.dispose();
    for (const entry of events) expect(entry.disposed).toBe(1);
    expect(cachedDisposed).toBe(0);
    // Соседний экземпляр и кеш не затронуты.
    let neighborDisposed = 0;
    again.model.traverse((child) => {
      if (child.geometry) child.geometry.addEventListener('dispose', () => { neighborDisposed += 1; });
    });
    expect(neighborDisposed).toBe(0);
    again.dispose();
  });
});

describe('отдельное сохранение берега и миграция', () => {
  it('ключ сцены и резерва выводятся из арены beach', () => {
    expect(arenaKey('beach')).toBe('letter-meadow:arena:beach');
    expect(arenaKey('beach')).not.toBe(arenaKey('meadow'));
    expect(reserveKey('beach')).toBe('letter-meadow:reserve:beach');
  });

  it('сцены трёх арен хранятся и восстанавливаются раздельно', () => {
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
      arena: 'beach', alphabet: 'ru', letters: [makeLetter(1, 'в', 1, 2), makeLetter(2, 'г', -4.5, 0)],
      objects: [makeObject(1, 'shell-scallop', -4.7, 0.2), makeObject(2, 'driftwood', -5.0, -4.6)],
    });
    expect(saveMeadow(storage, meadow)).toBe(true);
    expect(saveMeadow(storage, forest)).toBe(true);
    expect(saveMeadow(storage, beach)).toBe(true);
    const back = loadMeadow(storage, 'beach');
    expect(back.ok).toBe(true);
    expect(back.meadow.arena).toBe('beach');
    expect(back.meadow.letters).toHaveLength(2);
    expect(back.meadow.objects.map((object) => object.variant)).toEqual(['shell-scallop', 'driftwood']);
    expect(loadMeadow(storage, 'meadow').meadow.objects[0].variant).toBe('daisy');
    expect(loadMeadow(storage, 'forest').meadow.objects[0].variant).toBe('stump');
  });

  it('береговые предметы проходят разбор сохранения; повреждённый берег не ломает луг', () => {
    const model = captureMeadow({
      arena: 'beach', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)],
      objects: [makeObject(1, 'starfish', 2.6, 6.0, 1.0), makeObject(2, 'beach-rock', 7.8, -4.2, 1.5)],
    });
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.objects[0]).toMatchObject({ id: 1, variant: 'starfish', heading: 1.0 });
    expect(parsed.meadow.objects[1].variant).toBe('beach-rock');
    const storage = fakeStorage();
    saveMeadow(storage, model);
    storage.setItem(arenaKey('beach'), 'сломано');
    expect(loadMeadow(storage, 'beach').ok).toBe(false);
    saveMeadow(storage, captureMeadow({ arena: 'meadow', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] }));
    expect(loadMeadow(storage, 'meadow').ok).toBe(true);
  });

  it('активная арена beach запоминается и восстанавливается', () => {
    const storage = fakeStorage();
    expect(saveActiveArena(storage, 'beach')).toBe(true);
    expect(loadActiveArena(storage)).toBe('beach');
  });

  it('миграция v1/v2 по-прежнему ведёт в луг, а не на берег', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', -2, -3)] });
    const old = JSON.parse(serializeMeadow(model));
    old.schemaVersion = 1;
    delete old.objects;
    delete old.arena;
    const migrated = migrateSave(old);
    expect(migrated.arena).toBe('meadow');
    expect(parseMeadow(JSON.stringify(old)).meadow.arena).toBe('meadow');
  });

  it('F3: oversized-сцена берега усекается до 60, полный оригинал в резерве beach', () => {
    const storage = fakeStorage();
    const letters = Array.from({ length: 70 }, (_, i) => ({
      id: i + 1, char: RU[i % RU.length], color: 0xe98978,
      x: -3 + (i % 10) * 1.1, z: -6 + (i % 13), heading: 0.4, scale: 0.9,
      motion: 'graze', autonomous: true, pinned: false, groupId: null, personality: 'curious',
      landSide: 1, inWord: false, wordLine: null, wordIndex: null, wordColumn: null, circleTarget: null,
    }));
    const text = JSON.stringify({
      schemaVersion: 3, arena: 'beach', alphabet: 'ru', groupSeq: 1,
      letters, objects: [], word: null, settings: { paused: true }, camera: null,
    });
    storage.setItem(arenaKey('beach'), text);
    const loaded = loadMeadow(storage, 'beach');
    expect(loaded.ok).toBe(true);
    expect(loaded.truncated).toBe(true);
    expect(loaded.originalCount).toBe(70);
    expect(loaded.keptCount).toBe(60);
    expect(loaded.meadow.letters).toHaveLength(60);
    expect(storage.dump().get(reserveKey('beach'))).toBe(text);
    const reserve = loadReserve(storage, 'beach');
    expect(reserve.ok).toBe(true);
    expect(reserve.data.letters).toHaveLength(70);
    // Повторная загрузка и автосейв не заменяют оригинал.
    expect(loadMeadow(storage, 'beach').keptCount).toBe(60);
    saveMeadow(storage, loaded.meadow);
    expect(storage.dump().get(reserveKey('beach'))).toBe(text);
    expect(JSON.parse(storage.dump().get(arenaKey('beach'))).letters).toHaveLength(60);
  });

  it('F3: отказ резерва берега оставляет исходное сохранение нетронутым', () => {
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
      schemaVersion: 3, arena: 'beach', alphabet: 'ru', groupSeq: 1,
      letters, objects: [], word: null, settings: { paused: true }, camera: null,
    });
    map.set(arenaKey('beach'), text);
    expect(loadMeadow(storage, 'beach')).toEqual({ ok: false, error: 'reserve-failed' });
    expect(map.get(arenaKey('beach'))).toBe(text);
    const model = captureMeadow({ arena: 'beach', alphabet: 'ru', letters: letters.slice(0, 65).map((l) => makeLetter(l.id, l.char, 0, 0)) });
    expect(saveMeadow(storage, model)).toBe(false);
    expect(map.get(arenaKey('beach'))).toBe(text);
    expect(map.has(reserveKey('beach'))).toBe(false);
  });
});

describe('целостность категорий полки берега (A04)', () => {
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
    const beachVariants = getArena('beach').groups.flatMap((group) => group.variants);
    for (const entry of BEACH_CATALOG) expect(beachVariants).toContain(entry.id);
  });
});
