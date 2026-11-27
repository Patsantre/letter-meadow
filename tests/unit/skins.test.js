import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARENAS, getArena } from '../../src/arenas.js';
import { GrazingLetter, getGlyphMaterials, glyphMaterialCacheSize } from '../../src/letter.js';
import { DEFAULT_SKIN, SKINS, SKIN_IDS, mixColor, resolveSkin, skinFrontColor } from '../../src/skins.js';
import {
  SCHEMA_VERSION,
  arenaKey,
  captureMeadow,
  composeWordText,
  loadMeadow,
  loadReserve,
  migrateSave,
  moveLetters,
  parseMeadow,
  pinLetters,
  reserveKey,
  saveMeadow,
  serializeMeadow,
} from '../../src/state.js';
import { createWordLayout } from '../../src/words.js';

const BASE = 0xe98978;

function makeLetter(id, char, x, z, overrides = {}) {
  return {
    id, char, color: BASE, motion: 'graze', autonomous: true, pinned: false,
    groupId: null, personality: { id: 'curious' }, landSide: 1, inWord: false,
    wordLine: null, wordColumn: null, circleTarget: null,
    root: { position: { x, y: 0.3, z }, rotation: { y: 0.4 }, scale: { x: 0.9 } },
    ...overrides,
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

describe('каталог обликов', () => {
  it('шесть обликов: четыре авто-дефолта арен плюс камень и крапинки, id уникальны', () => {
    expect(SKIN_IDS).toEqual(['candy', 'wood', 'shell', 'ice', 'stone', 'spotted']);
    expect(new Set(SKIN_IDS).size).toBe(SKINS.length);
    expect(DEFAULT_SKIN).toBe('candy');
    for (const skin of SKINS) {
      expect(skin.name.length).toBeGreaterThan(0);
      expect(skin.roughness).toBeGreaterThanOrEqual(0);
      expect(skin.roughness).toBeLessThanOrEqual(1);
      expect(skin.metalness).toBeGreaterThanOrEqual(0);
      expect(skin.metalness).toBeLessThanOrEqual(0.2);
      expect(skin.tintAmount).toBeGreaterThanOrEqual(0);
      expect(skin.tintAmount).toBeLessThanOrEqual(1);
      expect(skin.sideDarken).toBeGreaterThan(0.5);
      expect(skin.sideDarken).toBeLessThan(1);
    }
  });

  it('resolveSkin находит облик и откатывает неизвестный к конфетному', () => {
    for (const id of SKIN_IDS) expect(resolveSkin(id).id).toBe(id);
    expect(resolveSkin('nope').id).toBe('candy');
    expect(resolveSkin(undefined).id).toBe('candy');
    expect(resolveSkin(null).id).toBe('candy');
  });

  it('авто-дефолты арен: луг — конфетный, лес — дерево, берег — ракушка, снег — лёд', () => {
    expect(getArena('meadow').defaultSkin).toBe('candy');
    expect(getArena('forest').defaultSkin).toBe('wood');
    expect(getArena('beach').defaultSkin).toBe('shell');
    expect(getArena('snow').defaultSkin).toBe('ice');
    for (const arena of ARENAS) expect(SKIN_IDS).toContain(arena.defaultSkin);
    expect(new Set(ARENAS.map((arena) => arena.defaultSkin)).size).toBe(ARENAS.length);
  });

  it('mixColor: 0 — базовый цвет, 1 — оттенок, середины и границы корректны', () => {
    expect(mixColor(BASE, 0x8a6a48, 0)).toBe(BASE);
    expect(mixColor(BASE, 0x8a6a48, 1)).toBe(0x8a6a48);
    expect(mixColor(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(mixColor(BASE, 0x8a6a48, -1)).toBe(BASE);
    expect(mixColor(BASE, 0x8a6a48, 2)).toBe(0x8a6a48);
    expect(skinFrontColor('candy', BASE)).toBe(BASE);
    expect(skinFrontColor('nope', BASE)).toBe(BASE);
    expect(skinFrontColor('wood', BASE)).toBe(mixColor(BASE, resolveSkin('wood').tint, resolveSkin('wood').tintAmount));
  });
});

describe('кеш материалов обликов (ключ color:skin)', () => {
  it('без облика — прежний конфетный вид; параметры candy не изменились', () => {
    const legacy = getGlyphMaterials(BASE);
    const candy = getGlyphMaterials(BASE, 'candy');
    expect(legacy).toBe(candy);
    const [front, side] = candy;
    expect(front.roughness).toBe(0.7);
    expect(front.metalness).toBe(0);
    expect(front.color.getHex()).toBe(BASE);
    expect(side.roughness).toBe(0.82);
    const expectedSide = new THREE.Color(BASE).multiplyScalar(0.76);
    expect(side.color.getHex()).toBe(expectedSide.getHex());
  });

  it('один цвет и облик — одна пара материалов; разные облики и цвета — разные', () => {
    const a = getGlyphMaterials(BASE, 'wood');
    expect(getGlyphMaterials(BASE, 'wood')).toBe(a);
    expect(getGlyphMaterials(BASE, 'ice')).not.toBe(a);
    expect(getGlyphMaterials(0x6c9fc4, 'wood')).not.toBe(a);
    expect(getGlyphMaterials(BASE, 'nope')).toBe(getGlyphMaterials(BASE, 'candy'));
  });

  it('повторные вызовы не растят кеш: размер ограничен цветами × обликами', () => {
    // Кеш модульный и переживает тесты: греем пары до замера, затем проверяем,
    // что повторные обращения и новые цвета добавляют не больше своих пар.
    for (const color of [BASE, 0x6c9fc4]) for (const id of SKIN_IDS) getGlyphMaterials(color, id);
    const before = glyphMaterialCacheSize();
    for (let i = 0; i < 50; i += 1) {
      getGlyphMaterials(BASE, SKIN_IDS[i % SKIN_IDS.length]);
      getGlyphMaterials(0x6c9fc4, SKIN_IDS[i % SKIN_IDS.length]);
    }
    expect(glyphMaterialCacheSize()).toBe(before);
    for (const id of SKIN_IDS) getGlyphMaterials(0xe5b956, id);
    expect(glyphMaterialCacheSize()).toBeLessThanOrEqual(before + SKIN_IDS.length);
  });

  it('каждый облик: лицевой цвет — обработка базового, боковая грань темнее', () => {
    for (const id of SKIN_IDS) {
      const entry = resolveSkin(id);
      const [front, side] = getGlyphMaterials(BASE, id);
      expect(front.color.getHex(), id).toBe(skinFrontColor(id, BASE));
      expect(front.roughness, id).toBe(entry.roughness);
      expect(front.metalness, id).toBe(entry.metalness);
      expect(side.roughness, id).toBe(entry.sideRoughness);
      expect(side.color.r, id).toBeLessThan(front.color.r);
      expect(side.color.g, id).toBeLessThan(front.color.g);
      expect(side.color.b, id).toBeLessThan(front.color.b);
    }
  });

  it('природная обработка без неона: обработанные цвета мягче базового по насыщенности', () => {
    const base = new THREE.Color(BASE);
    const baseHsl = {};
    base.getHSL(baseHsl);
    for (const id of ['wood', 'shell', 'ice', 'stone']) {
      const processed = new THREE.Color(skinFrontColor(id, BASE));
      const hsl = {};
      processed.getHSL(hsl);
      expect(hsl.s, id).toBeLessThanOrEqual(baseHsl.s);
    }
  });
});

describe('облик живой буквы', () => {
  const letterData = { char: 'а', color: BASE, x: 1, z: 1, heading: 0.4, motion: 'idle', autonomous: false };

  it('по умолчанию конфетный; выбранный облик применяется к материалам глифа', () => {
    const plain = new GrazingLetter(letterData, 1);
    expect(plain.skin).toBe('candy');
    expect(plain.glyphMesh.material).toBe(getGlyphMaterials(BASE, 'candy'));
    const wood = new GrazingLetter({ ...letterData, skin: 'wood' }, 2);
    expect(wood.skin).toBe('wood');
    expect(wood.glyphMesh.material).toBe(getGlyphMaterials(BASE, 'wood'));
  });

  it('setSkin меняет только материалы: форма, ножки, место и поворот целы', () => {
    const letter = new GrazingLetter(letterData, 3);
    const geometry = letter.glyphMesh.geometry;
    const legMaterials = letter.legs.map((pivot) => pivot.children.map((child) => child.material));
    const position = letter.root.position.clone();
    const heading = letter.root.rotation.y;
    expect(letter.setSkin('ice')).toBe(true);
    expect(letter.skin).toBe('ice');
    expect(letter.glyphMesh.material).toBe(getGlyphMaterials(BASE, 'ice'));
    expect(letter.glyphMesh.geometry).toBe(geometry);
    expect(letter.root.position.equals(position)).toBe(true);
    expect(letter.root.rotation.y).toBe(heading);
    letter.legs.forEach((pivot, i) => {
      pivot.children.forEach((child, j) => expect(child.material).toBe(legMaterials[i][j]));
    });
    expect(letter.setSkin('ice')).toBe(false);
    expect(letter.setSkin('nope')).toBe(true);
    expect(letter.skin).toBe('candy');
  });

  it('смена облика туда-обратно не плодит материалы (разделяемый кеш)', () => {
    const letter = new GrazingLetter(letterData, 4);
    for (const id of SKIN_IDS) getGlyphMaterials(BASE, id);
    const before = glyphMaterialCacheSize();
    for (let i = 0; i < 20; i += 1) letter.setSkin(SKIN_IDS[i % SKIN_IDS.length]);
    expect(glyphMaterialCacheSize()).toBe(before);
  });
});

describe('хранение облика сцены и миграция (schemaVersion 5)', () => {
  it('captureMeadow пишет облик сцены; null — авто', () => {
    const auto = captureMeadow({ alphabet: 'ru', letters: [] });
    expect(auto.skin).toBeNull();
    const chosen = captureMeadow({ alphabet: 'ru', letters: [], skin: 'stone' });
    expect(chosen.skin).toBe('stone');
    const data = JSON.parse(serializeMeadow(chosen));
    expect(data.schemaVersion).toBe(5);
    expect(data.skin).toBe('stone');
    expect(parseMeadow(serializeMeadow(chosen)).meadow.skin).toBe('stone');
    expect(parseMeadow(serializeMeadow(auto)).meadow.skin).toBeNull();
  });

  it('старые версии 1/2/3 мигрируют в 5 без облика (авто), арена v3 сохраняется', () => {
    const model = captureMeadow({ arena: 'forest', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)] });
    for (const version of [1, 2, 3]) {
      const old = JSON.parse(serializeMeadow(model));
      old.schemaVersion = version;
      delete old.skin;
      if (version < 3) delete old.arena;
      if (version === 1) delete old.objects;
      const migrated = migrateSave(old);
      expect(migrated.schemaVersion, `v${version}`).toBe(5);
      expect(migrated.skin, `v${version}`).toBeNull();
      const parsed = parseMeadow(JSON.stringify(old));
      expect(parsed.ok, `v${version}`).toBe(true);
      expect(parsed.meadow.skin, `v${version}`).toBeNull();
      expect(parsed.meadow.arena, `v${version}`).toBe(version === 3 ? 'forest' : 'meadow');
    }
  });

  it('отсутствие и повреждение облика — авто, сцена не отвергается', () => {
    const model = captureMeadow({ alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)], skin: 'wood' });
    for (const bad of [undefined, null, 'nope', 42, {}]) {
      const data = JSON.parse(serializeMeadow(model));
      if (bad === undefined) delete data.skin;
      else data.skin = bad;
      const parsed = parseMeadow(JSON.stringify(data));
      expect(parsed.ok).toBe(true);
      expect(parsed.meadow.skin).toBeNull();
      expect(parsed.meadow.letters).toHaveLength(1);
    }
  });

  it('облик хранится per-arena: сцены луга и леса не делят override', () => {
    const storage = fakeStorage();
    const meadow = captureMeadow({ arena: 'meadow', alphabet: 'ru', letters: [makeLetter(1, 'а', 0, 0)], skin: 'stone' });
    const forest = captureMeadow({ arena: 'forest', alphabet: 'ru', letters: [makeLetter(1, 'б', 1, 1)], skin: 'ice' });
    const beach = captureMeadow({ arena: 'beach', alphabet: 'ru', letters: [] });
    expect(saveMeadow(storage, meadow)).toBe(true);
    expect(saveMeadow(storage, forest)).toBe(true);
    expect(saveMeadow(storage, beach)).toBe(true);
    expect(loadMeadow(storage, 'meadow').meadow.skin).toBe('stone');
    expect(loadMeadow(storage, 'forest').meadow.skin).toBe('ice');
    expect(loadMeadow(storage, 'beach').meadow.skin).toBeNull();
    // Повторное сохранение луга с другим обликом не трогает лес.
    expect(saveMeadow(storage, { ...meadow, skin: 'spotted' })).toBe(true);
    expect(loadMeadow(storage, 'meadow').meadow.skin).toBe('spotted');
    expect(loadMeadow(storage, 'forest').meadow.skin).toBe('ice');
  });

  it('усечение oversized-сцены сохраняет облик; резерв F3 хранит оригинал с обликом', () => {
    const letters = Array.from({ length: 84 }, (_, i) => makeLetter(i + 1, 'а', 0, 0));
    const model = captureMeadow({ arena: 'snow', alphabet: 'ru', letters, skin: 'wood' });
    const storage = fakeStorage();
    expect(saveMeadow(storage, model)).toBe(true);
    // serializeMeadow уже усёк запись до лимита; усечение при разборе видно
    // только на исходном oversized-тексте (84 буквы).
    const parsed = parseMeadow(JSON.stringify({ ...model, schemaVersion: SCHEMA_VERSION }));
    expect(parsed.ok).toBe(true);
    expect(parsed.truncated).toBe(true);
    expect(parsed.meadow.letters).toHaveLength(60);
    expect(parsed.meadow.skin).toBe('wood');
    expect(parseMeadow(serializeMeadow(model)).meadow.skin).toBe('wood');
    const reserve = loadReserve(storage, 'snow');
    expect(reserve.ok).toBe(true);
    expect(reserve.data.skin).toBe('wood');
    expect(reserve.data.letters).toHaveLength(84);
    expect(storage.dump().has(reserveKey('snow'))).toBe(true);
    expect(storage.dump().has(arenaKey('snow'))).toBe(true);
  });

  it('облик не влияет на подпись слова и закрепление (A06/A05)', () => {
    const slots = createWordLayout('мир букв');
    const letters = slots.map((slot, i) => makeLetter(i + 1, slot.char, slot.x, slot.z, {
      inWord: true, wordLine: slot.line, wordIndex: slot.wordIndex, wordColumn: slot.column,
      motion: 'idle', autonomous: false,
    }));
    const model = captureMeadow({
      alphabet: 'ru', letters, skin: 'ice',
      word: { text: 'мир букв', members: new Set(letters), bystanders: new Set() },
    });
    const parsed = parseMeadow(serializeMeadow(model));
    expect(parsed.ok).toBe(true);
    expect(parsed.meadow.skin).toBe('ice');
    expect(composeWordText(parsed.meadow.letters)).toBe('мир букв');
    const pinned = pinLetters(parsed.meadow.letters, [1, 2], 1);
    expect(pinned.letters[0].pinned).toBe(true);
    const moved = moveLetters(pinned.letters, [1, 2], 1, 0, getArena('meadow'));
    expect(moved[1].x - moved[0].x).toBeCloseTo(parsed.meadow.letters[1].x - parsed.meadow.letters[0].x, 5);
    const resaved = parseMeadow(serializeMeadow({ ...parsed.meadow, letters: moved, skin: 'ice' }));
    expect(resaved.meadow.skin).toBe('ice');
    expect(composeWordText(resaved.meadow.letters)).toBe('мир букв');
  });

  it('migrateSave не трогает актуальную версию 5 и чужую версию', () => {
    const current = JSON.parse(serializeMeadow(captureMeadow({ alphabet: 'ru', letters: [], skin: 'wood' })));
    expect(migrateSave(current)).toBeNull();
    expect(migrateSave({ schemaVersion: 99 })).toBeNull();
    expect(SCHEMA_VERSION).toBe(5);
  });
});
