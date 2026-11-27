import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import fontData from './assets/droid-multilingual-lowercase.typeface.json';
import { COLORS, GROUND_Y, riverX } from './config.js';
import { DEFAULT_SKIN, mixColor, resolveSkin } from './skins.js';
import { clamp, material, mesh } from './util.js';
import {
  getPersonality,
  reactionDurationFor,
  reactionStrengthFor,
  reactionStyleFor,
  REACTION_COOLDOWN,
} from './personalities.js';

const TAU = Math.PI * 2;
const LOOP_DURATION = 20;
const WALK_SPEED = TAU / LOOP_DURATION;
const LEG_HEIGHT = 0.34;
const DRAG_LIFT = 0.42;

// Разумный предел объектов сцены: копирование не может вырастить луг бесконечно.
export const MAX_SCENE_LETTERS = 60;

export function planCopy(currentCount, requestedCount, limit = MAX_SCENE_LETTERS) {
  const current = Math.max(0, Math.floor(currentCount));
  const requested = Math.max(0, Math.floor(requestedCount));
  const room = Math.max(0, limit - current);
  const allowed = Math.min(requested, room);
  return { allowed, skipped: requested - allowed, total: current + allowed };
}

// Короткая реакция на касание по характеру: покачивание, потягивание или
// пружинящий прыжок. Амплитуду и темп задают параметры personalities.js.
const POKE_STYLES = {
  dreamy: 'sway',
  curious: 'spring',
  sleepy: 'stretch',
  cheerful: 'spring',
  restless: 'spring',
  gentle: 'sway',
};
const POKE_DURATION = { sway: 0.9, stretch: 1.1, spring: 0.7 };

export function pokeStyleFor(personalityId) {
  return POKE_STYLES[personalityId] || 'sway';
}
const font = new FontLoader().parse(fontData);
const glyphCache = new Map();
const materialCache = new Map();
const legGeometry = new THREE.CylinderGeometry(0.055, 0.07, 0.32, 7);
const footGeometry = new THREE.SphereGeometry(1, 8, 6);
const legMaterial = material(COLORS.legs);
const bladeGeometry = new THREE.ConeGeometry(0.026, 0.22, 3);
const bladeMaterial = material(0x527d3d);

function getGlyph(char) {
  if (glyphCache.has(char)) return glyphCache.get(char);
  const geometry = new TextGeometry(char, {
    font,
    size: 1.4,
    depth: 0.34,
    curveSegments: 4,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 1,
    steps: 1,
  });
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  geometry.translate(
    -(box.min.x + box.max.x) / 2,
    -box.min.y,
    -(box.min.z + box.max.z) / 2,
  );
  geometry.computeBoundingBox();
  geometry.computeVertexNormals();
  const size = new THREE.Vector3();
  geometry.boundingBox.getSize(size);
  const glyph = { geometry, width: size.x, height: size.y };
  glyphCache.set(char, glyph);
  return glyph;
}

// Кеш материалов обликов: ключ `${color}:${skin}` (C3). Пары [лицевая, боковая]
// разделяются всеми буквами одного цвета и облика; смена облика только
// переключает ссылку, поэтому кеш не течёт и dispose ему не нужен.
export function getGlyphMaterials(color, skin = DEFAULT_SKIN) {
  const entry = resolveSkin(skin);
  const key = `${color}:${entry.id}`;
  if (materialCache.has(key)) return materialCache.get(key);
  const frontColor = mixColor(color, entry.tint, entry.tintAmount);
  const frontOptions = { roughness: entry.roughness, metalness: entry.metalness };
  const speckles = entry.id === 'spotted' ? spottedTexture() : null;
  if (speckles) frontOptions.map = speckles;
  const front = material(frontColor, frontOptions);
  const sideColor = new THREE.Color(frontColor).multiplyScalar(entry.sideDarken);
  const side = material(sideColor, { roughness: entry.sideRoughness, metalness: entry.metalness });
  const surfaces = [front, side];
  materialCache.set(key, surfaces);
  return surfaces;
}

export function glyphMaterialCacheSize() {
  return materialCache.size;
}

