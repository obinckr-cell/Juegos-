// Piedra y Viento: duelo 3D en tercera persona entre elementos (tierra, fuego, agua y viento),
// contra la computadora o entre dos personas en el mismo aparato (pantalla dividida).
import * as THREE from 'three';
import { makeFighter } from './personajes.js';
import { makeGraphics, skyEnvironment } from './graficos.js';
import * as TX from './texturas.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SAVE, store, ACTIONS } from './ajustes.js';
import { ctl, makeView, initControls, moveOf, pollPads, resetInput, openSettings, helpHTML, applyLayout } from './controles.js';

const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// cd: multiplica la recarga del rival; dodge: probabilidad de esquivar; dmg: daño que te hace; spd: su velocidad.
const DIFFS = {
  facil: { n: 'Fácil', cd: 1.6, dodge: 0.12, dmg: 0.7, spd: 0.85, hp: 90, react: 0.5 },
  normal: { n: 'Normal', cd: 1.1, dodge: 0.3, dmg: 1, spd: 1, hp: 100, react: 0.3 },
  dificil: { n: 'Difícil', cd: 0.8, dodge: 0.55, dmg: 1.2, spd: 1.12, hp: 115, react: 0.15 }
};
const DUO = { n: 'Dos jugadores', cd: 1, dodge: 0, dmg: 1, spd: 1, hp: 100, react: 0.3 };
let D = DIFFS[SAVE.diff] || DIFFS.normal;

// Elementos: nombre, color, velocidad, distancia que prefiere la computadora, gestos y poderes.
// Cada poder: [texto del botón, icono, recarga en segundos, nombre largo]
const ELS = ['tierra', 'fuego', 'agua', 'viento'];
const EL = {
  tierra: {
    n: 'Tierra', ic: '🪨', c: '#e3bf78', spd: 6.6, pref: [10, 16],
    face: { menu: { brow: 0.35, raise: 0.05, lid: 0.9, smile: 0.5, asym: 0.9, tilt: 0.08 }, fight: { brow: 0.55, lid: 0.95, smile: -0.15 }, open: 0.7, tilt: 0.14 },
    ab: { atk: ['ROCA', '🪨', 0.95], area: ['PILAR', '⛰️', 5, 'PILAR'], shield: ['MURO', '🧱', 7.5, 'MURO DE PIEDRA'], ult: ['ALUD', '💥', 11, 'ALUD'], dodge: ['RODAR', '💨', 1.3] }
  },
  fuego: {
    n: 'Fuego', ic: '🔥', c: '#ff8a4a', spd: 6.9, pref: [9, 14],
    face: { menu: { brow: 0.5, raise: 0.1, lid: 0.88, smile: 0.45, asym: -0.6, tilt: 0.1 }, fight: { brow: 0.65, lid: 0.92, smile: 0.1, asym: -0.4 }, open: 0.65, tilt: 0.12 },
    ab: { atk: ['BOLA', '🔥', 0.9], area: ['ERUPCIÓN', '🌋', 5, 'ERUPCIÓN'], shield: ['LLAMAS', '🧱', 7.5, 'MURO DE FUEGO'], ult: ['METEOROS', '☄️', 12, 'LLUVIA DE METEOROS'], dodge: ['DESTELLO', '✨', 1.3] }
  },
  agua: {
    n: 'Agua', ic: '💧', c: '#5cc4ff', spd: 6.7, pref: [10, 15],
    face: { menu: { brow: 0.05, raise: 0.15, lid: 0.96, smile: 0.35, asym: 0.2, tilt: -0.06 }, fight: { brow: 0.35, lid: 0.98, smile: 0 }, open: 0.5, tilt: -0.08 },
    ab: { atk: ['CHORRO', '💧', 0.95], area: ['GÉISER', '⛲', 5, 'GÉISER'], shield: ['HIELO', '🧊', 7.5, 'MURO DE HIELO'], ult: ['OLA', '🌊', 11, 'GRAN OLA'], dodge: ['DESLIZ', '💦', 1.3] }
  },
  viento: {
    n: 'Viento', ic: '🌀', c: '#cfeaff', spd: 7.0, pref: [11, 18],
    face: { menu: { brow: 0.1, lid: 0.94, low: 0.8, smile: 0.3, asym: -0.3, tilt: -0.05 }, fight: { brow: 0.4, lid: 0.97, smile: 0.05, asym: -0.3 }, open: 0.45, tilt: -0.1 },
    ab: { atk: ['RÁFAGA', '🌀', 1.0], area: ['CUCHILLAS', '🍃', 4.2, 'CUCHILLAS DE AIRE'], shield: ['BARRERA', '🛡️', 7.5, 'BARRERA DE VIENTO'], ult: ['TORNADO', '🌪️', 10, 'TORNADO'], dodge: ['SALTO', '💨', 1.5] }
  }
};
// qué elemento rompe el doble de rápido cada escudo
const WEAK = { tierra: 'agua', fuego: 'agua', agua: 'fuego', viento: 'tierra' };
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
// con dos vistas, la sombra se calcula una sola vez por cuadro
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
TX.setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

const scene = new THREE.Scene();
const HORIZON = new THREE.Color('#d3e0e6');
scene.fog = new THREE.Fog(HORIZON, 80, 360);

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
// destello de luz para explosiones de fuego (siempre en la escena, con intensidad 0 si no hay nada)
const flashL = new THREE.PointLight('#ff8a3a', 0, 16, 2);
scene.add(flashL);
let flashI = 0;
function flash(x, y, z, k, color) { flashL.position.set(x, y, z); flashL.color.set(color || '#ff8a3a'); flashI = Math.max(flashI, k); }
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

// ---------- materiales y formas de los poderes ----------
const ICE_MAT = new THREE.MeshPhysicalMaterial({ color: '#c4ebf8', roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06, flatShading: true, emissive: '#1b5a73', emissiveIntensity: 0.45, normalMap: RTEX.normalMap, normalScale: new THREE.Vector2(0.25, 0.25) });
const LAVA_MAT = new THREE.MeshStandardMaterial({ color: '#2e1510', roughness: 0.85, emissive: '#ff5a1a', emissiveIntensity: 1.1, flatShading: true, map: RTEX.map });
const WATER_MAT = new THREE.MeshStandardMaterial({ color: '#3aa2e6', roughness: 0.05, metalness: 0.05, transparent: true, opacity: 0.8, envMapIntensity: 1.8 });
const FOAM_MAT = new THREE.MeshStandardMaterial({ color: '#f2fbff', roughness: 0.45, transparent: true, opacity: 0.92 });
for (const m of [ICE_MAT, LAVA_MAT, WATER_MAT, FOAM_MAT, ROCK_MAT, WALL_MAT]) m.userData.shared = true;
// colores por encima de 1: el posproceso los hace brillar
const HOT = new THREE.Color(4, 1.6, 0.4), HOTTER = new THREE.Color(5, 3, 1.1);
const glowMat = (c, o, map) => new THREE.MeshBasicMaterial({ color: c, map: map || null, transparent: true, opacity: o == null ? 1 : o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const shared = (g) => { g.userData.shared = true; return g; };
const FLAME_GEO = shared((() => { const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(Math.max(0.001, Math.sin(Math.pow(t, 0.75) * Math.PI) * 0.42 * (1 - t * 0.55)), t * 1.6)); } return new THREE.LatheGeometry(pts, 12); })());
const TEX_FLAME = canvasTex(32, (g, s, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(255,60,10,0)'); gr.addColorStop(0.45, 'rgba(255,120,30,.55)'); gr.addColorStop(0.8, 'rgba(255,210,90,.95)'); gr.addColorStop(1, 'rgba(255,240,170,1)');
  g.fillStyle = gr; g.fillRect(0, 0, s, h);
}, 128);
const ORB_GEO = shared(new THREE.SphereGeometry(0.34, 20, 14)), CORE_GEO = shared(new THREE.SphereGeometry(0.2, 14, 10));
const SHARD_GEO = shared(new THREE.ConeGeometry(0.16, 0.9, 5).rotateX(Math.PI / 2));
const RINGW_GEO = shared(new THREE.RingGeometry(0.45, 0.7, 28));

// borra una malla (y lo que cuelga de ella) liberando lo que no se comparte
function disposeMesh(o) {
  if (!o) return;
  if (o.parent) o.parent.remove(o);
  o.traverse((n) => {
    if (n.geometry && !n.geometry.userData.shared) n.geometry.dispose();
    if (n.material && !n.material.userData.shared && !n.isSprite) n.material.dispose();
  });
}

// ---------- partículas (polvo, viento, fuego, agua) ----------
const parts = [], freeSpr = [];
function spawnPart(o) {
  let s = freeSpr.pop();
  if (!s) {
    if (parts.length > 320) return;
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
const FIRE_COLS = ['#ffb347', '#ff7a2a', '#ffd36b', '#ff5a1f'];
function fireBurst(x, y, z, n, size) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, b = rand(-0.3, 1), sp = rand(1.5, 6);
    spawnPart({ x, y, z, vx: Math.cos(a) * sp, vy: b * sp * 0.7 + 1, vz: Math.sin(a) * sp, life: rand(0.35, 0.7), s0: size * 0.6, s1: size * rand(1.5, 2.3), a: 0.95, tex: TEX_SOFT, color: pick(FIRE_COLS), add: true, drag: 3.5 });
  }
  for (let i = 0; i < n * 0.4; i++) spawnPart({ x: x + rand(-0.4, 0.4), y: y + rand(0, 0.5), z: z + rand(-0.4, 0.4), vx: rand(-1, 1), vy: rand(1, 2.5), vz: rand(-1, 1), life: rand(1, 1.6), s0: size * 0.6, s1: size * 2.2, a: 0.4, color: '#4a4440', drag: 1.5 });
}
function flameTrail(x, y, z, size) {
  spawnPart({ x: x + rand(-0.12, 0.12), y: y + rand(-0.12, 0.12), z: z + rand(-0.12, 0.12), vx: rand(-0.5, 0.5), vy: rand(0.5, 1.5), vz: rand(-0.5, 0.5), life: rand(0.25, 0.45), s0: size, s1: size * 0.3, a: 0.9, tex: TEX_SOFT, color: pick(FIRE_COLS), add: true, drag: 2 });
}
function splash(x, y, z, n, size) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, sp = rand(1.5, 5);
    spawnPart({ x, y, z, vx: Math.cos(a) * sp, vy: rand(2, 6.5), vz: Math.sin(a) * sp, life: rand(0.5, 0.9), s0: size * 0.3, s1: size * 0.55, a: 0.85, tex: TEX_SOFT, color: '#d4f1ff', grav: 15, drag: 0.8 });
  }
  for (let i = 0; i < n * 0.3; i++) spawnPart({ x, y, z, vx: rand(-1.5, 1.5), vy: rand(0.3, 1.2), vz: rand(-1.5, 1.5), life: rand(0.6, 1.1), s0: size * 0.6, s1: size * 1.8, a: 0.4, tex: TEX_SOFT, color: '#eaf8ff', drag: 2 });
}

