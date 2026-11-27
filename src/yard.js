// Двор — часть окружения арены. Все его меши и текстуры уходят вместе с ареной.
import * as THREE from 'three';
import { GROUND_Y } from './config.js';
import { material, mesh, mergeDirectMeshes } from './util.js';
import { COURT_MARK_OFFSET, YARD_LAYOUTS, yardWordEffect } from './yard-places.js';
import { buildYardMarkings } from './yard-markings.js';
import { positionPassBall } from './social-props.js';
import { PLAY_PLACES } from './playground.js';
import { buildPlayground } from './playground-models.js';

const THEMES = {
  meadow: { wall: 0xffe4b5, wood: 0xd69d60, roof: 0xc86c50, tile: 0xe48c61, accent: 0x478886,
    court: 0xeacb97, line: 0xffe9b4, mark: 0xd5946f, ball: 0xdd6872, print: 0x9b6749 },
  forest: { wall: 0xc49c70, wood: 0xb88756, roof: 0x455d44, tile: 0x74905a, accent: 0x497359,
    court: 0xc9ac7a, line: 0xffe5ad, mark: 0x956642, ball: 0xe77950, print: 0x89664a },
  beach: { wall: 0xffefd6, wood: 0xd9b682, roof: 0x387d89, tile: 0x6db9b7, accent: 0x407d94,
    court: 0xf0d59e, line: 0x568e96, mark: 0xc47856, ball: 0xe66d55, print: 0xad8056 },
  snow: { wall: 0xc58b66, wood: 0xaf7959, roof: 0x607480, tile: 0xf4f9fb, accent: 0x536f81,
    court: 0xdce7ed, line: 0x7998b0, mark: 0x93abb9, ball: 0xc94d5b, print: 0x809aae },
};

