import { PALETTE, DEPARTMENT_THEME, HAIR_COLORS } from './palette.js';
import { CHARACTER, DESK, MONITOR, MONITOR_SCREEN, PLANT, ICONS, raster, drawText, textWidth } from './sprites.js';
import {
  WIDTH, HEIGHT, WALL_H, ZONES, SEATS_PER_ZONE, PLANT_OFFSET, seatPosition, assignSeats,
} from './office.js';

const DONE_ICON_MS = 4000;
const TILE = 8;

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
      monitor = 'on';
      icon = 'lens';
      iconBob = Math.floor(t / 300) % 2;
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

function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % 997;
}

/**
 * Arranca el bucle requestAnimationFrame sobre `canvas` (320×180 lógicos).
 * `getAgents()` devuelve el Map actual del store.
 * @returns {() => void} stop()
 */
export function startRenderer(canvas, getAgents) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const background = buildBackground();
  let rafId = 0;

  const loop = (t) => {
    const now = Date.now();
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

    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(rafId);
}