// trozos con gravedad y rebote (roca o hielo)
const debris = [], freeDeb = [];
function spawnDebris(x, y, z, n, force, mat) {
  for (let i = 0; i < n; i++) {
    let m = freeDeb.pop();
    if (!m) { if (debris.length > 90) return; m = new THREE.Mesh(DEBRIS_GEO, ROCK_MAT); m.castShadow = true; scene.add(m); }
    m.material = mat || ROCK_MAT;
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
  const F = f.E.face;
  if (G.state === 'menu' || G.state === 'countdown') Object.assign(out, F.menu);
  else {
    Object.assign(out, F.fight);
    if (f.hp / f.maxHp < 0.35) Object.assign(out, { brow: -0.45, raise: 0.35, lid: 1.05, smile: -0.5, open: 0.08 });
  }
  if (f.poseT > 0 && f.pose !== 'win') {
    const t = 1 - f.poseT / f.poseDur, k = Math.min(1, t * 5) * Math.min(1, (1 - t) * 2.5);
    if (f.pose === 'dash') { out.lid = lerp(out.lid, 1.3, k); out.raise = lerp(out.raise, 0.8, k); out.brow = lerp(out.brow, -0.35, k); out.open = lerp(out.open, 0.4, k); out.wide = lerp(1, 0.5, k); out.smile = lerp(out.smile, -0.1, k); }
    else { out.brow = lerp(out.brow, 1, k); out.raise = lerp(out.raise, -0.25, k); out.lid = lerp(out.lid, 0.82, k); out.open = lerp(out.open, F.open, k); out.smile = lerp(out.smile, -0.45, k); out.wide = lerp(1, 1.12, k); out.nod = -0.12 * k; }
  }
  if (f.stunT > 0 && !f.ko) { out.brow = -0.5; out.raise = 0.3; out.lid = 0.7; out.smile = -0.3; out.open = 0.2; out.asym = 0.8; out.gx = Math.sin(G.clock * 11) * 0.35; out.gy = Math.cos(G.clock * 11) * 0.25; out.tilt = Math.sin(G.clock * 4) * 0.15; }
  if (f.hurtT > 0) { const k = Math.min(1, f.hurtT / 0.2); out.brow = lerp(out.brow, -0.8, k); out.raise = lerp(out.raise, 0.15, k); out.lid = lerp(out.lid, 0.05, k); out.low = lerp(out.low, 0.15, k); out.open = lerp(out.open, 0.55, k); out.smile = lerp(out.smile, -1, k); out.wide = lerp(out.wide, 1.15, k); out.nod = 0.25 * k; out.tilt = 0.12 * k; }
  if (f.ko) Object.assign(out, { brow: -0.6, raise: 0.2, lid: 0, low: 0.3, smile: -0.6, open: 0.35, wide: 0.8, asym: 0.6, tilt: 0.2, nod: 0 });
  if (f.win && (G.state === 'roundEnd' || G.state === 'over')) Object.assign(out, { brow: -0.25, raise: 0.6, lid: 0.8, low: 0.5, smile: 1, open: 0.55, wide: 1.15, asym: 0.25, tilt: F.tilt, nod: -0.15 });
  if (G.state !== 'menu' && !f.ko && !f.win && f.other && f.other.win) { out.brow = -0.5; out.raise = 0.4; out.smile = -0.7; out.lid = 0.9; }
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

// Cada elemento tiene su personaje; si los dos eligen el mismo, el segundo lleva otra ropa.
const models = {};
function modelFor(el, alt) { const k = el + (alt ? '+' : ''); return models[k] || (models[k] = makeFighter(el, alt)); }
function newFighter(idx) {
  const c = Object.assign({}, FACE_REST), t = Object.assign({}, FACE_REST);
  return {
    idx, el: null, E: null, m: null, human: idx === 0, fs: { c, t, blink: rand(1, 3), sac: 0, sx: 0, sy: 0 }, sec: { vf: 0, vs: 0, t: rand(0, 9) },
    x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, lift: 0, hp: 100, maxHp: 100, lag: 100, lagT: 0, cd: {}, invT: 0, stunT: 0,
    pose: '', poseT: 0, poseDur: 1, hurtT: 0, ko: false, koT: 0, dashT: 0, dashV: 17, dx: 0, dz: 0, ph: 0, flashT: 0, castLock: 0, mv: { x: 0, z: 0 },
    ai: null, other: null, side: 1, win: false, combo: 0, comboT: -9, chargeT: 0, shield: null, trail: null, st: { thrown: 0, hits: 0, dealt: 0, taken: 0 }
  };
}
const fighters = [newFighter(0), newFighter(1)];
const me = fighters[0], foe = fighters[1];
me.other = foe; foe.other = me;
function setEls(e0, e1) {
  for (const f of fighters) if (f.m) scene.remove(f.m.root);
  me.el = e0; foe.el = e1;
  me.m = modelFor(e0, false); foe.m = modelFor(e1, e0 === e1);
  for (const f of fighters) {
    f.E = EL[f.el]; f.m.face.key = '';
    f.m.root.position.set(f.x, f.y, f.z); f.m.root.rotation.y = f.yaw; scene.add(f.m.root);
  }
}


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
  m.torso.scale.set(1 - sq * 0.5, 1 + sq + Math.sin(G.clock * 2.2 + f.idx) * 0.012, 1 - sq * 0.5);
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

// bufanda, trenza, coleta, faldones, delantal y cintas: se quedan atrás al moverse y ondean con el viento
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
  if (m.braid) {
    const base = m.braidBase || 0.35, stp = m.braidStep == null ? 0.04 : m.braidStep;
    m.braid.forEach((g, i) => {
      g.rotation.x = (i ? stp : base) + back * (i ? 0.12 : 0.35) + Math.sin(t * 3.1 - i * 0.7) * 0.03 * (1 + spd * 3) - (i ? 0 : m.head.rotation.x * 0.8);
      g.rotation.z = -clamp(sc.vs * 0.03, -0.3, 0.3) * (i ? 0.4 : 1) + Math.sin(t * 2.3 - i * 0.6) * 0.04;
    });
  }
  if (m.flapF) m.flapF.rotation.x = -Math.max(0, -Math.min(lL, lR)) * 0.75 - back * 0.15;
  if (m.flapB) m.flapB.rotation.x = Math.max(0, Math.max(lL, lR)) * 0.75 + back * 0.25 + Math.sin(t * 5) * 0.03 * spd;
  if (m.tails) m.tails.forEach((g, i) => {
    g.rotation.x = (m.flapB ? m.flapF.rotation.x * 0.8 : 0.1) + back * 0.35 + Math.sin(t * 5.5 + i * 1.7) * (0.06 + spd * 0.14);
    g.rotation.z = Math.sin(t * 3.7 + i) * 0.08;
  });
}

// ---------- estado del juego ----------
const G = { state: 'menu', mode: 1, clock: 0, round: 1, wins: [0, 0], timer: 99, cdT: 0, cdN: 0, endT: 0, slow: 1, shake: 0, prev: 'fight' };
const projs = [], obstacles = [], effects = [], tornados = [];
const fwd = (f) => ({ x: Math.sin(f.yaw), z: Math.cos(f.yaw) });
function canCast(f, k) { return G.state === 'fight' && !f.ko && f.stunT <= 0 && !(f.cd[k] > 0); }
function setCd(f, k) { f.cd[k] = f.E.ab[k][2] * (f.ai ? D.cd : 1); }
// atacar justo después de esquivar: el disparo sale cargado
function charge(f) { if (f.chargeT > 0) { f.chargeT = 0; abilityLabel(f, '¡CARGADO!'); return 1.6; } return 1; }

// ---------- textos flotantes (uno por vista) ----------
const labels = [], tmpV = new THREE.Vector3();
function worldLabel(x, y, z, text, cls, dur, rise) {
  if (labels.length > 30) { const old = labels.shift(); for (const e of old.els) if (e) e.remove(); }
  const els = views.map((v) => {
    if (!v.active) return null;
    const e = document.createElement('div'); e.className = 'wl ' + cls; e.textContent = text; v.vd.lbl.appendChild(e); return e;
  });
  labels.push({ els, x, y, z, t: 0, dur, rise: rise == null ? 0.5 : rise });
}
function abilityLabel(f, text) { worldLabel(f.x, f.y + 2.75, f.z, text, 'pw', 1.1, 0.35); }
function updLabels(dt) {
  for (let i = labels.length - 1; i >= 0; i--) {
    const l = labels[i]; l.t += dt;
    if (l.t >= l.dur) { for (const e of l.els) if (e) e.remove(); labels.splice(i, 1); continue; }
    const k = l.t / l.dur;
    l.els.forEach((e, vi) => {
      if (!e) return;
      const v = views[vi], r = v.rect;
      tmpV.set(l.x, l.y + l.rise * k, l.z).project(v.cam);
      if (tmpV.z > 1) { e.style.opacity = '0'; return; }
      let sx = (tmpV.x * 0.5 + 0.5) * r.w, sy = (-tmpV.y * 0.5 + 0.5) * r.h;
      if (v.rot) { sx = r.w - sx; sy = r.h - sy; }
      const sc = k < 0.12 ? 0.7 + k * 2.5 : 1;
      e.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-50%) scale(' + sc.toFixed(2) + ')';
      e.style.opacity = String(k > 0.7 ? (1 - k) / 0.3 : 1);
    });
  }
}
function clearLabels() { for (const l of labels) for (const e of l.els) if (e) e.remove(); labels.length = 0; }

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
    case 'fire': noise(0.45, 'bandpass', 500, 1600, 0.32, 0.8); noise(0.3, 'highpass', 3000, 0, 0.1); break;
    case 'boom': noise(0.7, 'lowpass', 900, 60, 0.6); tone(0.5, 95, 40, 0.3); break;
    case 'splash': noise(0.4, 'bandpass', 1500, 450, 0.34, 1.1); noise(0.25, 'highpass', 4000, 0, 0.1); break;
    case 'water': noise(0.7, 'bandpass', 450, 1300, 0.3, 0.7); break;
    case 'ice': tone(0.22, 1800, 2700, 0.07, 'triangle'); noise(0.22, 'highpass', 5000, 0, 0.14); break;
    case 'hit': tone(0.12, 240, 110, 0.16, 'square'); noise(0.14, 'highpass', 1600, 0, 0.18); break;
    case 'thud': noise(0.28, 'lowpass', 320, 80, 0.4); break;
    case 'tick': tone(0.12, 640, 640, 0.14, 'triangle'); break;
    case 'go': tone(0.4, 440, 880, 0.2, 'triangle'); noise(0.5, 'bandpass', 500, 2000, 0.2, 1); break;
    case 'combo': tone(0.16, 660, 990, 0.1, 'triangle'); break;
    case 'ko': tone(0.9, 220, 55, 0.3, 'sawtooth'); noise(0.9, 'lowpass', 600, 80, 0.5); break;
  }
}
function vibrate(ms) { try { if (SAVE.cfg.vib && navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* nada */ } }


// ---------- obstáculos: muros, pilares, escudos, alud y ola ----------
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
  o = Object.assign({ hp: 5, solid: true, blocks: true, life: 6, riseDur: 0.25, t: 0, k: 0, cur: 0, phase: 'rise', burnT: 0, trailT: 0, travel: 0 }, o);
  o.gy = heightAt(o.x, o.z);
  o.mesh.rotation.y = o.yaw; o.mesh.position.set(o.x, o.gy - o.h, o.z);
  scene.add(o.mesh); obstacles.push(o);
  const big = o.kind !== 'pillar';
  if (o.el === 'tierra') { dust(o.x, o.z, big ? 10 : 7, big ? 2 : 1.2, 1.4); spawnDebris(o.x, o.gy, o.z, big ? 7 : 5, 6); snd('rumble'); G.shake = Math.max(G.shake, 0.12); }
  else if (o.el === 'agua') { if (o.kind === 'ice') { spawnDebris(o.x, o.gy, o.z, 6, 5, ICE_MAT); snd('ice'); } splash(o.x, o.gy + 0.3, o.z, 12, 1.1); snd('water'); }
  else if (o.el === 'fuego') { fireBurst(o.x, o.gy + 0.4, o.z, 14, 1.2); flash(o.x, o.gy + 1, o.z, 6); snd('fire'); }
  else { windBurst(o.x, o.gy + 1, o.z, 14, 1.1); snd('wind'); }
  return o;
}
function removeObstacle(i) {
  const o = obstacles[i];
  disposeMesh(o.mesh);
  if (o.owner && o.owner.shield === o) o.owner.shield = null;
  obstacles.splice(i, 1);
}
// se rompe: trozos según el elemento
function breakFx(o) {
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), y = o.gy + o.cur * 0.5;
  for (let i = -1; i <= 1; i++) {
    const x = o.x + c * o.hw * i * 0.7, z = o.z - s * o.hw * i * 0.7;
    if (o.el === 'tierra') spawnDebris(x, y, z, 5, 7);
    else if (o.kind === 'ice') spawnDebris(x, y, z, 5, 7, ICE_MAT);
    else if (o.el === 'agua') splash(x, y, z, 12, 1.4);
    else if (o.el === 'fuego') fireBurst(x, y, z, 10, 1.2);
    else windBurst(x, y, z, 8, 1.2);
  }
  if (o.el === 'tierra') { dust(o.x, o.z, 8, 2, 1.6); snd('impact'); }
  else if (o.kind === 'ice') snd('ice');
  else if (o.el === 'agua') snd('splash');
  else if (o.el === 'fuego') { flash(o.x, y, o.z, 7); snd('boom'); }
  else snd('wind');
  o.dead = true;
}
function updObstacles(dt) {
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i]; o.t += dt;
    if (o.dead) { removeObstacle(i); continue; }
    if (o.phase === 'rise') { o.k = Math.min(1, o.t / o.riseDur); if (o.k >= 1) { o.phase = 'up'; o.t = 0; if (o.onUp) o.onUp(o); } }
    else if (o.phase === 'up') {
      if (o.moving) moveObstacle(o, dt);
      if (o.dead) { removeObstacle(i); continue; }
      if (o.hp <= 0) { breakFx(o); removeObstacle(i); continue; }
      if (!o.moving) touch(o, dt);
      if (o.t >= o.life) { o.phase = 'sink'; o.t = 0; if (o.el === 'tierra') dust(o.x, o.z, 4, 1.5, 1.2); }
    } else { o.k = 1 - Math.min(1, o.t / 0.5); if (o.k <= 0) { removeObstacle(i); continue; } }
    o.cur = o.hv * o.k;
    o.mesh.position.set(o.x, o.gy - o.h + o.hv * o.k, o.z); o.mesh.rotation.y = o.yaw;
    if (o.anim) o.anim(o, dt);
  }
}
// muro de fuego: quema al que lo cruza; barrera de viento: empuja al rival hacia fuera
function touch(o, dt) {
  const t = o.owner.other;
  if (t.ko || o.cur < 1 || t.lift > o.cur) return;
  if (o.burn) {
    o.burnT -= dt;
    const h = obbPush(o, t.x, t.z, 0.55);
    if (h && o.burnT <= 0) { o.burnT = 0.4; hit(t, 4, h.nx, h.nz, 5, 0, 0, o.owner, true); fireBurst(t.x, t.y + 1, t.z, 6, 0.7); snd('fire'); }
  }
  if (o.push) { const h = obbPush(o, t.x, t.z, 1.1); if (h) { t.kx += h.nx * 34 * dt; t.kz += h.nz * 34 * dt; if (Math.random() < 0.3) windBurst(t.x, t.y + 1, t.z, 1, 0.8); } }
}
function moveObstacle(o, dt) {
  if (o.t < (o.delay || 0)) return;
  if (!o.launched) { o.launched = true; snd('whoosh'); snd(o.el === 'tierra' ? 'rumble' : o.el === 'agua' ? 'water' : o.el === 'fuego' ? 'fire' : 'wind'); }
  o.x += o.vx * dt; o.z += o.vz * dt; o.gy = heightAt(o.x, o.z); o.travel += dt;
  o.trailT -= dt;
  if (o.trailT <= 0) {
    o.trailT = 0.05;
    const bx = o.x - o.vx * 0.05, bz = o.z - o.vz * 0.05, c = Math.cos(o.yaw), s = Math.sin(o.yaw), u = rand(-o.hw, o.hw);
    if (o.el === 'tierra') dust(bx, bz, 2, 1.6, 1.3);
    else if (o.el === 'agua') splash(bx + c * u, o.gy + 0.4, bz - s * u, 3, 1.1);
    else if (o.el === 'fuego') { flameTrail(o.x + c * u, o.gy + rand(0.3, 2.5), o.z - s * u, 1.1); flameTrail(o.x - c * u, o.gy + rand(0.3, 2.5), o.z + s * u, 1); }
    else windBurst(o.x + c * u, o.gy + rand(0.5, 2.5), o.z - s * u, 2, 1);
  }
  const t = o.owner.other, sp = Math.hypot(o.vx, o.vz) || 1;
  if (!o.hitDone && !t.ko && t.lift < o.cur && obbPush(o, t.x, t.z, 0.5)) {
    o.hitDone = true;
    hit(t, o.dmg, o.vx / sp, o.vz / sp, o.knock, o.launch, o.stun, o.owner);
    G.shake = Math.max(G.shake, 0.45);
    if (!o.pierce) { breakFx(o); return; }
  }
  // rompe los escudos del rival que se cruzan en su camino
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
  for (const e of obstacles) {
    if (e === o || e.dead || e.moving || e.owner === o.owner || e.cur < 0.5) continue;
    let hitE = false;
    for (let k = -1; k <= 1; k++) if (obbPush(e, o.x + c * o.hw * 0.7 * k, o.z - s * o.hw * 0.7 * k, o.hd + 0.3)) { hitE = true; break; }
    // un escudo frena lo que es sólido (alud, muro lanzado); la ola y el fuego lo atraviesan y lo rompen
    if (hitE) { e.hp = 0; if (!o.pierce) { breakFx(o); return; } }
  }
  for (const tn of tornados) if (!tn.dead && tn.owner !== o.owner && obbPush(o, tn.x, tn.z, 1.2)) killTornado(tn);
  if (o.travel > o.maxTravel || Math.hypot(o.x, o.z) > LIMIT + 6) breakFx(o);
}

