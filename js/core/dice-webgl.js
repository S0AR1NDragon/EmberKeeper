import * as THREE from '../../assets/vendor/three.module.min.js';
import { simulateThrow } from './dice-physics.js';
import { DICE_MODELS, DICE_MATERIALS, normalizeDiceAppearance, diceAppearanceForDie } from './dice-styles.js';
import { carvedDieGeometry } from './dice-carved.js';
import { visualFaceValue } from './dice-data.js';
import { createDiceTexture } from './dice-textures.js';
import { glitterGeometry } from './dice-glitter.js';

const DICE_SCALE = 1.4;

export function geometry(sides) {
  let g;
  if (sides === 4) g = new THREE.TetrahedronGeometry(1.03);
  else if (sides === 6) g = new THREE.BoxGeometry(1.25, 1.25, 1.25).toNonIndexed();
  else if (sides === 8) g = new THREE.OctahedronGeometry(1.03);
  else if (sides === 12) g = new THREE.DodecahedronGeometry(1.05);
  else if (sides === 10 || sides === 100) {
    // Pentagonal trapezohedron: ten flat kite-shaped faces with opposite pairs.
    const pole = 1.2, c = Math.cos(Math.PI / 5), ringHeight = pole * (1 - c) / (1 + c);
    const points = [0, 0, pole, 0, 0, -pole], indices = [];
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5;
      points.push(Math.cos(a), Math.sin(a), i % 2 ? -ringHeight : ringHeight);
    }
    for (let i = 0; i < 5; i++) {
      const high = 2 + 2 * i, low = 2 + (2 * i + 1) % 10;
      const nextHigh = 2 + (2 * i + 2) % 10, nextLow = 2 + (2 * i + 3) % 10;
      indices.push(0, high, low, 0, low, nextHigh, 1, nextLow, nextHigh, 1, nextHigh, low);
    }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3)); g.setIndex(indices);
    g = g.toNonIndexed();
  } else g = new THREE.IcosahedronGeometry(1.05);
  return g.scale(DICE_SCALE, DICE_SCALE, DICE_SCALE);
}

export function faces(g) {
  const p = g.getAttribute('position'), list = [];
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const center = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    const plane = normal.dot(center);
    let face = list.find(f => f.normal.dot(normal) > 0.999 && Math.abs(f.plane - plane) < 0.001);
    if (!face) { face = { normal, plane, center: new THREE.Vector3(), count: 0 }; list.push(face); }
    face.center.add(center); face.count++;
  }
  for (const face of list) face.center.divideScalar(face.count);
  return list;
}

export function winningFaceIndex(faceList, quaternion, sides) {
  const target = sides === 4 ? new THREE.Vector3(0, -0.4, 1).normalize() : new THREE.Vector3(0, 0, 1);
  let winner = 0, best = -Infinity;
  faceList.forEach((face, index) => {
    const score = face.normal.clone().applyQuaternion(quaternion).dot(target);
    if (score > best) { best = score; winner = index; }
  });
  return winner;
}

// Numbers on a d4 are associated with its vertices. The number at the top
// vertex appears on all three adjacent faces, just as on a physical d4.
export function d4VertexMarks(g, orientation, value) {
  const p = g.getAttribute('position'), vertices = [], keys = new Map(), triangles = [];
  for (let i = 0; i < p.count; i += 3) {
    const triangle = [];
    for (let j = 0; j < 3; j++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i + j);
      const key = `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`;
      if (!keys.has(key)) { keys.set(key, vertices.length); vertices.push(v); }
      triangle.push(keys.get(key));
    }
    triangles.push(triangle);
  }
  let top = 0;
  for (let i = 1; i < vertices.length; i++) {
    if (vertices[i].clone().applyQuaternion(orientation).z > vertices[top].clone().applyQuaternion(orientation).z) top = i;
  }
  const values = new Array(4), remaining = [1, 2, 3, 4].filter(n => n !== value);
  values[top] = value;
  let next = 0;
  for (let i = 0; i < vertices.length; i++) if (i !== top) values[i] = remaining[next++];
  return triangles.flatMap((triangle, faceIndex) => triangle.map(vertexIndex => ({ faceIndex, vertexIndex, vertex: vertices[vertexIndex], value: values[vertexIndex] })));
}

