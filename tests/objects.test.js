import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  LETTER_HEIGHT, OBJECT_CATALOG, OBJECT_GROUPS, OBJECT_RESPONSES, getObject, objectsByGroup,
} from '../src/object-catalog.js';
import { createObjectMesh, objectBounds } from '../src/object-models.js';

const GROUP_COUNTS = { wildflowers: 4, stones: 5, mushrooms: 4, 'shrubs-herbs': 5 };

function signature(group) {
  group.updateMatrixWorld(true);
  const parts = [];
  group.traverse((object) => {
    if (!object.isMesh) return;
    const round = (v) => Math.round(v * 1e4) / 1e4;
    const entry = [
      object.type,
      object.geometry.attributes.position.count,
      Array.from(object.matrixWorld.elements).map(round),
    ];
    if (object.isInstancedMesh) entry.push(Array.from(object.instanceMatrix.array).map(round));
    parts.push(entry);
  });
  return JSON.stringify(parts);
}

describe('каталог объектов луга', () => {
  it('ровно 18 вариантов в 4 группах', () => {
    expect(OBJECT_CATALOG).toHaveLength(18);
    expect(OBJECT_GROUPS).toHaveLength(4);
    for (const group of OBJECT_GROUPS) {
      expect(objectsByGroup(group.id)).toHaveLength(GROUP_COUNTS[group.id]);
    }
  });

  it('id и названия вариантов уникальны', () => {
    const ids = OBJECT_CATALOG.map((entry) => entry.id);
    const variants = OBJECT_CATALOG.map((entry) => entry.variant);
    expect(new Set(ids).size).toBe(18);
    expect(new Set(variants).size).toBe(18);
  });

  it('каждый вариант ссылается на известную группу и отклик', () => {
    const groupIds = new Set(OBJECT_GROUPS.map((group) => group.id));
    for (const entry of OBJECT_CATALOG) {
      expect(groupIds.has(entry.group)).toBe(true);
      expect(OBJECT_RESPONSES).toContain(entry.response);
      expect(typeof entry.movable).toBe('boolean');
      expect(entry.variant.length).toBeGreaterThan(0);
    }
  });

  it('размеры в разумных пределах относительно буквы', () => {
    for (const entry of OBJECT_CATALOG) {
      expect(entry.size.height).toBeGreaterThanOrEqual(0.1);
      expect(entry.size.height).toBeLessThanOrEqual(1.2);
      expect(entry.size.width).toBeGreaterThanOrEqual(0.1);
      expect(entry.size.width).toBeLessThanOrEqual(1.2);
    }
  });

  it('правила размещения корректны', () => {
    for (const entry of OBJECT_CATALOG) {
      const [min, max] = entry.placement.cluster;
      expect(min).toBeGreaterThanOrEqual(1);
      expect(max).toBeGreaterThanOrEqual(min);
      expect(entry.placement.spacing).toBeGreaterThan(0);
      expect(entry.placement.avoid).toEqual(expect.arrayContaining(['river', 'path']));
      expect(typeof entry.placement.obstacle).toBe('boolean');
    }
  });

  it('крупные препятствия не переносимы, куст даёт укрытие', () => {
    expect(getObject('boulder').movable).toBe(false);
    expect(getObject('boulder').placement.obstacle).toBe(true);
    expect(getObject('shrub').response).toBe('shelter');
    expect(getObject('shrub').movable).toBe(false);
    expect(getObject('pebble').movable).toBe(true);
  });

  it('getObject и objectsByGroup согласованы с каталогом', () => {
    for (const entry of OBJECT_CATALOG) expect(getObject(entry.id)).toBe(entry);
    expect(getObject('nope')).toBeUndefined();
  });
});

describe('процедурные модели объектов', () => {
  it('createObjectMesh строит все 18 вариантов с метаданными', () => {
    for (const entry of OBJECT_CATALOG) {
      const group = createObjectMesh(entry.id);
      expect(group).toBeInstanceOf(THREE.Group);
      expect(group.userData.object.id).toBe(entry.id);
      expect(group.userData.object.group).toBe(entry.group);
      expect(group.children.length).toBeGreaterThan(0);
    }
  });

  it('единый масштаб: высота соответствует каталогу, основание на y=0', () => {
    for (const entry of OBJECT_CATALOG) {
      const bounds = objectBounds(entry.id);
      expect(bounds.height).toBeCloseTo(entry.size.height * LETTER_HEIGHT, 5);
      expect(bounds.minY).toBeCloseTo(0, 5);
      expect(bounds.width).toBeGreaterThan(0);
    }
  });

  it('ширина пятна близка к каталогу (читаемость рядом с буквами)', () => {
    for (const entry of OBJECT_CATALOG) {
      const bounds = objectBounds(entry.id);
      const target = entry.size.width * LETTER_HEIGHT;
      expect(bounds.width).toBeGreaterThanOrEqual(target * 0.55);
      expect(bounds.width).toBeLessThanOrEqual(target * 1.45);
    }
  });

  it('билдеры детерминированы для одного seed', () => {
    for (const entry of OBJECT_CATALOG) {
      expect(signature(createObjectMesh(entry.id, { seed: 7 }))).toBe(signature(createObjectMesh(entry.id, { seed: 7 })));
      expect(signature(createObjectMesh(entry.id))).toBe(signature(createObjectMesh(entry.id)));
    }
  });

  it('геометрия и материалы переиспользуются (кеш)', () => {
    const a = createObjectMesh('daisy');
    const b = createObjectMesh('daisy');
    const meshA = a.children.find((child) => child.isMesh);
    const meshB = b.children.find((child) => child.isMesh);
    expect(meshA.geometry).toBe(meshB.geometry);
    expect(meshA.material).toBe(meshB.material);
    // общая геометрия лепестков у ромашки и лютика
    const petalA = a.children.find((child) => child.isInstancedMesh);
    const petalB = createObjectMesh('buttercup').children.find((child) => child.isInstancedMesh);
    expect(petalA.geometry).toBe(petalB.geometry);
  });

  it('повторяющиеся элементы используют instancing', () => {
    const withInstances = OBJECT_CATALOG.filter((entry) => {
      const group = createObjectMesh(entry.id);
      let found = false;
      group.traverse((object) => { if (object.isInstancedMesh) found = true; });
      return found;
    });
    expect(withInstances.length).toBeGreaterThanOrEqual(4);
  });

  it('неизвестный вариант отклоняется', () => {
    expect(() => createObjectMesh('nope')).toThrow();
  });
});