// ---------- ayudas para lanzar poderes ----------
function handPos(f, up) { const w = fwd(f); return { x: f.x + w.x * 0.8, y: f.y + (up || 1.3), z: f.z + w.z * 0.8 }; }
function aimAt(p, t, speed, lead) {
  const tx = t.x + t.vx * lead, tz = t.z + t.vz * lead, ty = t.y + 1.1;
  let dx = tx - p.x, dy = ty - p.y, dz = tz - p.z; const d = Math.hypot(dx, dy, dz) || 1;
  return { vx: (dx / d) * speed, vy: (dy / d) * speed, vz: (dz / d) * speed };
}
function addProj(o) {
  const p = Object.assign({ stage: 'fly', t: 0, vx: 0, vy: 0, vz: 0, homing: 0, knock: 4, up: 0, stun: 0.2, r: 0.5, life: 2.2, wall: 1 }, o);
  p.target = p.owner.other; p.mesh.position.set(p.x, p.y, p.z); scene.add(p.mesh); projs.push(p);
  return p;
}
function areaSpot(f, lead) {
  const t = f.other; let x = t.x + t.vx * lead, z = t.z + t.vz * lead;
  const r = Math.hypot(x, z); if (r > LIMIT) { x *= LIMIT / r; z *= LIMIT / r; }
  return [x, z];
}
function fxClean(e) { for (const o of e.objs || []) disposeMesh(o); e.objs = []; }
// aviso en el suelo antes de un golpe de área
function warnAt(f, x, z, color, dur, done) {
  const gy = heightAt(x, z);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.4, 36), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(x, gy + 0.06, z); scene.add(ring);
  const e = { kind: 'warn', owner: f, target: f.other, x, z, t: 0, dur, seen: false, objs: [ring] };
  e.update = (dt) => {
    e.t += dt; const k = e.t / e.dur;
    ring.scale.setScalar(1.25 - k * 0.3); ring.material.opacity = 0.45 + 0.45 * Math.abs(Math.sin(k * 14));
    if (Math.random() < 0.45) {
      if (f.el === 'tierra') dust(x, z, 1, 0.8, 0.6);
      else if (f.el === 'fuego') flameTrail(x + rand(-0.8, 0.8), gy + 0.2, z + rand(-0.8, 0.8), 0.5);
      else splash(x + rand(-0.6, 0.6), gy + 0.1, z + rand(-0.6, 0.6), 1, 0.6);
    }
    return e.t < e.dur;
  };
  e.end = () => { fxClean(e); done(); };
  effects.push(e);
  return e;
}
// golpe que lanza al aire a quien esté encima
function launchAt(f, x, z, rad, dmg, vy, stun) {
  const t = f.other, d = Math.hypot(t.x - x, t.z - z);
  if (t.ko || d > rad || t.lift > 1.5) return;
  const nx = d > 0.01 ? (t.x - x) / d : 0, nz = d > 0.01 ? (t.z - z) / d : 1;
  hit(t, dmg, nx, nz, 3, vy, stun, f);
}
function dashDodge(f, dir, o) {
  if (!canCast(f, 'dodge')) return false;
  setCd(f, 'dodge');
  let dx, dz;
  if (dir) { dx = dir.x; dz = dir.z; }
  else {
    dx = f.mv.x; dz = f.mv.z; const m = Math.hypot(dx, dz);
    if (m < 0.2) { const w = fwd(f), s = Math.random() < 0.5 ? 1 : -1; dx = -w.z * s; dz = w.x * s; } else { dx /= m; dz /= m; }
  }
  if (Math.hypot(f.x + dx * 4, f.z + dz * 4) > LIMIT - 1) { dx = -dx; dz = -dz; }
  f.dx = dx; f.dz = dz; f.dashT = o.t; f.dashV = o.v; f.invT = o.inv; f.chargeT = 0.7;
  if (o.vy) { f.vy = o.vy; if (f.lift <= 0) f.lift = 0.01; }
  pose(f, o.pose || 'dash', Math.max(0.3, o.inv)); f.trail = o.trail || null; f.trailT = o.t + 0.06;
  return true;
}

// ---------- TIERRA ----------
for (const g of ROCK_GEOS) g.userData.shared = true;
function castRock(f) {
  if (!canCast(f, 'atk')) return;
  setCd(f, 'atk'); const pw = charge(f), s = pw > 1 ? 1.45 : 1; f.side = -f.side; pose(f, f.side > 0 ? 'push' : 'pushL', 0.4); f.castLock = 0.18;
  const w = fwd(f), rx = -w.z, rz = w.x;
  const x = f.x + w.x * 1.1 - rx * 0.5 * f.side, z = f.z + w.z * 1.1 - rz * 0.5 * f.side, gy = heightAt(x, z);
  const mesh = new THREE.Mesh(pick(ROCK_GEOS), ROCK_MAT); mesh.castShadow = true; mesh.scale.setScalar(rand(0.85, 1.05) * s);
  addProj({ el: 'tierra', kind: 'rock', basic: true, mesh, owner: f, x, y: gy - 0.5, z, stage: 'rise', riseDur: 0.15, y0: gy - 0.5, y1: gy + 1.35, speed: 34, homing: 3.4, dmg: 10 * pw, knock: 5 * pw, r: 0.55 * s, life: 2.2, spin: [rand(-9, 9), rand(-9, 9)] });
  dust(x, z, 3, 0.5, 0.9); spawnDebris(x, gy, z, 2, 4); snd('crack'); f.st.thrown++;
}
function castPillar(f) {
  if (!canCast(f, 'area')) return;
  setCd(f, 'area'); pose(f, 'stomp', 0.55); f.castLock = 0.3; abilityLabel(f, 'PILAR');
  const [x, z] = areaSpot(f, 0.42);
  warnAt(f, x, z, '#ffb44a', 0.55, () => {
    const h = 4.4, geo = jitter(new THREE.CylinderGeometry(0.72, 0.98, h, 7, 3), 0.09); geo.translate(0, h / 2, 0);
    const mesh = new THREE.Mesh(geo, WALL_MAT); mesh.castShadow = true; mesh.receiveShadow = true;
    addObstacle({ kind: 'pillar', el: 'tierra', owner: f, mesh, x, z, yaw: rand(0, TAU), hw: 0.78, hd: 0.78, h, hv: 3.0, riseDur: 0.12, life: 2.4, hp: 3,
      onUp: () => { G.shake = Math.max(G.shake, 0.3); launchAt(f, x, z, 1.55, 18, 13.5, 1.0); } });
  });
  snd('thud');
}
function castWall(f) {
  if (!canCast(f, 'shield')) return;
  setCd(f, 'shield'); pose(f, 'raise', 0.55); f.castLock = 0.3; abilityLabel(f, 'MURO DE PIEDRA');
  const w = fwd(f);
  f.shield = addObstacle({ kind: 'wall', el: 'tierra', owner: f, mesh: makeSlabs(4.4, 3.4, 0.75, 4), x: f.x + w.x * 2.7, z: f.z + w.z * 2.7, yaw: f.yaw, hw: 2.2, hd: 0.42, h: 3.4, hv: 2.95, riseDur: 0.25, life: 6.5, hp: 5 });
}
function towards(f, x, z) { const t = f.other; let dx = t.x - x, dz = t.z - z; const d = Math.hypot(dx, dz) || 1; return [dx / d, dz / d]; }
function castAlud(f) {
  if (!canCast(f, 'ult')) return;
  setCd(f, 'ult'); pose(f, 'both', 0.7); f.castLock = 0.45; abilityLabel(f, 'ALUD');
  const w = fwd(f), x = f.x + w.x * 2.1, z = f.z + w.z * 2.1, [dx, dz] = towards(f, x, z);
  addObstacle({ kind: 'alud', el: 'tierra', owner: f, mesh: makeSlabs(3.6, 3.0, 0.9, 3), x, z, yaw: Math.atan2(dx, dz), hw: 1.8, hd: 0.5, h: 3.0, hv: 2.6, riseDur: 0.2, life: 9, hp: 99, solid: false, moving: true, delay: 0.22, vx: dx * 23, vz: dz * 23, maxTravel: 2.0, dmg: 22, knock: 15, launch: 8, stun: 1.1 });
}