// Крапинки облика spotted — одна общая процедурная текстура на все цвета:
// белые поля с мягкими тёмными точками умножаются на цвет материала. В node
// (unit-тесты) canvas недоступен — материал строится без карты, кеш цел.
let spottedMap = null;
function spottedTexture() {
  if (spottedMap) return spottedMap;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(40, 55, 43, 0.3)';
  const spots = [
    [8, 10, 3.8], [30, 6, 3], [52, 12, 4], [14, 30, 3.2], [40, 26, 3.8],
    [58, 34, 2.8], [6, 52, 3.4], [26, 48, 4.2], [48, 54, 3.2], [30, 60, 2.8], [60, 58, 2.6],
  ];
  for (const [x, y, r] of spots) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  spottedMap = new THREE.CanvasTexture(canvas);
  spottedMap.wrapS = THREE.RepeatWrapping;
  spottedMap.wrapT = THREE.RepeatWrapping;
  spottedMap.repeat.set(1.6, 1.6);
  spottedMap.colorSpace = THREE.SRGBColorSpace;
  return spottedMap;
}

function makeGrassTuft() {
  const tuft = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * TAU;
    const blade = mesh(bladeGeometry, bladeMaterial, {
      x: Math.cos(angle) * 0.07,
      y: 0.1,
      z: Math.sin(angle) * 0.045,
    });
    blade.rotation.z = Math.cos(angle) * 0.24;
    blade.rotation.x = Math.sin(angle) * 0.2;
    blade.castShadow = false;
    tuft.add(blade);
  }
  tuft.position.set(0, 0.01, 0.9);
  return tuft;
}

