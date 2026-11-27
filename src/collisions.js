import { audienceCenter } from './words.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function collisionRadius(letter) {
  return clamp(letter.width * letter.root.scale.x * 0.45, 0.28, 0.62);
}

function canMove(letter) {
  // Танцующие буквы — временная композиция (H1): столкновения не сдвигают их
  // с круга/орбиты, как участников сборки; свободные соседи уступают место.
  return !letter.inWord && !letter.pinned && !letter.isDragged && !letter.wordTransition && !letter.danceState;
}

function moveLetter(letter, dx, dz) {
  letter.root.position.x = clamp(letter.root.position.x + dx, -9.25, 9.25);
  letter.root.position.z = clamp(letter.root.position.z + dz, -7.1, 7.1);
  letter.constrainToLand();
  if (letter.motion === 'walk') letter.resetWalkOrigin();
}

export function updateCircleTargets(letters, dt, angle = 0) {
  const blend = Math.min(1, dt * 2.2);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (const letter of letters) {
    if (!letter.circleTarget || letter.pinned || letter.wordTransition || letter.isDragged) continue;
    let { x, z } = letter.circleTarget;
    if (angle) {
      const dx = x - audienceCenter.x;
      const dz = z - audienceCenter.z;
      x = audienceCenter.x + dx * cos - dz * sin;
      z = audienceCenter.z + dx * sin + dz * cos;
      letter.root.rotation.y = Math.atan2(audienceCenter.x - x, audienceCenter.z - z);
    }
    letter.root.position.x += (x - letter.root.position.x) * blend;
    letter.root.position.z += (z - letter.root.position.z) * blend;
  }
}

export function resolveLetterCollisions(letters, holdsPlace = () => false) {
  let corrections = 0;
  const fixed = new Set(letters.filter(letter => !canMove(letter) || holdsPlace(letter)));
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < letters.length; i++) {
      for (let j = i + 1; j < letters.length; j++) {
        const a = letters[i];
        const b = letters[j];
        const movableA = !fixed.has(a);
        const movableB = !fixed.has(b);
        if (!movableA && !movableB) continue;

        let dx = b.root.position.x - a.root.position.x;
        let dz = b.root.position.z - a.root.position.z;
        let distance = Math.hypot(dx, dz);
        const nearPlayingGroup = (a.danceState && a.danceState.kind !== 'word')
          || (b.danceState && b.danceState.kind !== 'word');
        const minimum = collisionRadius(a) + collisionRadius(b) + (nearPlayingGroup ? 0.65 : 0);
        if (distance >= minimum) continue;

        if (distance < 0.0001) {
          const angle = (a.id * 0.73 + b.id * 1.17) % (Math.PI * 2);
          dx = Math.cos(angle);
          dz = Math.sin(angle);
          distance = 0.0001;
        } else {
          dx /= distance;
          dz /= distance;
        }
        const overlap = minimum - distance + 0.002;
        if (movableA && movableB) {
          moveLetter(a, -dx * overlap * 0.5, -dz * overlap * 0.5);
          moveLetter(b, dx * overlap * 0.5, dz * overlap * 0.5);
        } else if (movableA) {
          moveLetter(a, -dx * overlap, -dz * overlap);
        } else {
          moveLetter(b, dx * overlap, dz * overlap);
        }
        corrections++;
      }
    }
  }
  return corrections;
}
