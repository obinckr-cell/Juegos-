// Texturas dibujadas por código al arrancar: tela, mezclilla, cuero con costuras, piel, pelo, metal, iris, roca y suelo.
// Cada una devuelve un mapa de color y un mapa de relieve (normal) calculado a partir de una altura.
import * as THREE from 'three';

let ANISO = 4;
export function setAniso(n) { ANISO = n; }

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// ruido de valor que se repite sin costuras en un cuadro de lado n
function tileNoise(n, seed) {
  const r = rng(seed), g = new Float32Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const at = (a, b) => g[(((b % n) + n) % n) * n + (((a % n) + n) % n)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
function fbmT(noise, x, y, oct, base) {
  let s = 0, a = 0.5, f = base;
  for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f); f *= 2; a *= 0.5; }
  return s;
}

function finish(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISO;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

// Recorre los píxeles: f(x, y) devuelve [r, g, b, altura]. Arma el mapa de color y el de normales.
function build(size, strength, f) {
  const cc = document.createElement('canvas'); cc.width = cc.height = size;
  const nc = document.createElement('canvas'); nc.width = nc.height = size;
  const cg = cc.getContext('2d'), ng = nc.getContext('2d');
  const ci = cg.createImageData(size, size), ni = ng.createImageData(size, size), hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = f(x / size, y / size, x, y), i = y * size + x;
    ci.data[i * 4] = o[0]; ci.data[i * 4 + 1] = o[1]; ci.data[i * 4 + 2] = o[2]; ci.data[i * 4 + 3] = 255;
    hgt[i] = o[3];
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const h = (a, b) => hgt[((b + size) % size) * size + ((a + size) % size)];
    const dx = (h(x + 1, y) - h(x - 1, y)) * strength, dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    ni.data[i] = (-dx / l * 0.5 + 0.5) * 255; ni.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; ni.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; ni.data[i + 3] = 255;
  }
  cg.putImageData(ci, 0, 0); ng.putImageData(ni, 0, 0);
  return { map: finish(cc, true), normalMap: finish(nc, false) };
}

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const shade = (k) => [clamp255(255 * k), clamp255(255 * k), clamp255(255 * k)];

// tela de trama simple: hilos cruzados con algo de ruido; el color lo pone el material
export function fabric(seed, threads, rough) {
  const n = tileNoise(32, seed);
  return build(256, 2.2, (u, v) => {
    const a = Math.sin(u * TAUx(threads)), b = Math.sin(v * TAUx(threads));
    const over = (Math.sin(u * TAUx(threads / 2)) * Math.sin(v * TAUx(threads / 2))) > 0 ? a : b;
    const nz = fbmT(n, u * 32, v * 32, 3, 1);
    const k = 0.9 + over * 0.05 + (nz - 0.5) * (rough || 0.12);
    return shade(k).concat(over * 0.5 + nz * 0.6);
  });
}
function TAUx(k) { return Math.PI * 2 * k; }

