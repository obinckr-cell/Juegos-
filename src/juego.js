// Piedra y Viento: duelo 3D en tercera persona. Tú dominas la tierra; el rival (la computadora) domina el viento.
import * as THREE from 'three';
import { makeFighter } from './personajes.js';
import { makeGraphics, skyEnvironment } from './graficos.js';
import * as TX from './texturas.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ---------- guardado ----------
const SAVE = (() => {
  const base = { diff: 'normal', sound: 1, wins: { facil: 0, normal: 0, dificil: 0 }, played: 0 };
  try {
    const s = JSON.parse(localStorage.getItem('pyv-save') || 'null');
    if (s && s.wins) return Object.assign(base, s, { wins: Object.assign(base.wins, s.wins) });
  } catch (e) { /* sin almacenamiento */ }
  return base;
})();
function store() { try { localStorage.setItem('pyv-save', JSON.stringify(SAVE)); } catch (e) { /* nada */ } }

// cd: multiplica la recarga del rival; dodge: probabilidad de esquivar; dmg: daño que te hace; spd: su velocidad.
const DIFFS = {
  facil: { n: 'Fácil', cd: 1.6, dodge: 0.12, dmg: 0.7, spd: 0.85, hp: 90, react: 0.5 },
  normal: { n: 'Normal', cd: 1.1, dodge: 0.3, dmg: 1, spd: 1, hp: 100, react: 0.3 },
  dificil: { n: 'Difícil', cd: 0.8, dodge: 0.55, dmg: 1.2, spd: 1.12, hp: 115, react: 0.15 }
};
let D = DIFFS[SAVE.diff] || DIFFS.normal;

// ---------- ruido y terreno ----------
function hash(x, z) { const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < 4; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }
function heightAt(x, z) {
  const r = Math.hypot(x, z);
  const base = (fbm(x * 0.045, z * 0.045) - 0.5) * 1.3;
  const hills = Math.pow(fbm(x * 0.011 + 7.3, z * 0.011 + 2.1), 1.6) * 75 * smooth(46, 150, r);
  return base + hills;
}
const LIMIT = 40;

// ---------- render ----------
const canvas = $('c');
// el suavizado de bordes lo hace el posproceso (muestreo múltiple), no el lienzo
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const PR_MAX = Math.min(window.devicePixelRatio || 1, 1.6);
renderer.setPixelRatio(PR_MAX);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
TX.setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

const scene = new THREE.Scene();
const HORIZON = new THREE.Color('#d3e0e6');
scene.fog = new THREE.Fog(HORIZON, 80, 360);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1000);

const SUN_DIR = new THREE.Vector3(0.45, 0.7, 0.55).normalize();
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(700, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#3f7fd0') }, hor: { value: HORIZON.clone() }, sun: { value: SUN_DIR } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform vec3 top; uniform vec3 hor; uniform vec3 sun; varying vec3 vD;',
      'void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.0);',
      ' vec3 c = mix(hor, top, pow(h, 0.5));',
      ' float s = max(dot(d, sun), 0.0);',
      ' c += vec3(1.0, 0.93, 0.78) * (pow(s, 900.0) * 3.0 + pow(s, 14.0) * 0.22);',
      ' gl_FragColor = vec4(c, 1.0);',
      ' #include <tonemapping_fragment>',
      ' #include <colorspace_fragment>',
      '}'
    ].join('\n')
  })
);
sky.renderOrder = -1; sky.userData.noAO = true;
scene.add(sky);

// luz: cielo como ambiente (relleno y reflejos), sol cálido con sombras suaves y una luz fría de contorno desde atrás
scene.environment = skyEnvironment(renderer, sky.material, '#61703c');
scene.environmentIntensity = 0.75;
const hemi = new THREE.HemisphereLight('#dceaff', '#6b7442', 0.55);
scene.add(hemi);
const sunL = new THREE.DirectionalLight('#fff0d4', 2.8);
sunL.castShadow = true;
sunL.shadow.mapSize.set(2048, 2048);
Object.assign(sunL.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 160 });
sunL.shadow.bias = -0.0004;
sunL.shadow.normalBias = 0.03;
sunL.shadow.radius = 3;
scene.add(sunL, sunL.target);
const rimL = new THREE.DirectionalLight('#d6e6ff', 1.5);
scene.add(rimL, rimL.target);
const windU = { value: 0 };

// ---------- texturas hechas a mano ----------
function canvasTex(size, draw, h) {
  const c = document.createElement('canvas'); c.width = size; c.height = h || size;
  draw(c.getContext('2d'), size, h || size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX_SOFT = canvasTex(64, (g, s) => {
  const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s);
});
const TEX_DUST = canvasTex(128, (g, s) => {
  for (let i = 0; i < 9; i++) {
    const x = s / 2 + rand(-22, 22), y = s / 2 + rand(-22, 22), r = rand(20, 40);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
});
const TEX_SWIRL = canvasTex(64, (g, s) => {
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineCap = 'round';
  for (let i = 0; i < 3; i++) { g.lineWidth = 3 - i * 0.7; g.beginPath(); g.arc(s / 2, s / 2, 10 + i * 8, i, i + 2.4); g.stroke(); }
});
const TEX_STRIPES = canvasTex(128, (g, s) => {
  g.clearRect(0, 0, s, s);
  for (let i = 0; i < 16; i++) {
    g.strokeStyle = 'rgba(255,255,255,' + rand(0.15, 0.75).toFixed(2) + ')'; g.lineWidth = rand(2, 7);
    const x = rand(-s, s); g.beginPath(); g.moveTo(x, s); g.lineTo(x + s, 0); g.stroke();
  }
});
TEX_STRIPES.wrapS = TEX_STRIPES.wrapT = THREE.RepeatWrapping;
TEX_STRIPES.repeat.set(3, 1);
const TEX_CLOUD = canvasTex(256, (g, s, h) => {
  for (let i = 0; i < 26; i++) {
    const x = rand(40, s - 40), y = h * 0.62 - Math.abs(x - s / 2) * rand(0.05, 0.35) + rand(-10, 10), r = rand(16, 34);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.7, 'rgba(246,248,252,.6)'); gr.addColorStop(1, 'rgba(240,244,250,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
}, 128);

// ---------- mundo ----------
const RTEX = TX.rock(17);
function buildWorld() {
  const size = 900, seg = 200;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), col = new THREE.Color();
  const cG1 = new THREE.Color('#6a8434'), cG2 = new THREE.Color('#8f9c45'), cDirt = new THREE.Color('#7f6c48'), cHill = new THREE.Color('#5d793a'), cDry = new THREE.Color('#a69b5e');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = heightAt(x, z), r = Math.hypot(x, z);
    pos.setY(i, y);
    col.copy(cG1).lerp(cG2, fbm(x * 0.09, z * 0.09));
    col.lerp(cDirt, smooth(0.6, 0.74, fbm(x * 0.05 + 20, z * 0.05 + 9)) * 0.85);
    col.lerp(cDirt, (1 - smooth(4, 16, r)) * 0.22);
    col.lerp(cHill, smooth(3, 25, y) * 0.55);
    col.lerp(cDry, smooth(25, 55, y) * 0.5);
    cols[i * 3] = col.r; cols[i * 3 + 1] = col.g; cols[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const gt = TX.ground(31); gt.map.repeat.set(260, 260); gt.normalMap.repeat.set(260, 260);
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: gt.map, normalMap: gt.normalMap, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 1 }));
  ground.receiveShadow = true;
  scene.add(ground);

  // pasto: matas de tres hojas, oscuras abajo y claras arriba
  const blade = new THREE.BufferGeometry();
  const bp = [], bc = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + rand(-0.3, 0.3), w = 0.07, hgt = rand(0.32, 0.5), lean = rand(-0.12, 0.12);
    const cx = Math.cos(a) * w, cz = Math.sin(a) * w;
    bp.push(-cx, 0, -cz, cx, 0, cz, lean, hgt, lean * 0.5);
    bc.push(0.35, 0.42, 0.2, 0.35, 0.42, 0.2, 0.85, 0.9, 0.5);
  }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  blade.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3));
  blade.computeVertexNormals();
  const GRASS = 7000;
  const gMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
  // el pasto se mece con el viento: más arriba, más movimiento
  gMat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windU;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', [
      '#include <begin_vertex>',
      'vec4 ip = instanceMatrix[3];',
      'float sw = sin(uWind * 1.7 + ip.x * 0.31 + ip.z * 0.23) + 0.5 * sin(uWind * 3.1 + ip.z * 0.7);',
      'transformed.x += sw * transformed.y * 0.22; transformed.z += cos(uWind * 1.3 + ip.x * 0.2) * transformed.y * 0.14;'
    ].join('\n'));
  };
  const grass = new THREE.InstancedMesh(blade, gMat, GRASS);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), gc = new THREE.Color();
  for (let i = 0; i < GRASS; i++) {
    const r = Math.sqrt(Math.random()) * 85, a = Math.random() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    e.set(0, Math.random() * TAU, 0); q.setFromEuler(e); v.set(x, heightAt(x, z), z);
    const s = rand(0.7, 1.6); sc.set(s, s * rand(0.8, 1.3), s);
    m4.compose(v, q, sc); grass.setMatrixAt(i, m4);
    gc.setHSL(rand(0.17, 0.23), rand(0.35, 0.55), rand(0.42, 0.6)); grass.setColorAt(i, gc);
  }
  grass.receiveShadow = true;
  scene.add(grass);

  // rocas sueltas alrededor de la arena y en las colinas
  const rockGeo = jitter(new THREE.IcosahedronGeometry(1, 1), 0.22);
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: '#8a8b84', roughness: 0.95, flatShading: true, map: RTEX.map, normalMap: RTEX.normalMap }), 90);
  for (let i = 0; i < 90; i++) {
    const r = rand(24, 190), a = Math.random() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r, s = rand(0.4, 1.2) * (1 + r / 60);
    e.set(rand(0, TAU), rand(0, TAU), rand(0, TAU)); q.setFromEuler(e); v.set(x, heightAt(x, z) - s * 0.25, z);
    sc.set(s * rand(0.8, 1.4), s * rand(0.5, 0.9), s * rand(0.8, 1.3));
    m4.compose(v, q, sc); rocks.setMatrixAt(i, m4);
  }
  rocks.castShadow = true; rocks.receiveShadow = true;
  scene.add(rocks);

  // árboles redondeados alrededor de la arena
  const TREES = 46;
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 3.2, 7); trunkGeo.translate(0, 1.6, 0);
  const blobs = [[0, 3.9, 0, 1.9], [1.1, 3.4, 0.4, 1.3], [-0.9, 3.5, -0.5, 1.35], [0.2, 4.9, -0.2, 1.3], [-0.3, 3.3, 1.0, 1.1]].map(([bx, by, bz, br]) => {
    const g = jitter(new THREE.IcosahedronGeometry(br, 2), 0.12); g.translate(bx, by, bz); return g;
  });
  const crownGeo = mergeGeometries(blobs.map((g) => { g.deleteAttribute('uv'); return g; }));
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#5e4430', roughness: 0.95, map: RTEX.map }), TREES);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }), TREES);
  for (let i = 0; i < TREES; i++) {
    const r = rand(50, 160), a = Math.random() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r, s = rand(0.9, 1.8);
    e.set(0, rand(0, TAU), 0); q.setFromEuler(e); v.set(x, heightAt(x, z) - 0.2, z); sc.set(s, s * rand(0.9, 1.2), s);
    m4.compose(v, q, sc); trunks.setMatrixAt(i, m4); crowns.setMatrixAt(i, m4);
    gc.setHSL(rand(0.22, 0.3), rand(0.35, 0.5), rand(0.26, 0.36)); crowns.setColorAt(i, gc);
  }
  trunks.castShadow = crowns.castShadow = true; trunks.receiveShadow = crowns.receiveShadow = true;
  scene.add(trunks, crowns);

  // flores pequeñas entre el pasto
  const FLOW = 700;
  const flowers = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.045, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }), FLOW);
  const fcol = ['#fff6e6', '#ffd75e', '#c9a2ff', '#ff9eb8'];
  for (let i = 0; i < FLOW; i++) {
    const r = Math.sqrt(Math.random()) * 75, a = Math.random() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    v.set(x, heightAt(x, z) + rand(0.18, 0.32), z); sc.setScalar(rand(0.7, 1.3)); q.identity();
    m4.compose(v, q, sc); flowers.setMatrixAt(i, m4); gc.set(pick(fcol)); flowers.setColorAt(i, gc);
  }
  scene.add(flowers);

  // nubes
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_CLOUD, transparent: true, depthWrite: false, fog: false, toneMapped: false, opacity: rand(0.75, 1) }));
    const a = Math.random() * TAU, r = rand(320, 520);
    s.position.set(Math.cos(a) * r, rand(90, 190), Math.sin(a) * r);
    const w = rand(140, 260); s.scale.set(w, w * 0.5, 1);
    scene.add(s);
  }
}

