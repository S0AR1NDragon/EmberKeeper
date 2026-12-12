import * as THREE from '../../assets/vendor/three.module.min.js';

// Tiny irregular foil fragments sampled over the carved shell, with a second
// set recessed inside transparent dice. A fixed seed makes every client's roll
// look the same and keeps all flakes inside the original convex silhouette.
export function glitterGeometry(shell, kind, seed = 1, inside = false) {
  let state = seed >>> 0 || 1;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const positions = shell.getAttribute('position'), triangles = [], cumulative = [];
  let total = 0;
  for (let i = 0; i < positions.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(positions, i), b = new THREE.Vector3().fromBufferAttribute(positions, i + 1), c = new THREE.Vector3().fromBufferAttribute(positions, i + 2);
    const cross = b.clone().sub(a).cross(c.clone().sub(a)), area = cross.length() / 2;
    if (area < 1e-8) continue;
    total += area; triangles.push({ a, b, c, normal: cross.normalize() }); cumulative.push(total);
  }
  const vertex = [], colors = [];
  const palettes = { silver: ['#fffdf4', '#c9d9ef', '#ffffff', '#a2adc2'], gold: ['#fff3c0', '#e5ac35', '#fff4dc', '#bf7c21'], iridescent: ['#ffe6f8', '#a9ebff', '#ffdfa6', '#d6c4ff', '#eaffd3'] };
  const palette = palettes[kind] || palettes.silver;
  for (let n = 0; n < (inside ? 160 : 270) && total; n++) {
    const target = random() * total;
    let low = 0, high = cumulative.length - 1;
    while (low < high) { const mid = (low + high) >> 1; if (cumulative[mid] < target) low = mid + 1; else high = mid; }
    const face = triangles[low], r = Math.sqrt(random()), t = random();
    const center = face.a.clone().multiplyScalar(1 - r).addScaledVector(face.b, r * (1 - t)).addScaledVector(face.c, r * t);
    if (inside) center.multiplyScalar(.3 + random() * .5);
    else center.addScaledVector(face.normal, 0.006);
    const normal = inside ? new THREE.Vector3(random() - .5, random() - .5, random() - .5).normalize() : face.normal;
    const tangent = new THREE.Vector3().crossVectors(normal, Math.abs(normal.z) < .9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).normalize();
    const bitangent = new THREE.Vector3().crossVectors(normal, tangent).normalize();
    const angle = random() * Math.PI * 2, u = tangent.clone().multiplyScalar(Math.cos(angle)).addScaledVector(bitangent, Math.sin(angle));
    const v = new THREE.Vector3().crossVectors(normal, u).normalize();
    const size = .012 + Math.pow(random(), 3) * .052, color = new THREE.Color(palette[Math.floor(random() * palette.length)]).multiplyScalar(.65 + random() * .35);
    for (const [x, y] of [[-1, -.45], [.8, -.75], [1, .35], [-1, -.45], [1, .35], [-.2, 1]]) {
      const p = center.clone().addScaledVector(u, x * size).addScaledVector(v, y * size * (.5 + random() * .4));
      vertex.push(p.x, p.y, p.z); colors.push(color.r, color.g, color.b);
    }
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(vertex, 3));
  result.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  result.computeVertexNormals();
  return result;
}
