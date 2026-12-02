import { PALETTE } from './palette.js';
import { makeCanvas } from './sprites.js';
import { WALL_H, WIDTH, HEIGHT } from './office.js';
import { ZONE_ANCHORS } from './anchors.js';
import { SKY_BANDS, sunFraction, clockAngles } from './sky.js';
import { paintWindowFrame } from './decor.js';

// Efectos ambientales dinámicos: ventana con cielo, reloj, alarma, LEDs, tinte nocturno y halos.
// Todo se dibuja con rectángulos de PALETTE; los halos son sprites precalculados.

const STARS = [[2, 0], [9, 1], [15, 0], [20, 2], [5, 2], [12, 2], [22, 1]];
const CLOUD_A = ['.www..', 'wwwwww'];
const CLOUD_B = ['..ww', '.www', 'wwww'];
const CLOUD_TINT = { day: 'w', dusk: 'l', night: 'L' };
// Columnas de los LEDs dentro de cada unidad del rack (constante: sin asignaciones por frame).
const LED_DX = [3, 5, 8];

/** Dibuja un patrón de nube recortado a la ventana interior (ix, iy, iw, ih). */
function drawCloud(ctx, pattern, cx, cy, ix, iy, iw, ih, color) {
  ctx.fillStyle = PALETTE[color];
  for (let r = 0; r < pattern.length; r++) {
    const row = pattern[r];
    const py = cy + r;
    if (py < iy || py >= iy + ih) continue;
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== 'w') continue;
      const px = cx + c;
      if (px >= ix && px < ix + iw) ctx.fillRect(px, py, 1, 1);
    }
  }
}

/**
 * Ventana de la pared: cielo según la hora (día, atardecer, noche con estrellas y luna),
 * sol o luna, y nubes que avanzan despacio. Se pinta cada frame (son unos pocos rectángulos).
 */
export function drawWindow(ctx, zone, t, sky, reduced) {
  paintWindowFrame(ctx, zone);
  const W = ZONE_ANCHORS[zone.dept].window;
  const ix = zone.x + W.x + 1;
  const iy = zone.y + W.y + 1;
  const iw = W.w - 2;
  const ih = W.h - 2;
  const band = SKY_BANDS[sky.mode] ?? SKY_BANDS.day;

  ctx.fillStyle = PALETTE[band.top];
  ctx.fillRect(ix, iy, iw, 3);
  ctx.fillStyle = PALETTE[band.bottom];
  ctx.fillRect(ix, iy + 3, iw, ih - 3);

  if (sky.mode === 'night') {
    ctx.fillStyle = PALETTE.w;
    for (let i = 0; i < STARS.length; i++) {
      // Parpadeo desfasado por estrella: se apaga una de cada tres fases.
      if ((Math.floor(t / 700) + i) % 3 === 0) continue;
      ctx.fillRect(ix + STARS[i][0], iy + STARS[i][1], 1, 1);
    }
    // Luna creciente de 3×3.
    const mx = ix + 17;
    ctx.fillStyle = PALETTE.y;
    ctx.fillRect(mx + 1, iy, 2, 1);
    ctx.fillRect(mx, iy + 1, 3, 1);
    ctx.fillRect(mx + 1, iy + 2, 2, 1);
  } else {
    // Sol: 3×3 que recorre la ventana de izquierda a derecha durante el día.
    const sx = ix + Math.round(sunFraction(sky.hour) * (iw - 4));
    ctx.fillStyle = sky.mode === 'day' ? PALETTE.y : PALETTE.o;
    ctx.fillRect(sx + 1, iy, 1, 3);
    ctx.fillRect(sx, iy + 1, 3, 1);
  }

  // Nubes: 1 px cada ~300 ms (el doble de lento con reduced-motion). Desfase por zona.
  const speedMs = reduced ? 900 : 300;
  const off = ((zone.x * 3 + zone.y * 7) % 31) | 0;
  const color = CLOUD_TINT[sky.mode] ?? 'w';
  const span = iw + 8;
  const step = Math.floor(t / speedMs) + off;
  drawCloud(ctx, CLOUD_A, ix + (step % span) - 6, iy + 1, ix, iy, iw, ih, color);
  drawCloud(ctx, CLOUD_B, ix + ((step + 13) % span) - 4, iy + 1, ix, iy, iw, ih, color);

  // Montante central del cristal.
  ctx.fillStyle = PALETTE.l;
  ctx.fillRect(ix + 11, iy, 1, ih);
}

