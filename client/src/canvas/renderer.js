import { PALETTE, DEPARTMENT_THEME, HAIR_COLORS } from './palette.js';
import { CHARACTER, DESK, MONITOR, MONITOR_SCREEN, PLANT, ICONS, handle, spriteCanvas, textCanvas, drawText, textWidth, makeCanvas } from './sprites.js';
import {
  WIDTH, HEIGHT, WALL_H, ZONES, SEATS_PER_ZONE, PLANT_OFFSET, seatPosition, assignSeatsMemo,
} from './office.js';
import { BUBBLE, bubbleText, glyphPixel, layoutBubble, popScale, POP_MS } from './bubble.js';
import { STATION as S } from './anchors.js';
import { paintDecor, shadow } from './decor.js';
import { drawWindow, drawWallClock, drawAlarm, paintRackLeds, drawNightTint, drawGlow } from './ambient.js';
import { createParticles } from './particles.js';
import { makeSky } from './sky.js';
import { shortLabel } from './label.js';
import { currentSeason } from './season.js';
import { paintChristmasZone, drawSnow, drawTreeLights, drawGarland, drawSantaHat } from './christmas.js';

const DONE_ICON_MS = 4000;
const SEASON_CHECK_MS = 60000; // la temporada se reevalúa como mucho una vez por minuto
const TILE = 8;
const BUBBLE_BOB_MS = 500;
const BUBBLE_STATUSES = new Set(['working', 'reviewing']);
const GLOW_FOR_STATUS = { working: 'c', reviewing: 'c', error: 'r', done: 'g' };
const HOP_MS = 480;
const HOP_PX = 3;
const CONFETTI_N = 36;
const CONFETTI_WINDOW_MS = 1500; // solo se celebra un "done" recién recibido
const IDLE_WINDOW_MS = 500;
const SKY_REFRESH_MS = 1000;
const MAX_PARTICLES = 240;
const NAME_CHARS = 8;
const DEPTS = Object.keys(ZONES);
const ZONE_LIST = Object.values(ZONES);

// Desplazamientos de cada elemento respecto a la posición del personaje en el puesto.
const { DESK_DX, DESK_DY, MONITOR_DX, MONITOR_DY, ICON_DX, ICON_DY, NAME_DY, HEAD_DX, HEAD_DY } = S;

// ---------- Sprites precalculados (handles con clave fija; nada de JSON en el bucle) ----------

const FRAMES = ['sit', 'typeA', 'typeB'];
// CHAR_HANDLES[frame][dept][hairIdx]
const CHAR_HANDLES = Object.fromEntries(FRAMES.map((f) => [f, Object.fromEntries(DEPTS.map((d) => [
  d,
  HAIR_COLORS.map((hair) => handle(`char-${f}`, CHARACTER[f], { b: DEPARTMENT_THEME[d].shirt, h: hair })),
]))]));
const MON_HANDLES = {
  off: handle('monitor', MONITOR, { x: PALETTE.m }),
  on: handle('monitor', MONITOR, { x: PALETTE.G }),
  error: handle('monitor', MONITOR, { x: PALETTE.r }),
  done: handle('monitor', MONITOR, { x: PALETTE.g }),
};
const DESK_H = handle('desk', DESK);
const ICON_H = {
  zzz: handle('icon-zzz', ICONS.zzz),
  check: handle('icon-check', ICONS.check),
  bang: handle('icon-bang', ICONS.bang),
};
const PLANT_H = handle('plant', PLANT);
const CONFETTI_SETS = [PALETTE.r, PALETTE.y, PALETTE.g, PALETTE.c, PALETTE.o, PALETTE.w].map((c) => [c]);
const SPARK_SET = [PALETTE.w, PALETTE.y, PALETTE.o];
const SMOKE_SET = [PALETTE.m, PALETTE.L, PALETTE.l];

