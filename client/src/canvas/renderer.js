import { PALETTE, DEPARTMENT_THEME, HAIR_COLORS } from './palette.js';
import { CHARACTER, DESK, MONITOR, MONITOR_SCREEN, PLANT, ICONS, raster, drawText, drawTextPx, textWidth } from './sprites.js';
import {
  WIDTH, HEIGHT, WALL_H, ZONES, SEATS_PER_ZONE, PLANT_OFFSET, seatPosition, assignSeats,
} from './office.js';
import { BUBBLE, bubbleText, glyphPixel, layoutBubble } from './bubble.js';

const DONE_ICON_MS = 4000;
const TILE = 8;
const BUBBLE_BOB_MS = 500;
// Estados que muestran bocadillo con la tarea actual.
const BUBBLE_STATUSES = new Set(['working', 'reviewing']);
// Posición de la cabeza respecto al puesto (centro del sprite y fila del pelo).
const HEAD_DX = 8;
const HEAD_DY = 2;

// Desplazamientos de cada elemento respecto a la posición del personaje en el puesto.
const DESK_DX = -2;
const DESK_DY = 11;
const MONITOR_DX = 17;
const MONITOR_DY = 1;
const ICON_DX = 4;
const ICON_DY = -9;
const NAME_DY = 19;

/** Fondo estático (suelos, paredes, rótulos, plantas, escritorios vacíos). Se pinta una vez. */
function buildBackground() {
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(WIDTH, HEIGHT)
    : Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
  const ctx = canvas.getContext('2d');

  for (const zone of Object.values(ZONES)) {
    const theme = DEPARTMENT_THEME[zone.dept];
    // Suelo en damero.
    for (let ty = zone.y + WALL_H; ty < zone.y + zone.h; ty += TILE) {
      for (let tx = zone.x; tx < zone.x + zone.w; tx += TILE) {
        const even = ((tx - zone.x) / TILE + (ty - zone.y - WALL_H) / TILE) % 2 === 0;
        ctx.fillStyle = even ? theme.floorA : theme.floorB;
        ctx.fillRect(tx, ty, TILE, Math.min(TILE, zone.y + zone.h - ty));
      }
    }
    // Pared con zócalo y rótulo.
    ctx.fillStyle = theme.wall;
    ctx.fillRect(zone.x, zone.y, zone.w, WALL_H);
    ctx.fillStyle = PALETTE.k;
    ctx.fillRect(zone.x, zone.y + WALL_H - 1, zone.w, 1);
    const labelW = textWidth(theme.label);
    ctx.fillStyle = PALETTE.k;
    ctx.fillRect(zone.x + 4, zone.y + 2, labelW + 6, 9);
    ctx.fillStyle = theme.shirt;
    ctx.fillRect(zone.x + 5, zone.y + 3, labelW + 4, 7);
    drawText(ctx, theme.label, zone.x + 7, zone.y + 4, PALETTE.w);

    ctx.drawImage(raster('plant', PLANT), zone.x + PLANT_OFFSET.x, zone.y + PLANT_OFFSET.y);
  }

  // Tabiques entre zonas.
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(WIDTH / 2 - 1, 0, 2, HEIGHT);
  ctx.fillRect(0, HEIGHT / 2 - 1, WIDTH, 2);
  return canvas;
}

function drawMonitor(ctx, x, y, mode, t, seed) {
  const screenColor = { off: PALETTE.m, on: PALETTE.G, error: PALETTE.r, done: PALETTE.g }[mode];
  ctx.drawImage(raster('monitor', MONITOR, { x: screenColor }), x, y);
  if (mode !== 'on') return;
  // "Código" desplazándose en la pantalla encendida.
  const { x: sx, y: sy, w, h } = MONITOR_SCREEN;
  const scroll = Math.floor(t / 200) + seed;
  for (let row = 0; row < h; row++) {
    const len = 2 + ((scroll + row) * 7 + seed) % (w - 2);
    const indent = ((scroll + row) * 3) % 3;
    ctx.fillStyle = row % 2 ? PALETTE.c : PALETTE.w;
    ctx.fillRect(x + sx + indent, y + sy + row, Math.min(len, w - indent), 1);
  }
}

function drawSeat(ctx, { agentId, agent, index }, t, now) {
  const { x, y } = seatPosition(agent.department, index);
  const theme = DEPARTMENT_THEME[agent.department];
  const seed = hash(agentId);
  const status = agent.status;
  const age = now - agent.since;

  let frame = 'sit';
  let monitor = 'off';
  let icon = null;
  let iconBob = 0;

  switch (status) {
    case 'working':
      frame = Math.floor(t / 180 + seed) % 2 ? 'typeA' : 'typeB';
      monitor = 'on';
      break;
    case 'reviewing':
      // Sin icono: el bocadillo con la tarea ocupa su lugar (ver drawBubble).
      monitor = 'on';
      break;
    case 'done':
      monitor = 'done';
      if (age < DONE_ICON_MS) {
        icon = 'check';
        iconBob = age < 300 ? -1 : 0;
      }
      break;
    case 'error':
      monitor = 'error';
      if (Math.floor(t / 250) % 2) icon = 'bang';
      break;
    default: // idle
      icon = 'zzz';
      iconBob = -(Math.floor(t / 500 + seed) % 3);
  }

  const hair = HAIR_COLORS[seed % HAIR_COLORS.length];
  ctx.drawImage(
    raster(`char-${frame}`, CHARACTER[frame], { b: theme.shirt, h: hair }),
    x, y,
  );
  ctx.drawImage(raster('desk', DESK), x + DESK_DX, y + DESK_DY);
  drawMonitor(ctx, x + MONITOR_DX, y + MONITOR_DY, monitor, t, seed);
  if (icon) ctx.drawImage(raster(`icon-${icon}`, ICONS[icon]), x + ICON_DX, y + ICON_DY + iconBob);

  const name = agentId.length > 8 ? agentId.slice(0, 8) : agentId;
  drawText(ctx, name, x + DESK_DX, y + NAME_DY, PALETTE.w);
}

