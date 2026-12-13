// Guardado en el teléfono: récords, elecciones del menú y ajustes de control (botones, teclas, sensibilidad).

export const ACTIONS = ['atk', 'area', 'shield', 'ult', 'dodge'];
export const MOVES = ['up', 'down', 'left', 'right'];

export const DEF_KEYS = {
  p1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', atk: 'KeyF', area: 'KeyG', shield: 'KeyR', ult: 'KeyT', dodge: 'Space' },
  p2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', atk: 'KeyK', area: 'KeyL', shield: 'KeyO', ult: 'KeyP', dodge: 'KeyM' }
};
// posición de cada botón: distancia (px) del borde derecho e inferior; el joystick, del izquierdo e inferior
export const DEF_LAYOUT = { atk: [10, 14], area: [118, 20], shield: [92, 96], ult: [18, 122], dodge: [192, 14], joy: [96, 150] };
const DEF_CFG = { sens: 1, cam: 1, size: 1, alpha: 0.92, joyFixed: false, vib: 1 };

const clone = (o) => JSON.parse(JSON.stringify(o));

export const SAVE = (() => {
  const base = {
    diff: 'normal', sound: 1, wins: { facil: 0, normal: 0, dificil: 0 }, played: 0,
    mode: 1, el: ['tierra', 'viento'], cpuRandom: false,
    cfg: Object.assign(clone(DEF_CFG), { layout: clone(DEF_LAYOUT), keys: clone(DEF_KEYS) })
  };
  try {
    const s = JSON.parse(localStorage.getItem('pyv-save') || 'null');
    if (s && s.wins) {
      const c = s.cfg || {};
      return Object.assign(base, s, {
        wins: Object.assign(base.wins, s.wins),
        el: Array.isArray(s.el) && s.el.length === 2 ? s.el : base.el,
        cfg: Object.assign(base.cfg, c, {
          layout: Object.assign(clone(DEF_LAYOUT), c.layout),
          keys: { p1: Object.assign(clone(DEF_KEYS.p1), c.keys && c.keys.p1), p2: Object.assign(clone(DEF_KEYS.p2), c.keys && c.keys.p2) }
        })
      });
    }
  } catch (e) { /* sin almacenamiento */ }
  return base;
})();

export function store() { try { localStorage.setItem('pyv-save', JSON.stringify(SAVE)); } catch (e) { /* nada */ } }

export function resetControls() {
  Object.assign(SAVE.cfg, clone(DEF_CFG), { layout: clone(DEF_LAYOUT), keys: clone(DEF_KEYS) });
  store();
}
export function resetLayout() { SAVE.cfg.layout = clone(DEF_LAYOUT); store(); }

const NAMES = { Space: 'Espacio', Enter: 'Intro', ShiftLeft: 'Shift izq.', ShiftRight: 'Shift der.', ControlLeft: 'Ctrl izq.', ControlRight: 'Ctrl der.', AltLeft: 'Alt', AltRight: 'Alt der.', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backspace: 'Borrar', Tab: 'Tab', Comma: ',', Period: '.', Slash: '/', Semicolon: 'Ñ', Quote: '´', BracketLeft: '`', BracketRight: '+', Backslash: 'Ç', Minus: "'", Equal: '¡', IntlBackslash: '<' };
export function keyName(code) {
  if (!code) return '—';
  if (NAMES[code]) return NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}
