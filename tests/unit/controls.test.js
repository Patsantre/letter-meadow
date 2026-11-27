import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { OrbitRig, DRAG_THRESHOLD_PX, isDragGesture, pointerDistance } from '../../src/controls.js';
import { CAMERA } from '../../src/config.js';

describe('дискриминация тап / перенос', () => {
  it('pointerDistance — евклидово расстояние между точками', () => {
    expect(pointerDistance(0, 0, 3, 4)).toBe(5);
    expect(pointerDistance(10, 10, 10, 10)).toBe(0);
    expect(pointerDistance(-2, -3, 1, 1)).toBe(5);
  });

  it('движение ниже порога остаётся касанием (тап)', () => {
    expect(isDragGesture(100, 100, 100, 100)).toBe(false);
    expect(isDragGesture(100, 100, 103, 104)).toBe(false); // 5 px
    expect(isDragGesture(100, 100, 100 + DRAG_THRESHOLD_PX - 1, 100)).toBe(false);
  });

  it('движение на пороге и выше начинает перенос', () => {
    expect(isDragGesture(100, 100, 100 + DRAG_THRESHOLD_PX, 100)).toBe(true);
    expect(isDragGesture(100, 100, 140, 130)).toBe(true);
  });

  it('порог учитывается по диагонали, а не по одной оси', () => {
    // 6+8 = 10 px по осям, но расстояние ровно 10 — на пороге.
    expect(isDragGesture(0, 0, 6, 8)).toBe(true);
    // 7+7 по осям (> порога по сумме), расстояние ~9.9 — ещё тап.
    expect(isDragGesture(0, 0, 7, 7)).toBe(false);
  });

  it('порог можно задать явно', () => {
    expect(isDragGesture(0, 0, 5, 0, 4)).toBe(true);
    expect(isDragGesture(0, 0, 5, 0, 6)).toBe(false);
  });

  it('DRAG_THRESHOLD_PX — разумный детский порог (не случайный дрожащий палец)', () => {
    expect(DRAG_THRESHOLD_PX).toBeGreaterThanOrEqual(6);
    expect(DRAG_THRESHOLD_PX).toBeLessThanOrEqual(24);
  });
});

function makeRig(onChange) {
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 140);
  const listeners = new Map();
  const dom = { addEventListener: (type, handler) => listeners.set(type, handler) };
  const rig = new OrbitRig(camera, dom, CAMERA, onChange);
  return { rig, camera, listeners };
}

describe('A09: общий сигнал изменения камеры запрашивает кадр', () => {
  it('колесо мыши меняет радиус и сигналит даже без активного рендера', () => {
    let calls = 0;
    const { rig, listeners } = makeRig(() => { calls += 1; });
    const radius0 = rig.radius;
    listeners.get('wheel')({ deltaY: 120, preventDefault() {} });
    expect(calls).toBe(1);
    expect(rig.velocity.radius).toBeGreaterThan(0);
    rig.update(1 / 60);
    expect(rig.radius).toBeGreaterThan(radius0);
  });

  it('выключенная камера не реагирует на колесо и не сигналит', () => {
    let calls = 0;
    const { rig, listeners } = makeRig(() => { calls += 1; });
    rig.enabled = false;
    listeners.get('wheel')({ deltaY: 120, preventDefault() {} });
    expect(calls).toBe(0);
    expect(rig.velocity.radius).toBe(0);
  });

  it('поворот одним пальцем сигналит об изменении', () => {
    let calls = 0;
    const { rig } = makeRig(() => { calls += 1; });
    rig.pointerDown(1, 100, 100);
    rig.pointerMove(1, 130, 110);
    expect(calls).toBeGreaterThan(0);
    expect(rig.velocity.theta).not.toBe(0);
  });

  it('pinch двумя пальцами сигналит об изменении масштаба', () => {
    let calls = 0;
    const { rig } = makeRig(() => { calls += 1; });
    rig.pointerDown(1, 100, 100);
    rig.pointerDown(2, 200, 100);
    calls = 0;
    rig.pointerMove(2, 260, 100);
    expect(calls).toBeGreaterThan(0);
    expect(rig.velocity.radius).not.toBe(0);
  });

  it('сброс вида сигналит и возвращает радиус к исходному', () => {
    let calls = 0;
    const { rig } = makeRig(() => { calls += 1; });
    rig.velocity.radius = 5;
    rig.update(1 / 60);
    calls = 0;
    rig.reset();
    expect(calls).toBe(1);
    expect(rig.radius).toBe(CAMERA.radius);
  });

  it('без обработчика сигнал не ломает управление', () => {
    const { rig, listeners } = makeRig(null);
    listeners.get('wheel')({ deltaY: 120, preventDefault() {} });
    expect(rig.velocity.radius).toBeGreaterThan(0);
  });
});