// desplaza vértices de forma coherente (los repetidos se mueven juntos) para que parezcan rocas
function jitter(geo, amt) {
  const p = geo.attributes.position, map = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
    let o = map.get(key);
    if (!o) { o = [rand(-amt, amt), rand(-amt, amt), rand(-amt, amt)]; map.set(key, o); }
    p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]);
  }
  geo.computeVertexNormals();
  return geo;
}

const ROCK_MAT = new THREE.MeshStandardMaterial({ color: '#b3a590', roughness: 0.92, flatShading: true, map: RTEX.map, normalMap: RTEX.normalMap });
const WALL_MAT = new THREE.MeshStandardMaterial({ color: '#a89a85', roughness: 0.95, flatShading: true, map: RTEX.map, normalMap: RTEX.normalMap, normalScale: new THREE.Vector2(1.4, 1.4) });
const ROCK_GEOS = [0, 1, 2].map(() => jitter(new THREE.IcosahedronGeometry(0.55, 0), 0.14));
const DEBRIS_GEO = jitter(new THREE.IcosahedronGeometry(0.17, 0), 0.05);

// ---------- partículas (polvo, viento) ----------
const parts = [], freeSpr = [];
function spawnPart(o) {
  let s = freeSpr.pop();
  if (!s) {
    if (parts.length > 280) return;
    s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX_DUST, transparent: true, depthWrite: false }));
    scene.add(s);
  }
  const m = s.material;
  m.map = o.tex || TEX_DUST; m.color.set(o.color || '#c8b48e'); m.rotation = Math.random() * TAU;
  m.blending = o.add ? THREE.AdditiveBlending : THREE.NormalBlending; m.opacity = o.a == null ? 0.75 : o.a;
  s.visible = true; s.position.set(o.x, o.y, o.z); s.scale.setScalar(o.s0 || 1);
  parts.push({ s, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: 0, max: o.life || 1, s0: o.s0 || 1, s1: o.s1 || 2, a0: m.opacity, grav: o.grav || 0, drag: o.drag == null ? 2 : o.drag, spin: o.spin || rand(-1, 1) });
}
function updParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life += dt;
    if (p.life >= p.max) { p.s.visible = false; freeSpr.push(p.s); parts.splice(i, 1); continue; }
    const k = p.life / p.max, dr = Math.exp(-p.drag * dt);
    p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.grav * dt;
    p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
    p.s.scale.setScalar(lerp(p.s0, p.s1, 1 - (1 - k) * (1 - k)));
    p.s.material.opacity = p.a0 * (1 - k * k);
    p.s.material.rotation += p.spin * dt;
  }
}
function dust(x, z, n, spread, size, y0) {
  const gy = y0 == null ? heightAt(x, z) : y0;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, sp = rand(0.5, 2.5) * spread;
    spawnPart({ x: x + Math.cos(a) * spread * 0.4, y: gy + rand(0.2, 0.8), z: z + Math.sin(a) * spread * 0.4, vx: Math.cos(a) * sp, vy: rand(0.4, 1.6), vz: Math.sin(a) * sp, life: rand(0.9, 1.6), s0: size * 0.8, s1: size * rand(1.8, 2.8), a: 0.55 });
  }
}
function windBurst(x, y, z, n, size) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, b = rand(-0.6, 0.9), sp = rand(2, 6);
    spawnPart({ x, y, z, vx: Math.cos(a) * sp, vy: b * sp * 0.6, vz: Math.sin(a) * sp, life: rand(0.4, 0.8), s0: size * 0.5, s1: size * 1.6, a: 0.7, tex: Math.random() < 0.5 ? TEX_SWIRL : TEX_SOFT, color: '#eef8ff', drag: 3 });
  }
}

// trozos de roca con gravedad y rebote
const debris = [], freeDeb = [];
function spawnDebris(x, y, z, n, force) {
  for (let i = 0; i < n; i++) {
    let m = freeDeb.pop();
    if (!m) { if (debris.length > 90) return; m = new THREE.Mesh(DEBRIS_GEO, ROCK_MAT); m.castShadow = true; scene.add(m); }
    m.visible = true; m.position.set(x + rand(-0.4, 0.4), y + rand(0, 0.5), z + rand(-0.4, 0.4));
    const s = rand(0.6, 1.8); m.scale.setScalar(s);
    const a = Math.random() * TAU, sp = rand(0.3, 1) * force;
    debris.push({ m, s, vx: Math.cos(a) * sp, vy: rand(0.5, 1.3) * force, vz: Math.sin(a) * sp, t: 0, max: rand(1.2, 2), rx: rand(-9, 9), rz: rand(-9, 9) });
  }
}
function updDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i], m = d.m; d.t += dt;
    if (d.t >= d.max) { m.visible = false; freeDeb.push(m); debris.splice(i, 1); continue; }
    d.vy -= 24 * dt; m.position.x += d.vx * dt; m.position.y += d.vy * dt; m.position.z += d.vz * dt;
    m.rotation.x += d.rx * dt; m.rotation.z += d.rz * dt;
    const gy = heightAt(m.position.x, m.position.z) + 0.08;
    if (m.position.y < gy) { m.position.y = gy; d.vy *= -0.35; d.vx *= 0.6; d.vz *= 0.6; d.rx *= 0.5; d.rz *= 0.5; }
    const fade = d.max - d.t; if (fade < 0.3) m.scale.setScalar(d.s * fade / 0.3);
  }
}

// ---------- luchadores ----------
// Los cuerpos y las caras se arman en personajes.js. Aquí se animan: cuerpo, manos, ropa y expresión.
// Expresión: cejas (ángulo, altura), párpados, boca (sonrisa, apertura, ancho, asimetría) y mirada.
const FACE_KEYS = ['brow', 'raise', 'lid', 'low', 'smile', 'open', 'wide', 'asym', 'gx', 'gy', 'tilt', 'nod'];
const FACE_REST = { brow: 0, raise: 0, lid: 1, low: 0.85, smile: 0, open: 0, wide: 1, asym: 0, gx: 0, gy: 0, tilt: 0, nod: 0 };
function faceTarget(f, out) {
  Object.assign(out, FACE_REST);
  const earth = f.team === 'earth';
  if (G.state === 'menu' || G.state === 'countdown') {
    // tierra sonríe de lado, viento espera tranquilo
    if (earth) Object.assign(out, { brow: 0.35, raise: 0.05, lid: 0.9, smile: 0.5, asym: 0.9, tilt: 0.08 });
    else Object.assign(out, { brow: 0.1, lid: 0.94, low: 0.8, smile: 0.3, asym: -0.3, tilt: -0.05 });
  } else {
    Object.assign(out, earth ? { brow: 0.55, lid: 0.95, smile: -0.15 } : { brow: 0.4, lid: 0.97, smile: 0.05, asym: -0.3 });
    const hp = f.hp / f.maxHp;
    if (hp < 0.35) Object.assign(out, { brow: -0.45, raise: 0.35, lid: 1.05, smile: -0.5, open: 0.08 });
  }
  if (f.poseT > 0 && f.pose !== 'win') {
    const t = 1 - f.poseT / f.poseDur, k = Math.min(1, t * 5) * Math.min(1, (1 - t) * 2.5);
    if (f.pose === 'dash') { out.lid = lerp(out.lid, 1.3, k); out.raise = lerp(out.raise, 0.8, k); out.brow = lerp(out.brow, -0.35, k); out.open = lerp(out.open, 0.4, k); out.wide = lerp(1, 0.5, k); out.smile = lerp(out.smile, -0.1, k); }
    else { out.brow = lerp(out.brow, 1, k); out.raise = lerp(out.raise, -0.25, k); out.lid = lerp(out.lid, 0.82, k); out.open = lerp(out.open, earth ? 0.7 : 0.45, k); out.smile = lerp(out.smile, -0.45, k); out.wide = lerp(1, 1.12, k); out.nod = -0.12 * k; }
  }
  if (f.stunT > 0 && !f.ko) { out.brow = -0.5; out.raise = 0.3; out.lid = 0.7; out.smile = -0.3; out.open = 0.2; out.asym = 0.8; out.gx = Math.sin(G.clock * 11) * 0.35; out.gy = Math.cos(G.clock * 11) * 0.25; out.tilt = Math.sin(G.clock * 4) * 0.15; }
  if (f.hurtT > 0) { const k = Math.min(1, f.hurtT / 0.2); out.brow = lerp(out.brow, -0.8, k); out.raise = lerp(out.raise, 0.15, k); out.lid = lerp(out.lid, 0.05, k); out.low = lerp(out.low, 0.15, k); out.open = lerp(out.open, 0.55, k); out.smile = lerp(out.smile, -1, k); out.wide = lerp(out.wide, 1.15, k); out.nod = 0.25 * k; out.tilt = 0.12 * k; }
  if (f.ko) Object.assign(out, { brow: -0.6, raise: 0.2, lid: 0, low: 0.3, smile: -0.6, open: 0.35, wide: 0.8, asym: 0.6, tilt: 0.2, nod: 0 });
  if (f.win && (G.state === 'roundEnd' || G.state === 'over')) Object.assign(out, { brow: -0.25, raise: 0.6, lid: 0.8, low: 0.5, smile: 1, open: 0.55, wide: 1.15, asym: 0.25, tilt: earth ? 0.14 : -0.1, nod: -0.15 });
  if (G.state !== 'menu' && !f.ko && !f.win && f.other && f.other.win && f.ko === false) { out.brow = -0.5; out.raise = 0.4; out.smile = -0.7; out.lid = 0.9; }
  if (!(f.stunT > 0)) { out.gx += f.fs.sx; out.gy += f.fs.sy; }
}