// ---------- FUEGO ----------
function castFireball(f) {
  if (!canCast(f, 'atk')) return;
  setCd(f, 'atk'); const pw = charge(f), s = pw > 1 ? 1.5 : 1; f.side = -f.side; pose(f, f.side > 0 ? 'push' : 'pushL', 0.38); f.castLock = 0.15;
  const p = handPos(f), mesh = new THREE.Group();
  mesh.add(new THREE.Mesh(CORE_GEO, glowMat(HOTTER)));
  const halo = new THREE.Mesh(ORB_GEO, glowMat(HOT, 0.55)); mesh.add(halo); mesh.scale.setScalar(s);
  const v = aimAt(p, f.other, 36, 0.18);
  addProj({ el: 'fuego', kind: 'fireball', basic: true, mesh, halo, owner: f, x: p.x, y: p.y, z: p.z, vx: v.vx, vy: v.vy, vz: v.vz, speed: 36, homing: 1.7, dmg: 9 * pw, knock: 5 * pw, r: 0.45 * s, life: 2 });
  fireBurst(p.x, p.y, p.z, 5, 0.6); snd('fire'); f.st.thrown++;
}
function castErupt(f) {
  if (!canCast(f, 'area')) return;
  setCd(f, 'area'); pose(f, 'stomp', 0.55); f.castLock = 0.3; abilityLabel(f, 'ERUPCIÓN');
  const [x, z] = areaSpot(f, 0.4);
  warnAt(f, x, z, '#ff7a2a', 0.55, () => {
    const gy = heightAt(x, z);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.05, 5.5, 20, 1, true).translate(0, 2.75, 0), glowMat(new THREE.Color(2.6, 1.15, 0.35), 0.95, TEX_FLAME));
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 4.2, 14, 1, true).translate(0, 2.1, 0), glowMat(HOTTER, 0.9, TEX_FLAME));
    col.position.set(x, gy, z); core.position.set(x, gy, z); scene.add(col, core);
    const e = { kind: 'erupt', t: 0, dur: 0.85, objs: [col, core] };
    e.update = (dt) => {
      e.t += dt; const k = e.t / e.dur, g = Math.min(1, e.t / 0.12), fade = 1 - smooth(0.5, 1, k);
      col.scale.set(fade * (1 + k * 0.3), g * (0.7 + 0.5 * k), fade * (1 + k * 0.3)); core.scale.set(fade, g, fade); col.rotation.y += dt * 4;
      for (let i = 0; i < 3; i++) flameTrail(x + rand(-0.7, 0.7), gy + rand(0.2, 4) * g, z + rand(-0.7, 0.7), rand(0.6, 1.1));
      return e.t < e.dur;
    };
    e.end = () => fxClean(e);
    effects.push(e);
    fireBurst(x, gy + 0.5, z, 16, 1.3); spawnDebris(x, gy, z, 5, 7, LAVA_MAT); flash(x, gy + 2, z, 9); snd('boom'); G.shake = Math.max(G.shake, 0.3);
    launchAt(f, x, z, 1.6, 16, 12, 0.8);
  });
  snd('thud');
}
function castFirewall(f) {
  if (!canCast(f, 'shield')) return;
  setCd(f, 'shield'); pose(f, 'raise', 0.55); f.castLock = 0.3; abilityLabel(f, 'MURO DE FUEGO');
  const w = fwd(f), mesh = new THREE.Group(), flames = [];
  const base = new THREE.Mesh(jitter(new THREE.BoxGeometry(4.4, 0.5, 0.7, 6, 1, 1), 0.08), LAVA_MAT); base.position.y = 0.25; base.castShadow = true; mesh.add(base);
  // llamas con la punta transparente (textura en degradado) y colores contenidos para que no se quemen a blanco
  const mOut = glowMat(new THREE.Color(1.25, 0.36, 0.07), 0.6, TEX_FLAME), mIn = glowMat(new THREE.Color(1.5, 0.82, 0.22), 0.55, TEX_FLAME);
  for (let i = 0; i < 9; i++) {
    const x = -2 + i * 0.5 + rand(-0.1, 0.1), s = rand(0.9, 1.4);
    const a = new THREE.Mesh(FLAME_GEO, mOut); a.position.set(x, 0.35, rand(-0.1, 0.1)); a.scale.set(s, s * rand(1.3, 1.8), s); mesh.add(a);
    const b = new THREE.Mesh(FLAME_GEO, mIn); b.position.set(x, 0.35, 0); b.scale.set(s * 0.5, s * 1.1, s * 0.5); mesh.add(b);
    flames.push({ a, b, s, ph: rand(0, TAU), h: a.scale.y });
  }
  f.shield = addObstacle({
    kind: 'firewall', el: 'fuego', owner: f, mesh, x: f.x + w.x * 2.7, z: f.z + w.z * 2.7, yaw: f.yaw, hw: 2.2, hd: 0.4, h: 3.0, hv: 3.0, riseDur: 0.3, life: 5.5, hp: 6, solid: false, burn: true,
    anim: (o) => {
      const tt = G.clock;
      for (const fl of flames) { const k = 0.85 + 0.25 * Math.sin(tt * 13 + fl.ph) + 0.1 * Math.sin(tt * 29 + fl.ph * 2); fl.a.scale.y = fl.h * k; fl.b.scale.y = fl.s * 1.1 * k; }
      if (o.k > 0.3 && Math.random() < 0.7) { const c = Math.cos(o.yaw), s = Math.sin(o.yaw), u = rand(-2, 2); flameTrail(o.x + c * u, o.gy + o.cur * rand(0.4, 1), o.z - s * u, rand(0.5, 0.9)); }
    }
  });
}
function castMeteors(f) {
  if (!canCast(f, 'ult')) return;
  setCd(f, 'ult'); pose(f, 'raise', 0.8); f.castLock = 0.45; abilityLabel(f, 'LLUVIA DE METEOROS');
  snd('fire'); fireBurst(f.x, f.y + 2.4, f.z, 10, 1);
  for (let i = 0; i < 5; i++) effects.push(meteor(f, 0.15 + i * 0.28, i));
}
function meteor(f, delay, i) {
  const e = { kind: 'meteor', owner: f, target: f.other, t: -delay, dur: 0.9, objs: [], seen: false, started: false };
  e.update = (dt) => {
    e.t += dt;
    if (e.t < 0) return true;
    if (!e.started) {
      e.started = true; e.kind = 'warn';
      const t = f.other; let x = t.x + t.vx * 0.9 + (i ? rand(-2.6, 2.6) : 0), z = t.z + t.vz * 0.9 + (i ? rand(-2.6, 2.6) : 0);
      const r = Math.hypot(x, z); if (r > LIMIT) { x *= LIMIT / r; z *= LIMIT / r; }
      e.x = x; e.z = z; e.gy = heightAt(x, z); e.sx = x + rand(-7, 7); e.sz = z + rand(-7, 7);
      e.ring = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.2, 40), new THREE.MeshBasicMaterial({ color: '#ff6a2a', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
      e.ring.rotation.x = -Math.PI / 2; e.ring.position.set(x, e.gy + 0.07, z);
      e.rock = new THREE.Mesh(pick(ROCK_GEOS), LAVA_MAT); e.rock.scale.setScalar(1.15);
      const glow = new THREE.Mesh(ORB_GEO, glowMat(HOT, 0.45)); glow.scale.setScalar(2.4); e.rock.add(glow);
      scene.add(e.ring, e.rock); e.objs.push(e.ring, e.rock);
    }
    const k = Math.min(1, e.t / e.dur), kk = k * k;
    e.ring.material.opacity = 0.35 + 0.4 * Math.abs(Math.sin(k * 12)); e.ring.scale.setScalar(1.15 - k * 0.15);
    e.rock.position.set(lerp(e.sx, e.x, kk), e.gy + lerp(24, 0.3, kk), lerp(e.sz, e.z, kk)); e.rock.rotation.x += dt * 6; e.rock.rotation.z += dt * 4;
    flameTrail(e.rock.position.x, e.rock.position.y, e.rock.position.z, 1.3);
    if (Math.random() < 0.4) spawnPart({ x: e.rock.position.x, y: e.rock.position.y + 0.5, z: e.rock.position.z, vy: 1, life: 1.2, s0: 1, s1: 2.6, a: 0.35, color: '#4a4440' });
    return e.t < e.dur;
  };
  e.end = () => {
    fxClean(e);
    if (!e.started) return;
    fireBurst(e.x, e.gy + 0.5, e.z, 18, 1.5); spawnDebris(e.x, e.gy, e.z, 6, 8, LAVA_MAT); dust(e.x, e.z, 5, 1.5, 1.3);
    flash(e.x, e.gy + 1.5, e.z, 10); snd('boom'); G.shake = Math.max(G.shake, 0.35);
    const t = f.other, d = Math.hypot(t.x - e.x, t.z - e.z);
    if (!t.ko && d < 2.3 && t.lift < 2.5) { const nx = d > 0.01 ? (t.x - e.x) / d : 0, nz = d > 0.01 ? (t.z - e.z) / d : 1; hit(t, 10, nx, nz, 7, 7, 0.5, f); }
  };
  return e;
}

// ---------- AGUA ----------
function castBolt(f) {
  if (!canCast(f, 'atk')) return;
  setCd(f, 'atk'); const pw = charge(f), s = pw > 1 ? 1.5 : 1; f.side = -f.side; pose(f, f.side > 0 ? 'push' : 'pushL', 0.4); f.castLock = 0.16;
  const p = handPos(f), mesh = new THREE.Group();
  mesh.add(new THREE.Mesh(ORB_GEO, WATER_MAT));
  mesh.add(new THREE.Mesh(CORE_GEO, glowMat(new THREE.Color(0.45, 1.0, 1.5), 0.45)));
  const ring = new THREE.Mesh(RINGW_GEO, new THREE.MeshBasicMaterial({ color: '#dff6ff', transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide })); mesh.add(ring);
  mesh.scale.setScalar(s);
  const v = aimAt(p, f.other, 33, 0.2);
  addProj({ el: 'agua', kind: 'bolt', basic: true, mesh, ring, owner: f, x: p.x, y: p.y, z: p.z, vx: v.vx, vy: v.vy, vz: v.vz, speed: 33, homing: 2.2, dmg: 8 * pw, knock: 9 * pw, r: 0.48 * s, life: 2.1 });
  splash(p.x, p.y, p.z, 5, 0.7); snd('splash'); f.st.thrown++;
}
const GEYSER_PTS = [[0.95, 0], [0.72, 0.35], [0.6, 1.5], [0.55, 3.8], [0.7, 4.9], [0.45, 5.5], [0.001, 5.7]].map((p) => new THREE.Vector2(p[0], p[1]));
function castGeyser(f) {
  if (!canCast(f, 'area')) return;
  setCd(f, 'area'); pose(f, 'raise', 0.55); f.castLock = 0.3; abilityLabel(f, 'GÉISER');
  const [x, z] = areaSpot(f, 0.45);
  warnAt(f, x, z, '#5cc4ff', 0.6, () => {
    const gy = heightAt(x, z);
    const mat = new THREE.MeshStandardMaterial({ color: '#8fd6ff', roughness: 0.08, transparent: true, opacity: 0.78, map: TEX_STRIPES, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
    const col = new THREE.Mesh(new THREE.LatheGeometry(GEYSER_PTS, 24), mat); col.position.set(x, gy, z); scene.add(col);
    const e = { kind: 'geyser', t: 0, dur: 1.0, objs: [col] };
    e.update = (dt) => {
      e.t += dt; const k = e.t / e.dur, up = Math.min(1, e.t / 0.14), down = 1 - smooth(0.6, 1, k);
      col.scale.set(down * (1 + Math.sin(e.t * 30) * 0.04), up * down, down * (1 + Math.cos(e.t * 27) * 0.04)); col.rotation.y += dt * 3;
      const top = gy + 5.6 * up * down;
      for (let i = 0; i < 2; i++) spawnPart({ x: x + rand(-0.4, 0.4), y: top, z: z + rand(-0.4, 0.4), vx: rand(-3, 3), vy: rand(1, 4), vz: rand(-3, 3), life: rand(0.5, 0.9), s0: 0.4, s1: 0.8, a: 0.85, tex: TEX_SOFT, color: '#e2f6ff', grav: 14, drag: 0.6 });
      return e.t < e.dur;
    };
    e.end = () => fxClean(e);
    effects.push(e);
    splash(x, gy + 0.3, z, 18, 1.3); snd('water'); snd('splash'); G.shake = Math.max(G.shake, 0.25);
    launchAt(f, x, z, 1.6, 14, 15.5, 0.9);
  });
  snd('thud');
}
function castIce(f) {
  if (!canCast(f, 'shield')) return;
  setCd(f, 'shield'); pose(f, 'both', 0.55); f.castLock = 0.3; abilityLabel(f, 'MURO DE HIELO');
  const w = fwd(f), mesh = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const hh = rand(2.6, 3.4), geo = jitter(new THREE.BoxGeometry(0.95, hh, rand(0.55, 0.8), 1, 2, 1), 0.08); geo.translate(0, hh / 2, 0);
    const m = new THREE.Mesh(geo, ICE_MAT); m.position.x = -1.9 + i * 0.95; m.rotation.set(rand(-0.06, 0.06), rand(-0.2, 0.2), rand(-0.1, 0.1)); m.castShadow = true; m.receiveShadow = true; mesh.add(m);
  }
  for (let i = 0; i < 6; i++) {
    const hh = rand(1, 2), geo = new THREE.ConeGeometry(rand(0.2, 0.35), hh, 5); geo.translate(0, hh / 2, 0);
    const m = new THREE.Mesh(geo, ICE_MAT); m.position.set(rand(-2, 2), rand(1.8, 2.6), rand(-0.2, 0.2)); m.rotation.set(rand(-0.4, 0.4), 0, rand(-0.5, 0.5)); m.castShadow = true; mesh.add(m);
  }
  f.shield = addObstacle({ kind: 'ice', el: 'agua', owner: f, mesh, x: f.x + w.x * 2.7, z: f.z + w.z * 2.7, yaw: f.yaw, hw: 2.25, hd: 0.45, h: 3.6, hv: 3.2, riseDur: 0.22, life: 6, hp: 4 });
}
const WAVE_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.88, envMapIntensity: 1.7, emissive: '#0a3352', emissiveIntensity: 0.4, side: THREE.DoubleSide });
WAVE_MAT.userData.shared = true;
// altura de la ola a lo ancho: más alta en el centro, baja hacia los extremos
const waveK = (x) => 1 - 0.72 * Math.min(1, Math.pow(Math.abs(x) / 3.5, 2.2));
function makeWave() {
  const sh = new THREE.Shape();
  // perfil de la ola: x hacia delante, y hacia arriba; la cresta se enrosca adelante
  sh.moveTo(-1.3, 0); sh.quadraticCurveTo(-0.7, 1.4, 0.1, 2.6); sh.quadraticCurveTo(0.9, 3.15, 1.25, 2.35);
  sh.quadraticCurveTo(0.75, 2.5, 0.5, 1.7); sh.quadraticCurveTo(0.5, 0.6, 1.1, 0); sh.lineTo(-1.3, 0);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 6.8, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.2, bevelSegments: 3, curveSegments: 12, steps: 18 });
  geo.translate(0, 0, -3.4); geo.rotateY(-Math.PI / 2);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), deep = new THREE.Color('#0f5596'), mid = new THREE.Color('#3fa6e0'), top = new THREE.Color('#bdf0ff'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), k = waveK(x);
    p.setY(i, y * k); p.setZ(i, p.getZ(i) * (0.75 + 0.25 * k) - x * x * 0.06);
    const t = y / 3;
    if (t < 0.55) c.copy(deep).lerp(mid, t / 0.55); else c.copy(mid).lerp(top, (t - 0.55) / 0.45);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const g = new THREE.Group(), body = new THREE.Mesh(geo, WAVE_MAT); body.castShadow = true; g.add(body);
  // espuma a lo largo de la cresta
  const crest = new THREE.CylinderGeometry(0.24, 0.24, 7.0, 10, 24).rotateZ(Math.PI / 2), cp = crest.attributes.position;
  for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), k = waveK(x); cp.setY(i, cp.getY(i) + 2.72 * k + Math.sin(x * 3.1) * 0.06); cp.setZ(i, cp.getZ(i) * (0.75 + 0.25 * k) + 0.55 * (0.75 + 0.25 * k) - x * x * 0.06); }
  crest.computeVertexNormals();
  g.add(new THREE.Mesh(crest, FOAM_MAT));
  return g;
}
function castWave(f) {
  if (!canCast(f, 'ult')) return;
  setCd(f, 'ult'); pose(f, 'both', 0.75); f.castLock = 0.45; abilityLabel(f, 'GRAN OLA');
  const w = fwd(f), x = f.x + w.x * 2.2, z = f.z + w.z * 2.2, [dx, dz] = towards(f, x, z);
  addObstacle({
    kind: 'wave', el: 'agua', owner: f, mesh: makeWave(), x, z, yaw: Math.atan2(dx, dz), hw: 3.3, hd: 0.7, h: 3.0, hv: 3.0, riseDur: 0.25, life: 9, hp: 99, solid: false,
    moving: true, pierce: true, delay: 0.2, vx: dx * 20, vz: dz * 20, maxTravel: 2.3, dmg: 20, knock: 16, launch: 8, stun: 1.0,
    anim: (o) => { const c = Math.cos(o.yaw), s = Math.sin(o.yaw), u = rand(-3, 3); if (Math.random() < 0.8) spawnPart({ x: o.x + c * u, y: o.gy + o.cur * 0.9, z: o.z - s * u, vx: rand(-1, 1), vy: rand(0.5, 2), vz: rand(-1, 1), life: 0.7, s0: 0.6, s1: 1.4, a: 0.7, tex: TEX_SOFT, color: '#f0fbff', grav: 4 }); }
  });
}

