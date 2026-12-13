// Controles: HUD de cada vista (una por jugador), joystick y botones táctiles, teclado, mandos,
// y la pantalla de ajustes (sensibilidad, tamaño y posición de botones, teclas).
import { SAVE, store, ACTIONS, MOVES, keyName, resetControls, resetLayout } from './ajustes.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

let O = null;                     // funciones del juego: onAction(jugador, acción), onPause(), active(), mode()
const views = [];                 // DOM de cada vista
const J = [0, 1].map(() => ({ id: null, bx: 0, by: 0, x: 0, y: 0, vd: null }));
const held = new Set();
const padPrev = [];
let rebind = null;                // { p: 'p1', a: 'atk', btn }
export const ctl = { editing: false };

// ---------- vistas ----------
export function makeView(i) {
  const root = document.createElement('div');
  root.className = 'view'; root.hidden = true;
  root.innerHTML =
    '<div class="vl"></div><div class="touch"></div>' +
    '<div class="top"><div class="side me"><div class="nm"></div><div class="bar"><i class="lag"></i><i class="hp"></i></div><div class="wins"></div></div>' +
    '<div class="mid"><div class="duel">DUELO</div><div class="timer">99</div><div class="rnd">Ronda 1</div></div>' +
    '<div class="side foe"><div class="nm"></div><div class="bar"><i class="lag"></i><i class="hp"></i></div><div class="wins"></div></div></div>' +
    '<div class="combo"></div><div class="big"></div><button class="pz" type="button" aria-label="Pausa">II</button>' +
    '<div class="joy"><div class="knob"></div></div>' +
    ACTIONS.map((a) => '<button class="ab" type="button" data-a="' + a + '"><span class="ic"></span><span class="t"></span><span class="n"></span></button>').join('');
  $('views').appendChild(root);
  const q = (s) => root.querySelector(s);
  const vd = {
    i, root, pi: i, rect: { x: 0, y: 0, w: innerWidth, h: innerHeight }, rot: false,
    lbl: q('.vl'), touch: q('.touch'), big: q('.big'), combo: q('.combo'), timer: q('.timer'), rnd: q('.rnd'), joy: q('.joy'), knob: q('.knob'), pz: q('.pz'),
    me: { nm: q('.me .nm'), bar: q('.me .bar'), hp: q('.me .hp'), lag: q('.me .lag'), wins: q('.me .wins') },
    foe: { nm: q('.foe .nm'), bar: q('.foe .bar'), hp: q('.foe .hp'), lag: q('.foe .lag'), wins: q('.foe .wins') },
    btn: {}, cache: {}
  };
  for (const b of root.querySelectorAll('.ab')) vd.btn[b.dataset.a] = b;
  wireView(vd);
  views.push(vd);
  applyLayout(vd);
  return vd;
}

// coordenadas del toque dentro de la vista (la de arriba puede estar girada 180°)
function local(vd, e) {
  const r = vd.rect; let x = e.clientX - r.x, y = e.clientY - r.y;
  if (vd.rot) { x = r.w - x; y = r.h - y; }
  return { x, y };
}
function joyR() { return 52 * SAVE.cfg.size / SAVE.cfg.sens; }
// tamaño efectivo de los botones en esta vista; las posiciones guardadas se escalan con él para que no se monten
function bsOf(vd) { return SAVE.cfg.size * (vd.root.classList.contains('half') ? 0.86 : 1); }
function joyAt(vd) { const L = SAVE.cfg.layout.joy, k = bsOf(vd); return [L[0] * k, vd.rect.h - L[1] * k]; }
export function joyHome(vd) {
  const [x, y] = joyAt(vd);
  vd.joy.style.left = x + 'px'; vd.joy.style.top = y + 'px'; vd.knob.style.transform = '';
}
export function applyLayout(vd) {
  const c = SAVE.cfg, L = c.layout, k = bsOf(vd);
  // en pantalla dividida cada mitad es más pequeña: los botones se encogen un poco
  vd.root.style.setProperty('--bs', String(k));
  vd.root.style.setProperty('--ba', String(c.alpha));
  for (const a of ACTIONS) { vd.btn[a].style.right = (L[a][0] * k) + 'px'; vd.btn[a].style.bottom = (L[a][1] * k) + 'px'; }
  vd.root.classList.toggle('fixed', !!c.joyFixed);
  joyHome(vd);
}
export function applyAll() { for (const vd of views) applyLayout(vd); }

