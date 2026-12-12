// Generates physical cavities in the die surface, including side walls and
// recessed bottoms; the original convex mesh remains the physics collider.
import * as THREE from '../../assets/vendor/three.module.min.js';
import { FontLoader } from '../../assets/vendor/FontLoader.js';
import helvetiker from '../../assets/vendor/dice-fonts/helvetiker_regular.js';
import gentilis from '../../assets/vendor/dice-fonts/gentilis_regular.js';
import optimer from '../../assets/vendor/dice-fonts/optimer_bold.js';
import { convexShape } from './dice-physics.js';

const loader = new FontLoader();
const fonts = { helvetiker: loader.parse(helvetiker), gentilis: loader.parse(gentilis), optimer: loader.parse(optimer) };
const glyphCache = new Map();
// A shared cap height stops narrow characters (especially 1) from being
// scaled differently from their neighbours on the same die.
const fontHeights = Object.fromEntries(Object.entries(fonts).map(([name, font]) => {
  const points = [...'0123456789'].flatMap(digit => font.generateShapes(digit, 1).flatMap(shape => shape.getPoints(3)));
  return [name, Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y))];
}));

function glyphsFor(text, fontName) {
  const key = `${fontName}:${text}`;
  if (glyphCache.has(key)) return glyphCache.get(key);
  const shapes = (fonts[fontName] || fonts.helvetiker).generateShapes(String(text), 1);
  const loops = shapes.map(s => ({ outer: s.getPoints(3), holes: s.holes.map(h => h.getPoints(3)) }));
  const points = loops.flatMap(g => g.outer);
  const minX = Math.min(...points.map(p => p.x)), maxX = Math.max(...points.map(p => p.x));
  const minY = Math.min(...points.map(p => p.y)), maxY = Math.max(...points.map(p => p.y));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  // Keep a shared vertical scale; gently condense multi-digit labels only
  // horizontally, rather than shrinking their height and making them jump.
  const height = Math.max(fontHeights[fontName] || fontHeights.helvetiker, 0.01);
  const widthLimit = String(text).length > 1 ? 1.18 : 1;
  const widthScale = Math.max(height, (maxX - minX) / widthLimit);
  const normalize = loop => {
    const result = loop.map(p => new THREE.Vector2((p.x - cx) / widthScale, (p.y - cy) / height));
    if (result.length > 1 && result[0].distanceToSquared(result.at(-1)) < 1e-12) result.pop();
    return result;
  };
  const result = loops.map(g => ({ outer: normalize(g.outer), holes: g.holes.map(normalize) }));
  // Engrave a small orientation mark under 6 and 9, avoiding ambiguity.
  if (String(text) === '6' || String(text) === '9') result.push({ outer: [
    new THREE.Vector2(-0.22, -0.60), new THREE.Vector2(0.22, -0.60),
    new THREE.Vector2(0.22, -0.55), new THREE.Vector2(-0.22, -0.55),
  ], holes: [] });
  glyphCache.set(key, result); return result;
}

function createBuilder() {
  const pos = [], normals = [], faceNormals = [], uvs = [];
  return {
    triangle(a, b, c, na, nb = na, nc = na, outward = false, frontNormal = na) {
      if (outward && b.clone().sub(a).cross(c.clone().sub(a)).dot(na) < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; }
      for (const [v, n] of [[a, na], [b, nb], [c, nc]]) {
        pos.push(v.x, v.y, v.z); normals.push(n.x, n.y, n.z); faceNormals.push(frontNormal.x, frontNormal.y, frontNormal.z); uvs.push((v.x + v.z * 0.35) * 0.26 + 0.5, (v.y + v.z * 0.28) * 0.26 + 0.5);
      }
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute('engravingNormal', new THREE.Float32BufferAttribute(faceNormals, 3));
      return g;
    },
  };
}

