import { describe, expect, it } from 'vitest';
import { COURT_MARK_OFFSET, YARD_LAYOUTS, groundDistance } from '../../src/yard-places.js';
import { ARENAS, ARENA_IDS, DEFAULT_ARENA, FIELD_BOUNDS, getArena } from '../../src/arenas.js';
import {
  FOREST_CATALOG,
  MAX_SCENE_OBJECTS,
  canPlaceAt,
  clampObjectPosition,
  createForestObjectMesh,
  forestObjectBounds,
  isForestVariant,
  letterPlatformHeight,
  obstaclesFromObjects,
  planInitialObjects,
  platformAt,
  platformRadius,
  platformTopHeight,
  resolveObject,
  shelteringObjectIds,
} from '../../src/objects.js';
import { LETTER_HEIGHT, OBJECT_CATALOG, OBJECT_PALETTE, getObject } from '../../src/object-catalog.js';
import {
  ACTIVE_ARENA_KEY,
  SCHEMA_VERSION,
  STORAGE_KEY,
  arenaKey,
  captureMeadow,
  loadActiveArena,
  loadMeadow,
  migrateSave,
  moveLetters,
  parseMeadow,
  saveActiveArena,
  saveMeadow,
  serializeMeadow,
} from '../../src/state.js';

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

describe('абстракция арены', () => {
  it('четыре арены: луг по умолчанию, лес, берег и снежная поляна, идентификаторы уникальны', () => {
    expect(ARENA_IDS).toEqual(['meadow', 'forest', 'beach', 'snow']);
    expect(DEFAULT_ARENA).toBe('meadow');
    expect(new Set(ARENA_IDS).size).toBe(ARENAS.length);
    expect(getArena('meadow').id).toBe('meadow');
    expect(getArena('forest').id).toBe('forest');
    expect(getArena('beach').id).toBe('beach');
    expect(getArena('snow').id).toBe('snow');
    expect(getArena('nope').id).toBe(DEFAULT_ARENA);
  });

  it('у каждой арены своё окружение, группы предметов и зоны размещения', () => {
    for (const arena of ARENAS) {
      expect(typeof arena.buildEnvironment).toBe('function');
      expect(arena.groups.length).toBeGreaterThan(0);
      expect(typeof arena.zones.river).toBe('boolean');
      expect(arena.openCenter.radius).toBeGreaterThan(0);
      expect(arena.picture).toContain('<svg');
    }
    expect(getArena('meadow').zones.river).toBe(true);
    expect(getArena('forest').zones.river).toBe(false);
    expect(getArena('beach').zones.sea).toBe(true);
    expect(getArena('snow').zones.ice).toBe(true);
    for (const id of ['meadow', 'forest', 'beach']) expect(getArena(id).zones.ice).toBe(false);
    expect(getArena('snow').zones.river).toBe(false);
    expect(getArena('snow').zones.sea).toBe(false);
    expect(getArena('meadow').groups).toHaveLength(4);
    expect(getArena('forest').groups).toHaveLength(3);
    expect(getArena('beach').groups).toHaveLength(3);
    expect(getArena('snow').groups).toHaveLength(3);
  });

  it('идентификатор арены и версия схемы присутствуют в данных сцены', () => {
    const model = captureMeadow({ arena: 'forest', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] });
    const data = JSON.parse(serializeMeadow(model));
    expect(data.arena).toBe('forest');
    expect(data.schemaVersion).toBe(SCHEMA_VERSION);
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.arena).toBe('forest');
  });

  it('captureMeadow без арены использует луг (обратная совместимость)', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [] });
    expect(model.arena).toBe('meadow');
    expect(parseMeadow(serializeMeadow(model)).meadow.arena).toBe('meadow');
  });

  it('неизвестный идентификатор арены отвергается', () => {
    const model = captureMeadow({ arena: 'forest', alphabet: 'ru', letters: [] });
    const data = JSON.parse(serializeMeadow(model));
    data.arena = 'nope';
    expect(parseMeadow(JSON.stringify(data))).toEqual({ ok: false, error: 'arena' });
    delete data.arena;
    expect(parseMeadow(JSON.stringify(data))).toEqual({ ok: false, error: 'arena' });
  });
});