export function buildYard(parent, arenaId) {
  const layout = YARD_LAYOUTS[arenaId];
  const { house: cottage, host, court: pitch, bench } = layout;
  const theme = THEMES[arenaId];
  const root = new THREE.Group();
  root.name = 'letter-yard';
  parent.add(root);
  buildYardMarkings(root, layout, arenaId, theme);
  const plaster = material(theme.wall), timber = material(0x80513f), honey = material(theme.wood);
  const terracotta = material(theme.roof), tile = material(theme.tile), leaf = material(theme.accent);
  const linen = material(0xffe9b4), glass = material(0x87bbb0, { emissive: 0xffbb48, emissiveIntensity: 0 });
  const clay = material(theme.mark);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  function groupAt(parentGroup, x, y, z, place) {
    const part = new THREE.Group();
    part.position.set(x, y, z);
    if (place) part.userData.place = place;
    parentGroup.add(part);
    return part;
  }
  function box(part, surface, x, y, z, w, h, d) {
    const b = mesh(unitBox, surface, { x, y, z, sx: w, sy: h, sz: d });
    part.add(b);
    return b;
  }
  function disk(part, surface, x, y, z, radiusX, radiusZ, sides = 36) {
    const d = mesh(new THREE.CircleGeometry(1, sides), surface, { x, y, z, sx: radiusX, sy: radiusZ });
    d.rotation.x = -Math.PI / 2;
    d.castShadow = false;
    part.add(d);
    return d;
  }

  const house = groupAt(root, cottage.x, GROUND_Y, cottage.z, 'house');
  const porch = groupAt(root, cottage.x, GROUND_Y, cottage.z, 'porch');
  box(house, timber, 0, 0.075, 0, 2.88, 0.15, 2.0);
  box(house, plaster, 0, 0.90, -0.90, 2.78, 1.65, 0.14);
  for (const x of [-1.32, 1.32]) {
    box(house, plaster, x, 0.90, 0, 0.16, 1.65, 1.90);
    box(house, honey, x, 0.95, 0.94, 0.17, 1.76, 0.18);
  }
  box(house, plaster, -0.83, 0.90, 0.89, 1.05, 1.61, 0.14);
  box(house, leaf, -0.82, 1.05, 0.99, 0.90, 0.88, 0.08);
  box(house, glass, -0.82, 1.07, 1.04, 0.64, 0.63, 0.06);
  box(house, linen, -0.82, 1.07, 1.08, 0.055, 0.63, 0.045);
  box(house, linen, -0.82, 1.07, 1.08, 0.64, 0.055, 0.045);
  box(house, honey, -0.82, 0.68, 1.06, 0.95, 0.11, 0.25);
  // Низкая кровать, подушка и коврик видны через открытый фасад.
  box(house, honey, -0.77, 0.35, -0.12, 0.90, 0.35, 1.22);
  box(house, leaf, -0.77, 0.56, 0.07, 0.84, 0.12, 0.77);
  box(house, linen, -0.77, 0.58, -0.49, 0.66, 0.14, 0.31);
  disk(house, clay, 0.42, 0.153, 0.06, 0.58, 0.72);

  for (let i = 0; i < 5; i++) box(porch, honey, 0, 0.08, 1.05 + i * 0.24, 3.00, 0.13, 0.228);
  box(porch, timber, 0, 0.045, 2.14, 2.72, 0.08, 0.19);
  // Силуэт двускатной крыши. Передний скат поднимается, как крышка кукольного дома.
  const ridgeY = 2.49, eaveY = 1.71, run = 1.24;
  const roofAngle = Math.atan2(ridgeY - eaveY, run);
  const slopeLength = Math.hypot(run, ridgeY - eaveY);
  const rear = box(house, terracotta, 0, (ridgeY + eaveY) / 2, -run / 2, 3.28, 0.18, slopeLength);
  rear.rotation.x = -roofAngle;
  const lid = groupAt(house, 0, ridgeY, 0);
  const front = box(lid, tile, 0, (eaveY - ridgeY) / 2, run / 2, 3.28, 0.16, slopeLength);
  front.rotation.x = roofAngle;
  for (const x of [-1.08, -0.54, 0, 0.54, 1.08]) {
    const seam = box(lid, terracotta, x, (eaveY - ridgeY) / 2 + 0.075, run / 2, 0.040, 0.058, slopeLength);
    seam.rotation.x = roofAngle;
  }
  box(house, terracotta, 0, ridgeY + 0.06, 0, 3.34, 0.17, 0.22);
  box(house, plaster, -0.87, 2.33, -0.60, 0.46, 0.90, 0.46);
  box(house, terracotta, -0.87, 2.80, -0.60, 0.57, 0.12, 0.57);
  const door = groupAt(house, 1.19, 0.17, 0.92);
  box(door, leaf, -0.70, 0.73, 0, 1.4, 1.49, 0.12);
  box(door, honey, -1.17, 0.69, 0.09, 0.11, 0.14, 0.085);
  box(door, timber, -0.71, 0.21, 0.065, 1.27, 0.08, 0.04);
  if (arenaId === 'forest') {
    // Выступающие концы венцов и горизонтальные доски читаются даже издалека.
    for (const y of [0.34, 0.66, 0.98, 1.30, 1.62]) {
      for (const x of [-1.37, 1.37]) box(house, honey, x, y, 0, 0.18, 0.16, 2.12);
    }
  } else if (arenaId === 'beach') {
    const ring = mesh(new THREE.TorusGeometry(0.33, 0.095, 6, 20), clay, { x: 1.45, y: 1.05, z: 0.08 });
    ring.rotation.y = Math.PI / 2;
    house.add(ring);
    for (const sign of [-1, 1]) box(house, linen, 1.46, 1.05 + sign * 0.33, 0.08, 0.19, 0.14, 0.19);
  } else if (arenaId === 'snow') {
    const cap = box(house, tile, 0, (ridgeY + eaveY) / 2 + 0.10, -run / 2, 3.35, 0.13, slopeLength);
    cap.rotation.x = -roofAngle;
    box(lid, tile, 0, eaveY - ridgeY + 0.06, run, 3.30, 0.18, 0.21);
    for (const x of [-1.32, -0.99, 0.94, 1.34]) {
      const icicle = mesh(new THREE.ConeGeometry(0.055, 0.22, 5), tile, { x, y: eaveY - ridgeY - 0.1, z: run });
      icicle.rotation.z = Math.PI;
      lid.add(icicle);
    }
  }
  // Табличка остаётся у входа, в том числе когда дверь открыта.
  const signBoard = box(house, timber, 0.47, 1.86, 1.30, 0.91, 0.68, 0.10);
  const signCanvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  let signCtx = null, signTexture = null;
  if (signCanvas) {
    signCanvas.width = 176; signCanvas.height = 128;
    signCtx = signCanvas.getContext('2d');
    signTexture = new THREE.CanvasTexture(signCanvas);
    signTexture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.83, 0.60),
      new THREE.MeshBasicMaterial({ map: signTexture }));
    sign.position.copy(signBoard.position); sign.position.z += 0.055;
    house.add(sign);
  }

  const court = groupAt(root, pitch.x, GROUND_Y, pitch.z, 'court');
  for (const direction of [-1, 1]) disk(court, clay, COURT_MARK_OFFSET * direction, 0.067, 0, 0.21, 0.21);
  const seat = groupAt(root, bench.x, GROUND_Y, bench.z, 'bench');
  if (bench.x < pitch.x) seat.rotation.y = Math.PI;
  for (const z of [-0.57, 0.57]) box(seat, timber, 0, 0.20, z, 0.40, 0.38, 0.14);
  box(seat, honey, 0, 0.38, 0, 0.63, 0.13, 1.70);
  for (const z of [-0.65, 0.65]) box(seat, timber, 0.26, 0.64, z, 0.10, 0.50, 0.11);
  box(seat, leaf, 0.28, 0.83, 0, 0.11, 0.25, 1.70);
  const ball = mesh(new THREE.IcosahedronGeometry(0.30, 1), material(theme.ball, { flatShading: true }));
  ball.userData.place = 'court'; root.add(ball);

  const postbox = groupAt(root, layout.mailbox.x, GROUND_Y, layout.mailbox.z, 'mailbox');
  const enamel = material(0xb95043);
  box(postbox, timber, 0, 0.48, 0, 0.17, 0.96, 0.18);
  box(postbox, enamel, 0, 1.10, 0, 1.02, 0.65, 0.60);
  box(postbox, terracotta, 0, 1.46, 0, 1.09, 0.12, 0.69);
  box(postbox, timber, 0, 1.29, 0.315, 0.62, 0.073, 0.027);
  box(postbox, linen, 0, 1.02, 0.317, 0.58, 0.32, 0.032);
  for (const side of [-1, 1]) {
    const fold = box(postbox, enamel, side * 0.13, 1.065, 0.34, 0.31, 0.031, 0.025);
    fold.rotation.z = side * 0.48;
  }
  const flag = groupAt(postbox, 0.52, 1.10, 0.03);
  box(flag, timber, 0, 0.28, 0, 0.065, 0.63, 0.065);
  box(flag, linen, 0.12, 0.52, 0, 0.25, 0.16, 0.075);
  for (const surface of [enamel, timber, linen]) mergeDirectMeshes(postbox, surface);

  const stations = {};
  for (const name of PLAY_PLACES) {
    const site = layout.playground[name];
    stations[name] = groupAt(root, site.x, GROUND_Y, site.z, name);
  }
  const playModels = buildPlayground(stations, box, { timber, wood: honey, paint: leaf,
    cream: linen, sand: material(0xe5c686), flag: material(theme.ball) });
  const touchTargets = [house, porch, seat, court, ball, postbox, ...Object.values(stations)];

  for (const part of [house, porch, lid, door, court, seat]) {
    for (const surface of [plaster, timber, honey, terracotta, tile, leaf, linen]) mergeDirectMeshes(part, surface);
  }

  const prints = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 8), material(theme.print), 14);
  prints.count = 0; prints.frustumCulled = false; root.add(prints);
  const stamp = new THREE.Object3D();
  let lastGlyph, opening = 0, lastTime = 0, trailEnd = -1, windowEnd = -1, bounceAt = -10;

  const yard = {
    layout,
    open: false,
    residentId: undefined, // До первого стука жилец дома; null означает свободный дом после выселения.
    courtGame: null,
    mail: null,
    swingAngle: 0,
    sandBuilt: 0,
    reset(residentId) {
      this.residentId = residentId;
      this.open = false; this.courtGame = null; this.mail = null;
      this.swingAngle = 0; this.sandBuilt = 0;
      lastTime = opening = 0; trailEnd = windowEnd = -1; bounceAt = -10;
    },
    guide(now) { trailEnd = now + 4; },
    stopGuide() { trailEnd = -1; },
    bounce(now) { bounceAt = now; },
    word(word, now) {
      const effect = yardWordEffect(word);
      windowEnd = effect === 'window' ? now + 2.5 : -1;
      bounceAt = effect === 'ball' ? now : -10;
    },
    hit(raycaster) {
      const hit = raycaster.intersectObjects(touchTargets, true)[0];
      if (!hit) return null;
      let node = hit.object;
      while (node && !node.userData.place) node = node.parent;
      return { place: node?.userData.place, distance: hit.distance };
    },
    update(now, still, glyph, owner, letterById) {
      flag.rotation.x = this.mail ? 0 : -1.22;
      playModels.update(this.swingAngle, this.sandBuilt);
      if (lastGlyph !== glyph && signCtx) {
        signCtx.fillStyle = '#fae7be'; signCtx.fillRect(0, 0, 176, 128);
        signCtx.fillStyle = '#34594f'; signCtx.textAlign = 'center'; signCtx.textBaseline = 'middle';
        signCtx.font = 'bold 119px Georgia, serif'; signCtx.fillText(glyph, 88, 55);
        signTexture.needsUpdate = true; lastGlyph = glyph;
      }
      const goal = this.open ? 1 : 0;
      const dt = Math.min(0.1, Math.max(0, now - lastTime));
      lastTime = now;
      opening = still ? goal : opening + (goal - opening) * (1 - Math.exp(-8 * dt));
      door.rotation.y = opening * 1.65;
      lid.rotation.x = -opening * 1.12;
      glass.emissiveIntensity = windowEnd >= now ? 1.4 : 0.12 + opening * 0.37;
      const game = this.courtGame;
      const t = game ? now - game.startTime - game.gather : -1;
      if (!(game && t >= 0 && t < game.circle && positionPassBall(ball, game.pass, letterById))) {
        const age = now - bounceAt;
        const lift = age >= 0 && age < 1.2 ? (still ? 0.26 : Math.abs(Math.sin(Math.PI * age / 0.6)) * (1 - age / 1.2)) : 0;
        ball.position.set(pitch.x, GROUND_Y + 0.37 + lift, pitch.z);
      }
      prints.count = 0;
      if (owner && trailEnd >= now) {
        const dx = owner.root.position.x - host.x, dz = owner.root.position.z - host.z;
        const length = Math.hypot(dx, dz);
        const count = Math.min(14, Math.floor(length / 0.52));
        for (let i = 0; i < count; i++) {
          const t = (i + 1) / (count + 1), side = (i % 2 ? 0.15 : -0.15) / length;
          stamp.position.set(host.x + dx * t + dz * side, GROUND_Y + 0.085, host.z + dz * t - dx * side);
          stamp.rotation.set(-Math.PI / 2, 0, Math.atan2(dx, dz));
          stamp.scale.set(0.105, 0.186, 1); stamp.updateMatrix(); prints.setMatrixAt(i, stamp.matrix);
        }
        prints.count = count; prints.instanceMatrix.needsUpdate = true;
      }
    },
    get windowLit() { return glass.emissiveIntensity >= 1; },
    get trailCount() { return prints.count; },
    get ballPosition() { return ball.position; },
  };
  return yard;
}
