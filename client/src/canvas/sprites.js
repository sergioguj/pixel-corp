import { PALETTE } from './palette.js';

// Sprites como matrices de caracteres: '.' = transparente, el resto = clave de PALETTE.
// Se rasterizan una sola vez (con caché) a un canvas fuera de pantalla.

const HEAD = [
  '................',
  '................',
  '.....kkkkkk.....',
  '....khhhhhhk....',
  '...khhhhhhhhk...',
  '...khsssssshk...',
  '...kssksskssk...',
  '...kssssssssk...',
  '....kssssssk....',
];
const BODY_TAIL = [
  '..kbbbbbbbbbbk..',
  '..kbbbbbbbbbbk..',
  '..kbbbbbbbbbbk..',
  '..kbbbbbbbbbbk..',
  '..kkkkkkkkkkkk..',
];

// Cuerpo de pie y en marcha: 9 filas de cabeza + 7 de cuerpo y piernas.
const WALK_TORSO = [
  '....kbbssbbk....',
  '...kbbbbbbbbk...',
  '...kbbbbbbbbk...',
  '...kbbbbbbbbk...',
  '...kkkkkkkkkk...',
];

export const CHARACTER = {
  sit: [...HEAD, '....kbbssbbk....', '...kbbbbbbbbk...', ...BODY_TAIL],
  typeA: [...HEAD, '....kbbssbbk.s..', '..skbbbbbbbbk...', ...BODY_TAIL],
  typeB: [...HEAD, '..s.kbbssbbk....', '...kbbbbbbbbks..', ...BODY_TAIL],
  // Paso izquierdo / derecho (2 frames de andar).
  walkA: [...HEAD, ...WALK_TORSO, '...kLLk..kLLk...', '..kkkk...kkkk...'],
  walkB: [...HEAD, ...WALK_TORSO, '....kLLk.kLLk...', '....kkkk.kkkk...'],
  // De pie (café): misma pose que walkB.
  stand: [...HEAD, ...WALK_TORSO, '....kLLk.kLLk...', '....kkkk.kkkk...'],
  // Tumbado de lado en el sofá, ojos cerrados (la cabeza queda a la izquierda).
  sleep: [
    '................',
    '................',
    '................',
    '................',
    '....kkkkkk......',
    '...khhhhhhk.....',
    '..khhhhhhhhk....',
    '..khssssssshk...',
    '..kskkkssssk....',
    '..kssssssssk....',
    '...kssssssk.....',
    '...kbbbbbbbbbbk.',
    '...kbbbbbbbbbbk.',
    '...kkkkkkkkkkkk.',
    '................',
    '................',
  ],
};

const DESK_W = 32;
export const DESK = [
  'k'.repeat(DESK_W),
  'k' + 'd'.repeat(DESK_W - 2) + 'k',
  'k' + 'D'.repeat(DESK_W - 2) + 'k',
  'k'.repeat(DESK_W),
  '.kD' + '.'.repeat(DESK_W - 6) + 'Dk.',
  '.kD' + '.'.repeat(DESK_W - 6) + 'Dk.',
  '.kk' + '.'.repeat(DESK_W - 6) + 'kk.',
];

// 'x' = pantalla; se sustituye por el color de encendido/apagado.
export const MONITOR = [
  'kkkkkkkkkkkk',
  'kLLLLLLLLLLk',
  'kLxxxxxxxxLk',
  'kLxxxxxxxxLk',
  'kLxxxxxxxxLk',
  'kLxxxxxxxxLk',
  'kLLLLLLLLLLk',
  'kkkkkkkkkkkk',
  '....kLLk....',
  '...kkkkkk...',
];
export const MONITOR_SCREEN = { x: 2, y: 2, w: 8, h: 4 };

export const PLANT = [
  '..g..g..',
  '.ggggGg.',
  'gGggGggg',
  '.gGgggG.',
  '..gGgg..',
  '...gg...',
  '..kkkk..',
  '.kooook.',
  '.kooook.',
  '..kook..',
  '..kkkk..',
];

