import { PALETTE } from './palette.js';
import { ZONE_ANCHORS, DECOR_SIZE } from './anchors.js';
import { DOORS, DOOR_W, WALL_H } from './office.js';
import { LOUNGE_FURNITURE, FURNITURE_SIZE } from './lounge.js';
import { SOFA, TABLE, COUNTER, MACHINE, ARMCHAIR, handle, spriteCanvas, textWidth, drawText } from './sprites.js';

// Decoración estática de cada zona, dibujada una sola vez en el fondo.
// Todo son rectángulos de PALETTE a 1 px lógico, salvo los muebles de la sala (sprites).

const TILE = 8;

/** Sombra de 1 px bajo un objeto (opacidad suave). */
export function shadow(ctx, x, y, w) {
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x, y, w, 1);
  ctx.globalAlpha = 1;
}

/**
 * Cascarón de una zona: suelo en damero bajo la franja de pared, pared con zócalo y rótulo.
 * `rect` = { x, y, w, h } y `theme` = DEPARTMENT_THEME o LOUNGE_THEME.
 */
export function paintShell(ctx, rect, theme) {
  const { x, y, w, h } = rect;
  for (let ty = y + WALL_H; ty < y + h; ty += TILE) {
    for (let tx = x; tx < x + w; tx += TILE) {
      const even = ((tx - x) / TILE + (ty - y - WALL_H) / TILE) % 2 === 0;
      ctx.fillStyle = even ? theme.floorA : theme.floorB;
      ctx.fillRect(tx, ty, TILE, Math.min(TILE, y + h - ty));
    }
  }
  ctx.fillStyle = theme.wall;
  ctx.fillRect(x, y, w, WALL_H);
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x, y + WALL_H - 1, w, 1);
  const labelW = textWidth(theme.label);
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x + 4, y + 2, labelW + 6, 9);
  ctx.fillStyle = theme.shirt;
  ctx.fillRect(x + 5, y + 3, labelW + 4, 7);
  drawText(ctx, theme.label, x + 7, y + 4, PALETTE.w);
}

function paintWhiteboard(ctx, x, y) {
  const { w, h } = DECOR_SIZE.board;
  ctx.fillStyle = PALETTE.l;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  // Líneas de rotulador.
  ctx.fillStyle = PALETTE.L;
  ctx.fillRect(x + 3, y + 3, 8, 1);
  ctx.fillRect(x + 3, y + 6, 14, 1);
  ctx.fillRect(x + 3, y + 9, 6, 1);
  ctx.fillRect(x + 18, y + 12, 7, 1);
  // Post-its (4×4) con borde inferior más oscuro.
  const notes = [
    [x + 14, y + 13, PALETTE.y, PALETTE.o],
    [x + 21, y + 4, PALETTE.g, PALETTE.G],
    [x + 4, y + 13, PALETTE.c, PALETTE.L],
    [x + 22, y + 9, PALETTE.r, PALETTE.D],
  ];
  for (const [nx, ny, color, edge] of notes) {
    ctx.fillStyle = color;
    ctx.fillRect(nx, ny, 4, 3);
    ctx.fillStyle = edge;
    ctx.fillRect(nx, ny + 3, 4, 1);
  }
  // Bandeja y sombra.
  ctx.fillStyle = PALETTE.l;
  ctx.fillRect(x + 2, y + h, w - 4, 1);
  shadow(ctx, x + 3, y + h + 1, w - 6);
}

function paintBug(ctx, x, y) {
  ctx.fillStyle = PALETTE.r;
  ctx.fillRect(x, y, 4, 2);
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x - 1, y, 1, 1);
  ctx.fillRect(x + 4, y + 1, 1, 1);
  ctx.fillRect(x, y + 2, 1, 1);
  ctx.fillRect(x + 3, y + 2, 1, 1);
}

function paintBugBoard(ctx, x, y) {
  const { w, h } = DECOR_SIZE.bugboard;
  ctx.fillStyle = PALETTE.D;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = PALETTE.d;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  // Notas con chincheta roja.
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(x + 3, y + 3, 6, 5);
  ctx.fillStyle = PALETTE.L;
  ctx.fillRect(x + 4, y + 5, 4, 1);
  ctx.fillStyle = PALETTE.r;
  ctx.fillRect(x + 5, y + 3, 1, 1);
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(x + 16, y + 4, 6, 5);
  ctx.fillStyle = PALETTE.y;
  ctx.fillRect(x + 17, y + 6, 4, 1);
  ctx.fillStyle = PALETTE.r;
  ctx.fillRect(x + 19, y + 4, 1, 1);
  // Bugs.
  paintBug(ctx, x + 11, y + 12);
  paintBug(ctx, x + 22, y + 13);
  // Hilo rojo entre notas.
  ctx.fillStyle = PALETTE.r;
  ctx.fillRect(x + 9, y + 5, 7, 1);
}