describe('отдельное сохранение каждой арены', () => {
  it('ключ сцены выводится из арены; луг остаётся на прежнем ключе', () => {
    expect(arenaKey('meadow')).toBe(STORAGE_KEY);
    expect(arenaKey('forest')).not.toBe(STORAGE_KEY);
    expect(arenaKey('forest')).toContain('forest');
  });

  it('сцены двух арен хранятся и восстанавливаются раздельно', () => {
    const storage = fakeStorage();
    const meadow = captureMeadow({
      arena: 'meadow', alphabet: 'ru',
      letters: [makeLetter(1, 'а', -2, -3)],
      objects: [makeObject(1, 'daisy', -7.6, -2.2)],
    });
    const forest = captureMeadow({
      arena: 'forest', alphabet: 'ru',
      letters: [makeLetter(1, 'б', 2, 3), makeLetter(2, 'в', 4, 1)],
      objects: [makeObject(1, 'stump', -6.8, -3.4), makeObject(2, 'pinecone', -7.6, -1.2)],
    });
    expect(saveMeadow(storage, meadow)).toBe(true);
    expect(saveMeadow(storage, forest)).toBe(true);
    expect(storage.dump().has(arenaKey('meadow'))).toBe(true);
    expect(storage.dump().has(arenaKey('forest'))).toBe(true);

    const backMeadow = loadMeadow(storage, 'meadow');
    const backForest = loadMeadow(storage, 'forest');
    expect(backMeadow.ok).toBe(true);
    expect(backForest.ok).toBe(true);
    expect(backMeadow.meadow.arena).toBe('meadow');
    expect(backForest.meadow.arena).toBe('forest');
    expect(backMeadow.meadow.letters).toHaveLength(1);
    expect(backForest.meadow.letters).toHaveLength(2);
    expect(backMeadow.meadow.objects[0].variant).toBe('daisy');
    expect(backForest.meadow.objects.map((o) => o.variant)).toEqual(['stump', 'pinecone']);
  });

  it('повреждённая сцена одной арены не ломает другую', () => {
    const storage = fakeStorage();
    saveMeadow(storage, captureMeadow({ arena: 'forest', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] }));
    storage.setItem(arenaKey('meadow'), 'сломано');
    expect(loadMeadow(storage, 'meadow').ok).toBe(false);
    expect(loadMeadow(storage, 'forest').ok).toBe(true);
  });

  it('активная арена запоминается и восстанавливается, чужое значение — луг', () => {
    const storage = fakeStorage();
    expect(loadActiveArena(storage)).toBe('meadow');
    expect(saveActiveArena(storage, 'forest')).toBe(true);
    expect(storage.dump().get(ACTIVE_ARENA_KEY)).toBe('forest');
    expect(loadActiveArena(storage)).toBe('forest');
    storage.setItem(ACTIVE_ARENA_KEY, 'nope');
    expect(loadActiveArena(storage)).toBe('meadow');
  });

  it('лесные предметы проходят разбор сохранения наравне с базовыми', () => {
    const model = captureMeadow({
      arena: 'forest', alphabet: 'ru', letters: [],
      objects: [makeObject(1, 'stump-wide', 6.6, -3.0, 1.2), makeObject(2, 'forest-bush', -7, -4.6)],
    });
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.objects[0]).toMatchObject({ id: 1, variant: 'stump-wide', heading: 1.2 });
    expect(parsed.meadow.objects[1].variant).toBe('forest-bush');
  });
});