// ---------- VIENTO ----------
const GUST_GEO = shared(new THREE.SphereGeometry(0.34, 16, 12)), RING_GEO = shared(new THREE.TorusGeometry(0.52, 0.04, 6, 28));
const BLADE_GEO = shared(new THREE.TorusGeometry(0.8, 0.055, 5, 22, Math.PI).rotateX(Math.PI / 2));
const windMat = (o) => new THREE.MeshBasicMaterial({ color: '#f2faff', transparent: true, opacity: o, depthWrite: false });
function castGust(f) {
  if (!canCast(f, 'atk')) return;
  setCd(f, 'atk'); const pw = charge(f), s = pw > 1 ? 1.5 : 1; f.side = -f.side; pose(f, f.side > 0 ? 'push' : 'pushL', 0.42); f.castLock = 0.15;
  const p = handPos(f), mesh = new THREE.Group();
  mesh.add(new THREE.Mesh(GUST_GEO, windMat(0.55)));
  const ring = new THREE.Mesh(RING_GEO, windMat(0.8)); mesh.add(ring); mesh.scale.setScalar(s);
  const v = aimAt(p, f.other, 30, 0.2);
  addProj({ el: 'viento', kind: 'gust', basic: true, mesh, ring, owner: f, x: p.x, y: p.y, z: p.z, vx: v.vx, vy: v.vy, vz: v.vz, speed: 30, homing: 1.2, dmg: 7 * pw, knock: 8 * pw, up: 3, r: 0.5 * s, life: 2.2 });
  windBurst(p.x, p.y, p.z, 4, 0.6); snd('whoosh'); f.st.thrown++;
}
function castBlades(f) {
  if (!canCast(f, 'area')) return;
  setCd(f, 'area'); pose(f, 'swirl', 0.5); f.castLock = 0.25; abilityLabel(f, 'CUCHILLAS DE AIRE');
  const p = handPos(f, 1.15), base = aimAt(p, f.other, 26, 0.3), ang = Math.atan2(base.vx, base.vz);
  for (let i = -1; i <= 1; i++) {
    const a = ang + i * 0.2, vx = Math.sin(a) * 26, vz = Math.cos(a) * 26;
    const mesh = new THREE.Mesh(BLADE_GEO, windMat(0.75)); mesh.rotation.y = a; mesh.rotation.z = i * 0.25;
    addProj({ el: 'viento', kind: 'blade', mesh, owner: f, x: p.x, y: p.y, z: p.z, vx, vy: base.vy * 0.3, vz, speed: 26, dmg: 6, knock: 4, r: 0.7, life: 1.7, wall: 0.7 });
  }
  snd('wind');
}
function castBarrier(f) {
  if (!canCast(f, 'shield')) return;
  setCd(f, 'shield'); pose(f, 'both', 0.55); f.castLock = 0.3; abilityLabel(f, 'BARRERA DE VIENTO');
  const w = fwd(f), mesh = new THREE.Group(), R = 3.4;
  const mk = (rr, o) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, 3.1, 28, 1, true, -0.62, 1.24).translate(0, 1.55, -rr + 0.05),
      new THREE.MeshBasicMaterial({ map: TEX_STRIPES, color: '#eef6ff', transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false }));
    mesh.add(m); return m;
  };
  mk(R, 0.5); mk(R - 0.25, 0.32).position.z = 0.25;
  f.shield = addObstacle({
    kind: 'barrier', el: 'viento', owner: f, mesh, x: f.x + w.x * 2.7, z: f.z + w.z * 2.7, yaw: f.yaw, hw: 2.1, hd: 0.5, h: 3.1, hv: 3.1, riseDur: 0.25, life: 5.5, hp: 4, solid: false, push: true,
    anim: (o) => { if (o.k > 0.3 && Math.random() < 0.6) { const c = Math.cos(o.yaw), s = Math.sin(o.yaw), u = rand(-2, 2); spawnPart({ x: o.x + c * u, y: o.gy + rand(0.3, 2.8), z: o.z - s * u, vx: c * rand(-3, 3), vy: rand(0.5, 2), vz: -s * rand(-3, 3), life: 0.6, s0: 0.5, s1: 1.2, a: 0.5, tex: TEX_SWIRL, color: '#eaf6ff', drag: 1 }); } }
  });
}
const TORN_GEO = shared((() => { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(0.18 + Math.pow(t, 1.7) * 1.75, t * 4.8)); } return new THREE.LatheGeometry(pts, 28, 0, TAU); })());
function castTornado(f) {
  if (!canCast(f, 'ult')) return;
  setCd(f, 'ult'); pose(f, 'raise', 0.7); f.castLock = 0.4; abilityLabel(f, 'TORNADO');
  const w = fwd(f), x = f.x + w.x * 2.4, z = f.z + w.z * 2.4, mesh = new THREE.Group();
  const mk = (s, o) => { const m = new THREE.Mesh(TORN_GEO, new THREE.MeshBasicMaterial({ map: TEX_STRIPES, color: '#eef6ff', transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false })); m.scale.set(s, 1, s); mesh.add(m); return m; };
  const a = mk(1, 0.42), b = mk(0.68, 0.3);
  mesh.position.set(x, heightAt(x, z), z); mesh.scale.setScalar(0.05); scene.add(mesh);
  tornados.push({ mesh, a, b, x, z, t: 0, life: 5.5, speed: 5.4 * (f.ai ? D.spd : 1), owner: f, tickT: 0, dead: false });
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
    if ((tn.dead && fade <= 0) || tn.t >= tn.life) { disposeMesh(tn.mesh); tornados.splice(i, 1); continue; }
    const t = tn.owner.other;
    if (!tn.dead) {
      const dx = t.x - tn.x, dz = t.z - tn.z, d = Math.hypot(dx, dz) || 1;
      const sp = G.state === 'fight' ? tn.speed : 0;
      tn.x += (dx / d) * sp * dt; tn.z += (dz / d) * sp * dt;
      for (const o of obstacles) if (o.owner !== tn.owner && !o.moving && o.cur > 1 && obbPush(o, tn.x, tn.z, 1.0)) { o.hp -= 2; killTornado(tn); break; }
      tn.tickT -= dt;
      if (!tn.dead && d < 1.8 && t.lift < 3.5 && !t.ko && tn.tickT <= 0) {
        tn.tickT = 0.28;
        if (hit(t, 3.2, -dx / d, -dz / d, 2, t.lift < 0.3 ? 5 : 2.5, 0.25, tn.owner, true)) t.hurtT = 0.2;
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

// ---------- esquivas ----------
const DODGE = {
  tierra: (f, d) => { if (dashDodge(f, d, { t: 0.22, v: 17, inv: 0.32 })) { dust(f.x, f.z, 4, 1, 1.1); snd('whoosh'); } },
  fuego: (f, d) => { if (dashDodge(f, d, { t: 0.15, v: 25, inv: 0.3, trail: 'fire' })) { fireBurst(f.x, f.y + 1, f.z, 8, 0.8); snd('fire'); } },
  agua: (f, d) => { if (dashDodge(f, d, { t: 0.25, v: 19, inv: 0.34, trail: 'water' })) { splash(f.x, f.y + 0.3, f.z, 10, 0.9); snd('splash'); } },
  viento: (f, d) => { if (dashDodge(f, d, { t: 0.2, v: 17, inv: 0.35, vy: 7.5, pose: 'swirl', trail: 'wind' })) { windBurst(f.x, f.y + 0.3, f.z, 8, 0.9); snd('whoosh'); } }
};

// ---------- combo: lanzar el propio escudo contra el rival ----------
function throwShield(f) {
  const o = f.shield; f.shield = null;
  const [dx, dz] = towards(f, o.x, o.z), yaw = Math.atan2(dx, dz);
  pose(f, 'both', 0.5); f.castLock = 0.3; snd('whoosh');
  const go = (name, sp, extra) => { abilityLabel(f, name); Object.assign(o, { moving: true, solid: false, burn: false, push: false, yaw, vx: dx * sp, vz: dz * sp, travel: 0, delay: 0.05, t: 0, life: 99, hp: 99, launched: false, hitDone: false }, extra); };
  switch (o.el) {
    case 'tierra': go('¡MURO LANZADO!', 26, { maxTravel: 1.6, dmg: 20, knock: 14, launch: 8, stun: 1 }); break;
    case 'fuego': go('¡OLA DE FUEGO!', 19, { maxTravel: 1.9, dmg: 16, knock: 9, launch: 6, stun: 0.7, pierce: true }); break;
    case 'viento': go('¡EMPUJÓN DE VIENTO!', 25, { maxTravel: 1.5, dmg: 10, knock: 24, launch: 10, stun: 0.6, pierce: true }); break;
    default: {
      // el hielo estalla en esquirlas que salen disparadas
      abilityLabel(f, '¡ESQUIRLAS!');
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      for (let i = -2; i <= 2; i++) {
        const a = yaw + i * 0.13, x = o.x + c * i * 0.8, z = o.z - s * i * 0.8, y = o.gy + 1.6;
        const mesh = new THREE.Mesh(SHARD_GEO, ICE_MAT); mesh.rotation.y = a; mesh.castShadow = true;
        addProj({ el: 'agua', kind: 'shard', mesh, owner: f, x, y, z, vx: Math.sin(a) * 34, vy: 0, vz: Math.cos(a) * 34, speed: 34, homing: 0.7, dmg: 6, knock: 4, r: 0.45, life: 1.6 });
      }
      breakFx(o);
    }
  }
}

const POW = {
  tierra: { atk: castRock, area: castPillar, shield: castWall, ult: castAlud },
  fuego: { atk: castFireball, area: castErupt, shield: castFirewall, ult: castMeteors },
  agua: { atk: castBolt, area: castGeyser, shield: castIce, ult: castWave },
  viento: { atk: castGust, area: castBlades, shield: castBarrier, ult: castTornado }
};
function canThrow(f) { const o = f.shield; return !!o && !o.dead && !o.moving && o.phase === 'up' && o.hp > 0; }
function cast(f, slot, dir) {
  if (G.state !== 'fight' || f.ko || f.stunT > 0) return;
  if (slot === 'shield' && canThrow(f)) return throwShield(f);
  if (slot === 'dodge') return DODGE[f.el](f, dir);
  POW[f.el][slot](f);
}

// ---------- proyectiles ----------
function projFx(p, gone) {
  const blk = gone === 'block';
  switch (p.el) {
    case 'tierra': spawnDebris(p.x, p.y, p.z, 5, 5); dust(p.x, p.z, 3, 0.8, 1, p.y - 0.4); snd('impact'); break;
    case 'fuego': fireBurst(p.x, p.y, p.z, blk ? 12 : 9, 0.9); flash(p.x, p.y, p.z, 4); snd('fire'); break;
    case 'agua':
      if (p.kind === 'shard') { spawnDebris(p.x, p.y, p.z, 3, 4, ICE_MAT); snd('ice'); }
      else { splash(p.x, p.y, p.z, blk ? 14 : 10, 1); snd('splash'); }
      break;
    default: windBurst(p.x, p.y, p.z, blk ? 10 : 6, 0.8); if (blk) snd('thud');
  }
}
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
      if (p.y < heightAt(p.x, p.z) + 0.15) gone = 'ground';
      // los escudos del rival frenan los ataques; el elemento contrario los gasta el doble
      if (!gone) for (const o of obstacles) {
        if (o.owner === p.owner || o.moving || !o.blocks || o.cur < 0.5 || p.y > o.gy + o.cur + 0.25) continue;
        if (obbPush(o, p.x, p.z, p.r)) { o.hp -= p.wall * (WEAK[o.el] === p.el ? 2 : 1); gone = 'block'; break; }
      }
      const t = p.target;
      if (!gone && !t.ko && Math.hypot(t.x - p.x, t.z - p.z) < p.r + 0.42 && p.y > t.y - 0.1 && p.y < t.y + 2.1) {
        const s = Math.hypot(p.vx, p.vz) || 1;
        if (hit(t, p.dmg, p.vx / s, p.vz / s, p.knock, p.up, p.stun, p.owner)) { gone = 'hit'; if (p.basic) p.owner.st.hits++; }
      }
      if (!gone && p.life <= 0) gone = 'air';
      switch (p.kind) {
        case 'gust': p.ring.rotation.x += dt * 9; p.ring.rotation.y += dt * 6; if (Math.random() < 0.7) spawnPart({ x: p.x, y: p.y, z: p.z, life: 0.35, s0: 0.5, s1: 0.9, a: 0.5, tex: TEX_SWIRL, color: '#eaf6ff', drag: 1 }); break;
        case 'blade': p.mesh.rotation.z += dt * 2; break;
        case 'rock': if (Math.random() < 0.25) spawnPart({ x: p.x, y: p.y, z: p.z, life: 0.5, s0: 0.4, s1: 0.9, a: 0.35 }); break;
        case 'fireball': flameTrail(p.x, p.y, p.z, 0.75 * p.mesh.scale.x); p.halo.scale.setScalar(1 + Math.sin(p.t * 40) * 0.12); break;
        case 'bolt':
          p.ring.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz); p.ring.rotation.z += dt * 5;
          if (Math.random() < 0.6) spawnPart({ x: p.x, y: p.y, z: p.z, vx: rand(-1, 1), vy: rand(0, 1.5), vz: rand(-1, 1), life: 0.4, s0: 0.25, s1: 0.4, a: 0.8, tex: TEX_SOFT, color: '#cdefff', grav: 9, drag: 1 });
          break;
        case 'shard': p.mesh.rotation.y = Math.atan2(p.vx, p.vz); if (Math.random() < 0.3) spawnPart({ x: p.x, y: p.y, z: p.z, life: 0.3, s0: 0.2, s1: 0.4, a: 0.6, tex: TEX_SOFT, color: '#e0f7ff' }); break;
      }
    }
    if (p.kind === 'rock') { p.mesh.rotation.x += p.spin[0] * dt; p.mesh.rotation.z += p.spin[1] * dt; }
    p.mesh.position.set(p.x, p.y, p.z);
    if (gone) { projFx(p, gone); disposeMesh(p.mesh); projs.splice(i, 1); }
  }
}

