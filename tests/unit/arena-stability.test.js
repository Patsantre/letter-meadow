import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildForest, buildMeadow, disposeEnvironment } from '../../src/meadow.js';
import {
  MAX_SCENE_OBJECTS,
  MeadowObject,
  createForestObjectMesh,
  planInitialObjects,
  resolveObject,
} from '../../src/objects.js';
import { createObjectMesh } from '../../src/object-models.js';
import { GrazingLetter } from '../../src/letter.js';
import {
  captureMeadow,
  loadActiveArena,
  loadMeadow,
  saveActiveArena,
  saveMeadow,
} from '../../src/state.js';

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

// Счётчик dispose-событий каждого ресурса: three диспатчит 'dispose' ровно
// при вызове dispose(), поэтому событие — факт освобождения без WebGL.
function countDisposals(resources) {
  const counts = new Map();
  for (const resource of [...resources.geometries, ...resources.materials]) {
    counts.set(resource, 0);
    resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
  }
  return counts;
}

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
    id, variant, seed: 1,
    root: { position: { x, y: 0.3, z }, rotation: { y: heading } },
  };
}

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

describe('A10: ресурсы окружения принадлежат арене и освобождаются при смене', () => {
  it('окружение луга и леса не пересекается с разделяемыми кешами предметов и букв', () => {
    const scene = new THREE.Scene();
    const sharedRoots = [
      createObjectMesh('daisy'),
      createObjectMesh('boulder'),
      createObjectMesh('shrub'),
      createForestObjectMesh('stump'),
      createForestObjectMesh('forest-bush'),
      new GrazingLetter({ char: 'а', color: 0xe98978, x: 1, z: 1 }, 1).root,
    ];
    const shared = new Set();
    for (const root of sharedRoots) {
      const { geometries, materials } = collectResources(root);
      for (const resource of [...geometries, ...materials]) shared.add(resource);
    }
    for (const build of [buildMeadow, buildForest]) {
      const environment = build(scene);
      const { geometries, materials } = collectResources(environment.group);
      expect(geometries.size).toBeGreaterThan(0);
      expect(materials.size).toBeGreaterThan(0);
      for (const resource of [...geometries, ...materials]) {
        expect(shared.has(resource), 'ресурс окружения не должен быть общим').toBe(false);
      }
      scene.remove(environment.group);
      disposeEnvironment(environment.group);
    }
  });

  it('disposeEnvironment освобождает каждую геометрию/материал ровно один раз (обе арены)', () => {
    for (const build of [buildMeadow, buildForest]) {
      const scene = new THREE.Scene();
      const environment = build(scene);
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
    }
  });

  it('освобождение окружения не трогает разделяемые кеши букв и предметов', () => {
    const scene = new THREE.Scene();
    const environment = buildMeadow(scene);
    const daisy = createObjectMesh('daisy');
    const stump = createForestObjectMesh('stump');
    const letter = new GrazingLetter({ char: 'б', color: 0x6c9fc4, x: 2, z: 2 }, 2);
    scene.add(daisy, stump, letter.root);
    const sharedCounts = [daisy, stump, letter.root].map((root) => countDisposals(collectResources(root)));

    disposeEnvironment(environment.group);

    for (const counts of sharedCounts) {
      for (const count of counts.values()) expect(count).toBe(0);
    }
    // Кеш жив: новая ромашка переиспользует ту же геометрию, а не строит заново.
    const before = collectResources(daisy).geometries;
    const again = collectResources(createObjectMesh('daisy')).geometries;
    for (const geometry of again) expect(before.has(geometry)).toBe(true);
  });

  it('серия из 6 переходов Луг↔Лес: живые ресурсы ограничены одним окружением', () => {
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

    let environment = buildMeadow(scene);
    register(environment.group);
    const baseline = { meadow: liveCount() };
    const builders = { meadow: buildMeadow, forest: buildForest };
    for (const arenaId of ['forest', 'meadow', 'forest', 'meadow', 'forest', 'meadow']) {
      scene.remove(environment.group);
      disposeEnvironment(environment.group);
      environment = builders[arenaId](scene);
      register(environment.group);
      if (baseline[arenaId] === undefined) baseline[arenaId] = liveCount();
      expect(liveCount(), `после перехода в ${arenaId}`).toBe(baseline[arenaId]);
    }
    expect(liveCount()).toBe(baseline.meadow);
    expect(seen.size).toBeGreaterThan(baseline.meadow + baseline.forest);
    expect([...seen.values()].filter((disposed) => disposed).length).toBe(seen.size - baseline.meadow);
  });
});