// Árbol de Navidad (8×11, misma huella que la planta). Las luces se pintan por frame encima.
export const TREE = [
  '...y....',
  '..yyy...',
  '...y....',
  '...gg...',
  '..gggG..',
  '.gggGgg.',
  'gggGgggG',
  '.gggGggg',
  '..kkkk..',
  '.kooook.',
  '..kkkk..',
];

// Regalos al pie del árbol.
export const GIFT_A = [
  '.y.y.',
  'yyyyy',
  'rryrr',
  'rryrr',
  'kkkkk',
];
export const GIFT_B = [
  'gwwG',
  'gwwG',
  'gwwG',
  'kkkk',
];

// Gorro de Papá Noel (16×3): se superpone a las filas 0–2 del personaje, donde la cabeza
// no tiene contenido útil (la cabeza ocupa desde la fila 2 con su contorno).
export const SANTA_HAT = [
  '.........rrw....',
  '......rrrrr.....',
  '....kwwwwwwk....',
];

// Sala de descanso: muebles (esquina superior izquierda = origen de FURNITURE_SIZE en lounge.js).
export const SOFA = [
  'k'.repeat(32),
  'k' + 'r'.repeat(30) + 'k',
  'k' + 'r'.repeat(15) + 'k' + 'r'.repeat(14) + 'k',
  'k' + 'r'.repeat(30) + 'k',
  'k' + 'r'.repeat(30) + 'k',
  'k' + 'r'.repeat(30) + 'k',
  'k' + 'r'.repeat(30) + 'k',
  'k' + 'r'.repeat(30) + 'k',
  'k' + 'r'.repeat(30) + 'k',
  'k' + 'r'.repeat(30) + 'k',
  'k' + 'd'.repeat(30) + 'k',
  'k'.repeat(32),
];
export const TABLE = [
  '..' + 'k'.repeat(16) + '..',
  '.k' + 'd'.repeat(16) + 'k.',
  'k' + 'd'.repeat(18) + 'k',
  'k' + 'D'.repeat(18) + 'k',
  '.k' + 'D'.repeat(16) + 'k.',
  '.........kk.........',
  '.........kk.........',
  '........kkkk........',
  '.......kkkkkk.......',
  '.......kkkkkk.......',
];
export const COUNTER = [
  'k'.repeat(52),
  'k' + 'l'.repeat(50) + 'k',
  'k' + 'L'.repeat(50) + 'k',
  'k' + 'D'.repeat(50) + 'k',
  'k' + 'D'.repeat(50) + 'k',
  'k' + 'D'.repeat(50) + 'k',
  'k' + 'D'.repeat(50) + 'k',
  'k' + 'D'.repeat(50) + 'k',
  'k' + 'D'.repeat(50) + 'k',
  'k'.repeat(52),
];
// Cafetera sobre la barra (8×8).
export const MACHINE = [
  'kkkkkkkk',
  'kLLLLLLk',
  'kLcLLcLk',
  'kLLLLLLk',
  'kkkkkkkk',
  'kmmmmmmk',
  'kmmmmmmk',
  'kkkkkkkk',
];
export const ARMCHAIR = [
  'k'.repeat(16),
  ...Array.from({ length: 11 }, () => 'k' + 'o'.repeat(14) + 'k'),
  'k' + 'D'.repeat(14) + 'k',
  'k'.repeat(16),
];
// Objetos en la mano: taza (4×4) y libro (6×4).
export const MUG = [
  '.kk.',
  'kwwk',
  'kwwk',
  'kkkk',
];
export const BOOK = [
  'kkkkkk',
  'krrrrk',
  'kwwwwk',
  'kkkkkk',
];

export const ICONS = {
  zzz: [
    'wwww....',
    '..w.....',
    '.w......',
    'wwww.www',
    '......w.',
    '.....w..',
    '.....www',
    '........',
  ],
  check: [
    '........',
    '.......g',
    '......gg',
    'g....gg.',
    'gg..gg..',
    '.gggg...',
    '..gg....',
    '........',
  ],
  bang: [
    '...rr...',
    '...rr...',
    '...rr...',
    '...rr...',
    '...rr...',
    '........',
    '...rr...',
    '...rr...',
  ],
};