describe('миграция схемы в версию 5 (арена, облик и настройки звука)', () => {
  it('версия 1 (без предметов) мигрирует в луг с пустым списком предметов', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', -2, -3)] });
    const old = JSON.parse(serializeMeadow(model));
    old.schemaVersion = 1;
    delete old.objects;
    delete old.arena;
    const migrated = migrateSave(old);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.arena).toBe('meadow');
    expect(migrated.objects).toEqual([]);
    const parsed = parseMeadow(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.arena).toBe('meadow');
    expect(parsed.meadow.letters).toHaveLength(1);
  });

  it('версия 2 (предметы без арены) мигрирует в луг, предметы сохраняются', () => {
    const model = captureMeadow({
      alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)],
      objects: [makeObject(1, 'shrub', -6.9, -3.6, 0.3)],
    });
    const old = JSON.parse(serializeMeadow(model));
    old.schemaVersion = 2;
    delete old.arena;
    const migrated = migrateSave(old);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.arena).toBe('meadow');
    expect(migrated.objects).toHaveLength(1);
    const parsed = parseMeadow(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.objects[0].variant).toBe('shrub');
  });

  it('migrateSave не трогает актуальную и чужую версии', () => {
    const current = JSON.parse(serializeMeadow(captureMeadow({ alphabet: 'ru', letters: [] })));
    expect(migrateSave(current)).toBeNull();
    expect(migrateSave({ schemaVersion: 99 })).toBeNull();
    expect(migrateSave(null)).toBeNull();
  });
});

describe('лесной каталог и единый резолвер', () => {
  it('базовый каталог T5 не изменился (ровно 18 вариантов)', () => {
    expect(OBJECT_CATALOG).toHaveLength(18);
    expect(getObject('stump')).toBeUndefined();
  });

  it('resolveObject объединяет базовые и лесные варианты', () => {
    expect(resolveObject('daisy')).toBe(getObject('daisy'));
    expect(resolveObject('stump').theme).toBe('forest');
    expect(resolveObject('nope')).toBeUndefined();
    expect(isForestVariant('stump')).toBe(true);
    expect(isForestVariant('daisy')).toBe(false);
  });

  it('лесной набор покрывает пни, брёвна, шишки, грибы и кусты', () => {
    const ids = FOREST_CATALOG.map((entry) => entry.id);
    for (const required of ['stump', 'stump-wide', 'log', 'pinecone', 'forest-bush']) {
      expect(ids).toContain(required);
    }
    const groups = new Set(FOREST_CATALOG.map((entry) => entry.group));
    expect(groups).toEqual(new Set(['forest-wood', 'forest-floor', 'forest-plants']));
    for (const entry of FOREST_CATALOG) {
      expect(entry.size.height).toBeGreaterThanOrEqual(0.1);
      expect(entry.size.height).toBeLessThanOrEqual(1.2);
      expect(typeof entry.movable).toBe('boolean');
    }
  });

  it('лесные модели строятся в едином масштабе, основание на y=0, детерминированы', () => {
    for (const entry of FOREST_CATALOG) {
      const bounds = forestObjectBounds(entry.id);
      expect(bounds.height).toBeCloseTo(entry.size.height * LETTER_HEIGHT, 5);
      expect(bounds.minY).toBeCloseTo(0, 5);
      expect(bounds.width).toBeGreaterThan(0);
      const a = createForestObjectMesh(entry.id, { seed: 7 });
      const b = createForestObjectMesh(entry.id, { seed: 7 });
      expect(a.children.length).toBe(b.children.length);
      expect(a.userData.object.id).toBe(entry.id);
    }
    expect(() => createForestObjectMesh('nope')).toThrow();
  });

  it('начальная расстановка леса: все группы, центр открыт, детерминирована', () => {
    const records = planInitialObjects(MAX_SCENE_OBJECTS, 'forest');
    const arena = getArena('forest');
    expect(records.length).toBeGreaterThan(0);
    expect(records.length).toBeLessThanOrEqual(MAX_SCENE_OBJECTS);
    expect(records).toEqual(planInitialObjects(MAX_SCENE_OBJECTS, 'forest'));
    const groups = new Set(records.map((r) => resolveObject(r.variant).group));
    for (const group of arena.groups) expect(groups.has(group.id)).toBe(true);
    for (const record of records) {
      expect(Math.hypot(record.x - arena.openCenter.x, record.z - arena.openCenter.z))
        .toBeGreaterThanOrEqual(arena.openCenter.radius);
      expect(canPlaceAt(resolveObject(record.variant), record.x, record.z, [], arena)).toBe(true);
    }
    const stumps = records.filter((r) => resolveObject(r.variant).platform);
    expect(stumps.length).toBeGreaterThanOrEqual(2);
  });

  it('расстановка луга не изменилась и не использует лесные варианты', () => {
    const records = planInitialObjects();
    for (const record of records) expect(isForestVariant(record.variant)).toBe(false);
    expect(records).toEqual(planInitialObjects(MAX_SCENE_OBJECTS, 'meadow'));
  });
});

