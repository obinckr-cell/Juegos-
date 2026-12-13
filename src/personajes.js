// Personajes adultos en estilo de animación 3D, armados con piezas geométricas.
// Las piezas que no se mueven entre sí se juntan en una sola malla por hueso y material, para dibujar poco.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as TX from './texturas.js';

const TAU = Math.PI * 2;
const V2 = (x, y) => new THREE.Vector2(x, y);
const lerp = (a, b, t) => a + (b - a) * t;
function seeded(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

// ---------- juntar piezas ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function tidy(g) {
  if (!g.index) { const n = g.attributes.position.count, idx = new Array(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(idx); }
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.morphAttributes = {};
  return g;
}
class Kit {
  constructor() { this.bins = new Map(); }
  // p: posición, r: rotación (euler), s: escala
  put(bone, geo, mat, p, r, s) {
    _e.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0); _q.setFromEuler(_e);
    _m.compose(_p.set(p[0], p[1], p[2]), _q, s ? _s.set(s[0], s[1], s[2]) : _s.set(1, 1, 1));
    return this.putM(bone, geo, mat, _m);
  }
  putM(bone, geo, mat, m) {
    const g = tidy(geo.clone()); g.applyMatrix4(m);
    const key = bone.id + ':' + mat.id;
    let b = this.bins.get(key); if (!b) { b = { bone, mat, list: [] }; this.bins.set(key, b); }
    b.list.push(g);
  }
  done() {
    for (const b of this.bins.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(b.list, false), b.mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      b.bone.add(mesh);
    }
    this.bins.clear();
  }
}

// ---------- formas ----------
// tubo redondeado y afinado que cuelga desde y=0 hasta y=-len
function taper(rT, rB, len, bulge, seg) {
  const pts = [];
  for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + (i / 5) * (Math.PI / 2); pts.push(V2(Math.max(1e-4, Math.cos(a) * rB), -len + Math.sin(a) * rB)); }
  for (let i = 1; i < 8; i++) { const t = i / 8; pts.push(V2(lerp(rB, rT, t) + (bulge || 0) * Math.sin(t * Math.PI), -len + t * len)); }
  for (let i = 0; i <= 5; i++) { const a = (i / 5) * (Math.PI / 2); pts.push(V2(Math.max(1e-4, Math.cos(a) * rT), Math.sin(a) * rT)); }
  return new THREE.LatheGeometry(pts, seg || 16);
}
// perfil girado: pts = [[radio, y], ...]
function lathe(pts, seg, start, len) { return new THREE.LatheGeometry(pts.map((p) => V2(Math.max(1e-4, p[0]), p[1])), seg || 24, start || 0, len || TAU); }
// anillo con grosor (puño, cinturón, vuelta del pantalón)
function band(r, h, thick, seg) { return lathe([[r, -h / 2], [r + thick, -h / 2 + thick * 0.4], [r + thick, h / 2 - thick * 0.4], [r, h / 2]], seg || 24); }
function rbox(w, h, d, r) { return new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.999); }
const SPH = new THREE.SphereGeometry(1, 24, 16), SPH_LO = new THREE.SphereGeometry(1, 12, 8);
const CAP = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 10);

// mechón de pelo: cono aplanado, más ancho cerca de la base y con la punta curvada
function lockGeo(len, w, bend, flat) {
  const g = new THREE.ConeGeometry(w, len, 10, 6, false);
  g.translate(0, len / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), t = Math.min(1, Math.max(0, y / len)), k = 1 + 0.7 * Math.sin(t * Math.PI) * (1 - t);
    p.setXYZ(i, p.getX(i) * k, y, p.getZ(i) * k * flat + bend * t * t * len);
  }
  g.computeVertexNormals();
  return g;
}
const _n = new THREE.Vector3(), _f = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
// coloca un mechón sobre la esfera del cráneo (th desde arriba, ph alrededor, 0 = frente)
function hairLock(kit, bone, mat, C, R, th, ph, o) {
  _n.set(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph));
  _f.set(o.flow[0], o.flow[1], o.flow[2]).normalize();
  _y.copy(_f).addScaledVector(_n, -_f.dot(_n)).normalize().multiplyScalar(1 - o.lift).addScaledVector(_n, o.lift).normalize();
  _z.copy(_n).addScaledVector(_y, -_n.dot(_y)).normalize();
  _x.crossVectors(_y, _z);
  _m.makeBasis(_x, _y, _z).setPosition(C[0] + _n.x * R * 0.9, C[1] + _n.y * R * 0.9, C[2] + _n.z * R * 0.9);
  kit.putM(bone, lockGeo(o.len, o.w, o.bend, o.flat || 0.5), mat, _m);
}

// ---------- materiales ----------
let TEX = null;
function textures() {
  if (TEX) return TEX;
  TEX = {
    skin: TX.skin(3), fabric: TX.fabric(5, 48), fine: TX.fabric(8, 80, 0.06), denim: TX.denim(7),
    leather: TX.leather(9, true), leatherPlain: TX.leather(10, false), hair: TX.hair(12), metal: TX.metal(14),
    irisBrown: TX.iris(21, '#c58a3a', '#4b2a12'), irisBlue: TX.iris(22, '#bfe2f0', '#3b6f9a'),
    irisAmber: TX.iris(23, '#f3c55e', '#7a3a10'), irisTeal: TX.iris(24, '#b8e2dc', '#2c6670'), knit: TX.fabric(31, 22, 0.16)
  };
  return TEX;
}
function texMat(Cls, t, rep, o) {
  const map = t.map.clone(), nm = t.normalMap.clone();
  map.repeat.set(rep[0], rep[1]); nm.repeat.set(rep[0], rep[1]); map.needsUpdate = nm.needsUpdate = true;
  return new Cls(Object.assign({ map, normalMap: nm, normalScale: new THREE.Vector2(o.ns || 0.6, o.ns || 0.6) }, o.p));
}
function std(t, rep, color, rough, extra) { return texMat(THREE.MeshStandardMaterial, t, rep, { ns: extra && extra.ns, p: Object.assign({ color, roughness: rough }, extra && extra.p) }); }

// ---------- partes de la cara (las que se animan van sueltas) ----------
const MOUTH_IN = new THREE.MeshStandardMaterial({ color: '#3c1210', roughness: 0.9, side: THREE.DoubleSide });
const TEETH = new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.35, side: THREE.DoubleSide });
const TONGUE = new THREE.MeshStandardMaterial({ color: '#b9505a', roughness: 0.6, side: THREE.DoubleSide });
const PUPIL = new THREE.MeshStandardMaterial({ color: '#050403', roughness: 0.1 });
const SHINE = new THREE.MeshBasicMaterial({ color: '#ffffff' });
const LASH = new THREE.MeshStandardMaterial({ color: '#1a120e', roughness: 0.7 });

function single(parent, geo, mat, p, r, s, shadow) {
  const m = new THREE.Mesh(geo, mat); m.position.set(p[0], p[1], p[2]);
  if (r) m.rotation.set(r[0], r[1], r[2]); if (s) m.scale.set(s[0], s[1], s[2]);
  m.castShadow = !!shadow; parent.add(m); return m;
}

// Cabeza esculpida: unión suave de elipsoides (cráneo, mandíbula, pómulos, mentón, cejas), sin pliegues.
// Cada vértice de una esfera se lleva, por su dirección, hasta la superficie de esa unión.
function sculpt(parts, center) {
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  const sdf = (x, y, z) => {
    let d = 1e9;
    for (const e of parts) {
      const px = (x - e.c[0]) / e.r[0], py = (y - e.c[1]) / e.r[1], pz = (z - e.c[2]) / e.r[2];
      const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / e.r[0], py / e.r[1], pz / e.r[2]);
      d = smin(d, k0 * (k0 - 1) / (k1 || 1e-6), e.k || 0.04);
    }
    return d;
  };
  const g = new THREE.SphereGeometry(1, 120, 90), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i), dy = p.getY(i), dz = p.getZ(i);
    let lo = 0, hi = 0.5;
    for (let it = 0; it < 24; it++) { const t = (lo + hi) / 2; if (sdf(center[0] + dx * t, center[1] + dy * t, center[2] + dz * t) < 0) lo = t; else hi = t; }
    p.setXYZ(i, center[0] + dx * lo, center[1] + dy * lo, center[2] + dz * lo);
  }
  g.computeVertexNormals();
  return g;
}
// altura donde empieza el pelo según la zona: frente, sienes, encima de las orejas y nuca
function hairline(ax, z, hl, x) {
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  let t = lerp(hl.nape, hl.front, sm(-0.07, 0.15, z));
  if (ax > 0.13 && z > -0.08 && z < 0.16) t = Math.max(t, hl.side + Math.max(0, z - 0.05) * 1.2);
  return t - Math.abs(ax) * hl.temple * (z > 0.1 ? 1 : 0) - (hl.part ? hl.part * x * (z > 0.05 ? 1 : 0) : 0);
}
// copia de la cabeza recortada por una máscara y separada un poco: barba que sigue la cara
function shell(geo, mask, push) {
  const g = geo.clone(), p = g.attributes.position, n = g.attributes.normal, idx = g.index.array, N = p.count;
  let f = new Float32Array(N);
  for (let i = 0; i < N; i++) f[i] = mask(p.getX(i), p.getY(i), p.getZ(i)) ? 1 : 0;
  // la máscara se suaviza entre vecinos; luego la capa se hunde bajo la piel donde vale poco,
  // así el borde es la línea donde la capa corta la piel y no sigue los escalones de la malla
  for (let it = 0; it < 3; it++) {
    const sum = new Float32Array(N), cnt = new Float32Array(N);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      sum[a] += f[b] + f[c]; sum[b] += f[a] + f[c]; sum[c] += f[a] + f[b];
      cnt[a] += 2; cnt[b] += 2; cnt[c] += 2;
    }
    const nf = new Float32Array(N);
    for (let i = 0; i < N; i++) nf[i] = (f[i] * 2 + sum[i]) / (2 + cnt[i]);
    f = nf;
  }
  const keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    if (Math.max(f[idx[i]], f[idx[i + 1]], f[idx[i + 2]]) > 0.4) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  for (let i = 0; i < N; i++) {
    const t = Math.min(1, Math.max(0, (f[i] - 0.2) / 0.6)), k = push * (t * t * (3 - 2 * t) * 1.6 - 0.6);
    p.setXYZ(i, p.getX(i) + n.getX(i) * k, p.getY(i) + n.getY(i) * k, p.getZ(i) + n.getZ(i) * k);
  }
  g.setIndex(keep);
  g.computeVertexNormals();
  return g;
}