function wireView(vd) {
  vd.touch.addEventListener('pointerdown', (e) => {
    if (ctl.editing || !O.active()) return;
    O.audio();
    const p = local(vd, e), j = J[vd.pi];
    if (p.x > vd.rect.w * 0.55) { O.onAction(vd.pi, 'atk'); return; }
    if (j.id !== null) return;
    if (SAVE.cfg.joyFixed) {
      const [hx, hy] = joyAt(vd);
      if (Math.hypot(p.x - hx, p.y - hy) > 130 * bsOf(vd)) return;
      j.bx = hx; j.by = hy;
    } else { j.bx = p.x; j.by = p.y; }
    j.id = e.pointerId; j.vd = vd; j.x = j.y = 0;
    vd.joy.style.left = j.bx + 'px'; vd.joy.style.top = j.by + 'px'; vd.joy.classList.add('on'); vd.knob.style.transform = '';
    try { vd.touch.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
    moveJoy(j, p);
  });
  vd.touch.addEventListener('pointermove', (e) => { const j = J[vd.pi]; if (e.pointerId === j.id) moveJoy(j, local(vd, e)); });
  const end = (e) => { const j = J[vd.pi]; if (e.pointerId !== j.id) return; releaseJoy(j); };
  vd.touch.addEventListener('pointerup', end);
  vd.touch.addEventListener('pointercancel', end);
  for (const a of ACTIONS) {
    const b = vd.btn[a];
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (ctl.editing) return startDrag(vd, a, e);
      O.audio(); O.onAction(vd.pi, a);
      b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 110);
    });
  }
  vd.joy.addEventListener('pointerdown', (e) => { if (ctl.editing) { e.preventDefault(); startDrag(vd, 'joy', e); } });
  vd.pz.addEventListener('click', () => O.onPause());
}
function moveJoy(j, p) {
  const R = joyR(); let dx = p.x - j.bx, dy = p.y - j.by; const d = Math.hypot(dx, dy);
  if (d > R) { dx *= R / d; dy *= R / d; }
  j.x = dx / R; j.y = -dy / R;
  const vis = 52 * SAVE.cfg.size / R;
  j.vd.knob.style.transform = 'translate(' + (dx * vis).toFixed(0) + 'px,' + (dy * vis).toFixed(0) + 'px)';
}
function releaseJoy(j) {
  if (j.vd) { j.vd.joy.classList.remove('on'); joyHome(j.vd); }
  j.id = null; j.x = j.y = 0; j.vd = null;
}
export function resetInput() { for (const j of J) releaseJoy(j); held.clear(); }

