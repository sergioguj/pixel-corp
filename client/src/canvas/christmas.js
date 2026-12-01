import { PALETTE } from './palette.js';
import { TREE, GIFT_A, GIFT_B, SANTA_HAT, spriteCanvas, handle } from './sprites.js';
import { PLANT_OFFSET } from './office.js';
import { ZONE_ANCHORS, XMAS } from './anchors.js';
import { shadow } from './decor.js';

// Decoración navideña: árbol (sustituye a la planta), regalos, guirnalda, luces, nieve y gorro.
// La parte estática se pinta una vez en el fondo; luces, guirnalda y nieve se dibujan por frame
// con rectángulos de 1 px y sin asignaciones.

const TREE_H = handle('xmas-tree', TREE);
const GIFT_A_H = handle('xmas-gift-a', GIFT_A);
const GIFT_B_H = handle('xmas-gift-b', GIFT_B);
const HAT_H = handle('xmas-hat', SANTA_HAT);

// Luces del árbol: [dx, dy] sobre el follaje de TREE (coordenadas relativas a PLANT_OFFSET).
const TREE_LIGHTS = [[3, 4], [1, 5], [5, 5], [2, 6], [6, 6], [1, 7], [4, 7], [6, 7]];
const TREE_LIGHT_FILL = ['r', 'y', 'c', 'o', 'w'].map((k) => PALETTE[k]);
const GARLAND_FILL = ['r', 'g', 'y', 'c'].map((k) => PALETTE[k]);

// Ventana: interior (sin marco) relativo a la zona. El montante central está en la columna 11.
const WIN = ZONE_ANCHORS.window;
const INNER = { x: WIN.x + 1, y: WIN.y + 1, w: WIN.w - 2, h: WIN.h - 2 };
const MULLION_DX = 11;
const SNOW_N = 5;

/** Ventana de nieve: coordenada horizontal (px dentro del cristal) del copo `i` en `sec`. */
export function snowX(i, sec) {
  const base = (i * 9 + 3) % INNER.w;
  const sway = Math.sin(sec * 0.9 + i * 1.7) * 1.2;
  const x = Math.round(base + sway);
  return x < 0 ? 0 : x >= INNER.w ? INNER.w - 1 : x;
}

/** Coordenada vertical (px dentro del cristal, 0 ≤ y < alto interior) del copo `i` en `sec`. */
export function snowY(i, sec) {
  const speed = 1.2 + (i % 3) * 0.5; // px/s
  const v = (i * 2.7 + sec * speed) % INNER.h;
  return Math.floor(v < 0 ? v + INNER.h : v);
}

/** Pinta la parte estática de una zona navideña: sombra, árbol, regalos, cable y nieve del alféizar. */
export function paintChristmasZone(ctx, zone) {
  const px = zone.x + PLANT_OFFSET.x;
  const py = zone.y + PLANT_OFFSET.y;
  shadow(ctx, px + 1, py + 11, 6);
  ctx.drawImage(spriteCanvas(TREE_H), px, py);

  const big = XMAS.giftBig;
  const small = XMAS.giftSmall;
  shadow(ctx, zone.x + big.x + 1, zone.y + big.y + 5, 3);
  ctx.drawImage(spriteCanvas(GIFT_A_H), zone.x + big.x, zone.y + big.y);
  shadow(ctx, zone.x + small.x + 1, zone.y + small.y + 4, 2);
  ctx.drawImage(spriteCanvas(GIFT_B_H), zone.x + small.x, zone.y + small.y);

  // Cable de la guirnalda a lo largo del borde superior de la pared (las bombillas se animan).
  ctx.fillStyle = PALETTE.G;
  ctx.fillRect(zone.x, zone.y, zone.w, 1);

  // Nieve acumulada en el alféizar (fila inferior de la ventana, bajo el marco).
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(zone.x + WIN.x, zone.y + WIN.y + WIN.h, WIN.w, 1);
}

/** Luces del árbol en secuencia (una de cada tres apagada por fase). Con reduced-motion, fijas. */
export function drawTreeLights(ctx, zone, t, reduced) {
  const x0 = zone.x + PLANT_OFFSET.x;
  const y0 = zone.y + PLANT_OFFSET.y;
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
 * Nieve tras el cristal de la ventana, recortada al interior (cada copo se calcula dentro del
 * rectángulo). Con reduced-motion los copos quedan en su posición de t = 0 (estática).
 */
export function drawSnow(ctx, zone, t, reduced) {
  const sec = reduced ? 0 : t / 1000;
  const ox = zone.x + INNER.x;
  const oy = zone.y + INNER.y;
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
