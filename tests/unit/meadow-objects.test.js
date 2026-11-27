import { describe, expect, it } from 'vitest';
import {
  MAX_ACTIVE_SWAY,
  MAX_SCENE_OBJECTS,
  MeadowObject,
  OPEN_CENTER,
  canPlaceAt,
  canTriggerSway,
  clampObjectPosition,
  deflectAroundObstacles,
  footprintRadius,
  inOpenCenter,
  inPath,
  inRiver,
  obstacleRadius,
  obstaclesFromObjects,
  planInitialObjects,
  resolveObstacleAvoidance,
  shelterRadius,
  shelteringObjectIds,
  swayAngle,
} from '../../src/objects.js';
import { OBJECT_GROUPS, getObject } from '../../src/object-catalog.js';
import {
  SCHEMA_VERSION,
  captureMeadow,
  loadMeadow,
  migrateSave,
  parseMeadow,
  saveMeadow,
  serializeMeadow,
} from '../../src/state.js';

function makeLetter(id, char, x, z, overrides = {}) {
  return {
    id,
    char,
    color: 0xe98978,
    motion: 'graze',
    autonomous: true,
    pinned: false,
    groupId: null,
    personality: { id: 'curious' },
    landSide: 1,
    inWord: false,
    wordLine: null,
    wordColumn: null,
    circleTarget: null,
    root: { position: { x, y: 0.3, z }, rotation: { y: 0.4 }, scale: { x: 0.9 } },
    ...overrides,
  };
}