// Boca como figura plana: labio superior e inferior con curvas, dientes arriba y lengua abajo.
function mouthShape(w, upY, loY, cl, cr, lipsUp) {
  const s = new THREE.Shape();
  s.moveTo(-w, cl);
  s.quadraticCurveTo(0, upY * 2 - (cl + cr) / 2, w, cr);
  s.quadraticCurveTo(0, loY * 2 - (cl + cr) / 2, -w, cl);
  return s;
}
function bend(geo, r) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, p.getZ(i) - (x * x) / (2 * r)); }
  p.needsUpdate = true; return geo;
}
function updMouth(face, e) {
  const open = clamp(e.open, 0, 1), sm = clamp(e.smile, -1, 1);
  const key = [open, sm, e.wide, e.asym].map((v) => Math.round(v * 40)).join(',');
  if (key === face.key) return; face.key = key;
  const w = 0.06 * e.wide * (1 + sm * 0.12 + open * 0.1);
  const lift = sm * 0.026, cl = lift + e.asym * 0.012, cr = lift - e.asym * 0.006;
  const upY = 0.004 + open * 0.012 - Math.max(0, sm) * 0.004;
  const loY = -0.005 - open * 0.07 - Math.max(0, sm) * open * 0.02;
  // labios: la misma forma, un poco más grande, detrás de la boca
  face.mLip.geometry.dispose(); face.mLip.geometry = bend(new THREE.ShapeGeometry(mouthShape(w + 0.007, upY + 0.009 - open * 0.003, loY - 0.011, cl, cr), 10), 0.19);
  face.mIn.geometry.dispose(); face.mIn.geometry = bend(new THREE.ShapeGeometry(mouthShape(w, upY, loY, cl, cr), 10), 0.19);
  face.mTeeth.visible = open > 0.12;
  if (face.mTeeth.visible) {
    const band = Math.min(0.016, (upY - loY) * 0.3);
    face.mTeeth.geometry.dispose(); face.mTeeth.geometry = bend(new THREE.ShapeGeometry(mouthShape(w * 0.86, upY - 0.002, upY - band * 1.4, cl - band * 0.6, cr - band * 0.6), 8), 0.19);
  }
  face.mTongue.visible = open > 0.3;
  if (face.mTongue.visible) { face.mTongue.scale.set(w * 0.55, (upY - loY) * 0.22, 1); face.mTongue.position.set(0, loY * 0.8, -0.002); }
}
function animFace(f, dt) {
  const fs = f.fs, m = f.m, fc = m.face;
  // parpadeo y movimientos rápidos de los ojos
  fs.blink -= dt; if (fs.blink < -0.13) fs.blink = rand(1.6, 4.5);
  fs.sac -= dt; if (fs.sac <= 0) { fs.sac = rand(0.5, 1.8); fs.sx = rand(-0.22, 0.22); fs.sy = rand(-0.08, 0.12); }
  faceTarget(f, fs.t);
  for (const k of FACE_KEYS) fs.c[k] += (fs.t[k] - fs.c[k]) * Math.min(1, dt * (k === 'gx' || k === 'gy' ? 22 : 13));
  const e = fs.c, closed = fs.blink < 0 && !f.ko ? 1 : 0;
  for (const ey of [fc.eyeL, fc.eyeR]) {
    const s = ey.s, side = s * e.asym;
    // positivo en el párpado de arriba cierra; en el de abajo abre
    const lid = closed ? 0 : e.lid - Math.max(0, side) * 0.12;
    ey.up.rotation.x = 1.55 - 2.25 * clamp(lid, 0, 1.3);
    ey.lo.rotation.x = clamp(e.low, 0, 1.2) * 1.1 - 0.1;
    ey.look.rotation.y = e.gx; ey.look.rotation.x = -e.gy;
    ey.brow.rotation.z = s * e.brow * 0.42 + side * 0.1;
    ey.brow.position.y = ey.by + e.raise * 0.03 - e.brow * 0.012 + side * 0.008;
  }
  updMouth(fc, e);
  m.head.rotation.z = e.tilt; m.head.rotation.x = e.nod;
}

function newFighter(team) {
  const m = makeFighter(team);
  scene.add(m.root);
  const c = Object.assign({}, FACE_REST), t = Object.assign({}, FACE_REST);
  return { team, m, fs: { c, t, blink: rand(1, 3), sac: 0, sx: 0, sy: 0 }, sec: { vf: 0, vs: 0, t: rand(0, 9) }, x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, lift: 0, hp: 100, maxHp: 100, lag: 100, lagT: 0, cd: {}, invT: 0, stunT: 0, pose: '', poseT: 0, poseDur: 1, hurtT: 0, ko: false, koT: 0, dashT: 0, dx: 0, dz: 0, ph: 0, flashT: 0, castLock: 0, mv: { x: 0, z: 0 }, ai: null, other: null, side: 1, win: false };
}
const me = newFighter('earth');
const foe = newFighter('air');
me.other = foe; foe.other = me;

function pose(f, name, dur) { f.pose = name; f.poseT = dur; f.poseDur = dur; }

// altura de la cadera para que el pie más bajo toque el suelo (muslo 0.44, pierna 0.42, pie y suela 0.135)
const legExt = (l, k) => 0.02 + 0.44 * Math.cos(l) + 0.42 * Math.cos(l + k) + 0.115;
// mano empujando: dedos arriba y palma al frente cuando el brazo apunta adelante
const Q_ID = new THREE.Quaternion(), Q_PUSH = {};
for (const s of [1, -1]) Q_PUSH[s] = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, s, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-s, 0, 0)));
const CAST_POSES = { push: 'R', pushL: 'L', both: 'B', raise: 'B', swirl: 'B', stomp: 'B' };

function animate(f, dt) {
  const m = f.m, hv = Math.hypot(f.vx, f.vz), out = m.armOut;
  f.ph += dt * (3 + hv * 1.35);
  const a = clamp(hv / 6, 0, 1), s = Math.sin(f.ph), c = Math.cos(f.ph), idle = 1 - a;
  let lL = s * 0.85 * a, lR = -s * 0.85 * a, kL = Math.max(0, -c) * 1.15 * a + 0.08 + idle * 0.18, kR = Math.max(0, c) * 1.15 * a + 0.08 + idle * 0.18;
  let aL = -s * 0.7 * a - 0.55 * idle, aR = s * 0.7 * a - 0.55 * idle, eL = -0.35 - 0.45 * a - 0.9 * idle, eR = -0.35 - 0.45 * a - 0.9 * idle;
  let zL = out, zR = -out, lean = 0.14 * a + 0.06 * idle, twist = 0, sq = 0, jump = 0, kCast = 0;
  lL -= idle * 0.15; lR += idle * 0.1;
  if (f.poseT > 0) {
    const t = 1 - f.poseT / f.poseDur, k = Math.min(1, t * 6) * Math.min(1, (1 - t) * 3);
    // estirar y aplastar: se encoge al tomar impulso y se estira al soltar el golpe
    sq = t < 0.18 ? -Math.sin(t / 0.18 * Math.PI) * 0.07 : Math.sin((t - 0.18) / 0.82 * Math.PI) * 0.05;
    kCast = k;
    switch (f.pose) {
      case 'push': aR = lerp(aR, -1.55, k); eR = lerp(eR, -0.05, k); aL = lerp(aL, -0.3, k); twist = lerp(0, 0.45, k); lR = lerp(lR, -0.35, k); kR = lerp(kR, 0.35, k); lL = lerp(lL, 0.25, k); break;
      case 'pushL': aL = lerp(aL, -1.55, k); eL = lerp(eL, -0.05, k); aR = lerp(aR, -0.3, k); twist = lerp(0, -0.45, k); lL = lerp(lL, -0.35, k); kL = lerp(kL, 0.35, k); lR = lerp(lR, 0.25, k); break;
      case 'both': aL = lerp(aL, -1.45, k); aR = lerp(aR, -1.45, k); eL = lerp(eL, -0.1, k); eR = lerp(eR, -0.1, k); lean = lerp(lean, 0.3, k); lL = lerp(lL, -0.45, k); kL = lerp(kL, 0.5, k); lR = lerp(lR, 0.3, k); break;
      case 'raise': aL = lerp(aL, -2.7, k); aR = lerp(aR, -2.7, k); eL = lerp(eL, -0.2, k); eR = lerp(eR, -0.2, k); zL = lerp(zL, 0.35, k); zR = lerp(zR, -0.35, k); lean = lerp(lean, -0.15, k); break;
      case 'stomp': {
        const up = t < 0.5 ? k : 0, down = t >= 0.5 ? k : 0;
        lL = lerp(lL, -1.1, up); kL = lerp(kL, 1.3, up); aL = lerp(aL, -0.9, k); aR = lerp(aR, -0.9, k); lean = lerp(lean, 0.35, k);
        lL = lerp(lL, -0.5, down); kL = lerp(kL, 0.7, down); lR = lerp(lR, 0.2, down); kR = lerp(kR, 0.6, down);
        break;
      }
      case 'swirl': zL = lerp(zL, 1.4, k); zR = lerp(zR, -1.4, k); eL = lerp(eL, -0.4, k); eR = lerp(eR, -0.4, k); twist = Math.sin(t * 22) * 0.4 * k; break;
      case 'dash': lean = lerp(lean, 0.6, k); kL = lerp(kL, 1.2, k); kR = lerp(kR, 1.2, k); lL = lerp(lL, -0.6, k); lR = lerp(lR, -0.6, k); sq = -0.06 * k; break;
      case 'win': aL = lerp(aL, -2.9, k); aR = lerp(aR, -0.3, k); eL = lerp(eL, -0.1, k); zL = lerp(zL, 0.2, k); jump = Math.max(0, Math.sin(t * Math.PI * 3)) * 0.12; sq = Math.sin(t * Math.PI * 6) * 0.04; break;
    }
  }
  if (f.hurtT > 0) { lean -= f.hurtT * 1.3; sq -= f.hurtT * 0.25; }
  m.legL.hp.rotation.x = lL; m.legR.hp.rotation.x = lR; m.legL.kn.rotation.x = kL; m.legR.kn.rotation.x = kR;
  // tobillos: el pie se mantiene casi paralelo al suelo
  m.legL.ft.rotation.x = -(lL + kL) * 0.9; m.legR.ft.rotation.x = -(lR + kR) * 0.9;
  m.armL.sh.rotation.x = aL; m.armR.sh.rotation.x = aR; m.armL.el.rotation.x = eL; m.armR.el.rotation.x = eR;
  m.armL.sh.rotation.z = zL; m.armR.sh.rotation.z = zR;
  m.torso.rotation.x = lean; m.torso.rotation.y = twist;
  m.hips.position.y = Math.max(legExt(lL, kL), legExt(lR, kR)) - 0.012 + jump;
  m.torso.scale.set(1 - sq * 0.5, 1 + sq + Math.sin(G.clock * 2.2 + (f.team === 'air' ? 1 : 0)) * 0.012, 1 - sq * 0.5);
  // la cabeza compensa un poco la inclinación del cuerpo, como hacen los personajes animados
  m.neck.rotation.x = -lean * 0.45; m.neck.rotation.y = -twist * 0.5;
  // manos: abiertas al lanzar un poder (y siempre en el de viento), puño en guardia
  const cp = f.poseT > 0 ? CAST_POSES[f.pose] : null;
  for (const [A, sd, tag] of [[m.armL, 1, 'L'], [m.armR, -1, 'R']]) {
    const casting = cp === 'B' || cp === tag, open = casting || m.hand === 'open' || f.ko;
    A.hands.open.visible = open; A.hands.fist.visible = !open;
    A.hand.quaternion.slerpQuaternions(Q_ID, Q_PUSH[sd], casting && f.pose !== 'stomp' && f.pose !== 'swirl' ? kCast : 0);
  }
  // derribo
  const koK = f.ko ? Math.min(1, f.koT * 2.2) : 0;
  m.body.rotation.x = -koK * 1.45; m.body.position.y = koK * 0.2; m.body.position.z = -koK * 0.35;
  animCloth(f, dt, lL, lR);
  animFace(f, dt);
  // destello al recibir daño
  const fl = Math.max(0, f.flashT / 0.18);
  for (const mt of m.mats) mt.emissive.setRGB(fl * 0.9, fl * 0.25, fl * 0.12);
}

