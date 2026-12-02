import { PALETTE } from './palette.js';
import { TREE, GIFT_A, GIFT_B, SANTA_HAT, spriteCanvas, handle } from './sprites.js';
import { ZONE_ANCHORS, GIFT_OFFSET, XMAS } from './anchors.js';
import { shadow } from './decor.js';

// Decoración navideña: árbol (sustituye a la planta), regalos, guirnalda, luces, nieve y gorro.
// La parte estática se pinta una vez en el fondo; luces, guirnalda y nieve se dibujan por frame
// con rectángulos de 1 px y sin asignaciones. Todo se resuelve por zona (ZONE_ANCHORS[dept]).

const TREE_H = handle('xmas-tree', TREE);
const GIFT_A_H = handle('xmas-gift-a', GIFT_A);
const GIFT_B_H = handle('xmas-gift-b', GIFT_B);
const HAT_H = handle('xmas-hat', SANTA_HAT);

// Luces del árbol: [dx, dy] sobre el follaje de TREE (coordenadas relativas a la planta de la zona).
const TREE_LIGHTS = [[3, 4], [1, 5], [5, 5], [2, 6], [6, 6], [1, 7], [4, 7], [6, 7]];
const TREE_LIGHT_FILL = ['r', 'y', 'c', 'o', 'w'].map((k) => PALETTE[k]);
const GARLAND_FILL = ['r', 'g', 'y', 'c'].map((k) => PALETTE[k]);

// Cristal de la ventana (interior, sin marco). Ambas ventanas (PM e Ingeniería) miden lo mismo.
const SNOW_N = 5;
const MULLION_DX = 11; // columna del montante central dentro del cristal
const INNER_W = 24;
const INNER_H = 6;

/** Ventana de nieve: coordenada horizontal (px dentro del cristal) del copo `i` en `sec`. */
export function snowX(i, sec) {
  const base = (i * 9 + 3) % INNER_W;
  const sway = Math.sin(sec * 0.9 + i * 1.7) * 1.2;
  const x = Math.round(base + sway);
  return x < 0 ? 0 : x >= INNER_W ? INNER_W - 1 : x;
}

/** Coordenada vertical (px dentro del cristal, 0 ≤ y < alto interior) del copo `i` en `sec`. */
export function snowY(i, sec) {
  const speed = 1.2 + (i % 3) * 0.5; // px/s
  const v = (i * 2.7 + sec * speed) % INNER_H;
  return Math.floor(v < 0 ? v + INNER_H : v);
}

/** Pinta la parte estática de una zona navideña: sombra, árbol, regalos, cable y nieve del alféizar. */
export function paintChristmasZone(ctx, zone) {
  const A = ZONE_ANCHORS[zone.dept];
  const px = zone.x + A.plant.x;
  const py = zone.y + A.plant.y;
  shadow(ctx, px + 1, py + 11, 6);
  ctx.drawImage(spriteCanvas(TREE_H), px, py);

  const big = GIFT_OFFSET.big;
  const small = GIFT_OFFSET.small;
  shadow(ctx, px + big.dx + 1, py + big.dy + 5, 3);
  ctx.drawImage(spriteCanvas(GIFT_A_H), px + big.dx, py + big.dy);
  shadow(ctx, px + small.dx + 1, py + small.dy + 4, 2);
  ctx.drawImage(spriteCanvas(GIFT_B_H), px + small.dx, py + small.dy);

  if (A.window) {
    const W = A.window;
    // Cable de la guirnalda a lo largo del borde superior de la pared (las bombillas se animan).
    if (A.garland) {
      ctx.fillStyle = PALETTE.G;
      ctx.fillRect(zone.x, zone.y, zone.w, 1);
    }
    // Nieve acumulada en el alféizar (fila inferior de la ventana, bajo el marco).
    ctx.fillStyle = PALETTE.w;
    ctx.fillRect(zone.x + W.x, zone.y + W.y + W.h, W.w, 1);
  }
}

/** Luces del árbol en secuencia (una de cada tres apagada por fase). Con reduced-motion, fijas. */
export function drawTreeLights(ctx, zone, t, reduced) {
  const P = ZONE_ANCHORS[zone.dept].plant;
  const x0 = zone.x + P.x;
  const y0 = zone.y + P.y;
  const step = Math.floor(t / 250);
  for (let i = 0; i < TREE_LIGHTS.length; i++) {
    if (!reduced && (step + i) % 3 === 0) continue;
    ctx.fillStyle = TREE_LIGHT_FILL[i % TREE_LIGHT_FILL.length];
    ctx.fillRect(x0 + TREE_LIGHTS[i][0], y0 + TREE_LIGHTS[i][1], 1, 1);
  }
}

/** Bombillas de colores alternos sobre el borde superior de la pared; parpadean en grupos alternos. */
export function drawGarland(ctx, zone, t, reduced) {
  const step = Math.floor(t / 400);
  const n = Math.floor((zone.w - 4) / XMAS.garlandStep);
  for (let i = 0; i < n; i++) {
    if (!reduced && (step + i) % 2 !== 0) continue;
    ctx.fillStyle = GARLAND_FILL[i % GARLAND_FILL.length];
    ctx.fillRect(zone.x + 2 + i * XMAS.garlandStep, zone.y, 1, 1);
  }
}

/**
 * Nieve tras el cristal de la ventana de la zona, recortada al interior (cada copo se calcula
 * dentro del rectángulo). Con reduced-motion los copos quedan en su posición de t = 0 (estática).
 */
export function drawSnow(ctx, zone, t, reduced) {
  const W = ZONE_ANCHORS[zone.dept].window;
  if (!W) return;
  const sec = reduced ? 0 : t / 1000;
  const ox = zone.x + W.x + 1;
  const oy = zone.y + W.y + 1;
  // Semilla por zona: cada ventana tiene su propio patrón de copos.
  const seedBase = ((zone.x > 0 ? 1 : 0) + (zone.y > 0 ? 2 : 0)) * SNOW_N;
  ctx.fillStyle = PALETTE.w;
  for (let i = 0; i < SNOW_N; i++) {
    const seed = seedBase + i;
    const lx = snowX(seed, sec);
    if (lx === MULLION_DX) continue; // el montante queda por delante del cristal
    ctx.fillRect(ox + lx, oy + snowY(seed, sec), 1, 1);
  }
}

/** Gorro de Papá Noel sobre la cabeza del personaje (x, y = origen del personaje ya desplazado). */
export function drawSantaHat(ctx, x, y) {
  ctx.drawImage(spriteCanvas(HAT_H), x, y);
}