describe('площадка-пень: буква стоит на верху пня', () => {
  it('пень — площадка, бревно и шишка — нет', () => {
    expect(resolveObject('stump').platform).toBe(true);
    expect(resolveObject('stump-wide').platform).toBe(true);
    expect(resolveObject('log').platform).toBeFalsy();
    expect(resolveObject('pinecone').platform).toBeFalsy();
  });

  it('высота и радиус площадки выводятся из размера каталога', () => {
    const stump = resolveObject('stump');
    expect(platformTopHeight(stump)).toBeCloseTo(stump.size.height * LETTER_HEIGHT, 5);
    expect(platformRadius(stump)).toBeGreaterThan(0);
    expect(platformRadius(stump)).toBeLessThan(stump.size.width * LETTER_HEIGHT * 0.5);
    expect(platformTopHeight(resolveObject('log'))).toBe(0);
  });

  it('буква над пнём получает высоту, рядом — нет; берётся высшая площадка', () => {
    const objects = [
      { id: 1, variant: 'stump', x: -6.8, z: -3.4 },
      { id: 2, variant: 'stump-wide', x: 6.6, z: -3.0 },
    ];
    const stump = resolveObject('stump');
    const wide = resolveObject('stump-wide');
    expect(platformAt(-6.8, -3.4, objects).id).toBe(1);
    expect(letterPlatformHeight(-6.8, -3.4, objects)).toBeCloseTo(platformTopHeight(stump), 5);
    expect(letterPlatformHeight(6.6, -3.0, objects)).toBeCloseTo(platformTopHeight(wide), 5);
    expect(platformAt(0, 0, objects)).toBeNull();
    expect(letterPlatformHeight(0, 0, objects)).toBe(0);
    const edge = platformRadius(stump) + 0.2;
    expect(letterPlatformHeight(-6.8 + edge, -3.4, objects)).toBe(0);
  });

  it('пень не препятствие для гуляющих букв, лесной куст — препятствие и укрытие', () => {
    const objects = [
      { id: 1, variant: 'stump', x: -6.8, z: -3.4 },
      { id: 2, variant: 'forest-bush', x: -7.0, z: -4.6 },
    ];
    const obstacles = obstaclesFromObjects(objects);
    expect(obstacles.map((o) => o.x)).toEqual([-7.0]);
    expect(shelteringObjectIds(-7.0, -4.6, objects)).toEqual([2]);
    expect(shelteringObjectIds(-6.8, -3.4, objects)).toEqual([]);
  });
});

describe('размещение и перенос зависят от арены', () => {
  it('в лесу нет реки: предмет ставится там, где луг бы отверг', () => {
    const meadow = getArena('meadow');
    const forest = getArena('forest');
    const entry = resolveObject('daisy');
    expect(canPlaceAt(entry, -5.25, 0, [], meadow)).toBe(false);
    expect(canPlaceAt(entry, -5.25, 0, [], forest)).toBe(true);
  });

  it('перенос предмета в лесу не выталкивает из реки', () => {
    const forest = getArena('forest');
    const spot = clampObjectPosition(-5.25, 0, forest);
    expect(spot.x).toBeCloseTo(-5.25, 5);
    const meadowSpot = clampObjectPosition(-5.25, 0);
    expect(Math.abs(meadowSpot.x - -5.25)).toBeGreaterThan(0.3);
  });

  it('перенос группы в лесу не удерживает берег реки', () => {
    const records = [makeLetter(1, 'а', -7, 0, { landSide: -1 })].map((l) => ({
      id: l.id, char: l.char, x: l.root.position.x, z: l.root.position.z, landSide: l.landSide,
    }));
    const forest = getArena('forest');
    const movedForest = moveLetters(records, [1], 5, 0, forest);
    expect(movedForest[0].x).toBeCloseTo(-2, 5);
    const movedMeadow = moveLetters(records, [1], 5, 0);
    expect(movedMeadow[0].x).toBeLessThan(-5);
  });

  it('границы поля общие для арен', () => {
    expect(FIELD_BOUNDS).toEqual({ x: 9.25, z: 7.1 });
    const forest = getArena('forest');
    const spot = clampObjectPosition(50, 50, forest);
    expect(spot.x).toBeLessThanOrEqual(FIELD_BOUNDS.x);
    expect(spot.z).toBeLessThanOrEqual(FIELD_BOUNDS.z);
  });
});