// bufanda, trenza, faldones y puntas de la faja: se quedan atrás al moverse y ondean con el viento
function animCloth(f, dt, lL, lR) {
  const m = f.m, sc = f.sec, fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
  const vx = f.vx + f.kx, vz = f.vz + f.kz;
  sc.vf += ((vx * fx + vz * fz) - sc.vf) * Math.min(1, dt * 5);
  sc.vs += ((vx * fz - vz * fx) - sc.vs) * Math.min(1, dt * 5);
  sc.t += dt;
  const t = sc.t, gust = 0.5 + 0.5 * Math.sin(t * 0.7), spd = clamp(Math.abs(sc.vf) / 8, 0, 1), back = clamp(sc.vf * 0.07, -0.4, 0.9);
  if (m.scarf) m.scarf.forEach((g, i) => {
    g.rotation.x = (i ? 0.08 : 0.25) + back * (i ? 0.22 : 0.8) + Math.sin(t * (6 + spd * 5) - i * 0.9) * (0.1 + spd * 0.22 + gust * 0.06);
    g.rotation.z = Math.sin(t * 4.7 - i * 1.1) * (0.08 + gust * 0.06) - clamp(sc.vs * 0.04, -0.4, 0.4) * (i ? 0.3 : 1);
  });
  if (m.braid) m.braid.forEach((g, i) => {
    g.rotation.x = (i ? 0.04 : 0.35) + back * (i ? 0.12 : 0.35) + Math.sin(t * 3.1 - i * 0.7) * 0.03 * (1 + spd * 3) - (i ? 0 : m.head.rotation.x * 0.8);
    g.rotation.z = -clamp(sc.vs * 0.03, -0.3, 0.3) * (i ? 0.4 : 1) + Math.sin(t * 2.3 - i * 0.6) * 0.04;
  });
  if (m.flapF) {
    m.flapF.rotation.x = -Math.max(0, -Math.min(lL, lR)) * 0.75 - back * 0.15;
    m.flapB.rotation.x = Math.max(0, Math.max(lL, lR)) * 0.75 + back * 0.25 + Math.sin(t * 5) * 0.03 * spd;
    m.tails.forEach((g, i) => { g.rotation.x = m.flapF.rotation.x * 0.8 + back * 0.3 + Math.sin(t * 5.5 + i * 1.7) * (0.06 + spd * 0.12); g.rotation.z = Math.sin(t * 3.7 + i) * 0.08; });
  }
}

// ---------- estado del juego ----------
const G = { stats: { thrown: 0, hits: 0, dealt: 0, taken: 0 }, state: 'menu', clock: 0, round: 1, winsMe: 0, winsFoe: 0, timer: 99, cdT: 0, cdN: 0, endT: 0, slow: 1, shake: 0, paused: false, prev: 'fight' };
const projs = [], obstacles = [], effects = [], tornados = [];

const AB = {
  rock: { cd: 0.95 }, pillar: { cd: 5 }, wall: { cd: 7.5 }, alud: { cd: 11 }, dodge: { cd: 1.3 },
  gust: { cd: 1.05 }, blades: { cd: 4.2 }, tornado: { cd: 9 }, airdodge: { cd: 1.9 }
};
const fwd = (f) => ({ x: Math.sin(f.yaw), z: Math.cos(f.yaw) });
function canCast(f, k) { return G.state === 'fight' && !f.ko && f.stunT <= 0 && !(f.cd[k] > 0); }
function setCd(f, k) { f.cd[k] = AB[k].cd * (f.team === 'air' ? D.cd : 1); }

// ---------- textos flotantes ----------
const labelLayer = $('labels'), labels = [], tmpV = new THREE.Vector3();
function worldLabel(x, y, z, text, cls, dur, rise) {
  if (labels.length > 24) { const old = labels.shift(); old.el.remove(); }
  const el = document.createElement('div'); el.className = 'wl ' + cls; el.textContent = text; labelLayer.appendChild(el);
  labels.push({ el, x, y, z, t: 0, dur, rise: rise == null ? 0.5 : rise });
}
function abilityLabel(f, text) { worldLabel(f.x, f.y + 2.75, f.z, text, 'pw', 1.1, 0.35); }
function updLabels(dt) {
  const W = innerWidth, H = innerHeight;
  for (let i = labels.length - 1; i >= 0; i--) {
    const l = labels[i]; l.t += dt;
    if (l.t >= l.dur) { l.el.remove(); labels.splice(i, 1); continue; }
    const k = l.t / l.dur;
    tmpV.set(l.x, l.y + l.rise * k, l.z).project(camera);
    if (tmpV.z > 1) { l.el.style.opacity = '0'; continue; }
    const sx = (tmpV.x * 0.5 + 0.5) * W, sy = (-tmpV.y * 0.5 + 0.5) * H, sc = k < 0.12 ? 0.7 + k * 2.5 : 1;
    l.el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-50%) scale(' + sc.toFixed(2) + ')';
    l.el.style.opacity = String(k > 0.7 ? (1 - k) / 0.3 : 1);
  }
}
function clearLabels() { for (const l of labels) l.el.remove(); labels.length = 0; }

// ---------- sonido ----------
let actx = null, noiseBuf = null;
function initAudio() {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { actx = null; }
}
function nbuf() {
  if (!noiseBuf) { const len = Math.floor(actx.sampleRate * 1.2); noiseBuf = actx.createBuffer(1, len, actx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; }
  return noiseBuf;
}
function noise(dur, type, f0, f1, vol, q) {
  if (!actx || !SAVE.sound) return;
  try {
    const t = actx.currentTime, s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
    s.buffer = nbuf(); f.type = type; f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur); if (q) f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(actx.destination); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  } catch (e) { /* audio no disponible */ }
}
function tone(dur, f0, f1, vol, type) {
  if (!actx || !SAVE.sound) return;
  try {
    const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.05);
  } catch (e) { /* audio no disponible */ }
}
function snd(k) {
  switch (k) {
    case 'crack': noise(0.22, 'lowpass', 2200, 400, 0.32); break;
    case 'rumble': noise(0.8, 'lowpass', 300, 60, 0.6); tone(0.6, 75, 38, 0.35); break;
    case 'impact': noise(0.35, 'lowpass', 1000, 120, 0.5); break;
    case 'whoosh': noise(0.4, 'bandpass', 700, 2600, 0.32, 1.3); break;
    case 'wind': noise(0.7, 'bandpass', 1800, 450, 0.28, 0.9); break;
    case 'hit': tone(0.12, 240, 110, 0.16, 'square'); noise(0.14, 'highpass', 1600, 0, 0.18); break;
    case 'thud': noise(0.28, 'lowpass', 320, 80, 0.4); break;
    case 'tick': tone(0.12, 640, 640, 0.14, 'triangle'); break;
    case 'go': tone(0.4, 440, 880, 0.2, 'triangle'); noise(0.5, 'bandpass', 500, 2000, 0.2, 1); break;
    case 'ko': tone(0.9, 220, 55, 0.3, 'sawtooth'); noise(0.9, 'lowpass', 600, 80, 0.5); break;
  }
}
function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* nada */ } }

// ---------- obstáculos de tierra (muro, pilar, alud) ----------
// Choque círculo contra caja girada; devuelve la normal de empuje en el mundo y la penetración.
function obbPush(o, px, pz, r) {
  const dx = px - o.x, dz = pz - o.z, c = Math.cos(o.yaw), s = Math.sin(o.yaw);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  const cx = clamp(lx, -o.hw, o.hw), cz = clamp(lz, -o.hd, o.hd), ex = lx - cx, ez = lz - cz, d2 = ex * ex + ez * ez;
  if (d2 > r * r) return null;
  let nx, nz, pen;
  if (d2 > 1e-6) { const d = Math.sqrt(d2); nx = ex / d; nz = ez / d; pen = r - d; }
  else {
    const ax = o.hw - Math.abs(lx), az = o.hd - Math.abs(lz);
    if (ax < az) { nx = Math.sign(lx) || 1; nz = 0; pen = ax + r; } else { nx = 0; nz = Math.sign(lz) || 1; pen = az + r; }
  }
  return { nx: nx * c + nz * s, nz: -nx * s + nz * c, pen };
}

function makeSlabs(w, h, d, n) {
  const g = new THREE.Group(), sw = w / n;
  for (let i = 0; i < n; i++) {
    const hh = h * rand(0.82, 1.08), geo = jitter(new THREE.BoxGeometry(sw * 1.08, hh, d * rand(0.8, 1.15), 2, 3, 1), 0.07);
    geo.translate(0, hh / 2, 0);
    const m = new THREE.Mesh(geo, WALL_MAT); m.position.x = -w / 2 + sw * (i + 0.5); m.rotation.y = rand(-0.08, 0.08); m.rotation.z = rand(-0.05, 0.05);
    m.castShadow = true; m.receiveShadow = true; g.add(m);
  }
  return g;
}
function addObstacle(o) {
  o.gy = heightAt(o.x, o.z); o.t = 0; o.k = 0; o.cur = 0; o.phase = 'rise';
  o.mesh.rotation.y = o.yaw; o.mesh.position.set(o.x, o.gy - o.h, o.z);
  scene.add(o.mesh); obstacles.push(o);
  dust(o.x, o.z, o.kind === 'pillar' ? 7 : 10, o.kind === 'pillar' ? 1.2 : 2, 1.4);
  spawnDebris(o.x, o.gy, o.z, o.kind === 'pillar' ? 5 : 7, 6);
  snd('rumble'); G.shake = Math.max(G.shake, 0.12);
  return o;
}
function removeObstacle(i) {
  const o = obstacles[i]; scene.remove(o.mesh);
  o.mesh.traverse((n) => { if (n.geometry) n.geometry.dispose(); });
  obstacles.splice(i, 1);
}
function shatter(o) {
  const c = Math.cos(o.yaw);
  for (let i = -1; i <= 1; i++) spawnDebris(o.x + c * o.hw * i * 0.7, o.gy + o.cur * 0.5, o.z - Math.sin(o.yaw) * o.hw * i * 0.7, 5, 7);
  dust(o.x, o.z, 8, 2, 1.6); snd('impact'); o.dead = true;
}
function updObstacles(dt) {
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i]; o.t += dt;
    if (o.dead) { removeObstacle(i); continue; }
    if (o.phase === 'rise') { o.k = Math.min(1, o.t / o.riseDur); if (o.k >= 1) { o.phase = 'up'; o.t = 0; if (o.onUp) o.onUp(o); } }
    else if (o.phase === 'up') {
      if (o.moving) moveAlud(o, dt);
      if (o.dead) { removeObstacle(i); continue; }
      if (o.hp <= 0) { shatter(o); removeObstacle(i); continue; }
      if (o.t >= o.life) { o.phase = 'sink'; o.t = 0; dust(o.x, o.z, 4, 1.5, 1.2); }
    } else { o.k = 1 - Math.min(1, o.t / 0.5); if (o.k <= 0) { removeObstacle(i); continue; } }
    o.cur = o.hv * o.k;
    o.mesh.position.set(o.x, o.gy - o.h + o.hv * o.k, o.z);
  }
}
function moveAlud(o, dt) {
  if (o.t < 0.22) return;
  if (!o.launched) { o.launched = true; snd('whoosh'); snd('rumble'); }
  o.x += o.vx * dt; o.z += o.vz * dt; o.gy = heightAt(o.x, o.z); o.travel += dt;
  o.trailT -= dt; if (o.trailT <= 0) { o.trailT = 0.05; dust(o.x - o.vx * 0.05, o.z - o.vz * 0.05, 2, 1.6, 1.3); }
  const t = o.target;
  if (!t.ko && t.lift < o.cur) {
    const h = obbPush(o, t.x, t.z, 0.5);
    if (h) {
      const sp = Math.hypot(o.vx, o.vz) || 1;
      hit(t, 22, o.vx / sp, o.vz / sp, 15, 8, 1.1);
      shatter(o); G.shake = Math.max(G.shake, 0.5); return;
    }
  }
  for (const tn of tornados) if (!tn.dead && obbPush(o, tn.x, tn.z, 1.2)) { killTornado(tn); }
  if (o.travel > 2.0 || Math.hypot(o.x, o.z) > LIMIT + 6) shatter(o);
}