function drawEmptySeat(ctx, dept, index) {
  const { x, y } = seatPosition(dept, index);
  ctx.drawImage(raster('desk', DESK), x + DESK_DX, y + DESK_DY);
  ctx.drawImage(raster('monitor', MONITOR, { x: PALETTE.m }), x + MONITOR_DX, y + MONITOR_DY);
}

/**
 * Bocadillo de cómic: contorno negro 1px lógico, relleno blanco, colita hacia la cabeza
 * y texto en píxeles de pantalla (más pequeño que la rejilla lógica, siempre nítido).
 */
function paintBubble(ctx, rect, bob, scale) {
  const { x, w, h, tailX, text } = rect;
  const y = Math.max(0, rect.y + bob); // nunca por encima del canvas
  const bottom = y + h; // primera fila bajo el cuerpo (donde nace la colita)

  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);

  // Colita: abre el borde inferior y dibuja un triángulo de 2 filas + punta.
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(tailX - 2, bottom - 1, 1, 1);
  ctx.fillRect(tailX + 2, bottom - 1, 1, 1);
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(tailX - 1, bottom - 1, 3, 1);
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(tailX - 1, bottom, 1, 1);
  ctx.fillRect(tailX + 1, bottom, 1, 1);
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(tailX, bottom, 1, 1);
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(tailX, bottom + 1, 1, 1);

  // Texto en coordenadas de pantalla enteras: sin transformación lógica, para que los píxeles salgan nítidos.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawTextPx(
    ctx, text,
    (x + 1 + BUBBLE.PAD_X) * scale, (y + 1 + BUBBLE.PAD_Y) * scale,
    glyphPixel(scale), PALETTE.k,
  );
  ctx.restore();
}

/** Bocadillo de tarea sobre la cabeza del agente (se pinta en la pasada final). */
function drawBubble(ctx, { agent, index }, t, scale) {
  const { x, y } = seatPosition(agent.department, index);
  const rect = layoutBubble({
    text: bubbleText(agent.task, agent.status, BUBBLE.MAX_TEXT_W, scale),
    headX: x + HEAD_DX,
    headY: y + HEAD_DY,
    scale,
  });
  // Pequeño "bob" vertical para que se vea que el agente está activo.
  const bob = -(Math.floor(t / BUBBLE_BOB_MS) % 2);
  paintBubble(ctx, rect, bob, scale);
}

function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % 997;
}

/**
 * Arranca el bucle requestAnimationFrame sobre `canvas`.
 * El canvas tiene el backing store de WIDTH×HEIGHT × escala entera, con transformación
 * lógica para el fondo y los sprites. `getAgents()` devuelve el Map actual del store;
 * `getScale()` la escala entera vigente (cambios se aplican en el siguiente frame).
 * @returns {() => void} stop()
 */
export function startRenderer(canvas, getAgents, getScale = () => 1) {
  const ctx = canvas.getContext('2d');
  const background = buildBackground();
  let rafId = 0;
  let appliedScale = 0;

  // Ajusta el backing store a la escala. Redimensionar el canvas resetea el contexto.
  const applyScale = (scale) => {
    canvas.width = WIDTH * scale;
    canvas.height = HEIGHT * scale;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    appliedScale = scale;
  };

  const loop = (t) => {
    const now = Date.now();
    const scale = Math.max(1, Math.floor(getScale()));
    if (scale !== appliedScale) applyScale(scale);
    ctx.drawImage(background, 0, 0);

    const { seated, overflow } = assignSeats(getAgents());
    const occupied = new Set(seated.map((s) => `${s.agent.department}:${s.index}`));
    for (const dept of Object.keys(ZONES)) {
      for (let i = 0; i < SEATS_PER_ZONE; i++) {
        if (!occupied.has(`${dept}:${i}`)) drawEmptySeat(ctx, dept, i);
      }
      if (overflow[dept] > 0) {
        const zone = ZONES[dept];
        const label = `+${overflow[dept]}`;
        drawText(ctx, label, zone.x + zone.w - textWidth(label) - 4, zone.y + 4, PALETTE.y);
      }
    }
    for (const seat of seated) drawSeat(ctx, seat, t, now);
    // Pasada final: los bocadillos quedan por encima de puestos y personajes.
    for (const seat of seated) {
      if (BUBBLE_STATUSES.has(seat.agent.status)) drawBubble(ctx, seat, t, scale);
    }

    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(rafId);
}