// ---------- daño y combos ----------
// Cada golpe seguido (sin dejar pasar 1,7 s) suma un 10 % de daño, hasta un 40 %. Al rival en el aire, un 20 % más.
const COMBO_T = 1.7;
function comboBonus(f) { return Math.min(0.4, (f.combo - 1) * 0.1); }
function hit(t, dmg, dx, dz, knock, vy, stun, by, tick) {
  if (t.ko || G.state !== 'fight') return false;
  if (t.invT > 0) { if (!t.dodgeShown) { t.dodgeShown = 0.4; worldLabel(t.x, t.y + 2.5, t.z, 'ESQUIVA', 'info', 0.7, 0.5); } return false; }
  let mult = 1;
  if (by && !tick) {
    by.combo = G.clock - by.comboT < COMBO_T ? by.combo + 1 : 1; by.comboT = G.clock;
    mult += comboBonus(by);
    if (t.lift > 0.6) mult *= 1.2;
    if (by.combo >= 2) { snd('combo'); if (by.combo === 3 || by.combo === 5) worldLabel(t.x, t.y + 3.1, t.z, by.combo === 5 ? '¡IMPARABLE!' : '¡COMBO!', 'cb', 0.9, 0.6); }
  } else if (by && G.clock - by.comboT < COMBO_T) by.comboT = G.clock;
  dmg *= mult;
  if (by && by.ai && t.human) dmg *= D.dmg;
  t.st.taken += dmg; if (by) by.st.dealt += dmg;
  t.hp = Math.max(0, t.hp - dmg); t.lagT = 0.45; t.flashT = 0.18; t.hurtT = 0.35;
  t.kx += dx * knock; t.kz += dz * knock;
  if (vy) { t.vy = Math.max(t.vy, vy); if (t.lift <= 0) t.lift = 0.01; }
  if (stun) t.stunT = Math.max(t.stunT, stun);
  t.castLock = 0;
  worldLabel(t.x + rand(-0.35, 0.35), t.y + 2.4, t.z, String(Math.round(dmg)), t.human && G.mode === 1 ? 'dmg me' : 'dmg', 0.85, 1.0);
  if (t.human && G.mode === 1) { G.shake = Math.max(G.shake, 0.32); vibrate(35); } else G.shake = Math.max(G.shake, G.mode === 2 ? 0.18 : 0.14);
  snd('hit');
  if (t.hp <= 0) knockOut(t);
  return true;
}
function knockOut(t) {
  t.ko = true; t.koT = 0; t.kx *= 1.6; t.kz *= 1.6; t.vy = Math.max(t.vy, 6); if (t.lift <= 0) t.lift = 0.01;
  if (t.shield) t.shield.life = Math.min(t.shield.life, t.shield.t + 0.3);
  endRound(t.other);
}

// ---------- física de los luchadores ----------
function stepFighter(f, dt) {
  // las recargas no corren durante la cuenta atrás
  if (G.state === 'fight') for (const k in f.cd) f.cd[k] = Math.max(0, f.cd[k] - dt);
  f.invT = Math.max(0, f.invT - dt); f.stunT = Math.max(0, f.stunT - dt); f.poseT = Math.max(0, f.poseT - dt);
  f.hurtT = Math.max(0, f.hurtT - dt); f.flashT = Math.max(0, f.flashT - dt); f.castLock = Math.max(0, f.castLock - dt); f.chargeT = Math.max(0, f.chargeT - dt);
  if (f.dodgeShown) f.dodgeShown = Math.max(0, f.dodgeShown - dt);
  if (f.ko) f.koT += dt;
  const spd = f.E.spd * (f.ai ? D.spd : 1) * (f.castLock > 0 ? 0.35 : 1);
  let tx = 0, tz = 0;
  if (!f.ko && f.stunT <= 0 && G.state === 'fight') { tx = f.mv.x * spd; tz = f.mv.z * spd; }
  const acc = 1 - Math.exp(-11 * dt); f.vx += (tx - f.vx) * acc; f.vz += (tz - f.vz) * acc;
  if (f.dashT > 0) { f.dashT -= dt; f.vx = f.dx * f.dashV; f.vz = f.dz * f.dashV; }
  if (f.trailT > 0) {
    f.trailT -= dt;
    if (f.trail === 'fire') { for (let i = 0; i < 2; i++) flameTrail(f.x + rand(-0.3, 0.3), f.y + rand(0.3, 1.8), f.z + rand(-0.3, 0.3), 0.7); }
    else if (f.trail === 'water') { if (Math.random() < 0.7) splash(f.x, f.y + 0.2, f.z, 2, 0.7); }
    else if (f.trail === 'wind') { if (Math.random() < 0.5) windBurst(f.x, f.y + 0.6, f.z, 1, 0.7); }
  }
  const kd = Math.exp(-3.2 * dt); f.kx *= kd; f.kz *= kd;
  f.x += (f.vx + f.kx) * dt; f.z += (f.vz + f.kz) * dt;
  if (f.lift > 0 || f.vy > 0) {
    f.vy -= 26 * dt; f.lift += f.vy * dt;
    if (f.lift <= 0) {
      const impact = -f.vy; f.lift = 0; f.vy = 0;
      if (impact > 9) { dust(f.x, f.z, 6, 1.3, 1.4); spawnDebris(f.x, heightAt(f.x, f.z), f.z, 3, 3); snd('thud'); if (f.human) G.shake = Math.max(G.shake, 0.2); }
    }
  }
  for (const o of obstacles) {
    if (o.solid && !o.moving && o.cur > 0.8 && f.lift < o.cur - 0.2) { const h = obbPush(o, f.x, f.z, 0.45); if (h) { f.x += h.nx * h.pen; f.z += h.nz * h.pen; } }
  }
  const r = Math.hypot(f.x, f.z); if (r > LIMIT) { f.x *= LIMIT / r; f.z *= LIMIT / r; }
  if (!f.ko) {
    // en el menú se giran a medias hacia la cámara para que se les vea la cara
    const o = f.other, cp = views[0].camPos, mk = G.state === 'menu' ? 0.62 : 0, want = Math.atan2(lerp(o.x, cp.x, mk) - f.x, lerp(o.z, cp.z, mk) - f.z);
    f.yaw += angDiff(f.yaw, want) * Math.min(1, dt * 10);
  }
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

// ---------- rival automático (sirve para cualquier elemento) ----------
function aiDodge(f, ax, az) {
  let px = -az, pz = ax; if (Math.random() < 0.5) { px = -px; pz = -pz; }
  if (Math.hypot(f.x + px * 4, f.z + pz * 4) > LIMIT - 2) { px = -px; pz = -pz; }
  if (f.cd.dodge > 0) return false;
  DODGE[f.el](f, { x: px, z: pz });
  return true;
}
function aiGuard(f) { if (f.cd.shield > 0 || f.shield) return false; cast(f, 'shield'); f.ai.throwT = rand(0.7, 1.8); return true; }
function stepAI(f, dt) {
  const ai = f.ai, o = f.other;
  if (G.state !== 'fight' || f.ko) { f.mv.x = f.mv.z = 0; return; }
  const dx = o.x - f.x, dz = o.z - f.z, d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d, rx = -fz, rz = fx;
  ai.swT -= dt;
  if (ai.swT <= 0) { ai.dir = Math.random() < 0.5 ? 1 : -1; ai.swT = rand(1.4, 3.4); ai.pref = rand(f.E.pref[0], f.E.pref[1]); ai.pause = Math.random() < 0.2; }
  const radial = d > ai.pref + 3 ? 1 : d < ai.pref - 3 ? -1 : 0;
  let mx = (ai.pause ? 0 : rx * ai.dir * 0.9) + fx * radial, mz = (ai.pause ? 0 : rz * ai.dir * 0.9) + fz * radial;
  const cr = Math.hypot(f.x, f.z); if (cr > LIMIT - 7) { mx -= (f.x / cr) * 1.3; mz -= (f.z / cr) * 1.3; }
  // rodear los escudos del rival que tapan la línea de tiro
  for (const ob of obstacles) if (ob.owner !== f && !ob.moving && ob.cur > 1 && ob.blocks && Math.hypot(ob.x - f.x, ob.z - f.z) < 14) { mx += rx * ai.dir * 0.8; mz += rz * ai.dir * 0.8; }
  const mm = Math.hypot(mx, mz); if (mm > 1) { mx /= mm; mz /= mm; }
  f.mv.x = mx; f.mv.z = mz;

  // reaccionar a lo que viene
  ai.reactT -= dt;
  if (ai.reactT <= 0) {
    ai.reactT = 0.05;
    for (const p of projs) {
      if (p.owner === f || p.stage !== 'fly' || p.seen) continue;
      const px = f.x - p.x, pz = f.z - p.z, pd = Math.hypot(px, pz), sp = Math.hypot(p.vx, p.vz) || 1, closing = (p.vx * px + p.vz * pz) / sp;
      if (closing > 0 && pd / sp < 0.42) {
        p.seen = true;
        if (Math.random() < D.dodge) { if (aiDodge(f, p.vx / sp, p.vz / sp)) break; }
        if (Math.random() < D.dodge * 0.35 && aiGuard(f)) break;
      }
    }
    for (const e of effects) {
      if (e.kind !== 'warn' || e.seen || e.target !== f) continue;
      if (e.t > D.react * 0.6) { e.seen = true; if (Math.random() < D.dodge * 1.15) aiDodge(f, fx, fz); }
    }
    for (const ob of obstacles) {
      if (ob.owner === f || !ob.moving || !ob.launched || ob.seen) continue;
      if (Math.hypot(ob.x - f.x, ob.z - f.z) < 9) {
        ob.seen = true;
        const sp = Math.hypot(ob.vx, ob.vz) || 1;
        if (Math.random() < D.dodge) aiDodge(f, ob.vx / sp, ob.vz / sp);
        else if (Math.random() < D.dodge) aiGuard(f);
      }
    }
  }
  // lanzar el escudo cuando ya está en pie
  if (canThrow(f)) { ai.throwT -= dt; if (ai.throwT <= 0) { if (Math.random() < 0.55 + D.dodge * 0.5 && d < 18) cast(f, 'shield'); else ai.throwT = 9; } }
  // tras esquivar, a veces contesta con el disparo cargado
  if (f.chargeT > 0 && f.chargeT < 0.5 && !(f.cd.atk > 0) && Math.random() < D.dodge * dt * 8) cast(f, 'atk');
  // atacar
  ai.atkT -= dt;
  if (ai.atkT <= 0 && f.stunT <= 0) {
    const r = Math.random(), ready = (k) => !(f.cd[k] > 0);
    if (ready('ult') && r < 0.22 && d > 6) cast(f, 'ult');
    else if (ready('area') && r < 0.5) cast(f, 'area');
    else if (ready('shield') && !f.shield && r < 0.58 && d < 20) aiGuard(f);
    else cast(f, 'atk');
    ai.atkT = rand(0.8, 1.6) * D.cd;
  }
}

// ---------- efectos con tiempo ----------
function updEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) { const e = effects[i]; if (!e.update(dt)) { effects.splice(i, 1); if (e.end) e.end(); } }
}
function clearArena() {
  for (const p of projs) disposeMesh(p.mesh); projs.length = 0;
  for (let i = obstacles.length - 1; i >= 0; i--) removeObstacle(i);
  for (const e of effects) fxClean(e); effects.length = 0;
  for (const tn of tornados) disposeMesh(tn.mesh); tornados.length = 0;
  for (const f of fighters) { f.shield = null; f.combo = 0; f.comboT = -9; f.chargeT = 0; f.trailT = 0; }
  flashI = 0; clearLabels();
}