// ---------- teclado ----------
function bindingsFor(pi) {
  const k = SAVE.cfg.keys;
  if (O.mode() === 2) return [pi === 0 ? k.p1 : k.p2];
  return pi === 0 ? [k.p1, k.p2] : [];
}
window.addEventListener('keydown', (e) => {
  if (rebind) { e.preventDefault(); finishRebind(e.code); return; }
  if (e.code === 'Escape') { O.onPause(); return; }
  if (e.repeat) return;
  held.add(e.code);
  if (!O.active()) return;
  for (const pi of [0, 1]) for (const b of bindingsFor(pi)) for (const a of ACTIONS) if (b[a] === e.code) { O.audio(); O.onAction(pi, a); }
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => { held.delete(e.code); });
window.addEventListener('blur', () => held.clear());

// ---------- mandos ----------
// A ataque · B esquiva · X área · Y escudo · LB escudo · RB/RT especial · Start pausa
const PAD_MAP = { 0: 'atk', 1: 'dodge', 2: 'area', 3: 'shield', 4: 'shield', 5: 'ult', 7: 'ult' };
const padAxes = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
export function pollPads() {
  padAxes[0].x = padAxes[0].y = padAxes[1].x = padAxes[1].y = 0;
  const list = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter((p) => p && p.connected) : [];
  list.forEach((p, k) => {
    const pi = O.mode() === 2 ? Math.min(k, 1) : 0, prev = padPrev[k] || (padPrev[k] = []);
    const ax = padAxes[pi], bt = (n) => !!(p.buttons[n] && p.buttons[n].pressed);
    let x = p.axes[0] || 0, y = -(p.axes[1] || 0);
    if (Math.hypot(x, y) < 0.2) x = y = 0;
    x += (bt(15) ? 1 : 0) - (bt(14) ? 1 : 0); y += (bt(12) ? 1 : 0) - (bt(13) ? 1 : 0);
    ax.x += x; ax.y += y;
    for (let n = 0; n < p.buttons.length; n++) {
      const now = bt(n);
      if (now && !prev[n]) {
        if (n === 9) O.onPause();
        else if (PAD_MAP[n] && O.active()) { O.audio(); O.onAction(pi, PAD_MAP[n]); }
      }
      prev[n] = now;
    }
  });
}

// dirección pedida por el jugador: x a la derecha, y hacia delante
export function moveOf(pi) {
  let x = 0, y = 0;
  for (const b of bindingsFor(pi)) {
    x += (held.has(b.right) ? 1 : 0) - (held.has(b.left) ? 1 : 0);
    y += (held.has(b.up) ? 1 : 0) - (held.has(b.down) ? 1 : 0);
  }
  x += J[pi].x + padAxes[pi].x; y += J[pi].y + padAxes[pi].y;
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; } else if (m < 0.12) { x = y = 0; }
  return { x, y };
}

// ---------- editor de posición de botones ----------
let drag = null;
function startDrag(vd, a, e) {
  const p = local(vd, e), L = SAVE.cfg.layout[a];
  drag = { vd, a, id: e.pointerId, p0: p, l0: L.slice() };
  try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
}
window.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const k = bsOf(drag.vd), p = local(drag.vd, e), dx = (p.x - drag.p0.x) / k, dy = (p.y - drag.p0.y) / k, r = drag.vd.rect, L = SAVE.cfg.layout;
  if (drag.a === 'joy') L.joy = [clamp(drag.l0[0] + dx, 50 / k, (r.w - 50) / k), clamp(drag.l0[1] - dy, 50 / k, (r.h - 50) / k)];
  else L[drag.a] = [clamp(drag.l0[0] - dx, 0, (r.w - 60) / k), clamp(drag.l0[1] - dy, 0, (r.h - 60) / k)];
  applyLayout(drag.vd);
});
window.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) { drag = null; store(); } });