// ---------- poderes de tierra (tú) ----------
function castRock(f) {
  if (!canCast(f, 'rock')) return;
  setCd(f, 'rock'); f.side = -f.side; pose(f, f.side > 0 ? 'push' : 'pushL', 0.4); f.castLock = 0.18;
  const w = fwd(f), rx = -w.z, rz = w.x;
  const x = f.x + w.x * 1.1 - rx * 0.5 * f.side, z = f.z + w.z * 1.1 - rz * 0.5 * f.side, gy = heightAt(x, z);
  const mesh = new THREE.Mesh(pick(ROCK_GEOS), ROCK_MAT); mesh.castShadow = true; mesh.scale.setScalar(rand(0.85, 1.05));
  mesh.position.set(x, gy - 0.5, z); scene.add(mesh);
  projs.push({ team: 'earth', kind: 'rock', mesh, owner: f, target: f.other, x, y: gy - 0.5, z, vx: 0, vy: 0, vz: 0, stage: 'rise', t: 0, riseDur: 0.15, y0: gy - 0.5, y1: gy + 1.35, speed: 34, homing: 3.4, dmg: 10, knock: 5, r: 0.55, life: 2.2, spin: [rand(-9, 9), rand(-9, 9)] });
  dust(x, z, 3, 0.5, 0.9); spawnDebris(x, gy, z, 2, 4); snd('crack'); G.stats.thrown++;
}
function castPillar(f) {
  if (!canCast(f, 'pillar')) return;
  setCd(f, 'pillar'); pose(f, 'stomp', 0.55); f.castLock = 0.3; abilityLabel(f, 'PILAR');
  const t = f.other; let x = t.x + t.vx * 0.42, z = t.z + t.vz * 0.42;
  const r = Math.hypot(x, z); if (r > LIMIT) { x *= LIMIT / r; z *= LIMIT / r; }
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.4, 36), new THREE.MeshBasicMaterial({ color: '#ffb44a', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(x, heightAt(x, z) + 0.06, z); scene.add(ring);
  const fx = { kind: 'pillarWarn', x, z, target: t, seen: false, t: 0, dur: 0.55, ring };
  fx.update = (dt) => { fx.t += dt; const k = fx.t / fx.dur; ring.scale.setScalar(1.25 - k * 0.3); ring.material.opacity = 0.45 + 0.45 * Math.abs(Math.sin(k * 14)); if (Math.random() < 0.4) dust(x, z, 1, 0.8, 0.6); return fx.t < fx.dur; };
  fx.end = () => { scene.remove(ring); ring.geometry.dispose(); ring.material.dispose(); spawnPillar(x, z, t); };
  effects.push(fx);
  snd('thud');
}
function spawnPillar(x, z, target) {
  const h = 4.4, geo = jitter(new THREE.CylinderGeometry(0.72, 0.98, h, 7, 3), 0.09); geo.translate(0, h / 2, 0);
  const mesh = new THREE.Mesh(geo, WALL_MAT); mesh.castShadow = true; mesh.receiveShadow = true;
  addObstacle({ kind: 'pillar', mesh, x, z, yaw: rand(0, TAU), hw: 0.78, hd: 0.78, h, hv: 3.0, riseDur: 0.12, life: 2.4, hp: 3,
    onUp: () => {
      G.shake = Math.max(G.shake, 0.3);
      const t = target, d = Math.hypot(t.x - x, t.z - z);
      if (!t.ko && d < 1.55 && t.lift < 1.5) { const nx = d > 0.01 ? (t.x - x) / d : 0, nz = d > 0.01 ? (t.z - z) / d : 1; hit(t, 18, nx, nz, 3, 13.5, 1.0); }
    } });
}
function castWall(f) {
  if (!canCast(f, 'wall')) return;
  setCd(f, 'wall'); pose(f, 'raise', 0.55); f.castLock = 0.3; abilityLabel(f, 'MURO DE PIEDRA');
  const w = fwd(f);
  addObstacle({ kind: 'wall', mesh: makeSlabs(4.4, 3.4, 0.75, 4), x: f.x + w.x * 2.7, z: f.z + w.z * 2.7, yaw: f.yaw, hw: 2.2, hd: 0.42, h: 3.4, hv: 2.95, riseDur: 0.25, life: 6.5, hp: 5 });
}
function castAlud(f) {
  if (!canCast(f, 'alud')) return;
  setCd(f, 'alud'); pose(f, 'both', 0.7); f.castLock = 0.45; abilityLabel(f, 'ALUD');
  const w = fwd(f), t = f.other, x = f.x + w.x * 2.1, z = f.z + w.z * 2.1;
  let dx = t.x - x, dz = t.z - z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  addObstacle({ kind: 'alud', mesh: makeSlabs(3.6, 3.0, 0.9, 3), x, z, yaw: Math.atan2(dx, dz), hw: 1.8, hd: 0.5, h: 3.0, hv: 2.6, riseDur: 0.2, life: 9, hp: 99, moving: true, vx: dx * 23, vz: dz * 23, travel: 0, trailT: 0, target: t });
}
function castDodge(f) {
  if (!canCast(f, 'dodge')) return;
  setCd(f, 'dodge');
  let dx = f.mv.x, dz = f.mv.z; const m = Math.hypot(dx, dz);
  if (m < 0.2) { const w = fwd(f), s = Math.random() < 0.5 ? 1 : -1; dx = -w.z * s; dz = w.x * s; } else { dx /= m; dz /= m; }
  f.dx = dx; f.dz = dz; f.dashT = 0.22; f.invT = 0.32; pose(f, 'dash', 0.32);
  dust(f.x, f.z, 4, 1, 1.1); snd('whoosh');
}

// ---------- poderes de viento (rival) ----------
const GUST_GEO = new THREE.SphereGeometry(0.34, 16, 12), RING_GEO = new THREE.TorusGeometry(0.52, 0.04, 6, 28);
const BLADE_GEO = new THREE.TorusGeometry(0.8, 0.055, 5, 22, Math.PI); BLADE_GEO.rotateX(Math.PI / 2);
const windMat = (o) => new THREE.MeshBasicMaterial({ color: '#f2faff', transparent: true, opacity: o, depthWrite: false });
function handPos(f, up) { const w = fwd(f); return { x: f.x + w.x * 0.8, y: f.y + (up || 1.3), z: f.z + w.z * 0.8 }; }
function aimAt(p, t, speed, lead) {
  const tx = t.x + t.vx * lead, tz = t.z + t.vz * lead, ty = t.y + 1.1;
  let dx = tx - p.x, dy = ty - p.y, dz = tz - p.z; const d = Math.hypot(dx, dy, dz) || 1;
  return { vx: (dx / d) * speed, vy: (dy / d) * speed, vz: (dz / d) * speed };
}
function castGust(f) {
  if (!canCast(f, 'gust')) return;
  setCd(f, 'gust'); pose(f, Math.random() < 0.5 ? 'push' : 'pushL', 0.42); f.castLock = 0.15;
  const p = handPos(f), mesh = new THREE.Group();
  mesh.add(new THREE.Mesh(GUST_GEO, windMat(0.55)));
  const ring = new THREE.Mesh(RING_GEO, windMat(0.8)); mesh.add(ring);
  mesh.position.set(p.x, p.y, p.z); scene.add(mesh);
  const v = aimAt(p, f.other, 30, 0.2);
  projs.push({ team: 'air', kind: 'gust', mesh, ring, owner: f, target: f.other, x: p.x, y: p.y, z: p.z, vx: v.vx, vy: v.vy, vz: v.vz, stage: 'fly', t: 0, speed: 29, homing: 1.0, dmg: 7, knock: 7, r: 0.5, life: 2.2 });
  windBurst(p.x, p.y, p.z, 4, 0.6); snd('whoosh');
}
function castBlades(f) {
  if (!canCast(f, 'blades')) return;
  setCd(f, 'blades'); pose(f, 'swirl', 0.5); f.castLock = 0.25; abilityLabel(f, 'CUCHILLAS DE AIRE');
  const p = handPos(f, 1.15), base = aimAt(p, f.other, 26, 0.3), ang = Math.atan2(base.vx, base.vz);
  for (let i = -1; i <= 1; i++) {
    const a = ang + i * 0.2, vx = Math.sin(a) * 26, vz = Math.cos(a) * 26;
    const mesh = new THREE.Mesh(BLADE_GEO, windMat(0.75)); mesh.position.set(p.x, p.y, p.z); mesh.rotation.y = a; mesh.rotation.z = i * 0.25; scene.add(mesh);
    projs.push({ team: 'air', kind: 'blade', mesh, owner: f, target: f.other, x: p.x, y: p.y, z: p.z, vx, vy: base.vy * 0.3, vz, stage: 'fly', t: 0, speed: 26, homing: 0, dmg: 6, knock: 4, r: 0.7, life: 1.7 });
  }
  snd('wind');
}
const TORN_GEO = (() => { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(0.18 + Math.pow(t, 1.7) * 1.75, t * 4.8)); } return new THREE.LatheGeometry(pts, 28, 0, TAU); })();
function castTornado(f) {
  if (!canCast(f, 'tornado')) return;
  setCd(f, 'tornado'); pose(f, 'raise', 0.7); f.castLock = 0.4; abilityLabel(f, 'TORNADO');
  const w = fwd(f), x = f.x + w.x * 2.4, z = f.z + w.z * 2.4, mesh = new THREE.Group();
  const mk = (s, o) => { const m = new THREE.Mesh(TORN_GEO, new THREE.MeshBasicMaterial({ map: TEX_STRIPES, color: '#eef6ff', transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false })); m.scale.set(s, 1, s); mesh.add(m); return m; };
  const a = mk(1, 0.42), b = mk(0.68, 0.3);
  mesh.position.set(x, heightAt(x, z), z); mesh.scale.setScalar(0.05); scene.add(mesh);
  tornados.push({ mesh, a, b, x, z, t: 0, life: 5.5, speed: 5.4 * D.spd, target: f.other, tickT: 0, dead: false });
  snd('wind'); snd('whoosh');
}
function killTornado(tn) {
  if (tn.dead) return;
  tn.dead = true; windBurst(tn.x, heightAt(tn.x, tn.z) + 1.5, tn.z, 12, 1.4); snd('wind');
}
function updTornados(dt) {
  for (let i = tornados.length - 1; i >= 0; i--) {
    const tn = tornados[i]; tn.t += dt;
    const grow = Math.min(1, tn.t / 0.4), fade = tn.dead ? Math.max(0, 1 - (tn.deadT = (tn.deadT || 0) + dt) / 0.35) : Math.min(1, (tn.life - tn.t) / 0.5);
    if ((tn.dead && fade <= 0) || tn.t >= tn.life) {
      scene.remove(tn.mesh); tn.a.material.dispose(); tn.b.material.dispose(); tornados.splice(i, 1); continue;
    }
    const t = tn.target;
    if (!tn.dead) {
      const dx = t.x - tn.x, dz = t.z - tn.z, d = Math.hypot(dx, dz) || 1;
      const sp = G.state === 'fight' ? tn.speed : 0;
      tn.x += (dx / d) * sp * dt; tn.z += (dz / d) * sp * dt;
      for (const o of obstacles) if (o.cur > 1 && obbPush(o, tn.x, tn.z, 1.0)) { o.hp -= 2; killTornado(tn); break; }
      tn.tickT -= dt;
      if (!tn.dead && d < 1.8 && t.lift < 3.5 && !t.ko && tn.tickT <= 0) {
        tn.tickT = 0.28;
        if (hit(t, 3.2, -dx / d, -dz / d, 2, t.lift < 0.3 ? 5 : 2.5, 0.25)) t.hurtT = 0.2;
      }
    }
    const gy = heightAt(tn.x, tn.z);
    tn.mesh.position.set(tn.x + Math.sin(tn.t * 7) * 0.12, gy, tn.z + Math.cos(tn.t * 6) * 0.12);
    tn.mesh.scale.set(grow * fade, grow * (0.6 + 0.4 * fade), grow * fade);
    tn.a.rotation.y += dt * 9; tn.b.rotation.y -= dt * 13;
    if (Math.random() < 0.6) spawnPart({ x: tn.x + rand(-1, 1), y: gy + 0.3, z: tn.z + rand(-1, 1), vx: rand(-2, 2), vy: rand(1, 3), vz: rand(-2, 2), life: 0.8, s0: 0.8, s1: 2.2, a: 0.45 });
  }
  TEX_STRIPES.offset.y -= dt * 1.6; TEX_STRIPES.offset.x += dt * 0.9;
}
function airDodge(f, ax, az) {
  if (!canCast(f, 'airdodge')) return false;
  setCd(f, 'airdodge');
  let px = -az, pz = ax; if (Math.random() < 0.5) { px = -px; pz = -pz; }
  const r = Math.hypot(f.x + px * 4, f.z + pz * 4); if (r > LIMIT - 2) { px = -px; pz = -pz; }
  f.dx = px; f.dz = pz; f.dashT = 0.2; f.invT = 0.35; f.vy = 7.5; if (f.lift <= 0) f.lift = 0.01;
  pose(f, 'swirl', 0.4); windBurst(f.x, f.y + 0.3, f.z, 8, 0.9); snd('whoosh');
  return true;
}

