import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARENAS, FIELD_BOUNDS } from '../../src/arenas.js';
import { seaX, SEA_BANK } from '../../src/beach.js';
import { riverX } from '../../src/config.js';
import { canPlaceAt, resolveObject } from '../../src/objects.js';
import { PLAY_PLACES, PLAY_SPACE, SWING_PIVOT, SWING_ROPE, playEntry, playPose, playgroundPoseAt } from '../../src/playground.js';
import { inIce } from '../../src/snow.js';
import { YARD_LAYOUTS, YARD_WALKS, groundDistance } from '../../src/yard-places.js';
import { buildYard } from '../../src/yard.js';
import { createSocialProps } from '../../src/social-props.js';

describe('игровые занятия во дворе', () => {
  for (const arena of ARENAS) {
    it(arena.name + ' — круги разделены, а тропинка проходит по сухому краю поля', () => {
      const layout = YARD_LAYOUTS[arena.id], world = new THREE.Group();
      buildYard(world, arena.id);
      expect(YARD_WALKS[arena.id].filter(stop => typeof stop === 'string').sort()).toEqual(Object.keys(layout.pads).sort());
      expect(world.getObjectByName('activity-pads').count).toBe(Object.keys(layout.pads).length);
      for (const [name, pad] of Object.entries(layout.pads)) {
        for (let i = 0; i < 90; i++) {
          const a = 2 * Math.PI * i / 90;
          const x = pad.x + 0.999 * pad.rx * Math.cos(a), z = pad.z + 0.999 * pad.rz * Math.sin(a);
          expect(layout.padAt(x, z)).toBe(name);
          expect(Math.abs(x)).toBeLessThan(10.25);
          expect(Math.abs(z)).toBeLessThan(8);
          if (!layout.fixtureAt(x, z)) {
            expect(layout.placeAt(x, z)).toBe(name);
            expect(layout.floorHeight(x, z)).toBe(0);
          }
        }
      }
      const trail = world.getObjectByName('yard-stepping-stones'), matrix = new THREE.Matrix4();
      expect(trail.count).toBeGreaterThan(0);
      for (let i = 0; i < trail.count; i++) {
        trail.getMatrixAt(i, matrix);
        const x = matrix.elements[12], z = matrix.elements[14], r = matrix.elements[0];
        expect(layout.placeAt(x, z, r - 0.001)).toBeNull();
        expect(groundDistance({ x, z }, arena.openCenter) - r).toBeGreaterThan(arena.openCenter.radius);
        if (arena.zones.river) expect(x - r).toBeGreaterThan(riverX(z) + 0.88);
        if (arena.zones.sea) expect(x - r).toBeGreaterThan(seaX(z) + SEA_BANK);
        if (arena.zones.ice) expect(inIce(x, z)).toBe(false);
      }
    });
    it(arena.name + ' — места для игры отделены друг от друга, от воды, льда и слов', () => {
      const layout = YARD_LAYOUTS[arena.id];
      const center = arena.openCenter;
      for (const place of PLAY_PLACES) {
        const site = layout.playground[place];
        const space = PLAY_SPACE[place];
        const dx = Math.max(0, Math.abs(site.x - center.x) - space.halfX);
        const dz = Math.max(0, Math.abs(site.z - center.z) - space.halfZ);
        expect(Math.hypot(dx, dz)).toBeGreaterThan(center.radius);
        expect(canPlaceAt(resolveObject('daisy'), site.x, site.z, [], arena)).toBe(false);
        for (let slot = 0; slot < space.slots; slot++) {
          for (let t = 0; t <= space.duration; t += 0.2) {
            const p = playPose(place, site, slot, t);
            expect(layout.placeAt(p.x, p.z)).toBe(place);
            expect(Math.abs(p.x)).toBeLessThanOrEqual(FIELD_BOUNDS.x);
            expect(Math.abs(p.z)).toBeLessThanOrEqual(FIELD_BOUNDS.z);
            if (arena.zones.river) expect(p.x).toBeGreaterThan(riverX(p.z) + 0.88);
            if (arena.zones.sea) expect(p.x).toBeGreaterThan(seaX(p.z) + SEA_BANK);
            if (arena.zones.ice) expect(inIce(p.x, p.z)).toBe(false);
          }
        }
      }
    });
  }
  const site = { x: 4, z: 2 };
  it('круг компании следует за местом сбора и исчезает, когда буквы расходятся', () => {
    const world = new THREE.Scene(), draw = createSocialProps(world);
    const group = world.getObjectByName('company-circle'), word = world.getObjectByName('word-circle');
    const orbit = { center: site, mode: 'orbit', startTime: 2, duration: 4,
      entries: [{ orbit: true, radius: 2.1 }, { orbit: false, radius: 3 }] };
    for (const scene of ['camp', 'ball', 'circle']) {
      const activity = { center: site, radius: 1.9, scene, startTime: 2, gather: 1, circle: 4 };
      draw(activity, 2.5, () => null, orbit);
      expect(group.visible && word.visible).toBe(true);
      expect(group.position.x).toBe(site.x);
      expect(group.scale.x).toBe(activity.radius);
      expect(word.scale.x).toBe(2.1);
      draw(activity, 7, () => null, orbit);
      expect(group.visible || word.visible).toBe(false);
    }
  });
  it('горка поднимает букву, даёт постоять наверху и опускает к выкату', () => {
    const poses = [0, 1, 2, 2.6, 3.5, 4.4, 5].map(age => playPose('slide', site, 0, age));
    const heights = poses.map(p => p.lift);
    expect(heights[0]).toBe(0);
    expect(heights[1]).toBeGreaterThan(0.6);
    expect(heights[2]).toBe(heights[3]);
    expect(heights[2]).toBeGreaterThan(1.4);
    expect(heights[4]).toBeLessThan(heights[3]);
    expect(heights[5]).toBeCloseTo(0.18);
    expect(poses[6].z - poses[0].z).toBeGreaterThan(2.8);
  });
  it('ноги пассажира следуют подвесу, два строителя стоят друг напротив друга', () => {
    for (const t of [0, 1, 2, 5, 7.5, 8]) {
      const p = playPose('swing', site, 0, t);
      expect(Math.hypot(SWING_PIVOT - (p.lift - 0.075), p.z - site.z)).toBeCloseTo(SWING_ROPE);
    }
    expect(groundDistance(playEntry('sandbox', site, 0), playEntry('sandbox', site, 1))).toBeGreaterThan(1.9);
  });
  it('после игры буква возвращается к исходному месту, дождаться можно с любого шага симуляции', () => {
    for (const place of PLAY_PLACES) {
      const from = { x: -1, z: 1 }, home = { x: 0.5, z: -3 };
      const visit = { place, slot: 0, from, home, start: 3, approach: 2 };
      expect(playgroundPoseAt(visit, site, 3)).toMatchObject({ ...from, phase: 'approach' });
      expect(playgroundPoseAt(visit, site, 5).phase).toBe('play');
      expect(playgroundPoseAt(visit, site, 5 + PLAY_SPACE[place].duration).phase).toBe('leave');
      const done = playgroundPoseAt(visit, site, 90);
      expect(done).toMatchObject({ lift: 0, phase: 'done' });
      expect(groundDistance(done, home)).toBeLessThan(1e-10);
    }
  });
});