// Fuente bitmap 3×5 (filas de arriba abajo, 15 bits por glifo).
const FONT = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
  I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100',
  Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010',
  8: '111101111101111', 9: '111101111001110',
  '-': '000000111000000', '.': '000000000000010', _: '000000000000111',
  '/': '001001010100100', ':': '000010000010000', '+': '000010111010000',
  ' ': '000000000000000',
  // Puntuación extra para los bocadillos.
  ',': '000000000010100', '!': '010010010000010', '?': '110001010000010',
  '(': '010100100100010', ')': '010001001001010', "'": '010010000000000',
  '#': '101111101111101',
};
export const FONT_W = 3;
export const FONT_H = 5;

export const makeCanvas = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

const cache = new Map();
const TEXT_CACHE_MAX = 300;
const textCache = new Map();

/** Clave de una variante de sprite: nombre + overrides ordenados (sin JSON.stringify). */
export function spriteKey(name, overrides = {}) {
  let key = name;
  for (const ch of Object.keys(overrides).sort()) key += `|${ch}=${overrides[ch]}`;
  return key;
}

/**
 * Handle precalculado de un sprite: la clave se calcula una vez, al crearlo, y no en cada frame.
 * Úsalo en el bucle de render con `spriteCanvas(handle)`.
 */
export function handle(name, rows, overrides = {}) {
  return { key: spriteKey(name, overrides), rows, overrides };
}

function rasterize(rows, overrides) {
  const h = rows.length;
  const w = rows[0].length;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      if (ch === '.') continue;
      ctx.fillStyle = overrides[ch] ?? PALETTE[ch] ?? '#ff00ff';
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

/** Canvas rasterizado de un handle (cacheado). Camino caliente: sin asignaciones. */
export function spriteCanvas(h) {
  let canvas = cache.get(h.key);
  if (!canvas) {
    canvas = rasterize(h.rows, h.overrides);
    cache.set(h.key, canvas);
  }
  return canvas;
}

/**
 * Rasteriza una matriz de caracteres. `overrides` sustituye colores por clave
 * (p. ej. { b: '#b13e53' } para la camisa del departamento).
 */
export function raster(name, rows, overrides = {}) {
  return spriteCanvas(handle(name, rows, overrides));
}

/**
 * Texto de la fuente 3×5 rasterizado a un canvas fuera de pantalla (cacheado por texto+píxel+color).
 * `px` es el tamaño de cada píxel de fuente en las unidades de destino.
 */
export function textCanvas(text, px, color) {
  const str = String(text).toUpperCase();
  const key = `${px}|${color}|${str}`;
  let canvas = textCache.get(key);
  if (canvas) return canvas;
  if (textCache.size >= TEXT_CACHE_MAX) textCache.clear();
  canvas = makeCanvas(Math.max(1, textWidth(str) * px), FONT_H * px);
  drawTextPx(canvas.getContext('2d'), str, 0, 0, px, color);
  textCache.set(key, canvas);
  return canvas;
}

/**
 * Dibuja texto con la fuente 3×5. `px` es el tamaño de cada píxel de fuente en las
 * unidades actuales del contexto (1 = lógico). Devuelve el ancho en esas unidades.
 */
export function drawTextPx(ctx, text, x, y, px, color) {
  ctx.fillStyle = color;
  const str = String(text).toUpperCase();
  for (let i = 0; i < str.length; i++) {
    const glyph = FONT[str[i]] ?? FONT[' '];
    const gx = x + i * (FONT_W + 1) * px;
    for (let b = 0; b < 15; b++) {
      if (glyph[b] === '1') ctx.fillRect(gx + (b % 3) * px, y + Math.floor(b / 3) * px, px, px);
    }
  }
  return textWidth(str) * px;
}

/** Dibuja texto con la fuente 3×5 en coordenadas lógicas. Devuelve el ancho en px. */
export function drawText(ctx, text, x, y, color) {
  return drawTextPx(ctx, text, x, y, 1, color);
}

export const textWidth = (text) => Math.max(0, String(text).length * (FONT_W + 1) - 1);