describe('целостность категорий полки (A04)', () => {
  it('цвет каждой категории определён и преобразуется без ошибки', () => {
    for (const arena of ARENAS) {
      for (const group of arena.groups) {
        expect(Number.isInteger(group.dot), `${arena.id}/${group.id}`).toBe(true);
        expect(group.dot).toBeGreaterThanOrEqual(0);
        expect(group.dot).toBeLessThanOrEqual(0xffffff);
        expect(() => group.dot.toString(16)).not.toThrow();
        expect(group.variants.length).toBeGreaterThan(0);
        for (const variantId of group.variants) {
          expect(resolveObject(variantId), `${arena.id}/${group.id}/${variantId}`).toBeTruthy();
        }
      }
    }
  });

  it('лесная категория «Пни и брёвна» использует цвет коры из палитры', () => {
    const wood = getArena('forest').groups.find((group) => group.id === 'forest-wood');
    expect(wood.dot).toBe(OBJECT_PALETTE.trunk);
    expect(OBJECT_PALETTE.trunk).toBe(0x72553a);
    expect(wood.variants).toEqual(['stump', 'stump-wide', 'log']);
  });

  it('полка покрывает все варианты каталога без пропусков', () => {
    const meadowVariants = getArena('meadow').groups.flatMap((group) => group.variants);
    expect(meadowVariants.sort()).toEqual(OBJECT_CATALOG.map((entry) => entry.id).sort());
    const forestVariants = getArena('forest').groups.flatMap((group) => group.variants);
    for (const entry of FOREST_CATALOG) expect(forestVariants).toContain(entry.id);
  });
});


describe('Двор на каждой арене', () => {
  for (const arena of ARENAS) {
    it(arena.name + ' — крыльцо, площадка и зритель имеют отдельные места', () => {
      const { court, bench, room, host, guest, placeAt, floorHeight } = YARD_LAYOUTS[arena.id];
      expect(placeAt(room.x, room.z)).toBe('house');
      for (const spot of [host, guest]) expect(placeAt(spot.x, spot.z)).toBe('porch');
      expect(groundDistance(host, guest)).toBeGreaterThan(1.5);
      expect(placeAt(bench.x, bench.z)).toBe('bench');
      expect(floorHeight(bench.x, bench.z)).toBeGreaterThan(floorHeight(court.x, court.z));
      for (const side of [-1, 1]) {
        const mark = { x: court.x + side * COURT_MARK_OFFSET, z: court.z };
        expect(placeAt(mark.x, mark.z)).toBe('court');
        expect(groundDistance(mark, bench)).toBeGreaterThan(1.5);
        expect(Math.abs(mark.x)).toBeLessThan(FIELD_BOUNDS.x);
        expect(Math.abs(mark.z)).toBeLessThan(FIELD_BOUNDS.z);
      }
      expect(groundDistance(court, arena.openCenter) - court.radius).toBeGreaterThan(arena.openCenter.radius);
      for (const spot of [room, host, bench, court]) {
        expect(canPlaceAt(resolveObject('daisy'), spot.x, spot.z, [], arena)).toBe(false);
      }
    });
  }
});
