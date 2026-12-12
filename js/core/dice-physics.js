// Physics is visual only. Game results are calculated separately, before the throw.
import * as CANNON from '../../assets/vendor/cannon-es.js';
import * as THREE from '../../assets/vendor/three.module.min.js';

export function seededRandom(seed) {
  let state = 2166136261;
  for (const ch of String(seed || 'dice')) { state ^= ch.charCodeAt(0); state = Math.imul(state, 16777619); }
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

// Convert the visible mesh into a convex collider, merging coplanar triangles.
export function convexShape(geometry) {
  const p = geometry.getAttribute('position');
  const vertices = [], vertexMap = new Map(), planes = [];
  function vertex(v) {
    const key = `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`;
    if (!vertexMap.has(key)) { vertexMap.set(key, vertices.length); vertices.push(new CANNON.Vec3(v.x, v.y, v.z)); }
    return vertexMap.get(key);
  }
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (normal.dot(a) < 0) normal.negate();
    const distance = normal.dot(a);
    let plane = planes.find(f => f.normal.dot(normal) > 0.9999 && Math.abs(f.distance - distance) < 0.0001);
    if (!plane) { plane = { normal, distance, vertices: new Set() }; planes.push(plane); }
    [a, b, c].forEach(v => plane.vertices.add(vertex(v)));
  }
  const faces = planes.map(face => {
    const indices = [...face.vertices];
    const center = new THREE.Vector3();
    for (const index of indices) { const v = vertices[index]; center.add(new THREE.Vector3(v.x, v.y, v.z)); }
    center.divideScalar(indices.length);
    const ref = new THREE.Vector3(vertices[indices[0]].x, vertices[indices[0]].y, vertices[indices[0]].z).sub(center).normalize();
    const tangent = face.normal.clone().cross(ref).normalize();
    const angle = i => { const v = vertices[i]; const d = new THREE.Vector3(v.x, v.y, v.z).sub(center); return Math.atan2(d.dot(tangent), d.dot(ref)); };
    return indices.sort((a, b) => angle(a) - angle(b));
  });
  return new CANNON.ConvexPolyhedron({ vertices, faces });
}

export function simulateThrow(geometries, seed) {
  const rand = seededRandom(seed), count = geometries.length;
  const width = count <= 4 ? 12 : count <= 10 ? 15 : 19;
  const height = count <= 4 ? 7.8 : count <= 10 ? 9.6 : 12;
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, 0, -24), allowSleep: true });
  world.solver.iterations = 12;
  world.defaultContactMaterial.friction = 0.42;
  world.defaultContactMaterial.restitution = 0.25;
  const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  world.addBody(floor);
  // Low, invisible rails keep the animation within the viewing area.
  const wall = (x, y, sx, sy) => {
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(sx, sy, 5)) });
    body.position.set(x, y, 5); world.addBody(body);
  };
  wall(-width / 2 - 0.25, 0, 0.25, height / 2 + 1);
  wall(width / 2 + 0.25, 0, 0.25, height / 2 + 1);
  wall(0, -height / 2 - 0.25, width / 2 + 1, 0.25);
  wall(0, height / 2 + 0.25, width / 2 + 1, 0.25);
  const bodies = geometries.map((g, i) => {
    const body = new CANNON.Body({ mass: 1, shape: convexShape(g), linearDamping: 0.22, angularDamping: 0.25, allowSleep: true, sleepSpeedLimit: 0.18, sleepTimeLimit: 0.35 });
    const columns = count <= 4 ? 2 : 3;
    const row = Math.floor(i / columns) % 4;
    body.position.set(-width / 2 + 2 + (i % columns) * 2.35, (row - (Math.min(4, Math.ceil(count / columns)) - 1) / 2) * 2.35, 3.5 + Math.floor(i / (columns * 4)) * 3 + rand() * 0.4);
    body.velocity.set(5.4 + rand() * 3, (rand() - 0.5) * 4, 1.3 + rand() * 2.6);
    body.angularVelocity.set((rand() - 0.5) * 22, (rand() - 0.5) * 22, (rand() - 0.5) * 22);
    body.quaternion.setFromEuler(rand() * 6.28, rand() * 6.28, rand() * 6.28);
    world.addBody(body); return body;
  });
  const frames = [], dt = 1 / 90, steps = 315;
  let impacts = 0;
  for (let i = 0; i <= steps; i++) {
    if (i) world.step(dt);
    impacts += world.contacts.filter(c => c.bi.mass > 0 && c.bj.mass > 0).length;
    frames.push(bodies.map(b => ({ x: b.position.x, y: b.position.y, z: b.position.z, q: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w] })));
  }
  // A rare balanced edge or corner can remain after the physics timeout. Rotate
  // each die gently onto its closest supporting face, without changing its result.
  const last = frames[frames.length - 1];
  const settled = bodies.map((body, index) => {
    const shape = body.shapes[0], p = last[index];
    const original = new THREE.Quaternion(...p.q);
    const down = new THREE.Vector3(0, 0, -1);
    let support = null, best = Infinity;
    for (const n of shape.faceNormals) {
      const normal = new THREE.Vector3(n.x, n.y, n.z).applyQuaternion(original);
      if (normal.z < best) { best = normal.z; support = normal; }
    }
    const correction = new THREE.Quaternion().setFromUnitVectors(support, down);
    const target = correction.multiply(original.clone()).normalize();
    const bottom = q => Math.min(...shape.vertices.map(v => new THREE.Vector3(v.x, v.y, v.z).applyQuaternion(q).z));
    return { original, target, bottom, onFloor: p.z + bottom(original) < 0.12 };
  });
  const settlingSteps = 45;
  for (let step = 1; step <= settlingSteps; step++) {
    const t = 1 - Math.pow(1 - step / settlingSteps, 3);
    frames.push(last.map((p, i) => {
      const s = settled[i], q = s.original.clone().slerp(s.target, t);
      const floorHeight = -s.bottom(q);
      const z = s.onFloor ? floorHeight : Math.max(p.z, floorHeight);
      return { x: p.x, y: p.y, z, q: [q.x, q.y, q.z, q.w] };
    }));
  }
  return { frames, duration: (steps + settlingSteps) * dt, width, height, impacts };
}