// ---------- proyectiles ----------
function updProjs(dt) {
  for (let i = projs.length - 1; i >= 0; i--) {
    const p = projs[i]; p.t += dt; p.life -= dt;
    let gone = false;
    if (p.stage === 'rise') {
      const k = Math.min(1, p.t / p.riseDur); p.y = lerp(p.y0, p.y1, 1 - (1 - k) * (1 - k));
      if (k >= 1) { p.stage = 'fly'; const v = aimAt(p, p.target, p.speed, Math.hypot(p.target.x - p.x, p.target.z - p.z) / p.speed * 0.85); p.vx = v.vx; p.vy = v.vy; p.vz = v.vz; snd('whoosh'); }
    } else {
      if (p.homing && !p.target.ko) {
        const v = aimAt(p, p.target, p.speed, 0), k = Math.min(1, p.homing * dt);
        p.vx = lerp(p.vx, v.vx, k); p.vy = lerp(p.vy, v.vy, k); p.vz = lerp(p.vz, v.vz, k);
        const s = Math.hypot(p.vx, p.vy, p.vz) || 1; p.vx *= p.speed / s; p.vy *= p.speed / s; p.vz *= p.speed / s;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const gy = heightAt(p.x, p.z);
      if (p.y < gy + 0.15) gone = 'ground';
      // los muros de tierra bloquean los ataques de viento
      if (!gone && p.team === 'air') {
        for (const o of obstacles) if (o.cur > 0.5 && p.y < o.gy + o.cur + 0.25 && obbPush(o, p.x, p.z, p.r)) { o.hp -= p.kind === 'gust' ? 1 : 0.7; gone = 'block'; break; }
      }
      const t = p.target;
      if (!gone && !t.ko && Math.hypot(t.x - p.x, t.z - p.z) < p.r + 0.42 && p.y > t.y - 0.1 && p.y < t.y + 2.1) {
        const s = Math.hypot(p.vx, p.vz) || 1;
        if (hit(t, p.dmg, p.vx / s, p.vz / s, p.knock, p.kind === 'gust' ? 3 : 0, 0.2)) { gone = 'hit'; if (p.kind === 'rock') G.stats.hits++; }
        else if (t.invT > 0) p.passed = true;
      }
      if (!gone && p.life <= 0) gone = 'air';
      if (p.kind === 'gust') { p.ring.rotation.x += dt * 9; p.ring.rotation.y += dt * 6; if (Math.random() < 0.7) spawnPart({ x: p.x, y: p.y, z: p.z, life: 0.35, s0: 0.5, s1: 0.9, a: 0.5, tex: TEX_SWIRL, color: '#eaf6ff', drag: 1 }); }
      if (p.kind === 'blade') { p.mesh.rotation.z += dt * 2; }
      if (p.kind === 'rock' && Math.random() < 0.25) spawnPart({ x: p.x, y: p.y, z: p.z, life: 0.5, s0: 0.4, s1: 0.9, a: 0.35 });
    }
    if (p.kind === 'rock') { p.mesh.rotation.x += p.spin[0] * dt; p.mesh.rotation.z += p.spin[1] * dt; }
    p.mesh.position.set(p.x, p.y, p.z);
    if (gone) {
      if (p.team === 'earth') { spawnDebris(p.x, p.y, p.z, 5, 5); dust(p.x, p.z, 3, 0.8, 1, p.y - 0.4); snd('impact'); }
      else { windBurst(p.x, p.y, p.z, gone === 'block' ? 10 : 6, 0.8); if (gone === 'block') snd('thud'); }
      scene.remove(p.mesh); projs.splice(i, 1);
    }
  }
}

// ---------- daño ----------
function hit(t, dmg, dx, dz, knock, vy, stun) {
  if (t.ko || G.state !== 'fight') return false;
  if (t.invT > 0) { if (!t.dodgeShown) { t.dodgeShown = 0.4; worldLabel(t.x, t.y + 2.5, t.z, 'ESQUIVA', 'info', 0.7, 0.5); } return false; }
  if (t === me) { dmg *= D.dmg; G.stats.taken += dmg; } else G.stats.dealt += dmg;
  t.hp = Math.max(0, t.hp - dmg); t.lagT = 0.45; t.flashT = 0.18; t.hurtT = 0.35;
  t.kx += dx * knock; t.kz += dz * knock;
  if (vy) { t.vy = Math.max(t.vy, vy); if (t.lift <= 0) t.lift = 0.01; }
  if (stun) t.stunT = Math.max(t.stunT, stun);
  t.castLock = 0;
  worldLabel(t.x + rand(-0.35, 0.35), t.y + 2.4, t.z, String(Math.round(dmg)), t === me ? 'dmg me' : 'dmg', 0.85, 1.0);
  if (t === me) { G.shake = Math.max(G.shake, 0.32); vibrate(35); } else G.shake = Math.max(G.shake, 0.14);
  snd('hit');
  if (t.hp <= 0) knockOut(t);
  return true;
}
function knockOut(t) {
  t.ko = true; t.koT = 0; t.kx *= 1.6; t.kz *= 1.6; t.vy = Math.max(t.vy, 6); if (t.lift <= 0) t.lift = 0.01;
  endRound(t.other);
}

// ---------- física de los luchadores ----------
function stepFighter(f, dt) {
  for (const k in f.cd) f.cd[k] = Math.max(0, f.cd[k] - dt);
  f.invT = Math.max(0, f.invT - dt); f.stunT = Math.max(0, f.stunT - dt); f.poseT = Math.max(0, f.poseT - dt);
  f.hurtT = Math.max(0, f.hurtT - dt); f.flashT = Math.max(0, f.flashT - dt); f.castLock = Math.max(0, f.castLock - dt);
  if (f.dodgeShown) f.dodgeShown = Math.max(0, f.dodgeShown - dt);
  if (f.ko) f.koT += dt;
  const spd = (f.team === 'earth' ? 6.8 : 6.4 * D.spd) * (f.castLock > 0 ? 0.35 : 1);
  let tx = 0, tz = 0;
  if (!f.ko && f.stunT <= 0 && G.state === 'fight') { tx = f.mv.x * spd; tz = f.mv.z * spd; }
  const acc = 1 - Math.exp(-11 * dt); f.vx += (tx - f.vx) * acc; f.vz += (tz - f.vz) * acc;
  if (f.dashT > 0) { f.dashT -= dt; f.vx = f.dx * 17; f.vz = f.dz * 17; }
  const kd = Math.exp(-3.2 * dt); f.kx *= kd; f.kz *= kd;
  f.x += (f.vx + f.kx) * dt; f.z += (f.vz + f.kz) * dt;
  if (f.lift > 0 || f.vy > 0) {
    f.vy -= 26 * dt; f.lift += f.vy * dt;
    if (f.lift <= 0) { const impact = -f.vy; f.lift = 0; f.vy = 0; if (impact > 9) { dust(f.x, f.z, 6, 1.3, 1.4); spawnDebris(f.x, heightAt(f.x, f.z), f.z, 3, 3); snd('thud'); if (f === me) G.shake = Math.max(G.shake, 0.2); } }
  }
  for (const o of obstacles) {
    if (o.cur > 0.8 && f.lift < o.cur - 0.2) { const h = obbPush(o, f.x, f.z, 0.45); if (h) { f.x += h.nx * h.pen; f.z += h.nz * h.pen; } }
  }
  const r = Math.hypot(f.x, f.z); if (r > LIMIT) { f.x *= LIMIT / r; f.z *= LIMIT / r; }
  if (!f.ko) {
    // en el menú se giran a medias hacia la cámara para que se les vea la cara
    const o = f.other, mk = G.state === 'menu' ? 0.62 : 0, want = Math.atan2(lerp(o.x, camPos.x, mk) - f.x, lerp(o.z, camPos.z, mk) - f.z); f.yaw += angDiff(f.yaw, want) * Math.min(1, dt * 10); }
  f.y = heightAt(f.x, f.z) + f.lift;
  if (f.lagT > 0) f.lagT -= dt; else f.lag = Math.max(f.hp, f.lag - 40 * dt);
  // polvo al correr
  if (f.lift <= 0 && Math.hypot(f.vx, f.vz) > 4 && Math.random() < 0.15) spawnPart({ x: f.x, y: f.y + 0.15, z: f.z, vy: 0.4, life: 0.7, s0: 0.4, s1: 1.1, a: 0.35 });
  animate(f, dt);
  f.m.root.position.set(f.x, f.y, f.z); f.m.root.rotation.y = f.yaw;
}
function separate() {
  if (me.ko || foe.ko) return;
  const dx = foe.x - me.x, dz = foe.z - me.z, d = Math.hypot(dx, dz), min = 1.0;
  if (d < min && d > 0.001 && Math.abs(me.lift - foe.lift) < 1.5) { const p = (min - d) / 2; me.x -= (dx / d) * p; me.z -= (dz / d) * p; foe.x += (dx / d) * p; foe.z += (dz / d) * p; }
}

// ---------- rival automático ----------
function stepAI(f, dt) {
  const ai = f.ai, o = f.other;
  if (G.state !== 'fight' || f.ko) { f.mv.x = f.mv.z = 0; return; }
  const dx = o.x - f.x, dz = o.z - f.z, d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d, rx = -fz, rz = fx;
  ai.swT -= dt;
  if (ai.swT <= 0) { ai.dir = Math.random() < 0.5 ? 1 : -1; ai.swT = rand(1.4, 3.4); ai.pref = rand(11, 18); ai.pause = Math.random() < 0.2; }
  const radial = d > ai.pref + 3 ? 1 : d < ai.pref - 3 ? -1 : 0;
  let mx = (ai.pause ? 0 : rx * ai.dir * 0.9) + fx * radial, mz = (ai.pause ? 0 : rz * ai.dir * 0.9) + fz * radial;
  const cr = Math.hypot(f.x, f.z); if (cr > LIMIT - 7) { mx -= (f.x / cr) * 1.3; mz -= (f.z / cr) * 1.3; }
  // rodear los muros que tapan la línea de tiro
  for (const ob of obstacles) if (ob.cur > 1 && ob.kind === 'wall' && Math.hypot(ob.x - f.x, ob.z - f.z) < 14) { mx += rx * ai.dir * 0.8; mz += rz * ai.dir * 0.8; }
  const mm = Math.hypot(mx, mz); if (mm > 1) { mx /= mm; mz /= mm; }
  f.mv.x = mx; f.mv.z = mz;

  // reaccionar a lo que viene
  ai.reactT -= dt;
  if (ai.reactT <= 0) {
    ai.reactT = 0.05;
    for (const p of projs) {
      if (p.team === f.team || p.stage !== 'fly' || p.seen) continue;
      const px = f.x - p.x, pz = f.z - p.z, pd = Math.hypot(px, pz), sp = Math.hypot(p.vx, p.vz) || 1, closing = (p.vx * px + p.vz * pz) / sp;
      if (closing > 0 && pd / sp < 0.42) { p.seen = true; if (Math.random() < D.dodge) { airDodge(f, p.vx / sp, p.vz / sp); break; } }
    }
    for (const e of effects) {
      if (e.kind !== 'pillarWarn' || e.seen || e.target !== f) continue;
      if (e.t > D.react * 0.6) { e.seen = true; if (Math.random() < D.dodge * 1.15) airDodge(f, fx, fz); }
    }
    for (const ob of obstacles) {
      if (ob.kind !== 'alud' || !ob.launched || ob.seen) continue;
      if (Math.hypot(ob.x - f.x, ob.z - f.z) < 8) { ob.seen = true; if (Math.random() < D.dodge) airDodge(f, ob.vx / 23, ob.vz / 23); }
    }
  }
  // atacar
  ai.atkT -= dt;
  if (ai.atkT <= 0 && f.stunT <= 0) {
    const r = Math.random();
    if (!(f.cd.tornado > 0) && r < 0.22 && d > 7) castTornado(f);
    else if (!(f.cd.blades > 0) && r < 0.5) castBlades(f);
    else castGust(f);
    ai.atkT = rand(0.8, 1.6) * D.cd;
  }
}

// ---------- efectos con tiempo ----------
function updEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) { const e = effects[i]; if (!e.update(dt)) { effects.splice(i, 1); if (e.end) e.end(); } }
}
function clearArena() {
  for (const p of projs) scene.remove(p.mesh); projs.length = 0;
  for (let i = obstacles.length - 1; i >= 0; i--) removeObstacle(i);
  for (const e of effects) { if (e.ring) { scene.remove(e.ring); e.ring.geometry.dispose(); e.ring.material.dispose(); } } effects.length = 0;
  for (const tn of tornados) { scene.remove(tn.mesh); tn.a.material.dispose(); tn.b.material.dispose(); } tornados.length = 0;
  clearLabels();
}