/**
 * Fondo estático (suelos, paredes, rótulos, plantas, decoración, sombras). Se pinta una vez por
 * temporada: con 'christmas' el árbol sustituye a la planta y se añade la decoración navideña.
 */
function buildBackground(season) {
  const canvas = makeCanvas(WIDTH, HEIGHT);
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

    paintDecor(ctx, zone);

    if (season === 'christmas') {
      paintChristmasZone(ctx, zone);
    } else {
      const px = zone.x + PLANT_OFFSET.x;
      const py = zone.y + PLANT_OFFSET.y;
      shadow(ctx, px + 1, py + 11, 6);
      ctx.drawImage(spriteCanvas(PLANT_H), px, py);
    }
  }

  // Tabiques entre zonas.
  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(WIDTH / 2 - 1, 0, 2, HEIGHT);
  ctx.fillRect(0, HEIGHT / 2 - 1, WIDTH, 2);
  return canvas;
}

function drawMonitor(ctx, x, y, mode, t, seed) {
  ctx.drawImage(spriteCanvas(MON_HANDLES[mode]), x, y);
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

/** Personaje: si hay desplazamiento de cabeza (idle), la cabeza se dibuja aparte. */
function drawCharacter(ctx, img, x, y, hx, hy) {
  if (!hx && !hy) {
    ctx.drawImage(img, x, y);
    return;
  }
  const H = S.HEAD_ROWS;
  ctx.drawImage(img, 0, H, S.CHAR_W, S.CHAR_H - H, x, y + H, S.CHAR_W, S.CHAR_H - H);
  ctx.drawImage(img, 0, 0, S.CHAR_W, H, x + hx, y + hy, S.CHAR_W, H);
}

/** Puesto vacío: sombra, escritorio y monitor apagado. */
function drawEmptySeat(ctx, dept, index) {
  const { x, y } = seatPosition(dept, index);
  shadow(ctx, x + DESK_DX + 2, y + S.SHADOW_DY, S.DESK_W - 4);
  ctx.drawImage(spriteCanvas(DESK_H), x + DESK_DX, y + DESK_DY);
  drawMonitor(ctx, x + MONITOR_DX, y + MONITOR_DY, 'off', 0, 0);
}

/** Desplazamiento de cabeza de idle: periodo y fase deterministas por agentId. */
function idleOffset(st, now) {
  const period = 4200 + (st.seed % 6) * 900;
  const phase = (now + ((st.seed * 379) % period)) % period;
  if (phase >= IDLE_WINDOW_MS) return null;
  return st.seed % 2 ? { hx: 1, hy: 0 } : { hx: 0, hy: -1 };
}

/**
 * Bocadillo de cómic: contorno negro 1 px lógico, relleno blanco, colita hacia la cabeza.
 * `grow` < 1 dibuja la versión en pop-in (sin colita ni texto).
 */
function paintBubble(ctx, rect, bob, scale, grow, textImg) {
  const { x, w, h, tailX } = rect;
  const top = Math.max(0, rect.y + bob);
  const full = grow >= 1;
  const bw = full ? w : Math.max(3, Math.round(w * grow));
  const bh = full ? h : Math.max(3, Math.round(h * grow));
  const bx = x + ((w - bw) >> 1);
  const by = top + ((h - bh) >> 1);

  ctx.fillStyle = PALETTE.k;
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = PALETTE.w;
  ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
  if (!full) return;

  // Colita: abre el borde inferior y dibuja un triángulo de 2 filas + punta.
  const bottom = top + h;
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

  // Texto cacheado en coordenadas de pantalla enteras (nítido, sin transformación lógica).
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(
    textImg,
    Math.round((x + 1 + BUBBLE.PAD_X) * scale),
    Math.round((top + 1 + BUBBLE.PAD_Y) * scale),
  );
  ctx.restore();
}

/**
 * Arranca el bucle requestAnimationFrame sobre `canvas`.
 * El canvas tiene el backing store de WIDTH×HEIGHT × escala entera, con transformación
 * lógica para el fondo y los sprites. `getAgents()` devuelve el Map actual del store;
 * `getScale()` la escala entera vigente (cambios se aplican en el siguiente frame);
 * `getSelected()` devuelve el agentId seleccionado o null (se resalta con corchetes y una flecha).
 * Respeta prefers-reduced-motion y pausa el bucle si document.hidden.
 * La temporada (decoración navideña en diciembre o con ?season=christmas) se reevalúa como mucho
 * una vez por minuto y regenera el fondo si cambia. `options.season` (opcional) la fuerza
 * ('christmas' o null) y se usa en pruebas.
 * @returns {() => void} stop()
 */
export function startRenderer(canvas, getAgents, getScale = () => 1, getSelected = () => null, options = {}) {
  const ctx = canvas.getContext('2d');
  const forcedSeason = options.season;
  const seasonFor = (date) => (forcedSeason !== undefined ? forcedSeason : currentSeason(date));
  let season = seasonFor(new Date());
  let seasonAt = Date.now();
  let background = buildBackground(season);
  const particles = createParticles(MAX_PARTICLES);
  const states = new Map();
  const errorsByDept = Object.fromEntries(DEPTS.map((d) => [d, 0]));
  const occupied = Object.fromEntries(DEPTS.map((d) => [d, new Array(SEATS_PER_ZONE).fill(false)]));
  let rafId = 0;
  let appliedScale = 0;
  let lastT = null;
  let frameNo = 0;
  let sky = null;
  let skyAt = -Infinity;

  const mq = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reduced = !!mq?.matches;
  const onMotionChange = () => { reduced = !!mq.matches; };
  mq?.addEventListener?.('change', onMotionChange);

  // Ajusta el backing store a la escala. Redimensionar el canvas resetea el contexto.
  const applyScale = (scale) => {
    canvas.width = WIDTH * scale;
    canvas.height = HEIGHT * scale;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    appliedScale = scale;
  };

  const currentSky = (now) => {
    if (!sky || now - skyAt >= SKY_REFRESH_MS) {
      sky = makeSky(new Date(now));
      skyAt = now;
    }
    return sky;
  };

  /** Ráfaga de confeti: 36 partículas que suben y caen. */
  const burstConfetti = (x, y) => {
    for (let i = 0; i < CONFETTI_N; i++) {
      particles.emit(
        x, y,
        (Math.random() * 2 - 1) * 60,
        -(60 + Math.random() * 90),
        260,
        0.9 + Math.random() * 0.3,
        CONFETTI_SETS[i % CONFETTI_SETS.length],
        Math.random() < 0.3 ? 2 : 1,
      );
    }
  };

  const newState = (agentId, agent, now) => ({
    status: agent.status,
    task: agent.task,
    seed: hash(agentId),
    hairIdx: hash(agentId) % HAIR_COLORS.length,
    nameCanvas: textCanvas(shortLabel(agentId, NAME_CHARS), 1, PALETTE.w),
    bubbleVisible: BUBBLE_STATUSES.has(agent.status),
    popAt: BUBBLE_STATUSES.has(agent.status) ? now : -Infinity,
    bubbleTask: undefined,
    bubbleStatus: undefined,
    bubbleScale: 0,
    bubbleText: '',
    bubbleCanvas: null,
    hopAt: -Infinity,
    nextSpark: 0,
    nextSmoke: 0,
    rect: null,
    bob: 0,
    seen: 0,
  });

  /** Detecta transiciones (celebración al pasar a done, inicio de pop-in al cambiar de tarea). */
  const syncState = (st, seat, now) => {
    const { agent } = seat;
    if (agent.status !== st.status) {
      if (agent.status === 'done' && !reduced && now - agent.since < CONFETTI_WINDOW_MS) {
        st.hopAt = now;
        const { x, y } = seatPosition(agent.department, seat.index);
        burstConfetti(x + 8, y + 4);
      }
      st.status = agent.status;
    }
    const visible = BUBBLE_STATUSES.has(agent.status);
    if (visible && (!st.bubbleVisible || st.task !== agent.task)) st.popAt = now;
    st.bubbleVisible = visible;
    st.task = agent.task;
  };

  /** Humo y chispas del monitor de un agente en error (con cadencia limitada). */
  const emitErrorFx = (st, x, y, now) => {
    const mx = x + MONITOR_DX + 5;
    const my = y + MONITOR_DY;
    const slow = reduced ? 2 : 1;
    if (now >= st.nextSpark) {
      for (let i = 0; i < 2; i++) {
        particles.emit(mx, my, (Math.random() * 2 - 1) * 25, -(20 + Math.random() * 40), 200, 0.35, SPARK_SET, 1);
      }
      st.nextSpark = now + (220 + Math.random() * 200) * slow;
    }
    if (now >= st.nextSmoke) {
      particles.emit(mx, my, (Math.random() * 2 - 1) * 4, -(8 + Math.random() * 6), -4, 1.3, SMOKE_SET, 2);
      st.nextSmoke = now + (260 + Math.random() * 160) * slow;
    }
  };

  /** Dibuja personaje, escritorio, monitor, icono y nombre de un puesto ocupado. */
  const drawStation = (seat, st, t, now) => {
    const { agent, index } = seat;
    const { x, y } = seatPosition(agent.department, index);
    const status = agent.status;
    const age = now - agent.since;

    let frame = 'sit';
    let monitor = 'off';
    let icon = null;
    let iconBob = 0;
    let hx = 0;
    let hy = 0;

    switch (status) {
      case 'working':
        // Con reduced-motion, frame de tecleo fijo.
        frame = reduced || Math.floor(t / 180 + st.seed) % 2 ? 'typeA' : 'typeB';
        monitor = 'on';
        break;
      case 'reviewing':
        // Sin icono: el bocadillo con la tarea ocupa su lugar.
        monitor = 'on';
        break;
      case 'done':
        monitor = 'done';
        if (age < DONE_ICON_MS) {
          icon = 'check';
          iconBob = !reduced && age < 300 ? -1 : 0;
        }
        break;
      case 'error':
        monitor = 'error';
        // Con reduced-motion, el icono de error queda fijo (sin parpadeo).
        if (reduced || Math.floor(t / 250) % 2) icon = 'bang';
        emitErrorFx(st, x, y, now);
        break;
      default: // idle
        icon = 'zzz';
        iconBob = reduced ? 0 : -(Math.floor(t / 500 + st.seed) % 3);
        if (!reduced) {
          const idle = idleOffset(st, now);
          if (idle) {
            hx = idle.hx;
            hy = idle.hy;
          }
        }
    }

    let hop = 0;
    if (status === 'done' && now - st.hopAt < HOP_MS) {
      hop = -Math.round(Math.sin((Math.PI * (now - st.hopAt)) / HOP_MS) * HOP_PX);
    }

    shadow(ctx, x + DESK_DX + 2, y + S.SHADOW_DY, S.DESK_W - 4);
    drawCharacter(ctx, spriteCanvas(CHAR_HANDLES[frame][agent.department][st.hairIdx]), x, y + hop, hx, hy);
    // Gorro navideño: sigue la cabeza (mismo desplazamiento de idle y de salto), sin tocar anclas.
    if (season === 'christmas') drawSantaHat(ctx, x + hx, y + hop + hy);
    ctx.drawImage(spriteCanvas(DESK_H), x + DESK_DX, y + DESK_DY);
    // Con reduced-motion el código de la pantalla no se desplaza (scroll en t = 0).
    drawMonitor(ctx, x + MONITOR_DX, y + MONITOR_DY, monitor, reduced ? 0 : t, st.seed);
    if (icon) ctx.drawImage(spriteCanvas(ICON_H[icon]), x + ICON_DX, y + ICON_DY + iconBob);
    ctx.drawImage(st.nameCanvas, x + DESK_DX, y + NAME_DY);
  };

  /** Bocadillo de tarea con pop-in y bob. Guarda el rect para la flecha de selección. */
  const drawBubble = (seat, st, t, now, scale) => {
    const { agent, index } = seat;
    const { x, y } = seatPosition(agent.department, index);
    if (st.bubbleTask !== agent.task || st.bubbleStatus !== agent.status || st.bubbleScale !== scale) {
      st.bubbleTask = agent.task;
      st.bubbleStatus = agent.status;
      st.bubbleScale = scale;
      st.bubbleText = bubbleText(agent.task, agent.status, BUBBLE.MAX_TEXT_W, scale);
      st.bubbleCanvas = textCanvas(st.bubbleText, glyphPixel(scale), PALETTE.k);
    }
    // Layout cacheado por (agentId, task, scale) y puesto: solo se recalcula si cambia alguno.
    if (!st.layout || st.layoutText !== st.bubbleText || st.layoutScale !== scale || st.layoutX !== x || st.layoutY !== y) {
      st.layout = layoutBubble({
        text: st.bubbleText,
        headX: x + HEAD_DX,
        headY: y + HEAD_DY,
        scale,
      });
      st.layoutText = st.bubbleText;
      st.layoutScale = scale;
      st.layoutX = x;
      st.layoutY = y;
    }
    const rect = st.layout;
    const age = now - st.popAt;
    const grow = age < POP_MS ? popScale(age) : 1;
    const bob = reduced ? 0 : -(Math.floor(t / BUBBLE_BOB_MS) % 2);
    paintBubble(ctx, rect, bob, scale, grow, st.bubbleCanvas);
    st.rect = rect;
    st.bob = bob;
  };

  /** Corchetes amarillos parpadeantes alrededor del personaje y flecha sobre el bocadillo/cabeza. */
  const drawSelection = (seat, st, t) => {
    const { x, y } = seatPosition(seat.agent.department, seat.index);
    const period = reduced ? 1400 : 450;
    ctx.globalAlpha = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t / period));
    ctx.fillStyle = PALETTE.y;
    const x0 = x + 1;
    const x1 = x + 14;
    const y0 = y + 1;
    const y1 = y + 11;
    // Corchetes de 3 px en cada esquina.
    ctx.fillRect(x0, y0, 3, 1); ctx.fillRect(x0, y0, 1, 3);
    ctx.fillRect(x1 - 2, y0, 3, 1); ctx.fillRect(x1, y0, 1, 3);
    ctx.fillRect(x0, y1, 3, 1); ctx.fillRect(x0, y1 - 2, 1, 3);
    ctx.fillRect(x1 - 2, y1, 3, 1); ctx.fillRect(x1, y1 - 2, 1, 3);
    // Flecha que apunta hacia abajo justo encima del bocadillo (o de la cabeza si no hay).
    const top = st.bubbleVisible && st.rect ? st.rect.y + st.bob : y + HEAD_DY;
    const ay = top - 4 - (Math.floor(t / BUBBLE_BOB_MS) % 2);
    const ax = x + HEAD_DX;
    if (ay >= 0) {
      ctx.fillRect(ax - 2, ay, 5, 1);
      ctx.fillRect(ax - 1, ay + 1, 3, 1);
      ctx.fillRect(ax, ay + 2, 1, 1);
    }
    ctx.globalAlpha = 1;
  };

  const loop = (t) => {
    rafId = requestAnimationFrame(loop);
    // Pausa: sin sincronizar, sin partículas ni dibujo. Al volver, el estado se resincroniza.
    if (typeof document !== 'undefined' && document.hidden) {
      lastT = null;
      return;
    }

    const now = Date.now();
    if (now - seasonAt >= SEASON_CHECK_MS) {
      seasonAt = now;
      const next = seasonFor(new Date(now));
      if (next !== season) {
        season = next;
        background = buildBackground(season);
      }
    }
    const scale = Math.max(1, Math.floor(getScale()));
    if (scale !== appliedScale) applyScale(scale);
    const dt = lastT === null ? 0 : Math.min(0.05, Math.max(0, (t - lastT) / 1000));
    lastT = t;
    const cur = currentSky(now);
    const selected = getSelected();

    const { seated, overflow } = assignSeatsMemo(getAgents());
    frameNo++;
    for (const d of DEPTS) {
      errorsByDept[d] = 0;
      occupied[d].fill(false);
    }
    for (const seat of seated) {
      let st = states.get(seat.agentId);
      if (!st) {
        st = newState(seat.agentId, seat.agent, now);
        states.set(seat.agentId, st);
      } else {
        syncState(st, seat, now);
      }
      st.seen = frameNo;
      seat.st = st;
      occupied[seat.agent.department][seat.index] = true;
      if (seat.agent.status === 'error') errorsByDept[seat.agent.department]++;
    }
    if (states.size > seated.length) {
      for (const [id, st] of states) if (st.seen !== frameNo) states.delete(id);
    }

    particles.update(dt);
    ctx.drawImage(background, 0, 0);

    // Pared viva: ventana con cielo, reloj, alarma y LEDs del servidor.
    const xmas = season === 'christmas';
    for (const zone of ZONE_LIST) {
      drawWindow(ctx, zone, t, cur, reduced);
      if (xmas) drawSnow(ctx, zone, t, reduced);
      if (zone.dept === 'pm') drawWallClock(ctx, zone, cur.hours, cur.minutes);
      drawAlarm(ctx, zone, t, errorsByDept[zone.dept] > 0, reduced);
      if (zone.dept === 'engineering') paintRackLeds(ctx, zone, t, reduced);
      if (xmas) {
        drawGarland(ctx, zone, t, reduced);
        drawTreeLights(ctx, zone, t, reduced);
      }
    }

    for (const dept of DEPTS) {
      for (let i = 0; i < SEATS_PER_ZONE; i++) {
        if (!occupied[dept][i]) drawEmptySeat(ctx, dept, i);
      }
      if (overflow[dept] > 0) {
        const zone = ZONES[dept];
        const label = `+${overflow[dept]}`;
        drawText(ctx, label, zone.x + zone.w - textWidth(label) - 4, zone.y + 4, PALETTE.y);
      }
    }

    for (const seat of seated) drawStation(seat, seat.st, t, now);

    // Tinte nocturno y halos de las pantallas (aditivos, más visibles de noche).
    drawNightTint(ctx, cur.night);
    for (const seat of seated) {
      const kind = GLOW_FOR_STATUS[seat.agent.status];
      if (!kind) continue;
      const { x, y } = seatPosition(seat.agent.department, seat.index);
      const base = seat.agent.status === 'done' ? 0.35 : 0.5;
      // El halo de error parpadea salvo con reduced-motion (entonces queda fijo).
      const pulse = seat.agent.status === 'error' && !reduced ? 0.7 + 0.3 * (Math.floor(t / 250) % 2) : 1;
      const strength = (base + 0.5 * cur.night) * pulse;
      drawGlow(ctx, kind, x + MONITOR_DX + 6, y + MONITOR_DY + 5, strength);
    }

    particles.draw(ctx);

    // Pasada final: bocadillos por encima de puestos y personajes.
    for (const seat of seated) {
      if (BUBBLE_STATUSES.has(seat.agent.status)) drawBubble(seat, seat.st, t, now, scale);
    }
    for (const seat of seated) {
      if (seat.agentId === selected) drawSelection(seat, seat.st, t);
    }
  };

  rafId = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(rafId);
    mq?.removeEventListener?.('change', onMotionChange);
  };
}

function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h % 997;
}