// Even transparent dice should not show mirrored, unreadable numerals from
// rear faces through the front. The engraving walls keep their own normals
// for lighting but use the parent face normal for visibility.
function frontEngraving(material) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    previous.call(material, shader);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 engravingNormal; varying vec3 engravingViewNormal;');
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nengravingViewNormal = normalize(normalMatrix * engravingNormal);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 engravingViewNormal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (engravingViewNormal.z <= 0.01) discard;');
  };
}

// Pigments mix in object space, so the layers follow the actual tumbling die.
function addPigmentMix(material, options) {
  if (options.colorMix === 'single') return;
  material.color.set('#ffffff');
  material.onBeforeCompile = shader => {
    shader.uniforms.diceColorA = { value: new THREE.Color(options.color) };
    shader.uniforms.diceColorB = { value: new THREE.Color(options.color2) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 dicePigmentPosition;');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ndicePigmentPosition = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 dicePigmentPosition; uniform vec3 diceColorA; uniform vec3 diceColorB;');
    const wave = options.colorMix === 'swirl' ? 'sin(dicePigmentPosition.x * 4.0 + dicePigmentPosition.y * 3.0) * 0.28 + sin(dicePigmentPosition.z * 5.0 - dicePigmentPosition.y * 2.0) * 0.18' : '0.0';
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\nfloat pigmentMix = smoothstep(-0.30, 0.30, dicePigmentPosition.z + ${wave});\ndiffuseColor.rgb *= mix(diceColorA, diceColorB, pigmentMix);`);
  };
}

// Approximate light scattering through the solid resin, sampling a soft 3D
// density field along the orthographic view ray in die-local coordinates. The
// field rotates with the die, unlike a flat overlay or a second glass shell.
function resinVolume(material) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    previous.call(material, shader);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 resinPosition;
      varying vec3 resinView;`);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      resinPosition = position;
      resinView = normalize(vec3(modelViewMatrix[0].z, modelViewMatrix[1].z, modelViewMatrix[2].z));`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 resinPosition;
      varying vec3 resinView;
      float resinCloud(vec3 p) {
        float a = sin(p.x * 2.1 + sin(p.z * 2.0)) * cos(p.y * 2.4 - p.z);
        float b = sin(p.y * 3.3 + p.x * 1.2) * cos(p.z * 3.0 + p.x);
        return 0.5 + 0.32 * a + 0.18 * b;
      }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float resinEdge = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.0);
      float density = 0.0;
      for (int i = 0; i < 8; i++) {
        vec3 p = resinPosition - normalize(resinView) * (float(i) + 0.5) * 0.35;
        float inside = 1.0 - smoothstep(1.20, 1.55, length(p));
        density += inside * (0.48 + 0.52 * resinCloud(p));
      }
      density = clamp(density / 5.0, 0.0, 1.0);
      // Scattered light is tinted by the chosen pigment, not a white fog layer.
      vec3 scatter = mix(diffuseColor.rgb, vec3(1.0), 0.12) * (0.65 + 0.35 * density);
      outgoingLight = mix(outgoingLight, scatter, 0.12 + 0.25 * density);
      outgoingLight += vec3(0.15, 0.18, 0.20) * resinEdge;
      diffuseColor.a = min(0.97, diffuseColor.a + 0.14 * density + 0.10 * resinEdge);
      #include <opaque_fragment>`);
  };
}