// ---------- vistas: una por jugador ----------
// En dos jugadores la pantalla se parte. Con el teléfono en vertical, J1 juega abajo y J2 arriba
// con su mitad girada 180°, para que cada uno la vea derecha desde su lado de la mesa.
const views = [0, 1].map((i) => ({
  i, f: fighters[i], cam: new THREE.PerspectiveCamera(56, 1, 0.1, 900), post: null, active: i === 0, rot: false,
  camPos: new THREE.Vector3(0, 8, 24), camLook: new THREE.Vector3(0, 1.2, 0), rect: { x: 0, y: 0, w: innerWidth, h: innerHeight }, vd: makeView(i)
}));
const wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
const two = () => G.mode === 2 && G.state !== 'menu';

// ---------- calidad automática ----------
// niveles: 0 todo; 1 sin oclusión; 2 menos resolución; 3 sin brillo; 4 sin sombras
const HQ = /[?&]hq/.test(location.search);
const PR_STEPS = [PR_MAX, Math.min(PR_MAX, 1.35), Math.min(PR_MAX, 1.15), 1];
let qAvg = 1 / 60, qT = 0, qLvl = !HQ && ((navigator.deviceMemory && navigator.deviceMemory <= 3) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)) ? 1 : 0;
const pr = () => PR_STEPS[Math.min(qLvl, PR_STEPS.length - 1)];
function ensurePost(v) { if (!v.post) { v.post = makeGraphics(renderer, scene, v.cam); v.post.setTier(Math.min(qLvl, 3)); } }
function quality(dt) {
  if (G.state !== 'fight' || HQ) return;
  qAvg = qAvg * 0.95 + dt * 0.05; qT += dt;
  if (qT > 3 && qAvg > 0.03 && qLvl < PR_STEPS.length) {
    qLvl++; qT = 0; qAvg = 1 / 60;
    if (qLvl < PR_STEPS.length) { for (const v of views) if (v.post) v.post.setTier(qLvl); layoutViews(); }
    else { renderer.shadowMap.enabled = false; sunL.castShadow = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
  }
}

function layoutViews() {
  const W = innerWidth, H = innerHeight, split = two(), v0 = views[0], v1 = views[1], dv = $('divider');
  v1.active = split;
  if (!split) { v0.rect = { x: 0, y: 0, w: W, h: H }; v0.rot = false; dv.hidden = true; }
  else if (H > W) {
    const h = Math.round(H / 2);
    v1.rect = { x: 0, y: 0, w: W, h }; v1.rot = true;
    v0.rect = { x: 0, y: h, w: W, h: H - h }; v0.rot = false;
    Object.assign(dv.style, { left: '0', top: (h - 1) + 'px', width: W + 'px', height: '3px' }); dv.hidden = false;
  } else {
    const w = Math.round(W / 2);
    v0.rect = { x: 0, y: 0, w, h: H }; v1.rect = { x: w, y: 0, w: W - w, h: H }; v0.rot = v1.rot = false;
    Object.assign(dv.style, { left: (w - 1) + 'px', top: '0', width: '3px', height: H + 'px' }); dv.hidden = false;
  }
  renderer.setPixelRatio(pr()); renderer.setSize(W, H, false);
  for (const v of views) {
    const r = v.rect, s = v.vd.root.style;
    v.vd.rect = r; v.vd.rot = v.rot;
    s.left = r.x + 'px'; s.top = r.y + 'px'; s.width = r.w + 'px'; s.height = r.h + 'px';
    v.vd.root.classList.toggle('rot', v.rot); v.vd.root.classList.toggle('half', split);
    if (!v.active) continue;
    ensurePost(v); v.post.setSize(r.w, r.h, pr());
    const a = r.w / r.h; v.cam.aspect = a; v.cam.fov = a < 0.8 ? 68 : a < 1.3 ? 62 : 56;
    if (G.state === 'menu' && v.i === 0 && H > W) v.cam.setViewOffset(W, H, 0, H * 0.26, W, H); else v.cam.clearViewOffset();
    v.cam.updateProjectionMatrix();
    applyLayout(v.vd);
  }
  showHUD();
}
function showHUD() {
  const on = G.state !== 'menu' && G.state !== 'over';
  for (const v of views) v.vd.root.hidden = !(v.active && (on || ctl.editing));
  // la línea que separa las dos mitades no debe cruzar las tarjetas de resultado o pausa
  $('divider').hidden = !(two() && on && G.state !== 'paused');
}

// ---------- cámara ----------
function closeUpFor(v) {
  if (G.state === 'countdown' && G.cdT > 2.0) return v.f.other;
  if (G.state === 'roundEnd' && G.endT < 1.9) return me.win ? me : foe.win ? foe : null;
  return null;
}
function updCamera(v, dt) {
  const cam = v.cam, cp = v.camPos, cl = v.camLook, ck = SAVE.cfg.cam || 1, portrait = cam.aspect < 1;
  const cu = G.state === 'menu' ? null : closeUpFor(v);
  if (G.state === 'menu') {
    const a = Math.PI / 2 + Math.sin(G.clock * 0.08) * 0.35, rr = portrait ? 7 : 6;
    wantPos.set(Math.sin(a) * rr, 2.1, Math.cos(a) * rr); wantPos.y = Math.max(wantPos.y, heightAt(wantPos.x, wantPos.z) + 2);
    wantLook.set(0, 1.7, 0);
    cp.lerp(wantPos, 1 - Math.exp(-2 * dt)); cl.lerp(wantLook, 1 - Math.exp(-2 * dt));
  } else if (cu) {
    // primer plano de la cara: el rival al empezar la ronda, el ganador al terminarla
    const f = cu, fw = fwd(f), dist = portrait ? 1.45 : 1.05;
    f.m.head.getWorldPosition(tmpV); const hy = tmpV.y + 0.12;
    wantPos.set(f.x + fw.x * dist + fw.z * 0.35, hy + 0.02, f.z + fw.z * dist - fw.x * 0.35);
    wantPos.y = Math.max(wantPos.y, heightAt(wantPos.x, wantPos.z) + 0.6);
    wantLook.set(f.x, hy - (portrait ? 0.16 : 0.04), f.z);
    const k = G.state === 'countdown' && G.cdT > 2.75 ? 1 : 1 - Math.exp(-4 * dt);
    cp.lerp(wantPos, k); cl.lerp(wantLook, k);
  } else {
    const a = v.f, b = a.other;
    let fx = b.x - a.x, fz = b.z - a.z; const d = Math.hypot(fx, fz) || 1; fx /= d; fz /= d;
    const rx = -fz, rz = fx, half = two();
    const back = portrait ? 7.6 : half ? 6.8 : 6.2, up = portrait ? 3.5 : half ? 3.1 : 2.9, side = portrait ? 0.7 : 1.2;
    const baseY = a.y - a.lift * 0.6;
    wantPos.set(a.x - fx * back - rx * side, baseY + up, a.z - fz * back - rz * side);
    wantPos.y = Math.max(wantPos.y, heightAt(wantPos.x, wantPos.z) + 1.3);
    const lk = portrait ? 0.42 : 0.5;
    wantLook.set(lerp(a.x, b.x, lk), lerp(baseY, b.y, lk) + 1.25, lerp(a.z, b.z, lk));
    cp.lerp(wantPos, 1 - Math.exp(-6 * ck * dt)); cl.lerp(wantLook, 1 - Math.exp(-7 * ck * dt));
  }
  if (G.camFix && v.i === 0) { cp.fromArray(G.camFix, 0); cl.fromArray(G.camFix, 3); }
  cam.position.copy(cp);
  if (G.shake > 0.01) cam.position.add(tmpV.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(G.shake * 0.5));
  cam.lookAt(cl);
  if (v.rot) cam.rotateZ(Math.PI);
}
// sol: sigue al jugador (o al punto medio entre los dos); contraluz: del lado opuesto a cada cámara
function updLights() {
  let fx, fz, half = 20;
  if (G.state === 'menu') { fx = views[0].camLook.x; fz = views[0].camLook.z; }
  else if (two()) { fx = (me.x + foe.x) / 2; fz = (me.z + foe.z) / 2; half = clamp(Math.hypot(me.x - foe.x, me.z - foe.z) / 2 + 9, 20, 46); }
  else { fx = me.x; fz = me.z; }
  const sc = sunL.shadow.camera;
  if (sc.right !== half) { Object.assign(sc, { left: -half, right: half, top: half, bottom: -half }); sc.updateProjectionMatrix(); }
  sunL.target.position.set(fx, 0, fz); sunL.position.set(fx + SUN_DIR.x * 80, SUN_DIR.y * 80, fz + SUN_DIR.z * 80);
}
function rimFor(v) {
  const f = G.state === 'menu' ? null : v.f, x = f ? f.x : v.camLook.x, z = f ? f.z : v.camLook.z;
  tmpV.set(x - v.camPos.x, 0, z - v.camPos.z).normalize();
  rimL.target.position.set(x, 1, z); rimL.position.set(x + tmpV.x * 20, 9, z + tmpV.z * 20);
  rimL.target.updateMatrixWorld(); rimL.updateMatrixWorld();
}

// ---------- HUD ----------
function setBtns(v) {
  const E = v.f.E;
  for (const a of ACTIONS) {
    const b = v.vd.btn[a], ab = E.ab[a];
    b.querySelector('.ic').textContent = ab[1]; b.querySelector('.t').textContent = ab[0];
    b.setAttribute('aria-label', ab[3] || ab[0]);
  }
}
function nameOf(f) {
  const e = f.E.n.toUpperCase();
  if (G.mode === 2) return 'J' + (f.idx + 1) + ' · ' + e;
  return (f.human ? 'TÚ' : 'RIVAL') + ' · ' + e;
}
function setText(vd, key, node, val) { if (vd.cache[key] !== val) { vd.cache[key] = val; node.textContent = val; } }
function setW(vd, key, node, val) { if (vd.cache[key] !== val) { vd.cache[key] = val; node.style.width = val; } }
function setCls(vd, key, node, cls, on) { if (vd.cache[key] !== on) { vd.cache[key] = on; node.classList.toggle(cls, on); } }
function drawHUDStatic(v) {
  const vd = v.vd, a = v.f, b = a.other;
  vd.cache = {};
  vd.me.nm.textContent = nameOf(a); vd.foe.nm.textContent = nameOf(b);
  vd.me.nm.parentNode.dataset.el = a.el; vd.foe.nm.parentNode.dataset.el = b.el;
  vd.me.wins.innerHTML = '<b>' + '●'.repeat(G.wins[a.idx]) + '</b>' + '○'.repeat(Math.max(0, 2 - G.wins[a.idx]));
  vd.foe.wins.innerHTML = '<b>' + '●'.repeat(G.wins[b.idx]) + '</b>' + '○'.repeat(Math.max(0, 2 - G.wins[b.idx]));
  vd.rnd.textContent = 'Ronda ' + G.round;
  setBtns(v);
}
function drawWins() { for (const v of views) if (v.active) drawHUDStatic(v); }
function updHUD() {
  const tm = String(Math.max(0, Math.ceil(G.timer))), warn = G.timer <= 10;
  for (const v of views) {
    if (!v.active) continue;
    const vd = v.vd, a = v.f, b = a.other;
    setW(vd, 'hpA', vd.me.hp, (a.hp / a.maxHp * 100).toFixed(1) + '%');
    setW(vd, 'lagA', vd.me.lag, (a.lag / a.maxHp * 100).toFixed(1) + '%');
    setW(vd, 'hpB', vd.foe.hp, (b.hp / b.maxHp * 100).toFixed(1) + '%');
    setW(vd, 'lagB', vd.foe.lag, (b.lag / b.maxHp * 100).toFixed(1) + '%');
    setCls(vd, 'low', vd.me.bar, 'low', a.hp / a.maxHp < 0.25 && !a.ko);
    setText(vd, 'tm', vd.timer, tm); setCls(vd, 'warn', vd.timer, 'warn', warn);
    const thr = canThrow(a);
    for (const k of ACTIONS) {
      const btn = vd.btn[k], cd = a.cd[k] || 0, st = btn._st || (btn._st = {});
      const pct = cd > 0 ? (cd / a.E.ab[k][2] * 100).toFixed(0) + '%' : '0%', n = cd > 0.95 ? String(Math.ceil(cd)) : '', rdy = cd <= 0 && G.state === 'fight';
      if (st.pct !== pct) { st.pct = pct; btn.style.setProperty('--cd', pct); }
      if (st.n !== n) { st.n = n; btn.querySelector('.n').textContent = n; }
      if (st.rdy !== rdy) { st.rdy = rdy; btn.classList.toggle('rdy', rdy); }
      const special = k === 'shield' ? thr : k === 'atk' ? a.chargeT > 0 : false;
      if (st.sp !== special) { st.sp = special; btn.classList.toggle(k === 'shield' ? 'throw' : 'chg', special); }
    }
    if (thr !== vd.cache.thr) { vd.cache.thr = thr; vd.btn.shield.querySelector('.t').textContent = thr ? '¡LANZAR!' : a.E.ab.shield[0]; }
    const cb = a.combo >= 2 && G.clock - a.comboT < COMBO_T ? 'COMBO ×' + a.combo + ' · +' + Math.round(comboBonus(a) * 100) + '%' : '';
    setText(vd, 'cb', vd.combo, cb); setCls(vd, 'cbOn', vd.combo, 'on', !!cb);
  }
}
const bigTimers = [0, 0];
function big(v, html, ms) {
  const n = v.vd.big; n.innerHTML = html; n.classList.add('on'); clearTimeout(bigTimers[v.i]);
  if (ms) bigTimers[v.i] = setTimeout(() => n.classList.remove('on'), ms);
}
function bigAll(html, ms) { for (const v of views) if (v.active) big(v, html, ms); }
function hideBig() { for (const v of views) { clearTimeout(bigTimers[v.i]); v.vd.big.classList.remove('on'); } }

// ---------- rondas ----------
function placeFighter(f, x, z) {
  Object.assign(f, { x, z, vx: 0, vz: 0, kx: 0, kz: 0, vy: 0, lift: 0, ko: false, koT: 0, invT: 0, stunT: 0, poseT: 0, hurtT: 0, flashT: 0, dashT: 0, castLock: 0, chargeT: 0, trailT: 0, win: false });
  f.cd = {}; f.mv.x = f.mv.z = 0; f.yaw = Math.atan2(-x, -z); f.y = heightAt(x, z);
  f.m.body.rotation.x = 0; f.m.body.position.set(0, 0, 0);
  f.m.root.position.set(f.x, f.y, f.z); f.m.root.rotation.y = f.yaw;
}
function resetRound() {
  clearArena();
  placeFighter(me, 0, 11); placeFighter(foe, 0, -11);
  me.maxHp = 100; foe.maxHp = G.mode === 2 ? 100 : D.hp; me.hp = me.lag = me.maxHp; foe.hp = foe.lag = foe.maxHp;
  me.cd.ult = 3.5; foe.cd.ult = 4;
  foe.ai = G.mode === 1 ? { dir: 1, swT: 0, pref: 15, atkT: 1.3 * D.cd, reactT: 0, pause: false, throwT: 9 } : null;
  G.timer = 99; G.slow = 1;
  for (const v of views) { const f = v.f; v.camPos.set(f.x, f.y + 3.6, f.z + Math.sign(f.z) * 8); v.camLook.set(0, 1.3, 0); }
  drawWins(); updHUD();
}
function startMatch() {
  initAudio();
  G.mode = SAVE.mode === 2 ? 2 : 1;
  D = G.mode === 2 ? DUO : DIFFS[SAVE.diff] || DIFFS.normal;
  const e1 = G.mode === 1 && SAVE.cpuRandom ? pick(ELS) : SAVE.el[1];
  setEls(SAVE.el[0], e1);
  me.human = true; foe.human = G.mode === 2;
  G.round = 1; G.wins = [0, 0];
  for (const f of fighters) f.st = { thrown: 0, hits: 0, dealt: 0, taken: 0 };
  $('menu').hidden = true; $('result').hidden = true; $('pause').hidden = true;
  resetInput();
  startCountdown();
}
function startCountdown() {
  G.state = 'countdown'; G.cdT = 3; G.cdN = 0;
  layoutViews(); resetRound();
  bigAll('Ronda ' + G.round + '<small>' + (G.mode === 2 ? me.E.n + ' contra ' + foe.E.n : D.n) + '</small>', 900);
}
function endRound(winner) {
  if (G.state !== 'fight') return;
  G.state = 'roundEnd'; G.endT = 2.8; winner.win = true;
  G.wins[winner.idx]++;
  drawWins(); snd('ko');
  if (G.mode === 1) { vibrate(winner === me ? 60 : [80, 40, 160]); big(views[0], winner === me ? '¡RONDA GANADA!' : 'RONDA PERDIDA', 2200); }
  else { vibrate(60); for (const v of views) big(v, v.f === winner ? '¡RONDA GANADA!' : 'RONDA PERDIDA', 2200); }
}
function timeUp() {
  const a = me.hp / me.maxHp, b = foe.hp / foe.maxHp;
  if (Math.abs(a - b) < 0.001) { G.state = 'roundEnd'; G.endT = 2.4; bigAll('EMPATE<small>se repite la ronda</small>', 2000); G.round--; return; }
  const loser = a < b ? me : foe; loser.hp = 0; loser.lag = 0; loser.ko = true; loser.koT = 0;
  endRound(loser.other);
}
function afterRound() {
  if (G.wins[0] >= 2 || G.wins[1] >= 2) return endMatch();
  G.round++; startCountdown();
}
function endMatch() {
  G.state = 'over'; hideBig(); showHUD();
  const w = G.wins[0] > G.wins[1] ? me : foe, sc = G.wins[0] + ' – ' + G.wins[1];
  SAVE.played++;
  if (G.mode === 1) {
    const won = w === me;
    if (won) SAVE.wins[SAVE.diff] = (SAVE.wins[SAVE.diff] || 0) + 1;
    $('resT').textContent = won ? '¡VICTORIA!' : 'DERROTA';
    $('resD').textContent = (won ? 'Ganaste ' : 'Perdiste ') + sc + ' · ' + me.E.n + ' contra ' + foe.E.n + ' · ' + D.n;
    const st = me.st;
    $('resS').textContent = 'Daño hecho ' + Math.round(st.dealt) + ' · recibido ' + Math.round(st.taken) + ' · disparos acertados ' + st.hits + '/' + st.thrown;
    $('resR').textContent = recText();
  } else {
    $('resT').textContent = '¡GANA J' + (w.idx + 1) + '!';
    $('resD').textContent = 'J1 (' + me.E.n + ') ' + sc + ' J2 (' + foe.E.n + ')';
    $('resS').textContent = 'Daño hecho · J1 ' + Math.round(me.st.dealt) + ' · J2 ' + Math.round(foe.st.dealt);
    $('resR').textContent = 'Aciertos · J1 ' + me.st.hits + '/' + me.st.thrown + ' · J2 ' + foe.st.hits + '/' + foe.st.thrown;
  }
  store();
  $('result').hidden = false;
}
function toMenu() {
  G.state = 'menu'; clearArena(); hideBig(); resetInput();
  $('pause').hidden = true; $('result').hidden = true; $('menu').hidden = false;
  setEls(SAVE.el[0], SAVE.el[1]); me.human = true; foe.human = false; foe.ai = null;
  placeFighter(me, 0, 1.35); placeFighter(foe, 0, -1.35);
  views[0].camPos.set(innerWidth < innerHeight ? 7 : 6, 2.1, 0); views[0].camLook.set(0, 1.7, 0);
  layoutViews(); refreshMenu();
}
function recText() { return 'Victorias contra la computadora · Fácil ' + SAVE.wins.facil + ' · Normal ' + SAVE.wins.normal + ' · Difícil ' + SAVE.wins.dificil; }
function setPause(on) {
  if (on && (G.state === 'fight' || G.state === 'countdown')) { G.prev = G.state; G.state = 'paused'; $('pause').hidden = false; resetInput(); showHUD(); }
  else if (!on && G.state === 'paused' && $('settings').hidden) { G.state = G.prev; $('pause').hidden = true; showHUD(); }
}

// ---------- menú ----------
function elChip(k, on, click) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'el';
  const E = EL[k] || { n: 'Azar', ic: '🎲', c: '#ffd27a' };
  b.innerHTML = '<i>' + E.ic + '</i>' + E.n; b.style.setProperty('--c', E.c);
  b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', click);
  return b;
}
function refreshMenu() {
  const m2 = SAVE.mode === 2;
  const modes = $('modes'); modes.innerHTML = '';
  for (const [n, t] of [[1, '1 jugador'], [2, '2 jugadores']]) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = t;
    b.setAttribute('aria-pressed', String(SAVE.mode === n));
    b.addEventListener('click', () => { SAVE.mode = n; store(); refreshMenu(); });
    modes.appendChild(b);
  }
  $('l0').textContent = m2 ? 'Jugador 1' : 'Tú'; $('l1').textContent = m2 ? 'Jugador 2' : 'Rival';
  const pickEl = (i, k) => { SAVE.el[i] = k; if (i === 1) SAVE.cpuRandom = false; store(); setEls(SAVE.el[0], SAVE.el[1]); refreshMenu(); };
  for (const i of [0, 1]) {
    const box = $('el' + i); box.innerHTML = '';
    const rnd = i === 1 && !m2 && SAVE.cpuRandom;
    for (const k of ELS) box.appendChild(elChip(k, SAVE.el[i] === k && !rnd, () => pickEl(i, k)));
    if (i === 1 && !m2) box.appendChild(elChip('azar', rnd, () => { SAVE.cpuRandom = true; store(); refreshMenu(); }));
    box.classList.toggle('cpu', i === 1 && !m2);
  }
  $('diffBox').hidden = m2;
  const box = $('diffs'); box.innerHTML = '';
  for (const k of Object.keys(DIFFS)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = DIFFS[k].n;
    b.setAttribute('aria-pressed', String(SAVE.diff === k));
    b.addEventListener('click', () => { SAVE.diff = k; store(); refreshMenu(); });
    box.appendChild(b);
  }
  $('rec').textContent = m2 ? 'Partida en el mismo aparato: pantalla dividida, teclado o mandos' : recText();
  $('sound').textContent = SAVE.sound ? '🔊 Sonido: sí' : '🔇 Sonido: no';
  $('help').innerHTML = helpHTML();
}
$('play').addEventListener('click', startMatch);
$('again').addEventListener('click', startMatch);
$('toMenu').addEventListener('click', toMenu);
$('quit').addEventListener('click', toMenu);
$('resume').addEventListener('click', () => setPause(false));
$('cfgBtn').addEventListener('click', () => { $('menu').hidden = true; openSettings(); });
$('pauseCfg').addEventListener('click', () => { $('pause').hidden = true; openSettings(); });
$('sound').addEventListener('click', () => { SAVE.sound = SAVE.sound ? 0 : 1; store(); refreshMenu(); if (SAVE.sound) initAudio(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) setPause(true); });
window.addEventListener('blur', () => { if (G.mode === 1) setPause(true); });