// Cabeza en unidades "grandes" (cráneo de radio 0.23); el grupo se reduce después.
function buildHead(kit, head, d, M) {
  const C = [0, 0.27, 0];
  const parts = [
    { c: C, r: [0.23 * 0.95, 0.23 * 1.04, 0.23] },
    { c: [0, 0.16, d.jawZ], r: [0.19 * d.jaw[0], 0.19 * d.jaw[1], 0.19 * d.jaw[2]], k: 0.06 },
    { c: [0.112, d.cheekY, 0.118], r: [0.068, 0.045, 0.05], k: 0.05 }, { c: [-0.112, d.cheekY, 0.118], r: [0.068, 0.045, 0.05], k: 0.05 },
    { c: [0, d.chin[0], d.chin[1]], r: d.chin.slice(2), k: 0.05 }
  ];
  if (d.ridge) parts.push({ c: [0, 0.356, 0.19], r: [0.125, 0.032, 0.032], k: 0.035 });
  const headGeo = sculpt(parts, [0, 0.22, 0.02]);
  kit.put(head, headGeo, M.skin, [0, 0, 0]);
  if (d.beard) kit.put(head, shell(headGeo, d.beard, d.beardPush || 0.008), d.beardMat || M.hair, [0, 0, 0]);
  // casco de pelo pegado a la cabeza, con la línea donde nace el pelo
  kit.put(head, shell(headGeo, (x, y, z) => y > hairline(Math.abs(x), z, d.hl, x), 0.014), M.hair, [0, 0, 0]);
  for (const s of [1, -1]) {
    kit.put(head, SPH, M.skin, [0.215 * s, 0.255, -0.01], null, [0.028, 0.062, 0.046]);  // orejas
    kit.put(head, SPH, M.warm, [0.228 * s, 0.255, 0.0], null, [0.012, 0.038, 0.028]);
  }
  // nariz: puente, punta y aletas
  const nz = d.nose;
  kit.put(head, CAP(0.03 * nz, 0.07), M.skin, [0, 0.262, 0.214], [0.38, 0, 0], [1, 1, 0.9]);
  kit.put(head, SPH, M.warm, [0, 0.205, 0.236], null, [0.05 * nz, 0.046 * nz, 0.046 * nz]);
  for (const s of [1, -1]) kit.put(head, SPH, M.warm, [0.034 * nz * s, 0.19, 0.218], null, [0.028 * nz, 0.024 * nz, 0.026 * nz]);

  // ojos
  const er = d.er, irisGeo = new THREE.SphereGeometry(er * 0.58, 28, 12).rotateX(Math.PI / 2);
  const irisMat = new THREE.MeshStandardMaterial({ map: d.iris.map, normalMap: d.iris.normalMap, roughness: 0.25 });
  const eyeW = new THREE.MeshPhysicalMaterial({ color: '#f7f3ec', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#2a2724' });
  const eye = (s) => {
    const g = new THREE.Group(); g.position.set(d.eyeX * s, 0.3, d.eyeZ); head.add(g);
    single(g, new THREE.SphereGeometry(er, 24, 16), eyeW, [0, 0, 0]);
    const look = new THREE.Group(); g.add(look);
    single(look, irisGeo, irisMat, [0, 0, er * 0.77], null, [1, 1, 0.5]);
    single(look, new THREE.SphereGeometry(er * 0.3, 14, 8), PUPIL, [0, 0, er * 1.03], null, [1, 1, 0.4]);
    single(look, new THREE.SphereGeometry(er * 0.1, 8, 6), SHINE, [er * (0.2 * s + 0.08), er * 0.24, er * 1.06]);
    const up = single(g, new THREE.SphereGeometry(er * 1.19, 24, 10, 0, TAU, 0, Math.PI / 2), M.skin, [0, 0, 0]);
    // el párpado de abajo se sombrea como la mejilla (si no, parece una ojera)
    const loGeo = new THREE.SphereGeometry(er * 1.17, 24, 10, 0, TAU, Math.PI / 2, Math.PI / 2), ln = loGeo.attributes.normal;
    for (let i = 0; i < ln.count; i++) _n.set(ln.getX(i) * 0.45, ln.getY(i) * 0.45 + 0.3, ln.getZ(i) * 0.45 + 0.9).normalize(), ln.setXYZ(i, _n.x, _n.y, _n.z);
    const lo = single(g, loGeo, M.skin, [0, 0, 0]);
    // línea de pestañas en el borde del párpado (se mueve con él)
    single(up, new THREE.TorusGeometry(er * 1.19, er * d.lash, 5, 24, Math.PI).rotateX(Math.PI / 2), LASH, [0, 0, 0]);
    if (d.lashFlick) for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 - s * (0.95 + i * 0.2);
      single(up, new THREE.ConeGeometry(er * 0.07, er * 0.38, 5), LASH, [Math.cos(a) * er * 1.22, er * 0.05, Math.sin(a) * er * 1.22], [0.5, 0, -s * (0.6 + i * 0.25)]);
    }
    const brow = new THREE.Group(); brow.position.set(d.eyeX * s, d.browY, 0.205); brow.rotation.x = -0.45; head.add(brow);
    // ceja arqueada: un trozo de toro con el centro del arco arriba
    const bg = new THREE.TorusGeometry(0.1, d.browR, 6, 18, 0.85).rotateZ(Math.PI / 2 - 0.425).translate(0, -0.1 + d.browR * 0.2, 0);
    single(brow, bg, M.brow, [0, 0, 0], [0, 0, s * 0.1], [1, d.arch, 0.7]);
    return { g, look, up, lo, brow, s, by: d.browY };
  };
  const eyeL = eye(1), eyeR = eye(-1);

  // boca: figuras planas que se rehacen cuando cambia la expresión
  const mouth = new THREE.Group(); mouth.position.set(0, 0.13, d.mouthZ); mouth.rotation.x = 0.18; head.add(mouth);
  const mLip = single(mouth, new THREE.BufferGeometry(), M.lip, [0, 0, -0.002]);
  const mIn = single(mouth, new THREE.BufferGeometry(), MOUTH_IN, [0, 0, 0]);
  const mTeeth = single(mouth, new THREE.BufferGeometry(), TEETH, [0, 0, 0.002]);
  const mTongue = single(mouth, new THREE.CircleGeometry(1, 16), TONGUE, [0, 0, 0.001]);
  return { C, geo: headGeo, face: { eyeL, eyeR, mouth, mIn, mTeeth, mTongue, mLip, key: '' } };
}

// mano: abierta y cerrada, cada una en su grupo; se muestra una u otra
function buildHand(kit, hand, M, s, k) {
  const open = new THREE.Group(), fist = new THREE.Group(); hand.add(open, fist);
  for (const g of [open, fist]) kit.put(g, rbox(0.034 * k, 0.085 * k, 0.078 * k, 0.016 * k), M.skin, [0, -0.05 * k, 0]);
  for (let i = 0; i < 4; i++) {
    const z = (-0.027 + i * 0.018) * k, len = (i === 1 || i === 2 ? 0.05 : 0.042) * k;
    kit.put(open, CAP(0.0105 * k, len), M.skin, [-s * 0.004 * k, -0.1 * k - len / 2, z], [0, 0, -s * 0.18]);
  }
  kit.put(open, CAP(0.012 * k, 0.04 * k), M.skin, [-s * 0.012 * k, -0.06 * k, 0.045 * k], [-0.6, 0, -s * 0.3]);
  kit.put(fist, rbox(0.05 * k, 0.045 * k, 0.08 * k, 0.018 * k), M.skin, [-s * 0.01 * k, -0.105 * k, 0]);
  // pulgar cruzado por delante de los dedos doblados
  kit.put(fist, CAP(0.0125 * k, 0.036 * k), M.skin, [-s * 0.03 * k, -0.098 * k, 0.014 * k], [Math.PI / 2 - 0.25, 0, 0]);
  for (let i = 0; i < 4; i++) kit.put(fist, SPH, M.skin, [s * 0.004 * k, -0.127 * k, (-0.027 + i * 0.018) * k], null, [0.019 * k, 0.012 * k, 0.0095 * k]);
  return { open, fist };
}

// ---------- esqueleto común ----------
function skeleton(d) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const hips = new THREE.Group(); hips.position.y = 1.0; body.add(hips);
  const torso = new THREE.Group(); torso.position.y = 0.05; hips.add(torso);
  const neck = new THREE.Group(); neck.position.y = 0.58; torso.add(neck);
  const head = new THREE.Group(); head.position.y = 0.085; head.scale.setScalar(0.72); neck.add(head);
  const arm = (s) => {
    const sh = new THREE.Group(); sh.position.set(d.shoulder * s, 0.49, 0); torso.add(sh);
    const el = new THREE.Group(); el.position.y = -0.3; sh.add(el);
    const hand = new THREE.Group(); hand.position.y = -0.26; el.add(hand);
    return { sh, el, hand };
  };
  const leg = (s) => {
    const hp = new THREE.Group(); hp.position.set(d.hipW * s, -0.02, 0); hips.add(hp);
    const kn = new THREE.Group(); kn.position.y = -0.44; hp.add(kn);
    const ft = new THREE.Group(); ft.position.y = -0.42; kn.add(ft);
    return { hp, kn, ft };
  };
  return { root, body, hips, torso, neck, head, armL: arm(1), armR: arm(-1), legL: leg(1), legR: leg(-1) };
}