// ---------- cámara ----------
function closeUp() {
  if (G.state === 'countdown' && G.cdT > 2.0) return foe;
  if (G.state === 'roundEnd' && G.endT < 1.9) return me.win ? me : foe.win ? foe : null;
  return null;
}
const camPos = new THREE.Vector3(0, 8, 24), camLook = new THREE.Vector3(0, 1.2, 0), wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
function updCamera(dt) {
  if (G.state === 'menu') {
    const a = Math.PI / 2 + Math.sin(G.clock * 0.08) * 0.35;
    const rr = camera.aspect < 1 ? 7 : 6; wantPos.set(Math.sin(a) * rr, 2.1, Math.cos(a) * rr); wantPos.y = Math.max(wantPos.y, heightAt(wantPos.x, wantPos.z) + 2);
    wantLook.set(0, 1.7, 0);
    camPos.lerp(wantPos, 1 - Math.exp(-2 * dt)); camLook.lerp(wantLook, 1 - Math.exp(-2 * dt));
  } else if (closeUp()) {
    // primer plano de la cara: el rival al empezar la ronda, el ganador al terminarla
    const f = closeUp(), fw = fwd(f), portrait = camera.aspect < 1, dist = portrait ? 1.45 : 1.05;
    f.m.head.getWorldPosition(tmpV); const hy = tmpV.y + 0.12;
    wantPos.set(f.x + fw.x * dist + fw.z * 0.35, hy + 0.02, f.z + fw.z * dist - fw.x * 0.35);
    wantPos.y = Math.max(wantPos.y, heightAt(wantPos.x, wantPos.z) + 0.6);
    wantLook.set(f.x, hy - (portrait ? 0.16 : 0.04), f.z);
    const k = G.state === 'countdown' && G.cdT > 2.75 ? 1 : 1 - Math.exp(-4 * dt);
    camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  } else {
    let fx = foe.x - me.x, fz = foe.z - me.z; const d = Math.hypot(fx, fz) || 1; fx /= d; fz /= d;
    const rx = -fz, rz = fx, portrait = camera.aspect < 1;
    const back = portrait ? 7.6 : 6.2, up = portrait ? 3.5 : 2.9, side = portrait ? 0.7 : 1.2;
    const baseY = me.y - me.lift * 0.6;
    wantPos.set(me.x - fx * back - rx * side, baseY + up, me.z - fz * back - rz * side);
    wantPos.y = Math.max(wantPos.y, heightAt(wantPos.x, wantPos.z) + 1.3);
    const lk = portrait ? 0.42 : 0.5;
    wantLook.set(lerp(me.x, foe.x, lk), lerp(baseY, foe.y, lk) + 1.25, lerp(me.z, foe.z, lk));
    camPos.lerp(wantPos, 1 - Math.exp(-6 * dt)); camLook.lerp(wantLook, 1 - Math.exp(-7 * dt));
  }
  if (G.camFix) { camPos.fromArray(G.camFix, 0); camLook.fromArray(G.camFix, 3); }
  camera.position.copy(camPos);
  if (G.shake > 0.01) camera.position.add(tmpV.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(G.shake * 0.5));
  camera.lookAt(camLook);
  sky.position.copy(camera.position);
  const focus = G.state === 'menu' ? camLook : me.m.root.position;
  sunL.target.position.set(focus.x, 0, focus.z); sunL.position.set(focus.x + SUN_DIR.x * 80, SUN_DIR.y * 80, focus.z + SUN_DIR.z * 80);
  // contraluz: siempre del lado opuesto a la cámara, para recortar las siluetas
  tmpV.set(focus.x - camPos.x, 0, focus.z - camPos.z).normalize();
  rimL.target.position.set(focus.x, 1, focus.z); rimL.position.set(focus.x + tmpV.x * 20, 9, focus.z + tmpV.z * 20);
}

// ---------- HUD ----------
const el = {
  hud: $('hud'), big: $('big'), timer: $('timer'), rnd: $('rnd'), hpMe: $('hpMe'), hpFoe: $('hpFoe'), lagMe: $('lagMe'), lagFoe: $('lagFoe'),
  winsMe: $('winsMe'), winsFoe: $('winsFoe'), joy: $('joy'), knob: $('knob'), menu: $('menu'), pause: $('pause'), result: $('result')
};
const abBtns = Array.from(document.querySelectorAll('.ab'));
let bigTimer = 0;
function big(html, ms) {
  el.big.innerHTML = html; el.big.classList.add('on'); clearTimeout(bigTimer);
  if (ms) bigTimer = setTimeout(() => el.big.classList.remove('on'), ms);
}
function hideBig() { clearTimeout(bigTimer); el.big.classList.remove('on'); }
const hudCache = {};
function setStyle(node, key, prop, val) { if (hudCache[key] !== val) { hudCache[key] = val; node.style[prop] = val; } }
function updHUD() {
  setStyle(el.hpMe, 'hpMe', 'width', (me.hp / me.maxHp * 100).toFixed(1) + '%');
  setStyle(el.lagMe, 'lagMe', 'width', (me.lag / me.maxHp * 100).toFixed(1) + '%');
  setStyle(el.hpFoe, 'hpFoe', 'width', (foe.hp / foe.maxHp * 100).toFixed(1) + '%');
  setStyle(el.lagFoe, 'lagFoe', 'width', (foe.lag / foe.maxHp * 100).toFixed(1) + '%');
  const low = me.hp / me.maxHp < 0.25 && !me.ko;
  if (hudCache.low !== low) { hudCache.low = low; el.hpMe.parentNode.classList.toggle('low', low); }
  const tm = String(Math.max(0, Math.ceil(G.timer)));
  if (hudCache.tm !== tm) { hudCache.tm = tm; el.timer.textContent = tm; el.timer.classList.toggle('warn', G.timer <= 10); }
  for (const b of abBtns) {
    const k = b.dataset.a, cd = me.cd[k] || 0, pct = cd > 0 ? (cd / AB[k].cd * 100).toFixed(0) + '%' : '0%';
    const st = b._st || (b._st = {}), n = cd > 0.95 ? String(Math.ceil(cd)) : '', rdy = cd <= 0 && G.state === 'fight';
    if (st.pct !== pct) { st.pct = pct; b.style.setProperty('--cd', pct); }
    if (st.n !== n) { st.n = n; b.querySelector('.n').textContent = n; }
    if (st.rdy !== rdy) { st.rdy = rdy; b.classList.toggle('rdy', rdy); }
  }
}
function drawWins() {
  const dots = (n) => '<b>' + '●'.repeat(n) + '</b>' + '○'.repeat(Math.max(0, 2 - n));
  el.winsMe.innerHTML = dots(G.winsMe); el.winsFoe.innerHTML = dots(G.winsFoe);
  el.rnd.textContent = 'Ronda ' + G.round;
}