// mezclilla: diagonal de sarga, hilos claros sueltos y desgaste
export function denim(seed) {
  const n = tileNoise(32, seed), r = rng(seed + 9), fl = new Float32Array(256 * 256);
  for (let i = 0; i < 900; i++) { const x = (r() * 256) | 0, y = (r() * 256) | 0, len = 2 + (r() * 6) | 0; for (let k = 0; k < len; k++) fl[((y + k) % 256) * 256 + x] = 1; }
  return build(256, 2.6, (u, v, x, y) => {
    const tw = Math.sin((u * 64 + v * 64) * Math.PI * 2 * 0.5) * 0.5 + 0.5;
    const nz = fbmT(n, u * 32, v * 32, 4, 1), wear = fbmT(n, u * 32 + 7, v * 32 + 3, 3, 0.25);
    const f = fl[y * 256 + x];
    const k = 0.82 + tw * 0.12 + (nz - 0.5) * 0.18 + f * 0.22 + smoothT(0.55, 0.75, wear) * 0.18;
    return [clamp255(255 * k), clamp255(255 * k), clamp255(255 * (k + 0.02))].concat(tw * 0.6 + nz * 0.5);
  });
}
function smoothT(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

// cuero: grano, arrugas y una costura punteada cerca de cada borde del cuadro
export function leather(seed, stitch) {
  const n = tileNoise(32, seed);
  return build(256, 3.2, (u, v) => {
    const g = fbmT(n, u * 32, v * 32, 5, 2), crease = Math.abs(fbmT(n, u * 32 + 11, v * 32 + 5, 3, 0.5) - 0.5);
    let k = 0.84 + (g - 0.5) * 0.18 + smoothT(0.06, 0, crease) * -0.06, h = g * 0.6 - smoothT(0.05, 0, crease) * 0.25;
    if (stitch) {
      const e = Math.min(u, v, 1 - u, 1 - v), along = (u < 0.06 || u > 0.94) ? v : u;
      if (e > 0.035 && e < 0.05 && (along * 40) % 1 < 0.6) { k = 1.25; h = 1.2; }
      if (e < 0.022) { k *= 0.78; h -= 0.3; }
    }
    return [clamp255(255 * k), clamp255(255 * k * 0.97), clamp255(255 * k * 0.94)].concat(h);
  });
}

// piel: manchas suaves y poros muy finos
export function skin(seed) {
  const n = tileNoise(64, seed);
  return build(256, 1.4, (u, v) => {
    const m = fbmT(n, u * 64, v * 64, 3, 0.5), p = fbmT(n, u * 64 + 3, v * 64 + 7, 2, 8);
    const k = 0.96 + (m - 0.5) * 0.08;
    return [clamp255(255 * k), clamp255(255 * (k - (m - 0.5) * 0.04)), clamp255(255 * (k - (m - 0.5) * 0.05))].concat(m * 0.3 + p * 0.25);
  });
}

// pelo: hebras a lo largo de v, con mechones más claros y más oscuros
export function hair(seed) {
  const n = tileNoise(64, seed);
  return build(256, 3, (u, v) => {
    const s = fbmT(n, u * 64, v * 2, 3, 6), fine = Math.sin(u * Math.PI * 2 * 90 + s * 6) * 0.5 + 0.5;
    const k = 0.72 + s * 0.42 + fine * 0.12;
    return shade(k).concat(s * 0.8 + fine * 0.35);
  });
}

// metal cepillado con golpecitos
export function metal(seed) {
  const n = tileNoise(32, seed);
  return build(128, 1.5, (u, v) => {
    const b = fbmT(n, u * 32, v * 2, 3, 8), d = fbmT(n, u * 32 + 5, v * 32, 3, 1);
    const k = 0.85 + (b - 0.5) * 0.2 - smoothT(0.62, 0.8, d) * 0.25;
    return shade(k).concat(b * 0.4 + d * 0.3);
  });
}

// iris: el polo de la esfera mira al frente, así que v es el radio y u el ángulo
export function iris(seed, inner, outer) {
  const n = tileNoise(32, seed), a = new THREE.Color(inner), b = new THREE.Color(outer);
  return build(128, 2, (u, v) => {
    const rad = Math.min(1, v * 2.05), streak = fbmT(n, u * 32, rad * 2, 3, 3);
    const t = smoothT(0.15, 0.95, rad);
    const col = a.clone().lerp(b, t).multiplyScalar(0.75 + streak * 0.55);
    const limbal = smoothT(0.8, 1, rad), collar = smoothT(0.32, 0.22, rad) * smoothT(0.12, 0.2, rad);
    col.multiplyScalar(1 - limbal * 0.75 + collar * 0.35);
    return [clamp255(col.r * 255), clamp255(col.g * 255), clamp255(col.b * 255), streak];
  });
}

// roca: grietas y grano
export function rock(seed) {
  const n = tileNoise(32, seed);
  return build(256, 4, (u, v) => {
    const g = fbmT(n, u * 32, v * 32, 5, 1), c = Math.abs(fbmT(n, u * 32 + 13, v * 32 + 2, 4, 0.5) - 0.5);
    const crack = smoothT(0.03, 0, c), lich = smoothT(0.62, 0.72, fbmT(n, u * 32 + 4, v * 32 + 9, 3, 1));
    const k = 0.78 + (g - 0.5) * 0.45 - crack * 0.35;
    return [clamp255(255 * (k - lich * 0.08)), clamp255(255 * (k + lich * 0.05)), clamp255(255 * (k - lich * 0.12))].concat(g - crack * 0.6);
  });
}

// detalle del suelo: se multiplica por los colores del terreno
export function ground(seed) {
  const n = tileNoise(32, seed);
  return build(256, 3, (u, v) => {
    const g = fbmT(n, u * 32, v * 32, 5, 1), pebble = smoothT(0.7, 0.78, fbmT(n, u * 32 + 9, v * 32 + 1, 2, 4));
    const k = 0.88 + (g - 0.5) * 0.24 + pebble * 0.12;
    return shade(k).concat(g + pebble * 0.6);
  });
}