// ---------- Tierra: minero de las montañas ----------
function buildEarth(alt) {
  const T = textures(), sk = skeleton({ shoulder: 0.25, hipW: 0.115 }), kit = new Kit();
  const M = {
    skin: texMat(THREE.MeshPhysicalMaterial, T.skin, [2, 2], { ns: 0.35, p: { color: '#c98962', roughness: 0.52, sheen: 0.35, sheenColor: new THREE.Color('#ff9478'), sheenRoughness: 0.6 } }),
    warm: new THREE.MeshPhysicalMaterial({ color: '#c47e5e', roughness: 0.5, sheen: 0.3, sheenColor: new THREE.Color('#ff8a70') }),
    shirt: std(T.fabric, [5, 5], alt ? '#55703c' : '#b6582c', 0.92, { ns: 0.35 }),
    shirtDk: std(T.fabric, [5, 2], alt ? '#40562c' : '#8f4421', 0.95),
    vest: std(T.leather, [2, 1], alt ? '#3d2c24' : '#7a4a2a', 0.55, { ns: 0.45, p: { side: THREE.DoubleSide } }),
    vestPanel: std(T.leather, [1, 1], alt ? '#33251e' : '#6a3e22', 0.6, { ns: 0.5 }),
    belt: std(T.leather, [6, 1], '#3b2415', 0.5, { ns: 0.8 }),
    denim: std(T.denim, [3, 3], '#566e90', 0.88, { ns: 0.8 }),
    denimLt: std(T.denim, [3, 1], '#8197b4', 0.9, { ns: 0.8 }),
    boot: std(T.leather, [1, 1], '#7b4a27', 0.5, { ns: 1 }),
    sole: new THREE.MeshStandardMaterial({ color: '#241a14', roughness: 0.85 }),
    lace: std(T.fine, [2, 2], '#d9c8a4', 0.9),
    brass: std(T.metal, [1, 1], '#c09448', 0.32, { p: { metalness: 0.9 } }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#16343a', roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02 }),
    strap: std(T.leatherPlain, [8, 1], '#4a2e1b', 0.55),
    wrap: std(T.fine, [3, 3], '#d6c5a0', 0.95),
    hair: std(T.hair, [1, 1], '#4b2f1d', 0.5, { ns: 0.9 }),
    lip: new THREE.MeshStandardMaterial({ color: '#9b5648', roughness: 0.55, side: THREE.DoubleSide })
  };
  M.brow = M.hair;
  const { torso, hips, neck, head } = sk;

  // torso: camisa, chaleco abierto adelante, bolsillos, correa cruzada
  const chest = [[0.0, -0.02], [0.165, 0], [0.172, 0.12], [0.195, 0.3], [0.19, 0.44], [0.15, 0.52], [0.085, 0.585], [0, 0.6]];
  kit.put(torso, lathe(chest, 28), M.shirt, [0, 0, 0], null, [1.28, 1, 0.8]);
  kit.put(torso, lathe(chest.slice(1, 6).map((p) => [p[0] + 0.017, p[1]]), 28, 0.42, TAU - 0.84), M.vest, [0, 0, 0], null, [1.28, 1, 0.8]);
  for (const s of [1, -1]) {
    kit.put(torso, rbox(0.035, 0.36, 0.018, 0.008), M.vest, [0.075 * s, 0.31, 0.155], [-0.1, s * 0.5, s * -0.12]);          // solapas
    kit.put(torso, rbox(0.1, 0.095, 0.022, 0.01), M.vestPanel, [0.13 * s, 0.27, 0.142], [0, s * 0.55, 0]);                // bolsillo
    kit.put(torso, rbox(0.106, 0.036, 0.026, 0.01), M.vest, [0.131 * s, 0.315, 0.146], [0.15, s * 0.55, 0]);                // tapa
    kit.put(torso, SPH_LO, M.brass, [0.133 * s, 0.305, 0.162], null, [0.011, 0.011, 0.008]);
    kit.put(torso, rbox(0.085, 0.075, 0.022, 0.01), M.vestPanel, [0.15 * s, 0.1, 0.115], [0, s * 0.62, 0]);
    kit.put(torso, rbox(0.06, 0.11, 0.02, 0.008), M.shirtDk, [0.07 * s, 0.54, 0.085], [-0.55, s * 0.45, s * 0.5]);         // cuello de la camisa
  }
  const strapCurve = new THREE.CatmullRomCurve3([
    [0.2, 0.52, 0.07], [0.08, 0.38, 0.178], [-0.1, 0.2, 0.178], [-0.245, 0.05, 0.1], [-0.255, 0.02, -0.08], [-0.08, 0.2, -0.175], [0.14, 0.42, -0.145], [0.225, 0.55, -0.02]
  ].map((p) => new THREE.Vector3(p[0], p[1], p[2])), true);
  kit.put(torso, new THREE.TubeGeometry(strapCurve, 48, 0.016, 6, true), M.strap, [0, 0, 0], null, [1, 1, 1]);
  kit.put(torso, rbox(0.04, 0.032, 0.012, 0.005), M.brass, [-0.01, 0.29, 0.175], [0, 0, 0.7]);

  // cinturón, hebilla y bolsa en la cadera
  kit.put(hips, band(0.19, 0.06, 0.012, 28), M.belt, [0, 0.055, 0], null, [1.26, 1, 0.82]);
  kit.put(hips, rbox(0.075, 0.06, 0.016, 0.008), M.brass, [0, 0.055, 0.163]);
  kit.put(hips, rbox(0.05, 0.035, 0.02, 0.006), M.belt, [0, 0.055, 0.166]);
  for (const x of [-0.14, 0.14, -0.22, 0.22]) kit.put(hips, rbox(0.016, 0.07, 0.01, 0.004), M.denim, [x, 0.055, 0.135 - Math.abs(x) * 0.25], [0, x * 2.6, 0]);
  kit.put(hips, rbox(0.1, 0.13, 0.06, 0.02), M.vestPanel, [-0.235, -0.03, 0.05], [0, -1.1, 0]);
  kit.put(hips, rbox(0.106, 0.05, 0.066, 0.018), M.boot, [-0.236, 0.02, 0.052], [0.1, -1.1, 0]);
  kit.put(hips, SPH_LO, M.brass, [-0.207, 0.0, 0.085], null, [0.012, 0.012, 0.012]);
  kit.put(hips, lathe([[0.0, -0.2], [0.12, -0.17], [0.165, -0.08], [0.185, 0.02], [0.18, 0.08], [0, 0.085]], 28), M.denim, [0, 0, 0], null, [1.25, 1, 0.82]);
  for (const s of [1, -1]) kit.put(hips, rbox(0.085, 0.09, 0.012, 0.01), M.denim, [0.1 * s, -0.04, -0.142], [0, s * 0.35, 0]);

  // cuello y cabeza
  kit.put(neck, taper(0.072, 0.078, 0.14, 0, 16), M.skin, [0, 0.1, 0]);
  const beard = (x, y, z) => {
    const ax = Math.abs(x);
    if (z < -0.03) return false;
    if (y < 0.1 + Math.max(0, ax - 0.07) * 1.1 && !(ax < 0.075 && y > 0.085)) return true;   // mentón y mandíbula
    return ax > 0.165 && y < 0.27 && y > 0.06 && z < 0.07;                                       // patillas
  };
  const hd = buildHead(kit, head, { beard, arch: 0.8, hl: { front: 0.4, side: 0.31, nape: 0.13, temple: -0.25 }, cheekY: 0.205, chin: [0.055, 0.15, 0.075, 0.05, 0.05], jaw: [1.08, 0.96, 1], jawZ: 0.045, nose: 0.78, ridge: true, er: 0.05, eyeX: 0.09, eyeZ: 0.19, browY: 0.383, browR: 0.019, lash: 0.07, iris: T.irisBrown, mouthZ: 0.24 }, M);
  // pelo revuelto en mechones
  const r = seeded(41), C = [0, 0.285, -0.012], R = 0.236;
  for (let i = 0; i < 24; i++) hairLock(kit, head, M.hair, C, R, 0.1 + r() * 0.9, (r() - 0.5) * 5.2, { flow: [(r() - 0.5) * 0.8, 0.05, -1], lift: 0.1, len: 0.2 + r() * 0.09, w: 0.075 + r() * 0.03, bend: 0.12, flat: 0.45 });
  for (let i = 0; i < 7; i++) { const sg = i % 2 ? 1 : -1; hairLock(kit, head, M.hair, C, R, 0.6 + r() * 0.22, sg * (0.1 + r() * 0.6), { flow: [sg * 0.9, -0.45, 0.45], lift: 0.12, len: 0.15 + r() * 0.05, w: 0.065, bend: 0.12, flat: 0.45 }); }
  for (let i = 0; i < 10; i++) { const sg = i % 2 ? 1 : -1; hairLock(kit, head, M.hair, C, R, 1.05 + r() * 0.45, sg * (1.35 + r() * 0.9), { flow: [0, -1, -0.6], lift: 0.12, len: 0.12 + r() * 0.06, w: 0.055, bend: 0.15, flat: 0.5 }); }
  for (let i = 0; i < 8; i++) hairLock(kit, head, M.hair, C, R * 1.02, 1.25 + r() * 0.6, Math.PI + (r() - 0.5) * 2, { flow: [0, -1, -0.2], lift: 0.04, len: 0.15 + r() * 0.06, w: 0.07, bend: -0.15, flat: 0.45 });
  // gafas de minero sobre el pelo
  kit.put(head, new THREE.TorusGeometry(0.245, 0.017, 6, 48).rotateX(Math.PI / 2), M.strap, [0, 0.33, -0.02], [-0.45, 0, 0]);
  const gog = new THREE.Group(); gog.position.set(0, 0.44, 0.2); gog.rotation.x = -0.75; head.add(gog);
  for (const s of [1, -1]) {
    kit.put(gog, new THREE.CylinderGeometry(0.062, 0.068, 0.055, 24).rotateX(Math.PI / 2), M.brass, [0.072 * s, 0, 0]);
    kit.put(gog, new THREE.CylinderGeometry(0.05, 0.05, 0.058, 24).rotateX(Math.PI / 2), M.glass, [0.072 * s, 0, 0.002]);
    kit.put(gog, new THREE.TorusGeometry(0.058, 0.009, 6, 24), M.brass, [0.072 * s, 0, 0.03]);
    kit.put(gog, new THREE.CylinderGeometry(0.07, 0.074, 0.03, 20).rotateX(Math.PI / 2), M.strap, [0.072 * s, 0, -0.035]);
  }
  kit.put(gog, CAP(0.012, 0.03), M.brass, [0, 0.005, 0.01], [0, 0, Math.PI / 2]);

  // brazos: manga arremangada, antebrazo con brazal de cuero
  for (const A of [sk.armL, sk.armR]) {
    const s = A === sk.armL ? 1 : -1;
    kit.put(A.sh, SPH, M.shirt, [0, -0.01, 0], null, [0.08, 0.078, 0.078]);
    kit.put(A.sh, taper(0.074, 0.066, 0.25, 0.006), M.shirt, [0, -0.02, 0]);
    kit.put(A.sh, band(0.064, 0.06, 0.015), M.shirtDk, [0, -0.255, 0]);
    kit.put(A.el, taper(0.06, 0.044, 0.22, 0.01), M.skin, [0, 0, 0]);
    kit.put(A.el, lathe([[0.053, -0.21], [0.058, -0.2], [0.063, -0.11], [0.058, -0.1]], 20), M.boot, [0, 0, 0]);
    for (const y of [-0.13, -0.185]) kit.put(A.el, band(0.059, 0.012, 0.004, 20), M.strap, [0, y, 0]);
    kit.put(A.el, rbox(0.012, 0.016, 0.016, 0.003), M.brass, [s * 0.062, -0.13, 0.01]);
    A.hands = buildHand(kit, A.hand, M, s, 1.12);
  }
  // piernas: mezclilla con vuelta y botas de suela gruesa
  for (const L of [sk.legL, sk.legR]) {
    kit.put(L.hp, taper(0.102, 0.08, 0.42, 0.012), M.denim, [0, 0, 0]);
    kit.put(L.kn, taper(0.08, 0.072, 0.33, 0.008), M.denim, [0, 0, 0]);
    kit.put(L.kn, band(0.08, 0.065, 0.016), M.denimLt, [0, -0.3, 0]);
    kit.put(L.ft, lathe([[0.072, -0.03], [0.074, 0.06], [0.07, 0.14], [0.066, 0.16]], 20), M.boot, [0, 0, 0]);
    kit.put(L.ft, rbox(0.12, 0.085, 0.22, 0.04), M.boot, [0, -0.045, 0.045]);
    kit.put(L.ft, SPH, M.boot, [0, -0.05, 0.13], null, [0.062, 0.05, 0.07]);
    kit.put(L.ft, rbox(0.135, 0.035, 0.27, 0.015), M.sole, [0, -0.092, 0.05]);
    kit.put(L.ft, rbox(0.055, 0.09, 0.03, 0.012), M.boot, [0, 0.03, 0.075], [-0.25, 0, 0]);
    for (let i = 0; i < 4; i++) for (const s of [1, -1]) kit.put(L.ft, rbox(0.05, 0.007, 0.007, 0.003), M.lace, [0, -0.005 + i * 0.035, 0.083 - i * 0.006], [0, 0, s * 0.45]);
  }
  kit.done();
  return Object.assign(sk, { face: hd.face, hand: 'fist', armOut: 0.24, mats: [M.skin, M.warm, M.shirt, M.shirtDk, M.vest, M.vestPanel, M.denim, M.denimLt, M.boot, M.hair, M.belt, M.wrap] });
}

// ---------- Viento: monje del viento, con trenza y bufanda ----------
function buildAir(alt) {
  const T = textures(), sk = skeleton({ shoulder: 0.205, hipW: 0.1 }), kit = new Kit();
  const M = {
    skin: texMat(THREE.MeshPhysicalMaterial, T.skin, [2, 2], { ns: 0.3, p: { color: '#e3b08d', roughness: 0.5, sheen: 0.35, sheenColor: new THREE.Color('#ffa08a'), sheenRoughness: 0.6 } }),
    warm: new THREE.MeshPhysicalMaterial({ color: '#dda386', roughness: 0.5, sheen: 0.3, sheenColor: new THREE.Color('#ff9a85') }),
    tunic: std(T.fabric, [6, 6], alt ? '#3a3f4c' : '#e9eff4', 0.9),
    trim: std(T.fabric, [6, 1], alt ? '#d6a446' : '#2f78ad', 0.85),
    sash: std(T.fine, [4, 2], alt ? '#b8862f' : '#25628f', 0.8),
    pants: std(T.fabric, [4, 4], '#7d8ea6', 0.92),
    wrap: std(T.fine, [3, 6], '#efe7d8', 0.95),
    boot: std(T.leather, [1, 1], '#b89670', 0.6, { ns: 0.8 }),
    sole: new THREE.MeshStandardMaterial({ color: '#4a3a2c', roughness: 0.85 }),
    bracer: std(T.leather, [1, 1], '#8a6440', 0.55, { ns: 0.9 }),
    scarf: std(T.fine, [2, 4], alt ? '#e7bd54' : '#59b0e3', 0.8, { p: { side: THREE.DoubleSide } }),
    hair: std(T.hair, [1, 1], '#2c2527', 0.42, { ns: 0.9 }),
    silver: std(T.metal, [1, 1], '#d9dde2', 0.25, { p: { metalness: 1 } }),
    lip: new THREE.MeshStandardMaterial({ color: '#b65660', roughness: 0.45, side: THREE.DoubleSide })
  };
  M.brow = M.hair;
  const { torso, hips, neck, head } = sk;

  // túnica cruzada con ribete, faja ancha con nudo
  const chest = [[0.0, -0.02], [0.135, 0], [0.14, 0.12], [0.168, 0.28], [0.162, 0.4], [0.125, 0.51], [0.075, 0.575], [0, 0.59]];
  kit.put(torso, lathe(chest, 28), M.tunic, [0, 0, 0], null, [1.2, 1, 0.86]);
  const coll = (s) => new THREE.CatmullRomCurve3([[0.07 * s, 0.57, -0.02], [0.08 * s, 0.53, 0.07], [0.02 * s, 0.42, 0.135], [-0.07 * s, 0.24, 0.135], [-0.14 * s, 0.1, 0.1]].map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  kit.put(torso, new THREE.TubeGeometry(coll(1), 24, 0.016, 6), M.trim, [0, 0, 0], null, [1, 1, 1.0]);
  kit.put(torso, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coll(-1).points.slice(0, 3)), 12, 0.016, 6), M.trim, [0, 0, 0], null, [1, 1, 1.0]);
  kit.put(hips, band(0.165, 0.13, 0.014, 28), M.sash, [0, 0.07, 0], null, [1.2, 1, 0.84]);
  kit.put(hips, SPH, M.sash, [0.1, 0.07, 0.135], null, [0.04, 0.035, 0.03]);
  kit.put(hips, lathe([[0.0, -0.18], [0.11, -0.16], [0.15, -0.07], [0.165, 0.02], [0.16, 0.08], [0, 0.085]], 28), M.pants, [0, 0, 0], null, [1.18, 1, 0.84]);
  // faldones delante y atrás: se mueven con las piernas
  const flapGeo = lathe([[0.17, 0.02], [0.2, -0.12], [0.235, -0.26], [0.26, -0.36]], 16, -0.85, 1.7);
  const flapF = new THREE.Group(), flapB = new THREE.Group(); flapF.position.set(0, 0.02, 0); flapB.position.set(0, 0.02, 0); hips.add(flapF, flapB);
  const tunicDS = M.tunic.clone(); tunicDS.side = THREE.DoubleSide;
  kit.put(flapF, flapGeo, tunicDS, [0, 0, 0], null, [1.15, 1, 0.85]);
  kit.put(flapB, flapGeo, tunicDS, [0, 0, 0], [0, Math.PI, 0], [1.15, 1, 0.85]);
  kit.put(flapF, lathe([[0.265, -0.375], [0.262, -0.355]], 16, -0.85, 1.7), M.trim, [0, 0, 0], null, [1.15, 1, 0.85]);
  kit.put(flapB, lathe([[0.265, -0.375], [0.262, -0.355]], 16, Math.PI - 0.85, 1.7), M.trim, [0, 0, 0], null, [1.15, 1, 0.85]);
  // puntas de la faja colgando (se mecen)
  const tails = [];
  for (const s of [1, -1]) {
    const t = new THREE.Group(); t.position.set(0.1 + s * 0.012, 0.04, 0.14); hips.add(t);
    kit.put(t, rbox(0.035, 0.2, 0.008, 0.004), M.sash, [0, -0.1, 0], [0, 0, s * 0.08]);
    tails.push(t);
  }

  // cuello, bufanda y cabeza
  kit.put(neck, taper(0.058, 0.064, 0.14, 0, 16), M.skin, [0, 0.1, 0]);
  kit.put(neck, band(0.066, 0.075, 0.026, 28), M.scarf, [0, -0.005, 0.004], [0.18, 0, 0], [1.15, 1, 1.05]);
  kit.put(neck, band(0.07, 0.05, 0.022, 28), M.scarf, [0, 0.045, -0.004], [-0.12, 0, 0.12], [1.1, 1, 1.05]);
  const scarf = []; let par = neck;
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group(); g.position.set(i ? 0 : -0.06, i ? -0.11 : 0.0, i ? 0 : -0.07); par.add(g);
    kit.put(g, rbox(0.075 - i * 0.004, 0.12, 0.012, 0.005), M.scarf, [0, -0.055, 0]);
    scarf.push(g); par = g;
  }
  const hd = buildHead(kit, head, { hl: { front: 0.46, side: 0.3, nape: 0.12, temple: 0.3, part: 0.35 }, arch: 1.4, cheekY: 0.215, chin: [0.05, 0.165, 0.045, 0.042, 0.042], jaw: [0.92, 0.92, 0.97], jawZ: 0.04, nose: 0.62, ridge: false, er: 0.056, eyeX: 0.088, eyeZ: 0.185, browY: 0.39, browR: 0.012, lash: 0.11, lashFlick: true, iris: T.irisBlue, mouthZ: 0.228 }, M);
  for (const s of [1, -1]) kit.put(head, new THREE.TorusGeometry(0.018, 0.004, 6, 16), M.silver, [0.222 * s, 0.19, 0.005], [0, Math.PI / 2, 0]);
  // pelo recogido hacia atrás, flequillo de lado y trenza
  const r = seeded(77), C = [0, 0.285, -0.012], R = 0.233;
  for (let i = 0; i < 16; i++) hairLock(kit, head, M.hair, C, R * 1.02, 0.35 + r() * 0.7, (r() - 0.5) * 4.0, { flow: [0, -0.35, -1], lift: 0, len: 0.2 + r() * 0.06, w: 0.075, bend: -0.5, flat: 0.35 });
  for (let i = 0; i < 8; i++) { const sg = i % 2 ? 1 : -1; hairLock(kit, head, M.hair, C, R * 1.02, 1.0 + r() * 0.35, sg * (1.25 + r() * 0.7), { flow: [0, -0.4, -1], lift: 0, len: 0.18, w: 0.07, bend: -0.4, flat: 0.35 }); }
  for (let i = 0; i < 4; i++) hairLock(kit, head, M.hair, C, R * 1.04, 0.62 + i * 0.07, 0.35 - i * 0.28, { flow: [0.9, -0.2, -0.4], lift: 0, len: 0.16, w: 0.07, bend: -0.5, flat: 0.35 });
  // mechones sueltos que bajan junto a la cara, delante de las orejas
  for (const s of [1, -1]) {
    hairLock(kit, head, M.hair, C, R * 1.05, 1.12, s * 0.98, { flow: [s * 0.12, -1, 0.18], lift: 0, len: 0.25, w: 0.045, bend: -0.22, flat: 0.4 });
    hairLock(kit, head, M.hair, C, R * 1.04, 1.18, s * 1.18, { flow: [s * 0.05, -1, 0.05], lift: 0, len: 0.2, w: 0.04, bend: -0.25, flat: 0.4 });
  }
  kit.put(head, SPH, M.hair, [0, 0.35, -0.225], null, [0.075, 0.07, 0.065]);
  kit.put(head, new THREE.TorusGeometry(0.04, 0.012, 8, 20), M.trim, [0, 0.33, -0.27], [0.5, 0, 0]);
  const braid = []; par = head;
  for (let i = 0; i < 7; i++) {
    const g = new THREE.Group(); g.position.set(0, i ? -0.1 : 0.32, i ? 0 : -0.28); if (!i) g.rotation.x = 0.35; par.add(g);
    const w = 0.052 - i * 0.004;
    kit.put(g, SPH, M.hair, [0.018, -0.03, 0], [0, 0, 0.5], [w, w * 1.25, w * 0.8]);
    kit.put(g, SPH, M.hair, [-0.018, -0.075, 0], [0, 0, -0.5], [w, w * 1.25, w * 0.8]);
    braid.push(g); par = g;
  }
  kit.put(par, new THREE.TorusGeometry(0.03, 0.01, 8, 16).rotateX(Math.PI / 2), M.trim, [0, -0.11, 0]);
  kit.put(par, lockGeo(0.12, 0.04, 0, 0.6), M.hair, [0, -0.11, 0], [Math.PI, 0, 0]);

  // brazos: manga hasta el codo con vuelo, antebrazo vendado y brazal
  for (const A of [sk.armL, sk.armR]) {
    const s = A === sk.armL ? 1 : -1;
    kit.put(A.sh, SPH, M.tunic, [0, 0, 0], null, [0.072, 0.07, 0.07]);
    kit.put(A.sh, taper(0.066, 0.06, 0.24, 0.006), M.tunic, [0, -0.02, 0]);
    kit.put(A.sh, lathe([[0.058, -0.2], [0.082, -0.3], [0.085, -0.31]], 20), tunicDS, [0, 0, 0]);
    kit.put(A.sh, band(0.083, 0.02, 0.005), M.trim, [0, -0.3, 0]);
    kit.put(A.el, taper(0.05, 0.038, 0.22, 0.006), M.wrap, [0, 0, 0]);
    kit.put(A.el, lathe([[0.044, -0.215], [0.048, -0.2], [0.052, -0.1], [0.047, -0.085]], 20), M.bracer, [0, 0, 0]);
    kit.put(A.el, band(0.05, 0.01, 0.003, 20), M.trim, [0, -0.15, 0]);
    A.hands = buildHand(kit, A.hand, M, s, 0.95);
  }
  // pantalón suelto metido en botas blandas con vendas
  for (const L of [sk.legL, sk.legR]) {
    kit.put(L.hp, taper(0.1, 0.085, 0.42, 0.014), M.pants, [0, 0, 0]);
    kit.put(L.kn, taper(0.085, 0.07, 0.3, 0.012), M.pants, [0, 0, 0]);
    kit.put(L.ft, lathe([[0.058, -0.03], [0.062, 0.08], [0.066, 0.2], [0.07, 0.24]], 20), M.boot, [0, 0, 0]);
    for (const y of [0.05, 0.11, 0.17]) kit.put(L.ft, band(0.064, 0.022, 0.006, 20), M.wrap, [0, y, 0], [0.12, 0, 0]);
    kit.put(L.ft, rbox(0.1, 0.075, 0.2, 0.035), M.boot, [0, -0.05, 0.04]);
    kit.put(L.ft, SPH, M.boot, [0, -0.055, 0.12], null, [0.052, 0.042, 0.06]);
    kit.put(L.ft, rbox(0.108, 0.022, 0.235, 0.01), M.sole, [0, -0.09, 0.045]);
  }
  kit.done();
  return Object.assign(sk, { face: hd.face, hand: 'open', armOut: 0.15, scarf, braid, flapF, flapB, tails, mats: [M.skin, M.warm, M.tunic, M.trim, M.sash, M.pants, M.wrap, M.boot, M.hair, M.scarf, M.bracer] });
}


