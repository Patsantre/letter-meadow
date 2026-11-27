import * as THREE from 'three';
import { CAMERA } from './config.js';
import { clamp } from './util.js';

// Порог в экранных пикселях: движение пальца ниже него остаётся касанием (тап),
// выше — начинается перенос буквы. Вынесено в чистую функцию для unit-проверки.
export const DRAG_THRESHOLD_PX = 10;

export function pointerDistance(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

export function isDragGesture(startX, startY, x, y, threshold = DRAG_THRESHOLD_PX) {
  return pointerDistance(startX, startY, x, y) >= threshold;
}

export class OrbitRig {
  constructor(camera, dom, config = CAMERA, onChange = null) {
    this.camera = camera;
    this.dom = dom;
    this.config = config;
    // Общий сигнал изменения камеры: main.js запрашивает кадр даже тогда,
    // когда рендер остановлен на паузе (A09).
    this.onChange = onChange;
    this.target = new THREE.Vector3(...config.target);
    this.radius = config.radius;
    this.theta = config.theta;
    this.phi = config.phi;
    this.velocity = { theta: 0, phi: 0, radius: 0 };
    this.pointers = new Map();
    this.pinchDistance = 0;
    this.dragDistance = 0;
    this.enabled = true;
    this.bind();
    this.update(0);
  }

  // Камера получает только «свободные» указатели: маршрутизатор в main.js
  // решает, какие касания принадлежат буквам, и подаёт сюда остальные.
  bind() {
    this.dom.addEventListener('wheel', (event) => {
      if (!this.enabled) return;
      event.preventDefault();
      this.velocity.radius += event.deltaY * 0.006;
      this.notifyChange();
    }, { passive: false });
    this.dom.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  notifyChange() {
    if (this.onChange) this.onChange();
  }

  pointerDown(pointerId, x, y) {
    if (!this.enabled) return;
    this.pointers.set(pointerId, { x, y });
    this.dragDistance = 0;
    if (this.pointers.size === 2) this.setPinchDistance();
  }

  pointerMove(pointerId, x, y) {
    if (!this.enabled) return;
    const previous = this.pointers.get(pointerId);
    if (!previous) return;
    const dx = x - previous.x;
    const dy = y - previous.y;
    this.dragDistance += Math.abs(dx) + Math.abs(dy);
    this.pointers.set(pointerId, { x, y });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      this.velocity.radius += (this.pinchDistance - distance) * 0.012;
      this.pinchDistance = distance;
      this.notifyChange();
    } else if (this.pointers.size === 1) {
      this.velocity.theta -= dx * 0.004;
      this.velocity.phi -= dy * 0.0035;
      this.notifyChange();
    }
  }

  pointerUp(pointerId) {
    this.pointers.delete(pointerId);
    if (this.pointers.size < 2) this.pinchDistance = 0;
  }

  clearPointers() {
    this.pointers.clear();
    this.pinchDistance = 0;
    this.dragDistance = 0;
  }

  isActive() {
    const v = this.velocity;
    return this.pointers.size > 0
      || Math.abs(v.theta) + Math.abs(v.phi) + Math.abs(v.radius) > 1e-4;
  }

  setPinchDistance() {
    const [a, b] = [...this.pointers.values()];
    this.pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
  }

  reset() {
    this.radius = this.config.radius;
    this.theta = this.config.theta;
    this.phi = this.config.phi;
    this.velocity = { theta: 0, phi: 0, radius: 0 };
    this.clearPointers();
    this.update(0);
    this.notifyChange();
  }

  update(dt) {
    this.theta += this.velocity.theta;
    this.phi = clamp(this.phi + this.velocity.phi, this.config.minPhi, this.config.maxPhi);
    this.radius = clamp(this.radius + this.velocity.radius, this.config.minRadius, this.config.maxRadius);
    const damping = Math.exp(-dt * 10);
    this.velocity.theta *= damping;
    this.velocity.phi *= damping;
    this.velocity.radius *= damping;
    const sinPhi = Math.sin(this.phi);
    this.camera.position.set(
      this.target.x + this.radius * sinPhi * Math.sin(this.theta),
      this.target.y + this.radius * Math.cos(this.phi),
      this.target.z + this.radius * sinPhi * Math.cos(this.theta),
    );
    this.camera.lookAt(this.target);
    this.camera.zoom = this.config.radius / this.radius;
    this.camera.updateProjectionMatrix();
  }
}