describe('A10: собственные ресурсы предметов освобождаются, разделяемый кеш жив', () => {
  function objectRecord(id, variant, x, z) {
    return { id, variant, x, z, heading: 0.3, seed: resolveObject(variant).seed };
  }

  it('геометрия слияния и клоны укрытия — свои у экземпляра и освобождаются его dispose', () => {
    const bush = new MeadowObject(objectRecord(1, 'forest-bush', -7, -4.6));
    const shrub = new MeadowObject(objectRecord(2, 'shrub', -6.9, -3.6));
    const bushAgain = new MeadowObject(objectRecord(3, 'forest-bush', 7.2, -4.4));
    expect(bush.ownedGeometries.size).toBeGreaterThan(0);
    expect(shrub.ownedGeometries.size).toBeGreaterThan(0);
    expect(bush.materials.length).toBeGreaterThan(0);
    // Слияние даёт новую геометрию каждому экземпляру, а не общий кеш.
    for (const geometry of bushAgain.ownedGeometries) {
      expect(bush.ownedGeometries.has(geometry)).toBe(false);
    }

    const own = [...bush.ownedGeometries, ...shrub.ownedGeometries, ...bush.materials];
    const counts = new Map(own.map((resource) => [resource, 0]));
    for (const [resource] of counts) {
      resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
    }
    const cached = [];
    bush.model.traverse((child) => {
      if (child.geometry && !bush.ownedGeometries.has(child.geometry)) cached.push(child.geometry);
    });
    const cachedCounts = new Map(cached.map((geometry) => [geometry, 0]));
    for (const [geometry] of cachedCounts) {
      geometry.addEventListener('dispose', () => cachedCounts.set(geometry, cachedCounts.get(geometry) + 1));
    }

    bush.dispose();
    shrub.dispose();

    for (const count of counts.values()) expect(count).toBe(1);
    for (const count of cachedCounts.values()) expect(count).toBe(0);
    // Соседний экземпляр того же варианта не затронут.
    for (const geometry of bushAgain.ownedGeometries) {
      let disposed = 0;
      geometry.addEventListener('dispose', () => { disposed += 1; });
      expect(disposed).toBe(0);
    }
  });

  it('dispose предмета освобождает instance-буферы, но не геометрию кеша', () => {
    const pinecone = new MeadowObject(objectRecord(1, 'pinecone', -7.6, -1.2));
    expect(pinecone.instancedMeshes.length).toBeGreaterThan(0);
    const events = pinecone.instancedMeshes.map((instanced) => {
      const entry = { disposed: 0 };
      instanced.addEventListener('dispose', () => { entry.disposed += 1; });
      return entry;
    });
    const cached = [];
    pinecone.model.traverse((child) => {
      if (child.geometry) cached.push(child.geometry);
    });
    let cachedDisposed = 0;
    for (const geometry of cached) geometry.addEventListener('dispose', () => { cachedDisposed += 1; });
    pinecone.dispose();
    for (const entry of events) expect(entry.disposed).toBe(1);
    expect(cachedDisposed).toBe(0);
  });

  it('серия из 6 переходов с предметами: живые геометрии ограничены одной сценой', () => {
    const scene = new THREE.Scene();
    const seen = new Map();
    const register = (root) => {
      root.traverse((child) => {
        const geometry = child.geometry;
        if (!geometry || seen.has(geometry)) return;
        seen.set(geometry, false);
        geometry.addEventListener('dispose', () => seen.set(geometry, true));
      });
    };
    const liveCount = () => [...seen.values()].filter((disposed) => !disposed).length;
    const builders = { meadow: buildMeadow, forest: buildForest };
    const buildScene = (arenaId) => {
      const environment = builders[arenaId](scene);
      const items = planInitialObjects(MAX_SCENE_OBJECTS, arenaId).map((record) => new MeadowObject(record));
      register(environment.group);
      for (const item of items) register(item.root);
      return { environment, items };
    };
    const clearScene = ({ environment, items }) => {
      scene.remove(environment.group);
      disposeEnvironment(environment.group);
      for (const item of items) {
        scene.remove(item.root);
        item.dispose();
      }
    };

    // Прогрев: кеши предметов обеих арен заполнены, дальше уровень стабилен.
    let current = buildScene('meadow');
    clearScene(current);
    current = buildScene('forest');
    const baseline = { forest: liveCount() };
    clearScene(current);
    current = buildScene('meadow');
    baseline.meadow = liveCount();

    for (const arenaId of ['forest', 'meadow', 'forest', 'meadow', 'forest', 'meadow']) {
      clearScene(current);
      current = buildScene(arenaId);
      expect(liveCount(), `после перехода в ${arenaId}`).toBe(baseline[arenaId]);
    }
    // Кеш переживает серию: новая ромашка строится из живых общих геометрий.
    clearScene(current);
    const daisy = new MeadowObject(objectRecord(1, 'daisy', -7.6, -2.2));
    let reused = 0;
    daisy.model.traverse((child) => {
      if (child.geometry && seen.has(child.geometry) && !seen.get(child.geometry)) reused += 1;
    });
    expect(reused).toBeGreaterThan(0);
  });
});