// punto de la superficie de la cara (z) más cercano a (x, y), para pegar detalles a la piel
function surfZ(geo, x, y) {
  const p = geo.attributes.position; let best = 0, bd = 1e9;
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z <= 0) continue; const d = Math.hypot(p.getX(i) - x, p.getY(i) - y); if (d < bd) { bd = d; best = z; } }
  return best;
}

// ---------- Fuego: herrera, con delantal de cuero, coleta alta y pañuelo ----------
function buildFire(alt) {
  const T = textures(), sk = skeleton({ shoulder: 0.215, hipW: 0.105 }), kit = new Kit();
  const M = {
    skin: texMat(THREE.MeshPhysicalMaterial, T.skin, [2, 2], { ns: 0.32, p: { color: '#b87452', roughness: 0.5, sheen: 0.35, sheenColor: new THREE.Color('#ff9470'), sheenRoughness: 0.6 } }),
    warm: new THREE.MeshPhysicalMaterial({ color: '#a8603f', roughness: 0.5, sheen: 0.3, sheenColor: new THREE.Color('#ff8a66') }),
    freckle: new THREE.MeshStandardMaterial({ color: '#8a4a30', roughness: 0.6 }),
    top: std(T.fabric, [6, 6], alt ? '#7c2420' : '#2f2b2c', 0.9, { ns: 0.4 }),
    apron: std(T.leather, [2, 2], alt ? '#33261f' : '#8a5530', 0.55, { ns: 0.6, p: { side: THREE.DoubleSide } }),
    apronDk: std(T.leatherPlain, [4, 1], alt ? '#241a15' : '#5e3820', 0.6),
    pants: std(T.fabric, [4, 4], '#4b4236', 0.92, { ns: 0.5 }),
    pad: std(T.leather, [1, 1], '#3a2a20', 0.6, { ns: 0.8 }),
    glove: std(T.leather, [1, 1], '#3b2b22', 0.5, { ns: 0.9 }),
    boot: std(T.leather, [1, 1], '#2a2320', 0.45, { ns: 1 }),
    sole: new THREE.MeshStandardMaterial({ color: '#171311', roughness: 0.85 }),
    steel: std(T.metal, [1, 1], '#9aa0a6', 0.3, { p: { metalness: 1 } }),
    gold: std(T.metal, [1, 1], '#d9a744', 0.28, { p: { metalness: 1 } }),
    wood: std(T.leatherPlain, [1, 2], '#8b5a32', 0.7),
    band: std(T.fine, [4, 1], alt ? '#1e1e22' : '#c0322a', 0.8, { p: { side: THREE.DoubleSide } }),
    hair: std(T.hair, [1, 1], '#6a2416', 0.45, { ns: 0.9 }),
    lip: new THREE.MeshStandardMaterial({ color: '#9c4a44', roughness: 0.45, side: THREE.DoubleSide })
  };
  M.brow = M.hair;
  const { torso, hips, neck, head } = sk;

  // camiseta sin mangas y peto del delantal con su correa al cuello
  const chest = [[0.0, -0.02], [0.14, 0], [0.145, 0.12], [0.17, 0.28], [0.165, 0.4], [0.13, 0.5], [0.08, 0.57], [0, 0.585]];
  kit.put(torso, lathe(chest, 28), M.top, [0, 0, 0], null, [1.2, 1, 0.86]);
  kit.put(torso, lathe([[0.157, 0.0], [0.162, 0.12], [0.185, 0.28], [0.18, 0.4]], 20, -0.62, 1.24), M.apron, [0, 0, 0], null, [1.2, 1, 0.86]);
  kit.put(torso, lathe([[0.178, 0.388], [0.188, 0.395], [0.188, 0.41], [0.178, 0.416]], 20, -0.62, 1.24), M.apronDk, [0, 0, 0], null, [1.2, 1, 0.86]);
  const strap = new THREE.CatmullRomCurve3([[0.124, 0.4, 0.13], [0.1, 0.5, 0.095], [0.066, 0.572, 0.0], [0, 0.58, -0.066], [-0.066, 0.572, 0.0], [-0.1, 0.5, 0.095], [-0.124, 0.4, 0.13]].map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  kit.put(torso, new THREE.TubeGeometry(strap, 32, 0.011, 6), M.apronDk, [0, 0, 0]);
  for (const s of [1, -1]) kit.put(torso, SPH_LO, M.steel, [0.12 * s, 0.395, 0.137], null, [0.011, 0.011, 0.007]);

  // cintura: cinta del delantal con lazo atrás, cinturón de herramientas, martillo y bolsa
  kit.put(hips, lathe([[0.0, -0.18], [0.11, -0.16], [0.15, -0.07], [0.165, 0.02], [0.16, 0.08], [0, 0.085]], 28), M.pants, [0, 0, 0], null, [1.18, 1, 0.84]);
  kit.put(hips, band(0.168, 0.05, 0.012, 28), M.apronDk, [0, 0.045, 0], null, [1.2, 1, 0.86]);
  kit.put(hips, band(0.17, 0.022, 0.006, 28), M.band, [0, 0.09, 0], null, [1.2, 1, 0.86]);
  for (const s of [1, -1]) kit.put(hips, SPH, M.band, [0.025 * s, 0.09, -0.15], [0, 0, s * 0.5], [0.03, 0.02, 0.012]);
  const tails = [];
  for (const s of [1, -1]) {
    const t = new THREE.Group(); t.position.set(0.012 * s, 0.085, -0.152); t.rotation.y = Math.PI; hips.add(t);
    kit.put(t, rbox(0.026, 0.16, 0.006, 0.003), M.band, [0, -0.08, 0], [0, 0, s * 0.12]);
    tails.push(t);
  }
  kit.put(hips, rbox(0.1, 0.035, 0.04, 0.01), M.steel, [-0.215, 0.07, 0.02], [0, -1.15, 0.0]);
  kit.put(hips, CAP(0.012, 0.17), M.wood, [-0.215, -0.04, 0.02], [0, 0, 0.06]);
  kit.put(hips, band(0.02, 0.03, 0.006, 12), M.apronDk, [-0.214, 0.02, 0.02]);
  kit.put(hips, rbox(0.09, 0.11, 0.05, 0.018), M.apronDk, [0.22, -0.02, -0.04], [0, 1.25, 0]);
  kit.put(hips, rbox(0.096, 0.04, 0.056, 0.015), M.apronDk, [0.222, 0.03, -0.04], [0.1, 1.25, 0]);
  kit.put(hips, SPH_LO, M.steel, [0.245, 0.015, -0.02], null, [0.01, 0.01, 0.01]);
  // falda del delantal: se mueve con las piernas
  const flapF = new THREE.Group(); flapF.position.set(0, 0.05, 0); hips.add(flapF);
  kit.put(flapF, lathe([[0.18, 0.0], [0.205, -0.12], [0.235, -0.26], [0.255, -0.38]], 16, -0.9, 1.8), M.apron, [0, 0, 0], null, [1.15, 1, 0.86]);
  kit.put(flapF, lathe([[0.259, -0.395], [0.255, -0.373]], 16, -0.9, 1.8), M.apronDk, [0, 0, 0], null, [1.15, 1, 0.86]);
  kit.put(flapF, rbox(0.12, 0.085, 0.014, 0.008), M.apronDk, [0.05, -0.2, 0.197], [0.12, 0.12, 0]);
  kit.put(flapF, CAP(0.008, 0.06), M.steel, [0.08, -0.15, 0.2], [0.1, 0, -0.2]);

  // cuello y cabeza con pecas
  kit.put(neck, taper(0.058, 0.064, 0.14, 0, 16), M.skin, [0, 0.1, 0]);
  const hd = buildHead(kit, head, { hl: { front: 0.47, side: 0.34, nape: 0.16, temple: 0.25, part: -0.3 }, arch: 1.25, cheekY: 0.21, chin: [0.05, 0.16, 0.048, 0.043, 0.043], jaw: [0.94, 0.93, 0.97], jawZ: 0.042, nose: 0.66, ridge: false, er: 0.054, eyeX: 0.088, eyeZ: 0.186, browY: 0.39, browR: 0.015, lash: 0.11, lashFlick: true, iris: T.irisAmber, mouthZ: 0.229 }, M);
  const fr = seeded(5);
  for (let i = 0; i < 16; i++) {
    const s = i % 2 ? 1 : -1, x = s * (0.05 + fr() * 0.08), y = 0.215 + fr() * 0.055, z = surfZ(hd.geo, x, y);
    kit.put(head, SPH_LO, M.freckle, [x, y, z - 0.0015], null, [0.0055, 0.0055, 0.003]);
  }
  for (const s of [1, -1]) kit.put(head, new THREE.TorusGeometry(0.022, 0.0045, 6, 16), M.gold, [0.222 * s, 0.185, 0.005], [0, Math.PI / 2, 0]);
  // pelo: arriba peinado hacia atrás, flequillo de lado, laterales cortos y coleta alta
  const r = seeded(91), C = [0, 0.285, -0.012], R = 0.233;
  for (let i = 0; i < 14; i++) hairLock(kit, head, M.hair, C, R * 1.02, 0.25 + r() * 0.6, (r() - 0.5) * 3.2, { flow: [0, 0.25, -1], lift: 0, len: 0.2 + r() * 0.05, w: 0.075, bend: -0.45, flat: 0.35 });
  for (let i = 0; i < 4; i++) hairLock(kit, head, M.hair, C, R * 1.04, 0.55 + i * 0.06, 0.45 - i * 0.3, { flow: [-0.9, -0.3, -0.25], lift: 0, len: 0.17, w: 0.07, bend: -0.5, flat: 0.35 });
  for (let i = 0; i < 8; i++) { const sg = i % 2 ? 1 : -1; hairLock(kit, head, M.hair, C, R * 1.0, 1.05 + r() * 0.25, sg * (1.3 + r() * 0.7), { flow: [0, 0.7, -1], lift: 0, len: 0.12, w: 0.05, bend: -0.4, flat: 0.35 }); }
  // pañuelo atado en la frente, con el nudo atrás
  kit.put(head, new THREE.TorusGeometry(0.223, 0.019, 6, 48).rotateX(Math.PI / 2), M.band, [0, 0.35, -0.02], [-0.3, 0, 0], [1, 1, 1.02]);
  kit.put(head, SPH, M.band, [0, 0.29, -0.245], null, [0.03, 0.025, 0.02]);
  for (const s of [1, -1]) {
    const t = new THREE.Group(); t.position.set(0.015 * s, 0.285, -0.25); t.rotation.y = Math.PI; head.add(t);
    kit.put(t, rbox(0.035, 0.13, 0.006, 0.003), M.band, [0, -0.065, 0], [0, 0, s * 0.25]);
    tails.push(t);
  }
  // coleta: arranca arriba atrás y cuelga en segmentos que se mecen
  kit.put(head, new THREE.TorusGeometry(0.035, 0.011, 8, 18), M.band, [0, 0.45, -0.2], [1.1, 0, 0]);
  const pony = []; let par = head;
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group(); g.position.set(0, i ? -0.085 : 0.46, i ? 0 : -0.21); par.add(g);
    const w = 0.058 - i * 0.006;
    kit.put(g, SPH, M.hair, [0, -0.045, 0], null, [w, 0.065, w * 0.8]);
    for (const s of [1, -1]) kit.put(g, lockGeo(0.1, w * 0.55, 0, 0.6), M.hair, [w * 0.45 * s, -0.005, 0], [Math.PI, 0, s * 0.12]);
    pony.push(g); par = g;
  }
  kit.put(par, lockGeo(0.12, 0.032, 0.02, 0.6), M.hair, [0, -0.07, 0], [Math.PI, 0, 0]);

  // brazos al aire con brazalete; guantes largos de herrera
  for (const A of [sk.armL, sk.armR]) {
    const s = A === sk.armL ? 1 : -1;
    kit.put(A.sh, SPH, M.skin, [0, -0.005, 0], null, [0.068, 0.066, 0.066]);
    kit.put(A.sh, taper(0.06, 0.05, 0.26, 0.008), M.skin, [0, -0.02, 0]);
    if (s > 0) { kit.put(A.sh, band(0.06, 0.035, 0.008, 20), M.apronDk, [0, -0.11, 0]); kit.put(A.sh, band(0.061, 0.008, 0.004, 20), M.gold, [0, -0.135, 0]); }
    kit.put(A.el, taper(0.048, 0.038, 0.22, 0.006), M.skin, [0, 0, 0]);
    kit.put(A.el, lathe([[0.045, -0.218], [0.05, -0.2], [0.058, -0.09], [0.066, -0.07], [0.064, -0.062]], 20), M.glove, [0, 0, 0]);
    kit.put(A.el, band(0.058, 0.014, 0.004, 20), M.apronDk, [0, -0.11, 0]);
    kit.put(A.el, SPH_LO, M.steel, [s * 0.056, -0.11, 0.02], null, [0.008, 0.008, 0.008]);
    A.hands = buildHand(kit, A.hand, { skin: M.glove }, s, 1.0);
  }
  // pantalón de trabajo con rodilleras; botas con puntera de acero y hebillas
  for (const L of [sk.legL, sk.legR]) {
    kit.put(L.hp, taper(0.098, 0.08, 0.42, 0.012), M.pants, [0, 0, 0]);
    kit.put(L.kn, taper(0.08, 0.068, 0.3, 0.008), M.pants, [0, 0, 0]);
    kit.put(L.kn, rbox(0.1, 0.11, 0.04, 0.016), M.pad, [0, -0.02, 0.072], [-0.08, 0, 0]);
    kit.put(L.kn, band(0.082, 0.016, 0.004, 20), M.pad, [0, -0.06, 0]);
    kit.put(L.ft, lathe([[0.07, -0.03], [0.072, 0.08], [0.07, 0.17], [0.075, 0.2]], 20), M.boot, [0, 0, 0]);
    for (const y of [0.06, 0.13]) { kit.put(L.ft, band(0.072, 0.018, 0.005, 20), M.apronDk, [0, y, 0]); kit.put(L.ft, rbox(0.022, 0.022, 0.008, 0.003), M.steel, [0.074, y, 0.0], [0, Math.PI / 2, 0]); }
    kit.put(L.ft, rbox(0.115, 0.085, 0.21, 0.038), M.boot, [0, -0.045, 0.045]);
    kit.put(L.ft, SPH, M.steel, [0, -0.048, 0.125], null, [0.06, 0.047, 0.065]);
    kit.put(L.ft, rbox(0.13, 0.035, 0.26, 0.015), M.sole, [0, -0.092, 0.05]);
  }
  kit.done();
  return Object.assign(sk, { face: hd.face, hand: 'fist', armOut: 0.2, braid: pony, braidBase: 1.15, braidStep: -0.17, flapF, tails, mats: [M.skin, M.warm, M.top, M.apron, M.apronDk, M.pants, M.glove, M.boot, M.hair, M.band, M.pad] });
}