function paintRack(ctx, x, y) {
  const { w, h } = DECOR_SIZE.rack;
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = PALETTE.m;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  // Unidades (slots) de 4 filas; los LEDs se animan en ambient.js.
  for (let u = 0; u < 5; u++) {
    const sy = y + 3 + u * 4;
    ctx.fillStyle = PALETTE.L;
    ctx.fillRect(x + 2, sy, w - 4, 3);
    ctx.fillStyle = PALETTE.k;
    ctx.fillRect(x + 2, sy + 2, w - 4, 1);
  }
  shadow(ctx, x + 1, y + h, w - 2);
}

function paintShelf(ctx, x, y) {
  const { w, h } = DECOR_SIZE.shelf;
  ctx.fillStyle = PALETTE.D;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  const planks = [y + 7, y + 14, y + 21];
  const BOOKS = [PALETTE.r, PALETTE.g, PALETTE.c, PALETTE.y, PALETTE.o, PALETTE.b, PALETTE.G, PALETTE.w];
  planks.forEach((py, s) => {
    ctx.fillStyle = PALETTE.d;
    ctx.fillRect(x + 1, py, w - 2, 1);
    let bx = x + 2;
    for (let i = 0; bx < x + w - 3; i++) {
      const bw = 1 + ((s + i) % 2);
      const bh = 3 + ((s * 2 + i) % 3);
      ctx.fillStyle = BOOKS[(i * 3 + s) % BOOKS.length];
      ctx.fillRect(bx, py - bh, bw, bh);
      bx += bw + 1;
    }
  });
  shadow(ctx, x + 1, y + h, w - 2);
}

/** Pinta la decoración de la zona según `ZONE_ANCHORS[zone.dept].decor` (coordenadas de zona). */
export function paintDecor(ctx, zone) {
  const d = ZONE_ANCHORS[zone.dept].decor;
  if (!d) return;
  const x = zone.x + d.x;
  const y = zone.y + d.y;
  switch (d.kind) {
    case 'board':
      paintWhiteboard(ctx, x, y);
      break;
    case 'rack':
      paintRack(ctx, x, y);
      break;
    case 'bugboard':
      paintBugBoard(ctx, x, y);
      break;
    case 'shelf':
      paintShelf(ctx, x, y);
      break;
    default:
      break;
  }
}

/** Marco y cristal de la ventana de la pared (la luz exterior se pinta en ambient.js). */
export function paintWindowFrame(ctx, zone) {
  const W = ZONE_ANCHORS[zone.dept].window;
  ctx.fillStyle = PALETTE.l;
  ctx.fillRect(zone.x + W.x, zone.y + W.y, W.w, W.h);
}

// Tabiques: dos píxeles de color oscuro en las posiciones de WALLS (ver office.js).
export function paintWalls(ctx, walls) {
  ctx.fillStyle = PALETTE.k;
  for (const w of walls) ctx.fillRect(w.x, w.y, w.w, w.h);
}

/**
 * Huecos de puerta: suelo oscuro de 16 px con marco de 1 px a ambos lados y umbral claro.
 * Se pintan después de los tabiques para que el hueco quede abierto.
 */
export function paintDoors(ctx) {
  for (const d of DOORS) {
    const y0 = d.y - 1;
    const h = WALL_H + 4;
    ctx.fillStyle = PALETTE.m;
    ctx.fillRect(d.x, y0, DOOR_W, h);
    ctx.fillStyle = PALETTE.k;
    ctx.fillRect(d.x - 1, y0, 1, h);
    ctx.fillRect(d.x + DOOR_W, y0, 1, h);
    ctx.fillStyle = PALETTE.l;
    ctx.fillRect(d.x, y0 + h - 2, DOOR_W, 1);
  }
}

const FURN = {
  sofa: handle('lounge-sofa', SOFA),
  table: handle('lounge-table', TABLE),
  counter: handle('lounge-counter', COUNTER),
  armchair: handle('lounge-armchair', ARMCHAIR),
};
const MACHINE_H = handle('lounge-machine', MACHINE);

/** Muebles estáticos de la sala (sombras y sprites). Coordenadas absolutas. */
export function paintLoungeFurniture(ctx) {
  for (const f of LOUNGE_FURNITURE) {
    const size = FURNITURE_SIZE[f.kind];
    shadow(ctx, f.x + 1, f.y + size.h, size.w - 2);
    ctx.drawImage(spriteCanvas(FURN[f.kind]), f.x, f.y);
    if (f.kind === 'counter') ctx.drawImage(spriteCanvas(MACHINE_H), f.x + 44, f.y - 8);
  }
}
