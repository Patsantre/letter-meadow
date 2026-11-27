import * as THREE from 'three';

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function makeRng(seed = 1) {
  let value = seed >>> 0;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function material(color, options = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.88, ...options });
}

export function mesh(geometry, surface, { x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const object = new THREE.Mesh(geometry, surface);
  object.position.set(x, y, z);
  object.scale.set(sx, sy, sz);
  object.castShadow = true;
  object.receiveShadow = true;
  return object;
}

export function ribbonGeometry(curve, width, segments = 100) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const point = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPoint(t, point);
    curve.getTangent(t, tangent);
    const nx = -tangent.z;
    const nz = tangent.x;
    const length = Math.hypot(nx, nz) || 1;
    const half = width / 2;
    positions.push(point.x + nx / length * half, point.y, point.z + nz / length * half);
    positions.push(point.x - nx / length * half, point.y, point.z - nz / length * half);
    uvs.push(0, t, 1, t);
    if (i < segments) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function mergeDirectMeshes(group, surface) {
  const objects = group.children.filter((object) => object.isMesh && !object.isInstancedMesh && object.material === surface);
  if (objects.length < 2) return;
  const positions = [];
  const normals = [];
  const uvs = [];
  for (const object of objects) {
    object.updateMatrix();
    const transformed = object.geometry.clone().applyMatrix4(object.matrix);
    const geometry = transformed.index ? transformed.toNonIndexed() : transformed;
    positions.push(...geometry.attributes.position.array);
    normals.push(...geometry.attributes.normal.array);
    if (geometry.attributes.uv) uvs.push(...geometry.attributes.uv.array);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (uvs.length) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  objects.forEach((object) => group.remove(object));
  group.add(mesh(geometry, surface));
}