export function carvedDieGeometry(g, amount, specs, fontName, depth = 0.075) {
  const collider = convexShape(g), vertices = collider.vertices.map(v => new THREE.Vector3(v.x, v.y, v.z));
  const normals = collider.faceNormals.map(v => new THREE.Vector3(v.x, v.y, v.z));
  const faces = collider.faces.map((face, i) => {
    const center = new THREE.Vector3(); face.forEach(v => center.add(vertices[v])); center.divideScalar(face.length);
    return { indices: face, center, points: new Map(face.map(v => [v, vertices[v].clone().lerp(center, amount)])), normal: normals[i] };
  });
  const shell = createBuilder(), walls = createBuilder(), outlineDark = createBuilder(), outlineLight = createBuilder(), engraving = createBuilder(), winner = createBuilder(), edges = new Map(), corners = new Map();
  faces.forEach((face, faceIndex) => {
    const ids = face.indices, normal = face.normal;
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat), up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    const project = p => { const v = p.clone().sub(face.center); return new THREE.Vector2(v.dot(right), v.dot(up)); };
    const lift = (p, z = 0) => face.center.clone().addScaledVector(right, p.x).addScaledVector(up, p.y).addScaledVector(normal, z);
    const contour = ids.map(v => project(face.points.get(v)));
    const allGlyphs = [];
    for (const spec of specs.filter(s => s.faceIndex === faceIndex)) {
      const offset = project(spec.center), direction = spec.up ? new THREE.Vector2(spec.up.dot(right), spec.up.dot(up)).normalize() : new THREE.Vector2(0, 1);
      const transform = p => new THREE.Vector2(offset.x + spec.size * (p.x * direction.y + p.y * direction.x), offset.y + spec.size * (-p.x * direction.x + p.y * direction.y));
      for (const glyph of glyphsFor(spec.value, fontName)) allGlyphs.push({ outer: glyph.outer.map(transform), holes: glyph.holes.map(h => h.map(transform)), winning: spec.winning, size: spec.size });
    }
    const outerHoles = allGlyphs.map(x => x.outer);
    const allPoints = contour.concat(...outerHoles);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, outerHoles)) shell.triangle(lift(allPoints[a]), lift(allPoints[b]), lift(allPoints[c]), normal, normal, normal, true);
    for (const glyph of allGlyphs) {
      // Counters inside 0, 6, 8, 9 remain islands at the original surface.
      for (const island of glyph.holes) for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(island, [])) shell.triangle(lift(island[a]), lift(island[b]), lift(island[c]), normal, normal, normal, true);
      const ink = glyph.winning ? winner : engraving;
      const glyphPoints = glyph.outer.concat(...glyph.holes);
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(glyph.outer, glyph.holes)) ink.triangle(lift(glyphPoints[a], -depth), lift(glyphPoints[b], -depth), lift(glyphPoints[c], -depth), normal, normal, normal, true);
      // Two thin contrasting rings remain readable over both dark and light
      // resin. They sit on the face; the numeral is still physically recessed.
      for (const [loopIndex, loop] of [glyph.outer, ...glyph.holes].entries()) {
        const sign = (THREE.ShapeUtils.isClockWise(loop) ? -1 : 1) * (loopIndex ? -1 : 1);
        const offsets = loop.map((p, j) => {
          const prev = loop[(j + loop.length - 1) % loop.length], next = loop[(j + 1) % loop.length];
          const before = p.clone().sub(prev).normalize(), after = next.clone().sub(p).normalize();
          const n1 = new THREE.Vector2(before.y, -before.x).multiplyScalar(sign);
          const n2 = new THREE.Vector2(after.y, -after.x).multiplyScalar(sign);
          const bisector = n1.clone().add(n2);
          if (bisector.lengthSq() < 1e-8) return n1;
          bisector.normalize();
          return bisector.multiplyScalar(Math.min(2, 1 / Math.max(.5, bisector.dot(n1))));
        });
        const band = (builder, inner, outer) => {
          for (let j = 0; j < loop.length; j++) {
            const k = (j + 1) % loop.length;
            const point = (n, distance) => lift(loop[n].clone().addScaledVector(offsets[n], distance), .004);
            const a = point(j, inner), b = point(k, inner), c = point(k, outer), d = point(j, outer);
            builder.triangle(a, b, c, normal, normal, normal, true); builder.triangle(a, c, d, normal, normal, normal, true);
          }
        };
        band(outlineDark, 0, glyph.size * .020);
        band(outlineLight, glyph.size * .020, glyph.size * .045);
      }
      for (const loop of [glyph.outer, ...glyph.holes]) for (let j = 0; j < loop.length; j++) {
        const a = lift(loop[j]), b = lift(loop[(j + 1) % loop.length]), c = lift(loop[(j + 1) % loop.length], -depth), d = lift(loop[j], -depth);
        const side = b.clone().sub(a).cross(normal).normalize();
        walls.triangle(a, b, c, side, side, side, false, normal); walls.triangle(a, c, d, side, side, side, false, normal);
      }
    }
    ids.forEach((id, i) => {
      const next = ids[(i + 1) % ids.length], key = [id, next].sort((a,b) => a-b).join(':');
      if (!edges.has(key)) edges.set(key, []); edges.get(key).push(face);
      if (!corners.has(id)) corners.set(id, []); corners.get(id).push(face);
    });
  });
  if (amount > 0) {
    for (const [key, pair] of edges) {
      if (pair.length !== 2) continue;
      const [a,b] = key.split(':').map(Number), [f,h] = pair;
      shell.triangle(f.points.get(a), f.points.get(b), h.points.get(b), f.normal, f.normal, h.normal, true);
      shell.triangle(f.points.get(a), h.points.get(b), h.points.get(a), f.normal, h.normal, h.normal, true);
    }
    for (const [id, around] of corners) {
      const axis = vertices[id].clone().normalize(), center = new THREE.Vector3();
      around.forEach(f => center.add(f.points.get(id))); center.divideScalar(around.length);
      const ref = around[0].points.get(id).clone().sub(center).normalize(), tangent = axis.clone().cross(ref).normalize();
      around.sort((a,b) => { const va = a.points.get(id).clone().sub(center), vb = b.points.get(id).clone().sub(center); return Math.atan2(va.dot(tangent), va.dot(ref)) - Math.atan2(vb.dot(tangent), vb.dot(ref)); });
      for (let i = 0; i < around.length; i++) { const a = around[i], b = around[(i + 1) % around.length]; shell.triangle(center, a.points.get(id), b.points.get(id), axis, a.normal, b.normal, true); }
    }
  }
  return { shell: shell.build(), walls: walls.build(), outlineDark: outlineDark.build(), outlineLight: outlineLight.build(), engraving: engraving.build(), winner: winner.build() };
}