// ---------- pantalla de ajustes ----------
const ACT_N = { up: 'Adelante', down: 'Atrás', left: 'Izquierda', right: 'Derecha', atk: 'Ataque', area: 'Área', shield: 'Escudo', ult: 'Especial', dodge: 'Esquiva' };
const SLIDERS = [['sSens', 'sens', (v) => v.toFixed(1) + '×'], ['sCam', 'cam', (v) => v.toFixed(1) + '×'], ['sSize', 'size', (v) => Math.round(v * 100) + '%'], ['sAlpha', 'alpha', (v) => Math.round(v * 100) + '%']];
function fillSettings() {
  const c = SAVE.cfg;
  for (const [id, k, f] of SLIDERS) { $(id).value = String(c[k]); $(id).previousElementSibling.textContent = f(c[k]); }
  $('sFixed').checked = !!c.joyFixed; $('sVib').checked = !!c.vib;
  const box = $('keymap'); box.innerHTML = '<span></span><b>Jugador 1</b><b>Jugador 2</b>';
  for (const a of [...MOVES, ...ACTIONS]) {
    const n = document.createElement('span'); n.textContent = ACT_N[a]; box.appendChild(n);
    for (const p of ['p1', 'p2']) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'key'; b.textContent = keyName(c.keys[p][a]);
      b.addEventListener('click', () => { if (rebind) rebind.btn.classList.remove('wait'); rebind = { p, a, btn: b }; b.classList.add('wait'); b.textContent = 'Pulsa…'; });
      box.appendChild(b);
    }
  }
}
function finishRebind(code) {
  const r = rebind; rebind = null;
  if (code !== 'Escape') {
    // si la tecla ya estaba usada por otra acción, se intercambian
    const K = SAVE.cfg.keys;
    for (const p of ['p1', 'p2']) for (const a of Object.keys(K[p])) if (K[p][a] === code) K[p][a] = K[r.p][r.a];
    K[r.p][r.a] = code; store();
  }
  fillSettings();
}
export function openSettings() { fillSettings(); $('settings').hidden = false; }
export function helpHTML() {
  const k = SAVE.cfg.keys.p1, k2 = SAVE.cfg.keys.p2, n = (a) => keyName(k[a]) + ' / ' + keyName(k2[a]);
  return '<li><b>Moverte:</b> arrastra el dedo en la parte izquierda de tu lado (o ' + [k.up, k.left, k.down, k.right].map(keyName).join(' ') + ').</li>' +
    '<li><b>Ataque:</b> botón grande o toca la parte derecha (' + n('atk') + ').</li>' +
    '<li><b>Área:</b> golpe que sale bajo el rival (' + n('area') + ').</li>' +
    '<li><b>Escudo:</b> bloquea ataques (' + n('shield') + '). <b>Púlsalo otra vez</b> mientras está en pie y lo lanzas contra el rival.</li>' +
    '<li><b>Especial:</b> el poder más fuerte de tu elemento (' + n('ult') + ').</li>' +
    '<li><b>Esquiva:</b> te aparta y te hace invulnerable un instante (' + n('dodge') + ').</li>' +
    '<li><b>Combos:</b> ataca justo después de esquivar y el disparo sale cargado. Si encadenas golpes seguidos, cada uno hace más daño, y más aún si el rival está en el aire.</li>' +
    '<li><b>Ventajas:</b> el agua apaga los muros de fuego, el fuego derrite el hielo, la tierra rompe las barreras de viento y el agua desgasta la piedra.</li>' +
    '<li><b>Dos jugadores:</b> con el teléfono en vertical, cada uno toma un extremo (la mitad de arriba se ve al revés, para quien está enfrente). En horizontal o en una computadora, uno a cada lado. También funcionan mandos.</li>' +
    '<li>Gana quien venza dos rondas. Esc o el botón II para pausar.</li>';
}

export function initControls(opts) {
  O = opts;
  for (const [id, k, f] of SLIDERS) $(id).addEventListener('input', (e) => { SAVE.cfg[k] = parseFloat(e.target.value); e.target.previousElementSibling.textContent = f(SAVE.cfg[k]); store(); applyAll(); });
  $('sFixed').addEventListener('change', (e) => { SAVE.cfg.joyFixed = e.target.checked; store(); applyAll(); });
  $('sVib').addEventListener('change', (e) => { SAVE.cfg.vib = e.target.checked ? 1 : 0; store(); });
  $('resetCfg').addEventListener('click', () => { resetControls(); applyAll(); fillSettings(); });
  $('closeCfg').addEventListener('click', () => { rebind = null; $('settings').hidden = true; O.onSettingsClosed(); });
  $('editLayout').addEventListener('click', () => { rebind = null; $('settings').hidden = true; ctl.editing = true; $('editbar').hidden = false; O.onEdit(true); });
  $('editReset').addEventListener('click', () => { resetLayout(); applyAll(); });
  $('editDone').addEventListener('click', () => { ctl.editing = false; $('editbar').hidden = true; store(); O.onEdit(false); openSettings(); });
}