export class GrazingLetter {
  constructor(data, id) {
    this.id = id;
    this.char = data.char;
    this.color = data.color;
    this.skin = resolveSkin(data.skin).id;
    this.personality = getPersonality(id, this.char);
    this.motion = data.motion || 'graze';
    this.heading = data.heading || 0;
    this.origin = new THREE.Vector2(data.x, data.z);
    this.time = id * 0.73;
    this.walkAngle = id * 0.91;
    this.walkRadius = (0.72 + (id % 3) * 0.16) * this.personality.walkRadius;
    this.autonomous = data.autonomous !== false;
    this.behaviorTurns = 0;
    this.behaviorCountdown = (4 + (id % 4) * 1.2) * this.personality.grazeDuration;
    this.landSide = data.x < riverX(data.z) ? -1 : 1;
    this.isDragged = false;
    this.pokeState = null;
    this.reactionState = null;
    this.reactionReadyAt = 0;
    this.reactionCount = 0;
    // Социальный танец (H1): ссылку на активность и целевую позицию для
    // снапшота задаёт main.js; dancePose — аддитивный оверлей позы, как react.
    this.danceState = null;
    this.danceHome = null;
    this.dancePose = null;
    this.khorovodReadyAt = 0;
    // Собственные часы кратких реакций: идут в реальных секундах и не
    // сбрасываются setMotion, поэтому смена занятия не обрывает отклик (A07).
    this.reactionTime = 0;
    // Хук социальных событий задаёт main.js; буква не знает о луге целиком.
    this.onSocialEvent = null;

    this.root = new THREE.Group();
    this.root.name = `letter-${charSafeName(this.char)}-${id}`;
    this.root.position.set(data.x, GROUND_Y, data.z);
    this.root.rotation.y = this.heading;
    this.root.scale.setScalar(data.scale || 0.9);
    this.root.userData.letter = this;

    this.body = new THREE.Group();
    this.body.position.y = LEG_HEIGHT;
    this.root.add(this.body);

    const glyph = getGlyph(this.char);
    this.width = glyph.width;
    this.height = glyph.height;
    this.glyphMesh = mesh(glyph.geometry, getGlyphMaterials(this.color, this.skin));
    this.glyphMesh.name = `glyph-${this.char}`;
    this.body.add(this.glyphMesh);

    this.legs = [];
    const legSpread = Math.min(0.28, Math.max(0.14, this.width * 0.23));
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * legSpread, LEG_HEIGHT, 0);
      pivot.add(mesh(legGeometry, legMaterial, { y: -0.16 }));
      pivot.add(mesh(footGeometry, legMaterial, {
        y: -0.32,
        z: 0.045,
        sx: 0.08,
        sy: 0.055,
        sz: 0.12,
      }));
      this.root.add(pivot);
      this.legs.push(pivot);
    }

    this.grassTuft = makeGrassTuft();
    this.root.add(this.grassTuft);
    this.setMotion(this.motion, true);
    this.constrainToLand();
    this.applyPose(0, 0, true);
  }

  // Смена облика (C3): только материалы лицевой/боковой граней — форма, ножки,
  // место и расстановка не трогаются. Переодевание мгновенное, без анимации.
  setSkin(skinId) {
    const next = resolveSkin(skinId).id;
    if (next === this.skin) return false;
    this.skin = next;
    this.glyphMesh.material = getGlyphMaterials(this.color, next);
    return true;
  }

  constrainToLand() {
    // Закреплённая группа — жёсткое тело: допустимость её мест проверяется целиком
    // при переносе (moveLetters) и восстановлении. Индивидуальный clamp сдвинул бы
    // только одну букву и разрушил бы композицию, поэтому закреплённые не трогаем (A05).
    if (this.pinned) return;
    const bank = riverX(this.root.position.z) + this.landSide * 0.88;
    if (this.landSide > 0) this.root.position.x = Math.max(bank, this.root.position.x);
    else this.root.position.x = Math.min(bank, this.root.position.x);
  }

  setMotion(motion, resetOrigin = true, manual = false) {
    if (manual) this.autonomous = false;
    if (motion === 'walk' && resetOrigin) this.resetWalkOrigin();
    else this.heading = this.root.rotation.y;
    this.motion = motion;
    this.time = 0;
    this.grassTuft.visible = motion === 'graze';
  }

  resetWalkOrigin() {
    this.origin.set(
      this.root.position.x - Math.cos(this.walkAngle) * this.walkRadius,
      this.root.position.z - Math.sin(this.walkAngle) * this.walkRadius,
    );
  }

  rotate() {
    this.heading += Math.PI / 4;
    if (this.motion !== 'walk') this.root.rotation.y = this.heading;
  }

  // Короткий отклик на касание или постановку. hold=true фиксирует позу на пике
  // (пауза / reduced motion), чтобы реакция была видна без анимации.
  poke(strength = 1, hold = false) {
    if (this.isDragged) return;
    const style = pokeStyleFor(this.personality.id);
    const duration = POKE_DURATION[style];
    this.pokeState = {
      style,
      strength,
      duration,
      start: hold ? this.reactionTime - duration * 0.5 : this.reactionTime,
    };
  }

  // Социальный отклик на событие рядом: появление, соседство или действие
  // другой буквы. Меняет только позу — место, heading и расстановка целы.
  // Cooldown на букву не даёт отвечать на каждое событие подряд; сама реакция
  // не порождает событий, поэтому цепь ответов не разрастается.
  react(event, source, now, hold = false) {
    if (this.isDragged || now < this.reactionReadyAt) return false;
    const strength = reactionStrengthFor(event);
    if (!strength) return false;
    const style = event === 'passing' ? 'surprise' : reactionStyleFor(this.personality.id);
    const duration = reactionDurationFor(style);
    let yaw = 0;
    if ((style === 'turn' || style === 'surprise' || event === 'greet') && source) {
      const dx = source.x - this.root.position.x;
      const dz = source.z - this.root.position.z;
      if (Math.hypot(dx, dz) > 0.0001) {
        const target = Math.atan2(dx, dz);
        const delta = Math.atan2(
          Math.sin(target - this.root.rotation.y),
          Math.cos(target - this.root.rotation.y),
        );
        yaw = clamp(delta, -0.6, 0.6);
      }
    }
    this.reactionState = {
      style,
      event,
      strength,
      duration,
      yaw,
      start: hold ? this.reactionTime - duration * 0.5 : this.reactionTime,
    };
    if (event !== 'greet') this.reactionReadyAt = now + REACTION_COOLDOWN;
    this.reactionCount += 1;
    return true;
  }

  nextAutonomousMotion() {
    if (this.personality.autoJump && this.motion === 'graze' && this.behaviorTurns % 2 === 0) {
      return 'jump';
    }
    if (this.motion === 'jump') return 'graze';
    return this.motion === 'walk' ? 'graze' : 'walk';
  }

  update(dt, paused) {
    if (paused) return;
    if (this.autonomous && !this.isDragged) {
      this.behaviorCountdown -= dt;
      if (this.behaviorCountdown <= 0) {
        const nextMotion = this.nextAutonomousMotion();
        this.behaviorTurns += 1;
        this.setMotion(nextMotion, true);
        if (nextMotion === 'jump' && this.onSocialEvent) this.onSocialEvent('act', this);
        const baseCountdown = nextMotion === 'walk' ? 8 + (this.id % 3) * 2 : nextMotion === 'jump' ? 1.25 : 4 + (this.id % 4);
        const duration = nextMotion === 'walk' ? this.personality.walkDuration : this.personality.grazeDuration;
        this.behaviorCountdown = baseCountdown * duration;
      }
    }
    this.time += dt * this.personality.animationSpeed;
    this.reactionTime += dt;
    if (this.motion === 'walk' && !this.isDragged) {
      this.walkAngle += dt * WALK_SPEED * this.personality.walkSpeed;
      this.placeOnWalkCircle(this.walkAngle);
    }
    this.applyPose(this.time, dt);
    this.constrainToLand();
  }

  placeOnWalkCircle(angle) {
    const previousX = this.root.position.x;
    const previousZ = this.root.position.z;
    this.root.position.x = this.origin.x + Math.cos(angle) * this.walkRadius;
    this.root.position.z = this.origin.y + Math.sin(angle) * this.walkRadius;
    const dx = this.root.position.x - previousX;
    const dz = this.root.position.z - previousZ;
    if (Math.hypot(dx, dz) > 0.0001) this.root.rotation.y = Math.atan2(dx, dz);
  }

  applyPose(t, dt, immediate = false) {
    const phase = TAU * t / LOOP_DURATION;
    let tiltX = Math.sin(phase * 3) * 0.025;
    let tiltZ = Math.sin(phase * 2) * 0.045;
    let bodyHeight = LEG_HEIGHT + Math.sin(phase * 4) * 0.018;
    let legSwing = 0;
    let jumpHeight = 0;

    if (this.motion === 'graze') {
      tiltX = 0.82 + Math.sin(phase * 12) * 0.065;
      tiltZ = Math.sin(phase * 3) * 0.025;
      bodyHeight = LEG_HEIGHT - 0.035 + Math.sin(phase * 8) * 0.012;
    } else if (this.motion === 'walk') {
      tiltX = 0.04 + Math.sin(phase * 16) * 0.025;
      tiltZ = Math.sin(phase * 8) * 0.075;
      bodyHeight = LEG_HEIGHT + Math.abs(Math.sin(phase * 8)) * 0.045;
      legSwing = Math.sin(phase * 8) * 0.58;
    } else if (this.motion === 'jump') {
      const jumpPhase = (t % 1.25) / 1.25;
      jumpHeight = Math.sin(jumpPhase * Math.PI) * 0.82 * this.personality.jump;
      tiltX = -0.12 + Math.sin(phase * 16) * 0.035;
      tiltZ = Math.sin(phase * 4) * 0.04;
      bodyHeight = LEG_HEIGHT + jumpHeight * 0.035;
      legSwing = jumpHeight > 0.05 ? 0.38 : 0;
    }

    tiltZ *= this.personality.sway;

    let pokeY = 0;
    let reactYaw = 0;
    if (this.pokeState) {
      const progress = (this.reactionTime - this.pokeState.start) / this.pokeState.duration;
      if (progress >= 1) {
        this.pokeState = null;
      } else {
        const p = Math.max(0, progress);
        const wave = Math.sin(p * Math.PI);
        const s = this.pokeState.strength;
        if (this.pokeState.style === 'spring') {
          pokeY = wave * 0.5 * this.personality.jump * s;
          tiltX += -0.14 * wave * s;
        } else if (this.pokeState.style === 'sway') {
          tiltZ += Math.sin(p * Math.PI * 3) * 0.2 * this.personality.sway * s;
        } else {
          pokeY = wave * 0.08 * s;
          tiltX += -0.22 * wave * s;
          bodyHeight += wave * 0.12 * s;
        }
      }
    }

    // Социальная реакция — аддитивный оверлей позы поверх обычного движения.
    // root.position.x/z и heading не трогаются: закреплённая буква остаётся
    // на своём месте, поворот к соседу временный и возвращается к исходному.
    if (this.reactionState) {
      const progress = (this.reactionTime - this.reactionState.start) / this.reactionState.duration;
      if (progress >= 1) {
        this.reactionState = null;
      } else {
        const p = Math.max(0, progress);
        const wave = Math.sin(p * Math.PI);
        const s = this.reactionState.strength;
        const style = this.reactionState.style;
        if (this.reactionState.event === 'greet') {
          reactYaw = wave * this.reactionState.yaw;
          tiltX += wave * 0.12;
        }
        if (style === 'surprise') {
          reactYaw = wave * this.reactionState.yaw;
          pokeY += wave * 0.26 * this.personality.jump;
          tiltX -= wave * 0.18;
        } else if (style === 'spring') {
          pokeY += wave * 0.42 * this.personality.jump * s;
          tiltX += -0.12 * wave * s;
        } else if (style === 'sway') {
          tiltZ += Math.sin(p * Math.PI * 2) * 0.22 * this.personality.sway * s;
        } else if (style === 'stretch') {
          pokeY += wave * 0.07 * s;
          tiltX += -0.2 * wave * s;
          bodyHeight += wave * 0.1 * s;
        } else if (style === 'turn') {
          reactYaw = wave * this.reactionState.yaw;
        } else if (style === 'nod') {
          tiltX += Math.sin(p * Math.PI * 2) * 0.16 * s;
        } else if (style === 'fidget') {
          tiltZ += Math.sin(p * Math.PI * 5) * 0.16 * this.personality.sway * s;
          pokeY += Math.abs(Math.sin(p * Math.PI * 3)) * 0.05 * s;
        }
      }
    }

    // Танец/хоровод (H1) — аддитивный оверлей позы поверх базового движения.
    // Позицию x/z ведёт main.js по расписанию social-dance.js; здесь только
    // подскок, наклоны и шаг. Закреплённая буква получает лишь позу на месте.
    if (this.dancePose) {
      pokeY += this.dancePose.hop || 0;
      tiltX += this.dancePose.tiltX || 0;
      tiltZ += this.dancePose.tiltZ || 0;
      reactYaw += this.dancePose.yaw || 0;
      legSwing += this.dancePose.legSwing || 0;
    }

    const dragLift = this.isDragged ? DRAG_LIFT : 0;
    if (this.isDragged) {
      tiltX += -0.1;
      legSwing = 0.3;
    }
    const targetY = GROUND_Y + jumpHeight + dragLift + pokeY;
    const verticalBlend = immediate ? 1 : Math.min(1, dt * 12);
    this.root.position.y += (targetY - this.root.position.y) * verticalBlend;

    const blend = immediate ? 1 : Math.min(1, dt * 10);
    this.body.position.y += (bodyHeight - this.body.position.y) * blend;
    this.body.rotation.x += (tiltX - this.body.rotation.x) * blend;
    this.body.rotation.z += (tiltZ - this.body.rotation.z) * blend;
    this.body.rotation.y += (reactYaw - this.body.rotation.y) * blend;
    this.legs[0].rotation.x += (legSwing - this.legs[0].rotation.x) * blend;
    this.legs[1].rotation.x += (-legSwing - this.legs[1].rotation.x) * blend;
    this.grassTuft.visible = this.motion === 'graze';
  }

  seek(t) {
    const loopTime = t % LOOP_DURATION;
    this.time = loopTime * this.personality.animationSpeed;
    this.reactionTime = 0;
    this.pokeState = null;
    this.reactionState = null;
    this.danceState = null;
    this.danceHome = null;
    this.dancePose = null;
    if (this.motion === 'walk' && !this.isDragged) {
      this.placeOnWalkCircle(this.walkAngle + loopTime * WALK_SPEED * this.personality.walkSpeed);
    }
    this.applyPose(this.time, 0, true);
    this.constrainToLand();
  }
}

function charSafeName(char) {
  return char.codePointAt(0).toString(16);
}