function makeObject(id, variant, x, z, heading = 0.5) {
  return {
    id,
    variant,
    seed: getObject(variant).seed,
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

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

describe('начальная расстановка предметов', () => {
  it('представлены все четыре группы объектов', () => {
    const records = planInitialObjects();
    const groups = new Set(records.map((record) => getObject(record.variant).group));
    expect(groups.size).toBe(OBJECT_GROUPS.length);
    for (const group of OBJECT_GROUPS) expect(groups.has(group.id)).toBe(true);
  });

  it('расстановка детерминирована и в пределах лимита сцены', () => {
    const a = planInitialObjects();
    const b = planInitialObjects();
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a.length).toBeLessThanOrEqual(MAX_SCENE_OBJECTS);
    expect(new Set(a.map((r) => r.id)).size).toBe(a.length);
  });

  it('центр луга остаётся открытым для слов и свободных букв', () => {
    for (const record of planInitialObjects()) {
      expect(inOpenCenter(record.x, record.z)).toBe(false);
      expect(dist(record, OPEN_CENTER)).toBeGreaterThanOrEqual(OPEN_CENTER.radius);
    }
  });

  it('предметы не ставятся в реку и на дорожку', () => {
    for (const record of planInitialObjects()) {
      expect(inRiver(record.x, record.z)).toBe(false);
      expect(inPath(record.x, record.z)).toBe(false);
    }
  });

  it('соблюдается зазор между предметами и правила размещения', () => {
    const records = planInitialObjects();
    for (let i = 0; i < records.length; i += 1) {
      const entry = getObject(records[i].variant);
      expect(canPlaceAt(entry, records[i].x, records[i].z, records.slice(0, i))).toBe(true);
      for (let j = i + 1; j < records.length; j += 1) {
        const other = getObject(records[j].variant);
        expect(dist(records[i], records[j]))
          .toBeGreaterThanOrEqual(footprintRadius(entry) + footprintRadius(other));
      }
    }
  });

  it('лимит расстановки ограничивает число предметов', () => {
    expect(planInitialObjects(3).length).toBeLessThanOrEqual(3);
    expect(planInitialObjects(0)).toEqual([]);
  });

  it('canPlaceAt отвергает реку, дорожку, центр и тесных соседей', () => {
    const entry = getObject('daisy');
    expect(canPlaceAt(entry, -5.25, 0)).toBe(false); // река
    expect(canPlaceAt(entry, 4.15, 0)).toBe(false); // дорожка
    expect(canPlaceAt(entry, 0.9, 0.8)).toBe(false); // открытый центр
    expect(canPlaceAt(entry, 20, 0)).toBe(false); // вне поля
    const neighbour = { variant: 'daisy', x: -7.6, z: -2.2 };
    expect(canPlaceAt(entry, -7.6, -2.2, [neighbour])).toBe(false); // слишком близко
    expect(canPlaceAt(entry, -7.6, -4.5, [neighbour])).toBe(true);
  });
});

describe('перенос предмета и границы', () => {
  it('перенос ограничен полем', () => {
    const spot = clampObjectPosition(50, 50);
    expect(spot.x).toBeLessThanOrEqual(9.25);
    expect(spot.z).toBeLessThanOrEqual(7.1);
  });

  it('предмет не остаётся в реке после переноса', () => {
    const spot = clampObjectPosition(-5.25, 0);
    expect(inRiver(spot.x, spot.z)).toBe(false);
  });
});

describe('обход крупных препятствий гуляющими буквами', () => {
  const obstacles = [{ x: 0, z: 0, radius: 1 }];

  it('точка внутри препятствия выталкивается за его границу', () => {
    const result = deflectAroundObstacles(0.2, 0, 0.4, obstacles);
    expect(result.moved).toBe(true);
    expect(Math.hypot(result.x, result.z)).toBeGreaterThanOrEqual(1.4 - 1e-6);
  });

  it('точка вне препятствия не меняется', () => {
    const result = deflectAroundObstacles(5, 5, 0.4, obstacles);
    expect(result.moved).toBe(false);
    expect(result.x).toBe(5);
    expect(result.z).toBe(5);
  });

  it('гуляющая буква обходит препятствие, закреплённая и занятая — нет', () => {
    const letters = [
      { id: 1, x: 0.2, z: 0, radius: 0.4, motion: 'walk', pinned: false, isDragged: false, inWord: false, wordTransition: null },
      { id: 2, x: 0.2, z: 0, radius: 0.4, motion: 'walk', pinned: true, isDragged: false, inWord: false, wordTransition: null },
      { id: 3, x: 0.2, z: 0, radius: 0.4, motion: 'walk', pinned: false, isDragged: true, inWord: false, wordTransition: null },
      { id: 4, x: 0.2, z: 0, radius: 0.4, motion: 'walk', pinned: false, isDragged: false, inWord: true, wordTransition: null },
      { id: 5, x: 0.2, z: 0, radius: 0.4, motion: 'graze', pinned: false, isDragged: false, inWord: false, wordTransition: null },
    ];
    const corrections = resolveObstacleAvoidance(letters, obstacles);
    expect(corrections.has(1)).toBe(true);
    expect(corrections.has(2)).toBe(false);
    expect(corrections.has(3)).toBe(false);
    expect(corrections.has(4)).toBe(false);
    expect(corrections.has(5)).toBe(false);
  });

  it('без препятствий правок нет', () => {
    const letters = [{ id: 1, x: 0, z: 0, radius: 0.4, motion: 'walk', pinned: false, isDragged: false, inWord: false, wordTransition: null }];
    expect(resolveObstacleAvoidance(letters, []).size).toBe(0);
  });

  it('obstaclesFromObjects берёт только крупные obstacle-варианты', () => {
    const objects = [
      { id: 1, variant: 'boulder', x: -8, z: 0 },
      { id: 2, variant: 'pebble', x: 0, z: 6 },
      { id: 3, variant: 'shrub', x: -7, z: -3 },
      { id: 4, variant: 'limestone', x: 7, z: -1 },
    ];
    const obstacles = obstaclesFromObjects(objects);
    expect(obstacles.map((o) => o.x)).toEqual([-8, -7, 7]);
    expect(obstacles[0].radius).toBeCloseTo(obstacleRadius(getObject('boulder')), 5);
  });
});

describe('укрытие за кустом', () => {
  it('буква в тени куста получает укрытие, далёкая — нет', () => {
    const objects = [{ id: 1, variant: 'shrub', x: -7, z: -3 }];
    const radius = shelterRadius(getObject('shrub'));
    expect(shelteringObjectIds(-7 + radius * 0.5, -3, objects)).toEqual([1]);
    expect(shelteringObjectIds(-7 + radius + 1, -3, objects)).toEqual([]);
  });

  it('декоративные предметы укрытия не дают', () => {
    const objects = [{ id: 1, variant: 'boulder', x: 0, z: 0 }];
    expect(shelteringObjectIds(0, 0, objects)).toEqual([]);
  });

  it('куст клонирует материал для прозрачности, геометрия остаётся общей', () => {
    const shrub = new MeadowObject({ id: 1, variant: 'shrub', x: 0, z: 0, heading: 0 });
    const daisy = new MeadowObject({ id: 2, variant: 'daisy', x: 1, z: 1, heading: 0 });
    expect(shrub.materials.length).toBeGreaterThan(0);
    expect(daisy.materials.length).toBe(0);
    shrub.setSheltered(true);
    expect(shrub.sheltered).toBe(true);
    expect(shrub.materials[0].opacity).toBeLessThan(1);
    shrub.setSheltered(false);
    expect(shrub.materials[0].opacity).toBe(1);
    const other = new MeadowObject({ id: 3, variant: 'shrub', x: 2, z: 2, heading: 0 });
    expect(other.materials[0]).not.toBe(shrub.materials[0]);
  });
});

describe('отклик покачивания и лимит активных реакций', () => {
  it('swayAngle затухает к краям и ненулевой в середине', () => {
    expect(swayAngle(0)).toBe(0);
    expect(swayAngle(1)).toBe(0);
    expect(Math.abs(swayAngle(0.3))).toBeGreaterThan(0);
  });

  it('лимит одновременных покачиваний соблюдается', () => {
    expect(canTriggerSway(MAX_ACTIVE_SWAY - 1)).toBe(true);
    expect(canTriggerSway(MAX_ACTIVE_SWAY)).toBe(false);
  });

  it('покачивание запускается у sway-варианта и не у декора', () => {
    const daisy = new MeadowObject({ id: 1, variant: 'daisy', x: 0, z: 0, heading: 0 });
    const boulder = new MeadowObject({ id: 2, variant: 'boulder', x: 1, z: 1, heading: 0 });
    expect(daisy.poke(0)).toBe(true);
    expect(boulder.poke(0)).toBe(false);
    expect(daisy.update(0.3)).toBe(true);
    expect(daisy.update(5)).toBe(false);
  });
});

describe('сохранение предметов и миграция схемы', () => {
  it('версия схемы 5 и roundtrip сохраняет типы, варианты, места, повороты', () => {
    expect(SCHEMA_VERSION).toBe(5);
    const objects = [
      makeObject(1, 'daisy', -7.6, -2.2, 0.4),
      makeObject(2, 'shrub', -6.9, -3.6, 1.2),
    ];
    const model = captureMeadow({
      alphabet: 'ru',
      letters: [makeLetter(1, 'а', -2, -3)],
      objects,
      settings: { paused: false },
    });
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.objects).toHaveLength(2);
    expect(parsed.meadow.objects[0]).toMatchObject({ id: 1, variant: 'daisy', heading: 0.4 });
    expect(parsed.meadow.objects[0].x).toBeCloseTo(-7.6, 5);
    expect(parsed.meadow.objects[1].variant).toBe('shrub');
    expect(JSON.parse(serializeMeadow(model)).schemaVersion).toBe(5);
  });

  it('captureMeadow без предметов даёт пустой список (обратная совместимость)', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] });
    expect(model.objects).toEqual([]);
    expect(parseMeadow(serializeMeadow(model)).ok).toBe(true);
  });

  it('миграция со старой версии (без предметов) сохраняет сцену и добавляет пустой список', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', -2, -3), makeLetter(2, 'б', 1, 2)] });
    const old = JSON.parse(serializeMeadow(model));
    old.schemaVersion = 1;
    delete old.objects;
    const migrated = migrateSave(old);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.objects).toEqual([]);
    const parsed = parseMeadow(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.objects).toEqual([]);
    expect(parsed.meadow.letters).toHaveLength(2);
  });

  it('migrateSave не трогает актуальную и чужую версии', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [] });
    expect(migrateSave(JSON.parse(serializeMeadow(model)))).toBeNull();
    expect(migrateSave({ schemaVersion: 99 })).toBeNull();
    expect(migrateSave(null)).toBeNull();
  });

  it('чужая версия схемы по-прежнему отвергается', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [] });
    const data = JSON.parse(serializeMeadow(model));
    data.schemaVersion = SCHEMA_VERSION + 1;
    expect(parseMeadow(JSON.stringify(data))).toEqual({ ok: false, error: 'schema-version' });
  });

  it('неизвестный вариант и дубликаты id предметов отвергаются', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [], objects: [makeObject(1, 'daisy', 0, 6)] });
    const bad = JSON.parse(serializeMeadow(model));
    bad.objects[0].variant = 'nope';
    expect(parseMeadow(JSON.stringify(bad))).toEqual({ ok: false, error: 'object' });
    const dup = JSON.parse(serializeMeadow(model));
    dup.objects.push({ ...dup.objects[0] });
    expect(parseMeadow(JSON.stringify(dup))).toEqual({ ok: false, error: 'duplicate-object-id' });
  });

  it('лимит сохранённых предметов ограничивает разбор', () => {
    const objects = [];
    for (let i = 1; i <= 61; i += 1) objects.push(makeObject(i, 'pebble', (i % 9) - 4, 6));
    const model = captureMeadow({ alphabet: 'ru', letters: [], objects });
    expect(parseMeadow(serializeMeadow(model))).toEqual({ ok: false, error: 'objects' });
  });

  it('save/load восстанавливает предметы из хранилища', () => {
    const storage = fakeStorage();
    const model = captureMeadow({
      alphabet: 'ru',
      letters: [makeLetter(1, 'а', 0, 0)],
      objects: [makeObject(1, 'mushroom-cream', -7.4, 3.4, 0.9)],
    });
    expect(saveMeadow(storage, model)).toBe(true);
    const loaded = loadMeadow(storage);
    expect(loaded.ok).toBe(true);
    expect(loaded.meadow.objects).toHaveLength(1);
    expect(loaded.meadow.objects[0].variant).toBe('mushroom-cream');
  });
});