// ---------- rondas ----------
function placeFighter(f, x, z) {
  Object.assign(f, { x, z, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, lift: 0, ko: false, koT: 0, invT: 0, stunT: 0, poseT: 0, hurtT: 0, flashT: 0, dashT: 0, castLock: 0, win: false });
  f.cd = {}; f.mv.x = f.mv.z = 0; f.yaw = Math.atan2(-x, -z); f.y = heightAt(x, z);
  f.m.body.rotation.x = 0; f.m.body.position.set(0, 0, 0);
  f.m.root.position.set(f.x, f.y, f.z); f.m.root.rotation.y = f.yaw;
}
function resetRound() {
  clearArena();
  placeFighter(me, 0, 11); placeFighter(foe, 0, -11);
  me.maxHp = 100; foe.maxHp = D.hp; me.hp = me.lag = me.maxHp; foe.hp = foe.lag = foe.maxHp;
  me.cd.alud = 3; foe.cd.tornado = 4;
  foe.ai = { dir: 1, swT: 0, pref: 15, atkT: 1.3 * D.cd, reactT: 0, pause: false };
  G.timer = 99; G.slow = 1;
  camPos.set(me.x, me.y + 3.6, me.z + 8); camLook.set(0, 1.3, 0);
  drawWins(); updHUD();
}
function startMatch() {
  initAudio();
  D = DIFFS[SAVE.diff] || DIFFS.normal;
  G.round = 1; G.winsMe = 0; G.winsFoe = 0; G.stats = { thrown: 0, hits: 0, dealt: 0, taken: 0 };
  el.menu.hidden = true; el.result.hidden = true; el.pause.hidden = true; el.hud.hidden = false;
  startCountdown();
}
function startCountdown() {
  resetRound(); G.state = 'countdown'; G.cdT = 3; G.cdN = 0; viewOffset();
  big('Ronda ' + G.round + '<small>' + D.n + '</small>', 900);
}
function endRound(winner) {
  if (G.state !== 'fight') return;
  G.state = 'roundEnd'; G.endT = 2.8; winner.win = true;
  if (winner === me) G.winsMe++; else G.winsFoe++;
  drawWins(); snd('ko'); vibrate(winner === me ? 60 : [80, 40, 160]);
  big(winner === me ? '¡RONDA GANADA!' : 'RONDA PERDIDA', 2200);
}
function timeUp() {
  const a = me.hp / me.maxHp, b = foe.hp / foe.maxHp;
  if (Math.abs(a - b) < 0.001) { G.state = 'roundEnd'; G.endT = 2.4; big('EMPATE<small>se repite la ronda</small>', 2000); G.round--; return; }
  const loser = a < b ? me : foe; loser.hp = 0; loser.lag = 0; loser.ko = true; loser.koT = 0;
  endRound(loser.other);
}
function afterRound() {
  if (G.winsMe >= 2 || G.winsFoe >= 2) return endMatch();
  G.round++; startCountdown();
}
function endMatch() {
  const won = G.winsMe > G.winsFoe;
  G.state = 'over'; hideBig();
  SAVE.played++; if (won) SAVE.wins[SAVE.diff] = (SAVE.wins[SAVE.diff] || 0) + 1; store();
  $('resT').textContent = won ? '¡VICTORIA!' : 'DERROTA';
  $('resD').textContent = (won ? 'Ganaste ' : 'Perdiste ') + G.winsMe + ' – ' + G.winsFoe + ' · ' + D.n;
  const st = G.stats;
  $('resS').textContent = 'Daño hecho ' + Math.round(st.dealt) + ' · recibido ' + Math.round(st.taken) + ' · rocas acertadas ' + st.hits + '/' + st.thrown;
  $('resR').textContent = recText();
  el.hud.hidden = true; el.result.hidden = false;
}
function toMenu() {
  G.state = 'menu'; clearArena(); hideBig();
  el.hud.hidden = true; el.pause.hidden = true; el.result.hidden = true; el.menu.hidden = false;
  placeFighter(me, 0, 1.35); placeFighter(foe, 0, -1.35);
  camPos.set(camera.aspect < 1 ? 7 : 6, 2.1, 0); camLook.set(0, 1.7, 0);
  viewOffset(); refreshMenu();
}
function recText() { return 'Victorias · Fácil ' + SAVE.wins.facil + ' · Normal ' + SAVE.wins.normal + ' · Difícil ' + SAVE.wins.dificil; }
function setPause(on) {
  if (on && (G.state === 'fight' || G.state === 'countdown')) { G.prev = G.state; G.state = 'paused'; el.pause.hidden = false; resetInput(); }
  else if (!on && G.state === 'paused') { G.state = G.prev; el.pause.hidden = true; }
}

// ---------- menú ----------
function refreshMenu() {
  const box = $('diffs'); box.innerHTML = '';
  for (const k of Object.keys(DIFFS)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = DIFFS[k].n;
    b.setAttribute('aria-pressed', String(SAVE.diff === k));
    b.addEventListener('click', () => { SAVE.diff = k; store(); refreshMenu(); });
    box.appendChild(b);
  }
  $('rec').textContent = recText();
  $('sound').textContent = SAVE.sound ? '🔊 Sonido: sí' : '🔇 Sonido: no';
}
$('play').addEventListener('click', startMatch);
$('again').addEventListener('click', startMatch);
$('toMenu').addEventListener('click', toMenu);
$('quit').addEventListener('click', toMenu);
$('resume').addEventListener('click', () => setPause(false));
$('pauseBtn').addEventListener('click', () => setPause(true));
$('sound').addEventListener('click', () => { SAVE.sound = SAVE.sound ? 0 : 1; store(); refreshMenu(); if (SAVE.sound) initAudio(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) setPause(true); });
window.addEventListener('blur', () => setPause(true));

// ---------- controles ----------
const keys = {};
const joy = { id: null, bx: 0, by: 0, x: 0, y: 0 };
const CAST = { rock: castRock, pillar: castPillar, wall: castWall, alud: castAlud, dodge: castDodge };
function resetInput() { for (const k in keys) keys[k] = false; joy.id = null; joy.x = joy.y = 0; el.joy.classList.remove('on'); placeJoyDefault(); }
function placeJoyDefault() { el.joy.style.left = '96px'; el.joy.style.top = (innerHeight - 150) + 'px'; el.knob.style.transform = ''; }
for (const b of abBtns) {
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation(); initAudio();
    CAST[b.dataset.a](me);
    b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 110);
  });
}
canvas.addEventListener('pointerdown', (e) => {
  if (G.state !== 'fight' && G.state !== 'countdown') return;
  initAudio();
  if (e.clientX > innerWidth * 0.55) { castRock(me); return; }
  if (joy.id !== null) return;
  joy.id = e.pointerId; joy.bx = e.clientX; joy.by = e.clientY; joy.x = joy.y = 0;
  el.joy.style.left = joy.bx + 'px'; el.joy.style.top = joy.by + 'px'; el.joy.classList.add('on'); el.knob.style.transform = '';
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joy.id) return;
  const R = 52; let dx = e.clientX - joy.bx, dy = e.clientY - joy.by; const d = Math.hypot(dx, dy);
  if (d > R) { dx *= R / d; dy *= R / d; }
  joy.x = dx / R; joy.y = -dy / R;
  el.knob.style.transform = 'translate(' + dx.toFixed(0) + 'px,' + dy.toFixed(0) + 'px)';
});
function endJoy(e) { if (e.pointerId !== joy.id) return; joy.id = null; joy.x = joy.y = 0; el.joy.classList.remove('on'); placeJoyDefault(); }
canvas.addEventListener('pointerup', endJoy);
canvas.addEventListener('pointercancel', endJoy);
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase(); keys[k] = true;
  if (k === 'p' || k === 'escape') { setPause(G.state !== 'paused'); return; }
  if (G.state !== 'fight') return;
  if (k === 'j' || k === '1') castRock(me);
  else if (k === 'k' || k === '2') castPillar(me);
  else if (k === 'l' || k === '3') castWall(me);
  else if (k === 'i' || k === '4') castAlud(me);
  else if (k === ' ' || k === 'shift') { castDodge(me); e.preventDefault(); }
  if (k.startsWith('arrow') || k === ' ') e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
function readInput() {
  let ix = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + joy.x;
  let iy = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) + joy.y;
  const m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; } else if (m < 0.12) { ix = iy = 0; }
  let fx = foe.x - me.x, fz = foe.z - me.z; const d = Math.hypot(fx, fz) || 1; fx /= d; fz /= d;
  me.mv.x = fx * iy - fz * ix; me.mv.z = fz * iy + fx * ix;
}

// ---------- calidad automática ----------
// niveles: 0 todo; 1 sin oclusión; 2 menos resolución; 3 sin brillo; 4 sin sombras
const HQ = /[?&]hq/.test(location.search);
const PR_STEPS = [PR_MAX, Math.min(PR_MAX, 1.35), Math.min(PR_MAX, 1.15), 1];
let qAvg = 1 / 60, qT = 0, qLvl = !HQ && ((navigator.deviceMemory && navigator.deviceMemory <= 3) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)) ? 1 : 0;
const post = makeGraphics(renderer, scene, camera);
post.setTier(qLvl);
function quality(dt) {
  if (G.state !== 'fight' || HQ) return;
  qAvg = qAvg * 0.95 + dt * 0.05; qT += dt;
  if (qT > 3 && qAvg > 0.03 && qLvl < PR_STEPS.length) {
    qLvl++; qT = 0; qAvg = 1 / 60;
    if (qLvl < PR_STEPS.length) { post.setTier(qLvl); resize(); }
    else { renderer.shadowMap.enabled = false; sunL.castShadow = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
  }
}

// ---------- bucle ----------
// En el menú (pantalla vertical) la escena sube para que los luchadores se vean por encima de la tarjeta.
function viewOffset() {
  const w = innerWidth, h = innerHeight;
  if (G.state === 'menu' && h > w) camera.setViewOffset(w, h, 0, h * 0.26, w, h); else camera.clearViewOffset();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  post.setSize(w, h, PR_STEPS[Math.min(qLvl, PR_STEPS.length - 1)]); camera.aspect = w / h; camera.fov = w < h ? 68 : 56; camera.updateProjectionMatrix(); viewOffset();
  if (joy.id === null) placeJoyDefault();
}
window.addEventListener('resize', resize);

function step(dt, rdt) {
  if (G.hold) G.hold();
  G.clock += rdt;
  if (G.state === 'countdown') {
    G.cdT -= rdt; const n = Math.ceil(G.cdT);
    if (G.cdT < 2.1 && n !== G.cdN && n > 0) { G.cdN = n; big(String(n), 700); snd('tick'); }
    if (G.cdT <= 0) { G.state = 'fight'; big('¡LUCHA!', 800); snd('go'); }
  } else if (G.state === 'fight') {
    G.timer -= dt; if (G.timer <= 0) timeUp();
  } else if (G.state === 'roundEnd') {
    G.endT -= rdt; G.slow = G.endT > 1.6 ? 0.35 : 1;
    if (G.endT <= 0.9) { const w = me.win ? me : foe.win ? foe : null; if (w && w.pose !== 'win') pose(w, 'win', 1.2); }
    if (G.endT <= 0) afterRound();
  }
  if (G.state === 'fight' || G.state === 'countdown') readInput(); else me.mv.x = me.mv.z = 0;
  stepAI(foe, dt);
  stepFighter(me, dt); stepFighter(foe, dt); separate();
  updProjs(dt); updObstacles(dt); updTornados(dt); updEffects(dt); updParts(dt); updDebris(dt);
  G.shake *= Math.exp(-7 * rdt);
  updCamera(rdt); updLabels(rdt);
  if (G.state !== 'menu') updHUD();
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000; last = now;
  // algunos teléfonos repiten la marca de tiempo: sin tiempo transcurrido no se simula
  if (!(raw > 0)) return;
  const rdt = Math.min(raw, 0.05);
  if (G.state !== 'paused' && G.state !== 'over') { quality(rdt); step(rdt * G.slow, rdt); }
  windU.value = G.clock;
  post.render();
}

if (/[?&]debug/.test(location.search)) window.__pyv = { camera, G, D: () => D, me, foe, projs, obstacles, tornados, SAVE };

buildWorld();
resize();
toMenu();
requestAnimationFrame(frame);