export function animateDice(canvas, dice, seed, appearance) {
  const selectedAppearance = normalizeDiceAppearance(appearance);
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); } catch { canvas.style.display = 'none'; return () => {}; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-6, 6, 4, -4, 0.1, 100);
  camera.position.set(0, -12, 19); camera.lookAt(0, 0, 0.5);
  scene.add(new THREE.AmbientLight(0xffffff, 1.35));
  scene.add(new THREE.HemisphereLight(0xe2f0ff, 0x8b6448, 0.8));
  const light = new THREE.DirectionalLight(0xffffff, 2.3); light.position.set(-5, -4, 12); scene.add(light);
  const objects = [], resources = [], glowMaterials = [];
  // A small studio environment gives metal and glossy resin visible reflections,
  // without loading remote textures or exposing the user's map.
  const envCanvas = document.createElement('canvas'); envCanvas.width = envCanvas.height = 128;
  const env = envCanvas.getContext('2d'), envGradient = env.createLinearGradient(0, 0, 128, 128);
  envGradient.addColorStop(0, '#f7faff'); envGradient.addColorStop(0.32, '#718099');
  envGradient.addColorStop(0.55, '#293445'); envGradient.addColorStop(0.72, '#b3c2d6'); envGradient.addColorStop(1, '#353941');
  env.fillStyle = envGradient; env.fillRect(0, 0, 128, 128);
  const environment = new THREE.CubeTexture(Array(6).fill(envCanvas)); environment.needsUpdate = true;
  environment.colorSpace = THREE.SRGBColorSpace; scene.environment = environment; resources.push(environment);
  const textures = new Map();
  const geometries = dice.slice(0, 24).map(d => geometry(d.sides));
  // Calculate the visual motion first. This lets each physical die land naturally,
  // with the already-rolled game value printed on its eventual upper face.
  const motion = simulateThrow(geometries, seed);
  const last = motion.frames[motion.frames.length - 1];
  dice.slice(0, 24).forEach((d, i) => {
    const options = diceAppearanceForDie(selectedAppearance, seed, i);
    const style = DICE_MATERIALS[options.material], model = DICE_MODELS[options.model];
    if (!textures.has(options.texture)) {
      const texture = createDiceTexture(options.texture);
      textures.set(options.texture, texture);
      if (texture) resources.push(texture);
    }
    const texture = textures.get(options.texture);
    const g = geometries[i], fs = faces(g);
    const orientation = new THREE.Quaternion(...last[i].q);
    const winningFace = winningFaceIndex(fs, orientation, d.sides);
    const specs = [];
    if (d.sides === 4) {
      for (const mark of d4VertexMarks(g, orientation, d.value)) {
        const f = fs[mark.faceIndex];
        specs.push({ faceIndex: mark.faceIndex, value: mark.value, winning: mark.value === d.value,
          center: f.center.clone().lerp(mark.vertex, 0.42), up: mark.vertex.clone().sub(f.center).normalize(), size: 0.25 * DICE_SCALE });
      }
    } else {
      fs.forEach((f, index) => {
        const distance = (index - winningFace + fs.length) % fs.length;
        const number = visualFaceValue(d, distance);
        specs.push({ faceIndex: index, value: number, winning: index === winningFace, center: f.center,
          size: (d.sides === 6 ? 0.68 : d.sides === 12 ? 0.46 : 0.34) * DICE_SCALE });
      });
    }
    const carved = carvedDieGeometry(g, model.bevel, specs, model.font);
    const mat = new THREE.MeshPhysicalMaterial({ color: options.color, map: texture, roughness: style.roughness, metalness: style.metalness,
      transparent: style.opacity < 1, opacity: style.opacity, depthWrite: style.opacity === 1, clearcoat: 0.65, clearcoatRoughness: 0.18, envMapIntensity: 0.7 });
    addPigmentMix(mat, options);
    if (options.material === 'transparent') resinVolume(mat);
    const wallMat = mat.clone();
    addPigmentMix(wallMat, options);
    wallMat.side = THREE.DoubleSide;
    frontEngraving(wallMat);
    // Dark unlit ink makes even the ordinary white result visibly light up.
    const color = new THREE.Color(options.color);
    const luminance = .2126 * color.r + .7152 * color.g + .0722 * color.b;
    const inkColor = options.material === 'transparent' && luminance < .45 ? '#fffdf4' : '#191820';
    const darkOutline = new THREE.MeshStandardMaterial({ color: '#08090e', roughness: .8 });
    const lightOutline = new THREE.MeshStandardMaterial({ color: '#fffdf4', roughness: .8 });
    frontEngraving(darkOutline); frontEngraving(lightOutline);
    const ink = new THREE.MeshStandardMaterial({ color: inkColor, roughness: 0.38, metalness: 0.12, side: THREE.FrontSide });
    const resultColor = d.outcome === 'high' ? '#35e56e' : d.outcome === 'low' ? '#ff3b48' : '#ffffff';
    const highlight = new THREE.MeshStandardMaterial({ color: inkColor, roughness: 0.32, metalness: 0.12,
      side: THREE.FrontSide, emissive: resultColor, emissiveIntensity: 0 });
    frontEngraving(ink); frontEngraving(highlight);
    highlight.userData.baseInk = new THREE.Color(inkColor);
    highlight.userData.litInk = new THREE.Color(resultColor);
    glowMaterials.push(highlight);
    const obj = new THREE.Group();
    const shellMesh = new THREE.Mesh(carved.shell, mat), wallMesh = new THREE.Mesh(carved.walls, wallMat);
    const inkMesh = new THREE.Mesh(carved.engraving, ink), highlightMesh = new THREE.Mesh(carved.winner, highlight);
    shellMesh.renderOrder = 2; wallMesh.renderOrder = 3; inkMesh.renderOrder = highlightMesh.renderOrder = 4;
    const darkRimMesh = new THREE.Mesh(carved.outlineDark, darkOutline), lightRimMesh = new THREE.Mesh(carved.outlineLight, lightOutline);
    darkRimMesh.renderOrder = lightRimMesh.renderOrder = 5;
    obj.add(shellMesh, wallMesh, inkMesh, highlightMesh, darkRimMesh, lightRimMesh);
    if (options.glitter !== 'none') {
      const foilMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .55, roughness: .24, side: THREE.DoubleSide, transparent: true, opacity: .9, depthWrite: false, emissive: '#473a24', emissiveIntensity: .18 });
      resources.push(foilMaterial);
      for (const inside of (style.opacity < 1 ? [true, false] : [false])) {
        const foil = glitterGeometry(carved.shell, options.glitter, (i + 1) * 9187, inside);
        const flakes = new THREE.Mesh(foil, foilMaterial);
        flakes.renderOrder = inside ? 1 : 3;
        obj.add(flakes); resources.push(foil);
      }
    }
    resources.push(g, carved.shell, carved.walls, carved.outlineDark, carved.outlineLight, carved.engraving, carved.winner, mat, wallMat, ink, highlight, darkOutline, lightOutline);
    // A soft contact shadow remains on the virtual table as the die bounces.
    const shadowGeometry = new THREE.CircleGeometry(0.78 * DICE_SCALE, 32);
    const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false });
    const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    shadow.position.z = 0.015; scene.add(shadow); resources.push(shadowGeometry, shadowMaterial);
    scene.add(obj); objects.push({ obj, shadow });
  });
  let frame = 0, stopped = false, start = performance.now(), lastWidth = 0, lastHeight = 0;
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function render(now) {
    if (stopped || !canvas.isConnected) return;
    const w = canvas.clientWidth || 600, h = canvas.clientHeight || 300;
    if (w !== lastWidth || h !== lastHeight) { renderer.setSize(w, h, false); lastWidth = w; lastHeight = h; }
    const aspect = w / h, spanY = Math.max(motion.height * 1.25, motion.width * 1.15 / aspect);
    camera.left = -spanY * aspect / 2; camera.right = -camera.left; camera.top = spanY / 2; camera.bottom = -camera.top; camera.updateProjectionMatrix();
    const t = reduced ? motion.duration : Math.min(motion.duration, Math.max(0, (now - start) / 1000));
    const position = t / motion.duration * (motion.frames.length - 1);
    const a = motion.frames[Math.floor(position)], b = motion.frames[Math.min(motion.frames.length - 1, Math.ceil(position))], alpha = position % 1;
    for (let i = 0; i < objects.length; i++) {
      const o = objects[i], p = a[i], q = b[i];
      o.obj.position.set(THREE.MathUtils.lerp(p.x, q.x, alpha), THREE.MathUtils.lerp(p.y, q.y, alpha), THREE.MathUtils.lerp(p.z, q.z, alpha));
      o.obj.quaternion.set(...p.q).slerp(new THREE.Quaternion(...q.q), alpha);
      o.shadow.position.set(o.obj.position.x + 0.22, o.obj.position.y + 0.22, 0.015);
      const altitude = Math.max(0, o.obj.position.z - 0.65 * DICE_SCALE);
      o.shadow.material.opacity = 0.24 / (1 + altitude * 0.5);
      o.shadow.scale.setScalar(1 + Math.min(altitude, 5) * 0.08);
    }
    const glow = reduced ? 0.65 : THREE.MathUtils.smoothstep(t, motion.duration - 0.5, motion.duration) * 0.65;
    for (const material of glowMaterials) {
      material.emissiveIntensity = glow;
      material.color.copy(material.userData.baseInk).lerp(material.userData.litInk, Math.min(1, glow / 0.65));
    }
    renderer.render(scene, camera); frame = requestAnimationFrame(render);
  }
  frame = requestAnimationFrame(render);
  return () => { stopped = true; cancelAnimationFrame(frame); resources.forEach(r => r.dispose()); renderer.dispose(); };
}