// ---------- Agua: marinero con chaqueta, jersey de cuello alto, gorro y botas de goma ----------
function buildWater(alt) {
  const T = textures(), sk = skeleton({ shoulder: 0.255, hipW: 0.115 }), kit = new Kit();
  const M = {
    skin: texMat(THREE.MeshPhysicalMaterial, T.skin, [2, 2], { ns: 0.35, p: { color: '#d39a74', roughness: 0.52, sheen: 0.35, sheenColor: new THREE.Color('#ff9a7a'), sheenRoughness: 0.6 } }),
    warm: new THREE.MeshPhysicalMaterial({ color: '#c78466', roughness: 0.5, sheen: 0.3, sheenColor: new THREE.Color('#ff8f74') }),
    sweater: std(T.knit, [7, 7], '#e3d9c3', 0.95, { ns: 0.9 }),
    jacket: std(T.fabric, [4, 4], alt ? '#c99a26' : '#25395a', 0.7, { ns: 0.5, p: { side: THREE.DoubleSide } }),
    jacketDk: std(T.fabric, [4, 1], alt ? '#9e7718' : '#1a2a44', 0.75),
    pants: std(T.fabric, [4, 4], '#3e4b50', 0.9, { ns: 0.5 }),
    rubber: new THREE.MeshPhysicalMaterial({ color: '#2d4637', roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.25 }),
    sole: new THREE.MeshStandardMaterial({ color: '#1b1d1c', roughness: 0.85 }),
    belt: std(T.leather, [6, 1], '#3a2618', 0.5, { ns: 0.8 }),
    brass: std(T.metal, [1, 1], '#c09448', 0.32, { p: { metalness: 0.9 } }),
    rope: std(T.fine, [6, 1], '#c9b083', 0.9, { ns: 1 }),
    beanie: std(T.knit, [10, 3], alt ? '#b3342a' : '#3f6f7c', 0.95, { ns: 1 }),
    hair: std(T.hair, [1, 1], '#20242b', 0.45, { ns: 0.9 }),
    stub: new THREE.MeshStandardMaterial({ color: '#8a6654', roughness: 0.95 }),
    tooth: new THREE.MeshStandardMaterial({ color: '#f1e6d6', roughness: 0.4 }),
    lip: new THREE.MeshStandardMaterial({ color: '#a45e50', roughness: 0.55, side: THREE.DoubleSide })
  };
  M.brow = M.hair;
  const { torso, hips, neck, head } = sk;

  // jersey, chaqueta abierta de doble botonadura, cuello levantado y bolsillo
  const chest = [[0.0, -0.02], [0.17, 0], [0.175, 0.12], [0.2, 0.3], [0.195, 0.44], [0.155, 0.52], [0.09, 0.585], [0, 0.6]];
  kit.put(torso, lathe(chest, 28), M.sweater, [0, 0, 0], null, [1.28, 1, 0.8]);
  kit.put(torso, lathe(chest.slice(1, 6).map((p) => [p[0] + 0.02, p[1]]), 28, 0.5, TAU - 1.0), M.jacket, [0, 0, 0], null, [1.28, 1, 0.8]);
  kit.put(torso, lathe([[0.1, 0.53], [0.108, 0.6], [0.118, 0.67], [0.122, 0.675]], 20, 1.25, TAU - 2.5), M.jacketDk, [0, 0, 0], null, [1.1, 1, 1]);
  for (const s of [1, -1]) {
    kit.put(torso, rbox(0.04, 0.34, 0.018, 0.008), M.jacketDk, [0.085 * s, 0.3, 0.158], [-0.08, s * 0.55, s * -0.1]);
    for (const y of [0.1, 0.22, 0.34]) kit.put(torso, SPH_LO, M.brass, [0.128 * s, y, 0.15 + (y > 0.3 ? 0.006 : 0)], null, [0.012, 0.012, 0.008]);
  }
  kit.put(torso, rbox(0.09, 0.03, 0.02, 0.008), M.jacketDk, [-0.16, 0.37, 0.118], [0.1, -0.75, 0]);
  // colgante de diente sobre el jersey
  const cord = new THREE.CatmullRomCurve3([[0.078, 0.56, 0.04], [0.05, 0.5, 0.14], [0, 0.46, 0.168], [-0.05, 0.5, 0.14], [-0.078, 0.56, 0.04]].map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  kit.put(torso, new THREE.TubeGeometry(cord, 24, 0.004, 5), M.belt, [0, 0, 0]);
  kit.put(torso, new THREE.ConeGeometry(0.014, 0.045, 8), M.tooth, [0, 0.435, 0.172], [Math.PI, 0, 0], [1, 1, 0.6]);

  // faldón de la chaqueta, cinturón con hebilla redonda, cuerda enrollada
  kit.put(hips, lathe([[0.0, -0.2], [0.12, -0.17], [0.165, -0.08], [0.185, 0.02], [0.18, 0.08], [0, 0.085]], 28), M.pants, [0, 0, 0], null, [1.25, 1, 0.82]);
  kit.put(hips, lathe([[0.205, 0.11], [0.212, 0.0], [0.218, -0.12], [0.222, -0.14]], 24, 0.55, TAU - 1.1), M.jacket, [0, 0, 0], null, [1.26, 1, 0.82]);
  kit.put(hips, band(0.19, 0.055, 0.012, 28), M.belt, [0, 0.06, 0], null, [1.25, 1, 0.82]);
  kit.put(hips, new THREE.TorusGeometry(0.03, 0.009, 8, 20), M.brass, [0, 0.06, 0.163]);
  for (let i = 0; i < 3; i++) kit.put(hips, new THREE.TorusGeometry(0.058, 0.012, 6, 20), M.rope, [-0.235, -0.04 - i * 0.01, 0.03 + i * 0.008], [0.1, -1.2, 0.15 * i]);
  for (const s of [1, -1]) kit.put(hips, rbox(0.09, 0.085, 0.012, 0.01), M.pants, [0.1 * s, -0.04, -0.142], [0, s * 0.35, 0]);

  // cuello alto del jersey y cabeza con barba de tres días
  kit.put(neck, taper(0.07, 0.076, 0.14, 0, 16), M.skin, [0, 0.1, 0]);
  kit.put(neck, band(0.074, 0.1, 0.028, 24), M.sweater, [0, 0.005, 0]);
  kit.put(neck, band(0.08, 0.04, 0.022, 24), M.sweater, [0, 0.055, 0]);
  const stub = (x, y, z) => {
    const ax = Math.abs(x);
    if (z < -0.02) return false;
    if (y < 0.105 + Math.max(0, ax - 0.07) * 1.1 && !(ax < 0.07 && y > 0.09)) return true;
    return ax > 0.168 && y < 0.27 && y > 0.08 && z < 0.07;
  };
  const hd = buildHead(kit, head, { beard: stub, beardPush: 0.0028, beardMat: M.stub, hl: { front: 0.43, side: 0.32, nape: 0.12, temple: -0.15 }, arch: 0.6, cheekY: 0.2, chin: [0.06, 0.15, 0.07, 0.05, 0.05], jaw: [1.06, 0.97, 1], jawZ: 0.045, nose: 0.86, ridge: true, er: 0.049, eyeX: 0.09, eyeZ: 0.19, browY: 0.38, browR: 0.017, lash: 0.07, iris: T.irisTeal, mouthZ: 0.24 }, M);
  // pelo ondulado que asoma bajo el gorro
  const r = seeded(63), C = [0, 0.285, -0.012], R = 0.236;
  for (let i = 0; i < 9; i++) hairLock(kit, head, M.hair, C, R, 0.48 + r() * 0.3, (r() - 0.5) * 1.9, { flow: [(r() - 0.3) * 0.8, 0.3, -1], lift: 0.18, len: 0.16 + r() * 0.04, w: 0.07, bend: 0.12, flat: 0.45 });
  for (let i = 0; i < 8; i++) { const sg = i % 2 ? 1 : -1; hairLock(kit, head, M.hair, C, R, 1.0 + r() * 0.3, sg * (1.2 + r() * 0.7), { flow: [0, -0.8, -0.6], lift: 0.1, len: 0.12, w: 0.055, bend: 0.12, flat: 0.5 }); }
  for (let i = 0; i < 6; i++) hairLock(kit, head, M.hair, C, R * 1.02, 1.35 + r() * 0.35, Math.PI + (r() - 0.5) * 1.6, { flow: [0, -1, -0.1], lift: 0.04, len: 0.12, w: 0.065, bend: -0.1, flat: 0.45 });
  // gorro de lana echado hacia atrás, con la vuelta doblada
  const capR = R + 0.03, capA = 1.15, tilt = -0.72;
  kit.put(head, new THREE.SphereGeometry(capR, 36, 14, 0, TAU, 0, capA).rotateX(tilt), M.beanie, C);
  kit.put(head, band(capR * Math.sin(capA) - 0.004, 0.07, 0.022, 36).translate(0, capR * Math.cos(capA) + 0.022, 0).rotateX(tilt), M.beanie, C);

  // brazos: mangas de la chaqueta con vuelta al codo, antebrazo con pulsera de cuerda
  for (const A of [sk.armL, sk.armR]) {
    const s = A === sk.armL ? 1 : -1;
    kit.put(A.sh, SPH, M.jacket, [0, -0.01, 0], null, [0.084, 0.082, 0.082]);
    kit.put(A.sh, taper(0.078, 0.07, 0.25, 0.006), M.jacket, [0, -0.02, 0]);
    kit.put(A.sh, band(0.068, 0.065, 0.018), M.jacketDk, [0, -0.255, 0]);
    kit.put(A.el, taper(0.058, 0.045, 0.22, 0.01), M.skin, [0, 0, 0]);
    kit.put(A.el, band(0.047, 0.012, 0.006, 16), M.rope, [0, -0.2, 0]);
    kit.put(A.el, band(0.05, 0.01, 0.005, 16), M.rope, [0, -0.185, 0], [0.2, 0, 0]);
    if (s < 0) kit.put(A.el, rbox(0.03, 0.025, 0.012, 0.004), M.brass, [0, -0.19, 0.05]);
    A.hands = buildHand(kit, A.hand, M, s, 1.12);
  }
  // pantalón metido en botas altas de goma
  for (const L of [sk.legL, sk.legR]) {
    kit.put(L.hp, taper(0.104, 0.082, 0.42, 0.012), M.pants, [0, 0, 0]);
    kit.put(L.kn, taper(0.082, 0.076, 0.16, 0.006), M.pants, [0, 0, 0]);
    kit.put(L.kn, lathe([[0.07, -0.44], [0.072, -0.3], [0.079, -0.17], [0.086, -0.1], [0.09, -0.085]], 20), M.rubber, [0, 0, 0]);
    kit.put(L.kn, band(0.088, 0.04, 0.01, 20), M.rubber, [0, -0.1, 0]);
    kit.put(L.ft, rbox(0.122, 0.09, 0.22, 0.04), M.rubber, [0, -0.045, 0.045]);
    kit.put(L.ft, SPH, M.rubber, [0, -0.05, 0.13], null, [0.063, 0.05, 0.07]);
    kit.put(L.ft, rbox(0.136, 0.035, 0.27, 0.015), M.sole, [0, -0.092, 0.05]);
  }
  kit.done();
  return Object.assign(sk, { face: hd.face, hand: 'fist', armOut: 0.24, mats: [M.skin, M.warm, M.sweater, M.jacket, M.jacketDk, M.pants, M.rubber, M.hair, M.beanie, M.belt] });
}

const BUILD = { tierra: buildEarth, viento: buildAir, fuego: buildFire, agua: buildWater };
// alt: segunda paleta de ropa, para cuando los dos eligen el mismo elemento
export function makeFighter(kind, alt) { return BUILD[kind](!!alt); }