// ---------- controles ----------
function backFromSettings() {
  if (G.state === 'menu') { $('menu').hidden = false; refreshMenu(); }
  else if (G.state === 'paused') $('pause').hidden = false;
}
initControls({
  onAction: (pi, a) => { const f = fighters[pi]; if (!f.ai && G.state === 'fight') cast(f, a); },
  onPause: () => { if (ctl.editing || !$('settings').hidden) return; if (G.state === 'paused') setPause(false); else setPause(true); },
  active: () => G.state === 'fight' || G.state === 'countdown',
  mode: () => (G.state === 'menu' ? SAVE.mode : G.mode),
  audio: initAudio,
  onSettingsClosed: backFromSettings,
  onEdit: (on) => {
    // para mover los botones se muestra el HUD de la vista principal encima de la escena
    for (const v of views) { v.vd.root.classList.toggle('edit', on); if (on) setBtns(v); }
    showHUD();
  }
});
function readInput(f) {
  const m = moveOf(f.idx), o = f.other;
  let fx = o.x - f.x, fz = o.z - f.z; const d = Math.hypot(fx, fz) || 1; fx /= d; fz /= d;
  f.mv.x = fx * m.y - fz * m.x; f.mv.z = fz * m.y + fx * m.x;
}

// ---------- bucle ----------
window.addEventListener('resize', layoutViews);

function step(dt, rdt) {
  if (G.hold) G.hold();
  G.clock += rdt;
  if (G.state === 'countdown') {
    G.cdT -= rdt; const n = Math.ceil(G.cdT);
    if (G.cdT < 2.1 && n !== G.cdN && n > 0) { G.cdN = n; bigAll(String(n), 700); snd('tick'); }
    if (G.cdT <= 0) { G.state = 'fight'; bigAll('¡LUCHA!', 800); snd('go'); }
  } else if (G.state === 'fight') {
    G.timer -= dt; if (G.timer <= 0) timeUp();
  } else if (G.state === 'roundEnd') {
    G.endT -= rdt; G.slow = G.endT > 1.6 ? 0.35 : 1;
    if (G.endT <= 0.9) { const w = me.win ? me : foe.win ? foe : null; if (w && w.pose !== 'win') pose(w, 'win', 1.2); }
    if (G.endT <= 0) afterRound();
  }
  const live = G.state === 'fight' || G.state === 'countdown';
  for (const f of fighters) { if (f.ai) stepAI(f, dt); else if (live && f.human) readInput(f); else f.mv.x = f.mv.z = 0; }
  stepFighter(me, dt); stepFighter(foe, dt); separate();
  updProjs(dt); updObstacles(dt); updTornados(dt); updEffects(dt); updParts(dt); updDebris(dt);
  G.shake *= Math.exp(-7 * rdt);
  flashI *= Math.exp(-9 * rdt); flashL.intensity = flashI * 6;
  for (const v of views) if (v.active) updCamera(v, rdt);
  updLights(); updLabels(rdt);
  if (G.state !== 'menu') updHUD();
}
function render() {
  const H = innerHeight;
  renderer.shadowMap.needsUpdate = true;
  renderer.setScissorTest(true);
  for (const v of views) {
    if (!v.active) continue;
    const r = v.rect;
    renderer.setViewport(r.x, H - r.y - r.h, r.w, r.h);
    renderer.setScissor(r.x, H - r.y - r.h, r.w, r.h);
    sky.position.copy(v.cam.position); rimFor(v);
    v.post.render();
  }
  renderer.setScissorTest(false);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000; last = now;
  // algunos teléfonos repiten la marca de tiempo: sin tiempo transcurrido no se simula
  if (!(raw > 0)) return;
  const rdt = Math.min(raw, 0.05);
  pollPads();
  if (G.state !== 'paused' && G.state !== 'over') { quality(rdt); step(rdt * G.slow, rdt); }
  windU.value = G.clock;
  render();
}

if (/[?&]debug/.test(location.search)) window.__pyv = { get camera() { return views[0].cam; }, G, D: () => D, me, foe, fighters, views, projs, obstacles, tornados, effects, SAVE, cast, setEls, layoutViews, startMatch };

buildWorld();
toMenu();
requestAnimationFrame(frame);
