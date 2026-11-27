import * as THREE from 'three';
import { SLIDE_TRACK, SWING_PIVOT, SWING_ROPE } from './playground.js';
import { material, mesh, mergeDirectMeshes } from './util.js';

export function buildPlayground({ slide, sandbox, swing }, box, { timber, wood, paint, cream, sand, flag }) {
  const metal = material(0xafc7c7, { roughness: 0.50, metalness: 0.16 });
  const unitY = new THREE.Vector3(0, 1, 0);
  function beam(parent, surface, a, b, width, depth = width) {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const mid = start.clone().lerp(end, 0.5);
    const direction = end.sub(start);
    const stick = box(parent, surface, mid.x, mid.y, mid.z, width, direction.length(), depth);
    stick.quaternion.setFromUnitVectors(unitY, direction.normalize());
  }
  for (const side of [-1, 1]) {
    const x = side * 0.53;
    beam(slide, wood, [x, 0.05, -1.45], [x, 1.86, -0.54], 0.105);
    box(slide, timber, x, 0.67, -0.32, 0.13, 1.34, 0.13);
    box(slide, flag, x, 1.75, -0.50, 0.11, 0.10, 0.52);
  }
  for (let i = 0; i < 5; i++) {
    box(slide, cream, 0, 0.20 + i * 0.25, -1.34 + i * 0.125, 0.99, 0.11, 0.20);
  }
  for (let i = 1; i < SLIDE_TRACK.length; i++) {
    const [az, ay] = SLIDE_TRACK[i - 1], [bz, by] = SLIDE_TRACK[i];
    beam(slide, paint, [0, ay - 0.045, az], [0, by - 0.045, bz], 1.08, 0.10);
    for (const side of [-1, 1]) {
      beam(slide, cream, [side * 0.54, ay + 0.06, az], [side * 0.54, by + 0.06, bz], 0.085, 0.15);
    }
  }

  for (const x of [-1.08, 1.08]) {
    for (const z of [-0.77, 0.77]) beam(swing, wood, [x, 0.03, z], [x, SWING_PIVOT, 0], 0.15);
    box(swing, paint, x, 0.91, 0, 0.14, 0.11, 1.04);
  }
  box(swing, paint, 0, SWING_PIVOT, 0, 2.47, 0.18, 0.19);
  const hanger = new THREE.Group();
  hanger.position.y = SWING_PIVOT;
  swing.add(hanger);
  for (const x of [-0.52, 0.52]) {
    box(hanger, metal, x, -SWING_ROPE / 2, 0, 0.048, SWING_ROPE, 0.048);
    box(hanger, cream, x, -0.07, 0, 0.12, 0.13, 0.13);
  }
  box(hanger, flag, 0, -SWING_ROPE, 0, 1.19, 0.15, 0.53);

  box(sandbox, sand, 0, 0.095, 0, 3.08, 0.16, 1.49);
  for (const z of [-0.77, 0.77]) box(sandbox, wood, 0, 0.18, z, 3.26, 0.30, 0.13);
  for (const x of [-1.57, 1.57]) {
    box(sandbox, wood, x, 0.18, 0, 0.13, 0.30, 1.47);
    for (const z of [-0.65, 0.65]) box(sandbox, paint, x * 0.91, 0.36, z, 0.45, 0.10, 0.33);
  }
  const castle = new THREE.Group();
  castle.position.set(0, 0.18, -0.08);
  sandbox.add(castle);
  const packedSand = material(0xc99759, { flatShading: true });
  box(castle, packedSand, 0, 0.22, 0, 0.70, 0.44, 0.46);
  for (const x of [-0.35, 0.35]) {
    for (const z of [-0.23, 0.23]) {
      castle.add(mesh(new THREE.CylinderGeometry(0.17, 0.21, 0.62, 8), packedSand, { x, y: 0.31, z }));
      for (const dx of [-0.09, 0.09]) box(castle, packedSand, x + dx, 0.65, z, 0.10, 0.11, 0.19);
    }
  }
  box(castle, timber, 0, 0.75, 0, 0.044, 0.68, 0.044);
  const pennant = mesh(new THREE.ConeGeometry(0.15, 0.31, 3), flag, { x: 0.15, y: 1.01 });
  pennant.rotation.z = -Math.PI / 2;
  castle.add(pennant);
  // Ведёрко и совочек у переднего бортика оставляют оба места доступными.
  sandbox.add(mesh(new THREE.CylinderGeometry(0.17, 0.115, 0.28, 10), flag, { x: -0.44, y: 0.31, z: 0.44 }));
  beam(sandbox, timber, [0.45, 0.20, 0.36], [0.68, 0.36, 0.58], 0.045);
  box(sandbox, paint, 0.43, 0.21, 0.34, 0.18, 0.055, 0.21);

  for (const part of [slide, sandbox, swing, hanger, castle]) {
    for (const surface of [timber, wood, paint, cream, sand, flag, packedSand, metal]) mergeDirectMeshes(part, surface);
  }
  return {
    update(angle, sandBuilt) {
      hanger.rotation.x = angle;
      castle.scale.setScalar(Math.min(1, 0.16 + sandBuilt * 0.84));
    },
  };
}
