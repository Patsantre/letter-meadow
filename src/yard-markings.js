import * as THREE from 'three';
import { GROUND_Y } from './config.js';
import { material } from './util.js';
import { YARD_WALKS } from './yard-places.js';

const tints = { porch: 0xffd999, mailbox: 0xf1a590, bench: 0xbed5b1,
  slide: 0xf5b088, sandbox: 0xffdb81, swing: 0x93d0bd };

// Каждый камешек лежит между площадками. Они остаются обычной землёй для
// жестов камеры и перетаскивания букв.
function steppingStones(layout, walk) {
  const stops = walk.map(stop => typeof stop === 'string' ? layout.pads[stop] : { x: stop[0], z: stop[1] });
  const stones = [];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    const count = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.56);
    for (let step = 0; step < count; step++) {
      const t = (step + 0.5) / count;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      if (!layout.placeAt(x, z, 0.14)) stones.push({ x, z, rx: 0.14, rz: 0.14 });
    }
  }
  return stones;
}

// Однотипные отметки всей арены рисуются вместе, независимо от числа площадок.
function groundLayer(parent, name, geometry, surface, sites, height) {
  geometry.rotateX(-Math.PI / 2);
  const layer = new THREE.InstancedMesh(geometry, surface, sites.length);
  layer.name = name;
  layer.receiveShadow = true;
  const matrix = new THREE.Matrix4();
  sites.forEach(({ x, z, rx, rz }, index) => {
    matrix.makeScale(rx, 1, rz).setPosition(x, GROUND_Y + height, z);
    layer.setMatrixAt(index, matrix);
  });
  parent.add(layer);
  return layer;
}

export function buildYardMarkings(parent, layout, arenaId, theme) {
  const pads = Object.values(layout.pads);
  const field = groundLayer(parent, 'activity-pads', new THREE.CircleGeometry(1, 48), material(0xffffff), pads, 0.055);
  const base = new THREE.Color(theme.court);
  Object.keys(layout.pads).forEach((name, i) => {
    const color = name === 'court' ? base : base.clone().lerp(new THREE.Color(tints[name]), 0.52);
    field.setColorAt(i, color);
  });
  groundLayer(parent, 'activity-rims', new THREE.RingGeometry(0.945, 1, 48), material(theme.print), pads, 0.058);
  groundLayer(parent, 'activity-chalk', new THREE.RingGeometry(0.78, 0.86, 48), material(theme.line), pads, 0.062);
  const stones = steppingStones(layout, YARD_WALKS[arenaId]);
  groundLayer(parent, 'yard-stepping-stones', new THREE.CircleGeometry(1, 12), material(theme.print), stones, 0.049);
}