/** Reloj de pared con la hora local real. Dibujado por frame con las manecillas actuales. */
export function drawWallClock(ctx, zone, hours, minutes) {
  const C = ZONE_ANCHORS[zone.dept].clock;
  const x = zone.x + C.x;
  const y = zone.y + C.y;
  const cx = x + 4;
  const cy = y + 4;
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x + 1, y, 7, 9);
  ctx.fillRect(x, y + 1, 9, 7);
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(x + 1, y + 1, 7, 7);
  ctx.fillStyle = PALETTE.L;
  ctx.fillRect(cx, y + 1, 1, 1);
  ctx.fillRect(cx, y + 7, 1, 1);
  ctx.fillRect(x + 1, cy, 1, 1);
  ctx.fillRect(x + 7, cy, 1, 1);

  const { hour, minute } = clockAngles(hours, minutes);
  ctx.fillStyle = PALETTE.k;
  for (let i = 1; i <= 2; i++) {
    ctx.fillRect(cx + Math.round(Math.sin(hour) * i), cy - Math.round(Math.cos(hour) * i), 1, 1);
  }
  for (let i = 1; i <= 3; i++) {
    ctx.fillRect(cx + Math.round(Math.sin(minute) * i), cy - Math.round(Math.cos(minute) * i), 1, 1);
  }
  ctx.fillRect(cx, cy, 1, 1);
}

/**
 * Luz de alarma roja en la pared de la zona. Parpadea mientras haya algún agente en error
 * en esa zona; con reduced-motion parpadea más despacio.
 */
export function drawAlarm(ctx, zone, t, active, reduced) {
  const A = ZONE_ANCHORS[zone.dept].alarm;
  const x = zone.x + A.x;
  const y = zone.y + A.y;
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x, y, A.w, A.h);
  if (!active) {
    ctx.fillStyle = PALETTE.m;
    ctx.fillRect(x + 1, y + 1, 2, 2);
    return;
  }
  const on = Math.floor(t / (reduced ? 1000 : 350)) % 2 === 0;
  ctx.fillStyle = on ? PALETTE.r : PALETTE.D;
  ctx.fillRect(x + 1, y + 1, 2, 2);
  if (on) {
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = PALETTE.r;
    ctx.fillRect(zone.x, zone.y, zone.w, WALL_H);
    ctx.globalAlpha = 1;
  }
}

/**
 * LEDs parpadeantes del servidor (sobre el rack estático de Ingeniería).
 * Con reduced-motion se congelan en el patrón del instante 0.
 */
export function paintRackLeds(ctx, zone, t, reduced) {
  const D = ZONE_ANCHORS[zone.dept].decor;
  const x0 = zone.x + D.x;
  const y0 = zone.y + D.y;
  const time = reduced ? 0 : t;
  let k = 0;
  for (let u = 0; u < 5; u++) {
    const ly = y0 + 4 + u * 4;
    for (const dx of LED_DX) {
      const period = 150 + k * 53;
      const on = (Math.floor(time / period) + k) % 4 !== 0;
      const hot = k % 7 === 0;
      ctx.fillStyle = hot ? (on ? PALETTE.r : PALETTE.D) : on ? PALETTE.g : PALETTE.G;
      ctx.fillRect(x0 + dx, ly, 1, 1);
      k++;
    }
  }
}

/** Tinte nocturno sutil sobre toda la oficina. `night` en [0, 1]. */
export function drawNightTint(ctx, night) {
  if (night <= 0.01) return;
  ctx.globalAlpha = night * 0.28;
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalAlpha = 1;
}

// Halos precalculados: anillos concéntricos escalonados de 30×20 px, aditivos sobre la escena.
const glowCache = new Map();
function glowCanvas(name) {
  let canvas = glowCache.get(name);
  if (canvas) return canvas;
  canvas = makeCanvas(30, 20);
  const ctx = canvas.getContext('2d');
  const rings = [
    [0, 0, 30, 20, 0.14],
    [3, 2, 24, 16, 0.2],
    [7, 4, 16, 12, 0.26],
    [11, 6, 8, 8, 0.34],
  ];
  ctx.fillStyle = PALETTE[name];
  for (const [x, y, w, h, a] of rings) {
    ctx.globalAlpha = a;
    ctx.fillRect(x, y, w, h);
  }
  glowCache.set(name, canvas);
  return canvas;
}

/**
 * Halo de luz de una pantalla. `name` es una clave de PALETTE ('c' trabajo, 'r' error, 'g' hecho).
 * (cx, cy) es el centro en píxeles lógicos. Usa composición aditiva para verse más de noche.
 */
export function drawGlow(ctx, name, cx, cy, strength) {
  if (strength <= 0) return;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = Math.min(1, strength);
  ctx.drawImage(glowCanvas(name), Math.round(cx - 15), Math.round(cy - 10));
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