describe('сохранения арен в серии переходов', () => {
  it('серия Луг→Лес→Луг ×3: расстановка каждой локации переживает переходы и reload', () => {
    const storage = fakeStorage();
    const meadow = captureMeadow({
      arena: 'meadow', alphabet: 'ru',
      letters: [makeLetter(1, 'а', -2, -3), makeLetter(2, 'е', 3, 2)],
      objects: [makeObject(1, 'daisy', -7.6, -2.2), makeObject(2, 'boulder', -8.0, 0.4)],
    });
    const forest = captureMeadow({
      arena: 'forest', alphabet: 'ru',
      letters: [makeLetter(1, 'б', 2, 3)],
      objects: [makeObject(1, 'stump', -6.8, -3.4), makeObject(2, 'pinecone', -7.6, -1.2)],
    });
    expect(saveMeadow(storage, meadow)).toBe(true);
    expect(saveMeadow(storage, forest)).toBe(true);

    const base = {
      meadow: { chars: ['а', 'е'], letterX: [-2, 3], letterZ: [-3, 2], variants: ['daisy', 'boulder'], objectX: [-7.6, -8.0] },
      forest: { chars: ['б'], letterX: [2], letterZ: [3], variants: ['stump', 'pinecone'], objectX: [-6.8, -7.6] },
    };
    const shifts = { meadow: 0, forest: 0 };
    const initial = loadMeadow(storage, 'meadow');
    expect(initial.ok).toBe(true);
    let current = initial.meadow;

    for (const target of ['forest', 'meadow', 'forest', 'meadow', 'forest', 'meadow']) {
      // Ребёнок чуть двигает буквы текущей локации и уходит в другую.
      for (const letter of current.letters) letter.x += 0.05;
      shifts[current.arena] += 1;
      expect(saveMeadow(storage, current)).toBe(true);
      saveActiveArena(storage, target);
      const loaded = loadMeadow(storage, target);
      expect(loaded.ok).toBe(true);
      current = loaded.meadow;
      const want = base[target];
      expect(current.arena).toBe(target);
      expect(current.letters.map((letter) => letter.char)).toEqual(want.chars);
      expect(current.objects.map((object) => object.variant)).toEqual(want.variants);
      current.letters.forEach((letter, i) => {
        expect(letter.x, `${target}/${letter.char}`).toBeCloseTo(want.letterX[i] + 0.05 * shifts[target], 5);
        expect(letter.z, `${target}/${letter.char}`).toBeCloseTo(want.letterZ[i], 5);
      });
      current.objects.forEach((object, i) => {
        expect(object.x, `${target}/${object.variant}`).toBeCloseTo(want.objectX[i], 5);
      });
    }

    // Reload: активная арена та же, обе сцены на своих местах.
    expect(saveMeadow(storage, current)).toBe(true);
    expect(loadActiveArena(storage)).toBe('meadow');
    for (const arenaId of ['meadow', 'forest']) {
      const back = loadMeadow(storage, arenaId);
      expect(back.ok).toBe(true);
      const want = base[arenaId];
      expect(back.meadow.arena).toBe(arenaId);
      expect(back.meadow.letters.map((letter) => letter.char)).toEqual(want.chars);
      back.meadow.letters.forEach((letter, i) => {
        expect(letter.x).toBeCloseTo(want.letterX[i] + 0.05 * shifts[arenaId], 5);
      });
      expect(back.meadow.objects.map((object) => object.variant)).toEqual(want.variants);
      back.meadow.objects.forEach((object, i) => {
        expect(object.x).toBeCloseTo(want.objectX[i], 5);
      });
    }
  });
});
