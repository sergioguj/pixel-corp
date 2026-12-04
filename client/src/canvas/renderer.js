import { PALETTE, DEPARTMENT_THEME, HAIR_COLORS, LOUNGE_THEME } from './palette.js';
import {
  CHARACTER, DESK, MONITOR, MONITOR_SCREEN, PLANT, ICONS, MUG, BOOK, handle, spriteCanvas, textCanvas, drawText, textWidth, makeCanvas,
} from './sprites.js';
import {
  WIDTH, HEIGHT, LOUNGE, WALLS, ZONES, seatPosition, seatCount, assignSeatsMemo,
} from './office.js';
import {
  BUBBLE, bubbleText, glyphPixel, layoutBubble, normalizeText, popScale, POP_MS, truncateText,
} from './bubble.js';
import { STATION as S, ZONE_ANCHORS } from './anchors.js';
import { paintShell, paintDecor, paintWalls, paintDoors, paintLoungeFurniture, shadow } from './decor.js';
import { drawWindow, drawWallClock, drawAlarm, paintRackLeds, drawNightTint, drawGlow } from './ambient.js';
import { createParticles } from './particles.js';
import { makeSky } from './sky.js';
import { currentSeason } from './season.js';
import { paintChristmasZone, drawSnow, drawTreeLights, drawGarland, drawSantaHat } from './christmas.js';
import {
  LOUNGE_SPOTS, createLoungeAllocator, buildPath, createWalker, stepWalker, reverseWalker,
} from './lounge.js';
import { agentNames } from '../agentNames.js';

const DONE_ICON_MS = 4000;
const SEASON_CHECK_MS = 60000; // la temporada se reevalúa como mucho una vez por minuto
const BUBBLE_BOB_MS = 500;
const BUBBLE_STATUSES = new Set(['working', 'reviewing']);
const GLOW_FOR_STATUS = { working: 'c', reviewing: 'c', error: 'r', done: 'g' };
const HOP_MS = 480;
const HOP_PX = 3;
const CONFETTI_N = 36;
const CONFETTI_WINDOW_MS = 1500; // solo se celebra un "done" recién recibido
const TURN_WINDOW_MS = 1500; // solo se celebra un turno de CLAUDE recién terminado (turnEndAt)
const TURN_CHECK_MS = 2000; // cuánto tiempo queda el ✔ sobre la cabeza de CLAUDE
const SPEAKER_NAME = 'CLAUDE'; // agente de department 'pm' que habla en la consola
const IDLE_WINDOW_MS = 500;
const SKY_REFRESH_MS = 1000;
const MAX_PARTICLES = 240;
const FRESH_MS = 5000; // un evento más antiguo que esto (snapshot) no provoca caminata
const WALK_FRAME_MS = 180; // cadencia de los dos frames de andar
const STEAM_MS = 420;
const DEPTS = Object.keys(ZONES);
const ZONE_LIST = Object.values(ZONES);

// Desplazamientos de cada elemento respecto a la posición del personaje en el puesto.
const { DESK_DX, DESK_DY, MONITOR_DX, MONITOR_DY, ICON_DX, ICON_DY, NAME_DY, HEAD_DX, HEAD_DY } = S;

// ---------- Sprites precalculados (handles con clave fija; nada de JSON en el bucle) ----------

const FRAMES = ['sit', 'typeA', 'typeB', 'walkA', 'walkB', 'stand', 'sleep'];
// CHAR_HANDLES[frame][dept][hairIdx]
const CHAR_HANDLES = Object.fromEntries(FRAMES.map((f) => [f, Object.fromEntries(DEPTS.map((d) => [
  d,
  HAIR_COLORS.map((hair) => handle(`char-${f}`, CHARACTER[f], { b: DEPARTMENT_THEME[d].shirt, h: hair })),
]))]));
// Pose según la actividad en la sala.
const KIND_FRAME = { sleep: 'sleep', coffee: 'stand', chat: 'sit', read: 'sit' };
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
const MUG_H = handle('mug', MUG);
const BOOK_H = handle('book', BOOK);
const CONFETTI_SETS = [PALETTE.r, PALETTE.y, PALETTE.g, PALETTE.c, PALETTE.o, PALETTE.w].map((c) => [c]);
const SPARK_SET = [PALETTE.w, PALETTE.y, PALETTE.o];
const SMOKE_SET = [PALETTE.m, PALETTE.L, PALETTE.l];

/**
 * Fondo estático (suelos, paredes, rótulos, plantas, decoración, muebles de la sala, tabiques y
 * puertas). Se pinta una vez por temporada: con 'christmas' el árbol sustituye a la planta.
 */
function buildBackground(season) {
  const canvas = makeCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');

  for (const zone of ZONE_LIST) {
    paintShell(ctx, zone, DEPARTMENT_THEME[zone.dept]);
    paintDecor(ctx, zone);
    if (season === 'christmas') {
      paintChristmasZone(ctx, zone);
    } else {
      const { plant } = ZONE_ANCHORS[zone.dept];
      const px = zone.x + plant.x;
      const py = zone.y + plant.y;
      shadow(ctx, px + 1, py + 11, 6);
      ctx.drawImage(spriteCanvas(PLANT_H), px, py);
    }
  }
  paintShell(ctx, LOUNGE, LOUNGE_THEME);
  paintLoungeFurniture(ctx);
  // Tabiques, y después los huecos de puerta (quedan abiertos encima del tabique).
  paintWalls(ctx, WALLS);
  paintDoors(ctx);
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

/** Desplazamiento vertical (px lógicos, hacia arriba) de un salto iniciado en `at`; 0 si ya terminó. */
function hopPx(at, now) {
  return now - at < HOP_MS ? -Math.round(Math.sin((Math.PI * (now - at)) / HOP_MS) * HOP_PX) : 0;
}

/** Agente de department 'pm' llamado CLAUDE (o null). Recorre el Map sin asignar. */
function findSpeaker(agents, names) {
  for (const [id, agent] of agents) {
    if (agent.department === 'pm' && names.get(id) === SPEAKER_NAME) return id;
  }
  return null;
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

/** Orden de dibujo de caminantes y agentes en sala: por y (sin asignar en cada frame). */
const byY = (a, b) => a.y - b.y;

/**
 * Arranca el bucle requestAnimationFrame sobre `canvas`.
 * El canvas tiene el backing store de WIDTH×HEIGHT × escala entera, con transformación
 * lógica para el fondo y los sprites. `getAgents()` devuelve el Map actual del store;
 * `getScale()` la escala entera vigente (cambios se aplican en el siguiente frame);
 * `getSelected()` devuelve el agentId seleccionado o null (se resalta con corchetes y una flecha).
 *
 * Cada agente tiene un lugar: `desk` (sentado en su puesto), `lounge` (en un punto de la sala
 * de descanso) o `walking` (caminando entre ambos). Working/reviewing/error → puesto; idle → sala;
 * done → puesto durante DONE_ICON_MS y luego sala. Un agente nuevo con evento reciente (≤ 5 s)
 * aparece en su punto de la sala y camina a su puesto. Con prefers-reduced-motion o un evento
 * antiguo se coloca directamente.
 *
 * Si se pasa `options.positions` (Map), el renderer lo rellena cada frame con
 * `agentId → { x, y, place }` y borra las entradas de agentes que ya no se dibujan.
 * Respeta prefers-reduced-motion y pausa el bucle si document.hidden.
 * `options.getSpeech` (opcional) devuelve `{ text, turnEndAt }`: si `text` no es null, el bocadillo
 * de CLAUDE (agente pm llamado CLAUDE) muestra ese texto en cualquier sitio (puesto, sala o caminando).
 * Un `turnEndAt` nuevo y reciente (< 1.5 s) hace que CLAUDE salte, suelte confeti y muestre un ✔
 * unos 2 s (sin confeti ni salto con reduced-motion).
 * La temporada (decoración navideña en diciembre o con ?season=christmas) se reevalúa como mucho
 * una vez por minuto y regenera el fondo si cambia. `options.season` (opcional) la fuerza
 * ('christmas' o null) y se usa en pruebas.
 * @returns {() => void} stop()
 */
export function startRenderer(canvas, getAgents, getScale = () => 1, getSelected = () => null, options = {}) {
  const ctx = canvas.getContext('2d');
  const forcedSeason = options.season;
  const positions = options.positions ?? null;
  const getSpeech = typeof options.getSpeech === 'function' ? options.getSpeech : null;
  let seenTurnEnd; // undefined hasta la primera lectura: el turno ya terminado al arrancar no celebra
  let speechRaw; // último texto crudo recibido de getSpeech (cacheo de la normalización)
  let speechClean = null;
  const seasonFor = (date) => (forcedSeason !== undefined ? forcedSeason : currentSeason(date));
  let season = seasonFor(new Date());
  let seasonAt = Date.now();
  let background = buildBackground(season);
  const particles = createParticles(MAX_PARTICLES);
  const states = new Map();
  const lounge = createLoungeAllocator(LOUNGE_SPOTS.length);
  const errorsByDept = Object.fromEntries(DEPTS.map((d) => [d, 0]));
  const deskTaken = Object.fromEntries(DEPTS.map((d) => [d, new Array(seatCount(d)).fill(false)]));
  const freeList = []; // caminantes y agentes en sala de este frame
  let loungeWaiting = 0; // agentes que quieren la sala y no tienen punto libre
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

  const newState = (agentId, agent, now, name) => ({
    id: agentId,
    agent,
    status: agent.status,
    task: agent.task,
    seed: hash(agentId),
    hairIdx: hash(agentId) % HAIR_COLORS.length,
    name,
    nameCanvas: textCanvas(name, 1, PALETTE.w),
    bubbleVisible: BUBBLE_STATUSES.has(agent.status),
    popAt: BUBBLE_STATUSES.has(agent.status) ? now : -Infinity,
    bubbleTask: undefined,
    bubbleStatus: undefined,
    bubbleScale: 0,
    bubbleText: '',
    bubbleCanvas: null,
    layout: null,
    layoutText: '',
    layoutScale: 0,
    layoutX: NaN,
    layoutY: NaN,
    // Bocadillo de speech (solo CLAUDE) y celebración de turno.
    speechOn: false,
    speechSrc: null,
    speechScale: 0,
    speechText: '',
    speechCanvas: null,
    speechPopAt: -Infinity,
    speechLayout: null,
    speechLayoutText: '',
    speechLayoutScale: 0,
    speechLayoutX: NaN,
    speechLayoutY: NaN,
    turnHopAt: -Infinity,
    turnCheckAt: -Infinity,
    hopAt: -Infinity,
    nextSpark: 0,
    nextSmoke: 0,
    nextSteam: 0,
    rect: null,
    bob: 0,
    seen: 0,
    posFrame: 0,
    // Lugar: 'desk' | 'lounge' | 'walking' | null (no se dibuja).
    place: null,
    goal: null,
    dept: agent.department,
    deskIndex: -1,
    x: 0,
    y: 0,
    dir: 1,
    spot: -1, // punto de la sala reservado, o -1
    walker: null,
    walkTo: null, // destino del caminante: 'desk' | 'lounge'
  });

  /** Objetivo del agente según su estado: 'desk' o 'lounge'. */
  const goalFor = (agent, now) => {
    if (agent.status === 'idle') return 'lounge';
    if (agent.status === 'done') return now - agent.since < DONE_ICON_MS ? 'desk' : 'lounge';
    return 'desk';
  };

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
    st.agent = agent;
  };

  /** Coloca al agente en un punto fijo, sin caminar. Sentarse reinicia el pop-in del bocadillo. */
  const placeAt = (st, place, x, y, now) => {
    st.place = place;
    st.walker = null;
    st.walkTo = null;
    st.x = x;
    st.y = y;
    if (place === 'desk') st.popAt = now;
  };

  /** Puesto del agente como punto de ruta (solo se crea al empezar una caminata). */
  const seatRoute = (st, sp) => ({ dept: st.dept, x: sp.x, y: sp.y });

  /** Sala → puesto. El punto de la sala queda reservado hasta llegar. */
  const walkToDesk = (st, sp, now) => {
    if (reduced) {
      lounge.release(st.id);
      st.spot = -1;
      placeAt(st, 'desk', sp.x, sp.y, now);
      return;
    }
    st.walker = createWalker(buildPath(LOUNGE_SPOTS[st.spot], seatRoute(st, sp)));
    st.walkTo = 'desk';
    st.place = 'walking';
  };

  /** Puesto → sala. Reserva un punto; si no hay ninguno libre el agente se queda en su puesto. */
  const walkToLounge = (st, sp, now) => {
    if (st.spot < 0) {
      const idx = lounge.acquire(st.id);
      if (idx === null) {
        loungeWaiting++;
        return;
      }
      st.spot = idx;
    }
    const spot = LOUNGE_SPOTS[st.spot];
    if (reduced) {
      placeAt(st, 'lounge', spot.x, spot.y, now);
      return;
    }
    st.walker = createWalker(buildPath(seatRoute(st, sp), spot));
    st.walkTo = 'lounge';
    st.place = 'walking';
  };

  /** Primera colocación de un agente nuevo en el renderer. */
  const placeNew = (st, sp, goal, now) => {
    if (goal === 'desk') {
      // Agente recién invocado: aparece en la sala y camina a su puesto.
      if (!reduced && now - st.agent.ts <= FRESH_MS && st.status !== 'done') {
        const idx = lounge.acquire(st.id);
        if (idx !== null) {
          st.spot = idx;
          const spot = LOUNGE_SPOTS[idx];
          st.x = spot.x;
          st.y = spot.y;
          st.place = 'lounge';
          walkToDesk(st, sp, now);
          return;
        }
      }
      placeAt(st, 'desk', sp.x, sp.y, now);
      return;
    }
    // Quiere la sala: aparece directamente en su punto, o en su puesto si no hay sitio.
    const idx = lounge.acquire(st.id);
    if (idx === null) {
      placeAt(st, 'desk', sp.x, sp.y, now);
      return;
    }
    st.spot = idx;
    placeAt(st, 'lounge', LOUNGE_SPOTS[idx].x, LOUNGE_SPOTS[idx].y, now);
  };

  /** Avanza la máquina de estados de posición de un agente sentado en `sp` un frame. */
  const tick = (st, sp, goal, now, dt) => {
    st.goal = goal;
    if (st.place === 'desk') {
      st.x = sp.x;
      st.y = sp.y;
    }
    if (st.walker) {
      // Cambio de destino a mitad de camino: se vuelve por el tramo recorrido (sin teletransporte).
      if (st.walkTo !== goal) {
        st.walker = reverseWalker(st.walker);
        st.walkTo = goal;
      }
      const w = stepWalker(st.walker, dt);
      st.x = w.x;
      st.y = w.y;
      st.dir = w.dir;
      if (w.done) {
        if (st.walkTo === 'desk') {
          lounge.release(st.id);
          st.spot = -1;
          placeAt(st, 'desk', sp.x, sp.y, now);
        } else {
          const spot = LOUNGE_SPOTS[st.spot];
          placeAt(st, 'lounge', spot.x, spot.y, now);
        }
      }
      return;
    }
    if (st.place === 'lounge' && goal === 'desk') walkToDesk(st, sp, now);
    else if (st.place === 'desk' && goal === 'lounge') walkToLounge(st, sp, now);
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

  /** Vapor de una taza (cadencia limitada, partículas que suben). */
  const emitSteam = (st, x, y, now) => {
    if (now < st.nextSteam) return;
    particles.emit(x, y, (Math.random() * 2 - 1) * 3, -(5 + Math.random() * 4), -2, 1.2, SMOKE_SET, 1);
    st.nextSteam = now + STEAM_MS * (reduced ? 2 : 1) * (0.8 + Math.random() * 0.4);
  };

  /** Dibuja personaje, escritorio, monitor, icono y nombre de un puesto ocupado. */
  const drawStation = (st, t, now) => {
    const { agent } = st;
    const x = st.x;
    const y = st.y;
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
      default: // idle (en el puesto mientras no hay sitio en la sala)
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

    const hop = (status === 'done' ? hopPx(st.hopAt, now) : 0) + hopPx(st.turnHopAt, now);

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
  const drawBubble = (st, t, now, scale) => {
    const { agent } = st;
    const x = st.x;
    const y = st.y;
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

  /** Caminante o agente en sala: personaje (andando, tumbado, de pie o sentado), props y nombre. */
  const drawFree = (st, t, now) => {
    const x = Math.round(st.x);
    const y = Math.round(st.y) + hopPx(st.turnHopAt, now);
    const dept = st.agent.department;
    let frame;
    let kind = null;
    if (st.place === 'walking') {
      frame = Math.floor(t / WALK_FRAME_MS + st.seed) % 2 ? 'walkA' : 'walkB';
    } else {
      kind = LOUNGE_SPOTS[st.spot].kind;
      frame = KIND_FRAME[kind];
    }
    const img = spriteCanvas(CHAR_HANDLES[frame][dept][st.hairIdx]);
    if (st.place === 'walking' && st.dir < 0) {
      ctx.save();
      ctx.translate(x + S.CHAR_W, y);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0);
      ctx.restore();
    } else {
      ctx.drawImage(img, x, y);
    }
    if (season === 'christmas') drawSantaHat(ctx, x, frame === 'sleep' ? y + 2 : y);

    if (kind === 'sleep') {
      const bob = reduced ? 0 : -(Math.floor(t / 500 + st.seed) % 3);
      ctx.drawImage(spriteCanvas(ICON_H.zzz), x + S.CHAR_W, y - 6 + bob);
    } else if (kind === 'coffee') {
      ctx.drawImage(spriteCanvas(MUG_H), x + 12, y + 8);
      emitSteam(st, x + 13, y + 6, now);
    } else if (kind === 'chat') {
      ctx.drawImage(spriteCanvas(MUG_H), x + 12, y + 10);
      emitSteam(st, x + 13, y + 8, now);
    } else if (kind === 'read') {
      ctx.drawImage(spriteCanvas(BOOK_H), x + 4, y + 10);
    }

    // Nombre sobre la cabeza, centrado.
    const nameX = x + ((S.CHAR_W - st.nameCanvas.width) >> 1);
    ctx.drawImage(st.nameCanvas, nameX, y + S.FREE_NAME_DY);
  };

  /**
   * Bocadillo de speech (texto de getSpeech) sobre CLAUDE, esté donde esté. Sigue su posición real
   * (puesto, sala o caminando). Cachea el texto truncado y el layout por (texto, escala, posición).
   * El pop-in se reinicia al cambiar el texto. Guarda el rect para la flecha de selección.
   */
  const drawSpeech = (st, t, now, scale, src) => {
    const x = Math.round(st.x);
    const y = Math.round(st.y);
    if (st.speechSrc !== src || st.speechScale !== scale) {
      if (st.speechSrc !== src) st.speechPopAt = now;
      st.speechSrc = src;
      st.speechScale = scale;
      st.speechText = truncateText(src, BUBBLE.MAX_TEXT_W, scale);
      st.speechCanvas = textCanvas(st.speechText, glyphPixel(scale), PALETTE.k);
    }
    if (!st.speechLayout || st.speechLayoutText !== st.speechText || st.speechLayoutScale !== scale
      || st.speechLayoutX !== x || st.speechLayoutY !== y) {
      st.speechLayout = layoutBubble({
        text: st.speechText,
        headX: x + HEAD_DX,
        headY: y + HEAD_DY,
        scale,
      });
      st.speechLayoutText = st.speechText;
      st.speechLayoutScale = scale;
      st.speechLayoutX = x;
      st.speechLayoutY = y;
    }
    const rect = st.speechLayout;
    const age = now - st.speechPopAt;
    const grow = age < POP_MS ? popScale(age) : 1;
    const bob = reduced ? 0 : -(Math.floor(t / BUBBLE_BOB_MS) % 2);
    paintBubble(ctx, rect, bob, scale, grow, st.speechCanvas);
    st.rect = rect;
    st.bob = bob;
  };

  /** ✔ sobre la cabeza de CLAUDE durante TURN_CHECK_MS tras un turno (en la esquina del bocadillo si lo hay). */
  const drawTurnCheck = (st, now) => {
    if (now - st.turnCheckAt >= TURN_CHECK_MS) return;
    const img = spriteCanvas(ICON_H.check);
    let ix;
    let iy;
    if (st.speechOn) {
      ix = st.speechLayout.x + st.speechLayout.w - 4;
      iy = st.speechLayout.y - 4;
    } else {
      ix = Math.round(st.x) + HEAD_DX - (img.width >> 1);
      iy = Math.round(st.y) + HEAD_DY - img.height - 1;
    }
    ix = Math.min(Math.max(ix, 0), WIDTH - img.width);
    iy = Math.max(0, iy);
    ctx.drawImage(img, ix, iy);
  };

  /** Corchetes amarillos parpadeantes alrededor del personaje y flecha sobre el bocadillo/cabeza. */
  const drawSelection = (st, t) => {
    const x = Math.round(st.x);
    const y = Math.round(st.y);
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
    const boxed = st.speechOn || (st.place === 'desk' && st.bubbleVisible && st.rect);
    const top = boxed ? st.rect.y + st.bob : y + HEAD_DY;
    const ay = top - 4 - (Math.floor(t / BUBBLE_BOB_MS) % 2);
    const ax = x + HEAD_DX;
    if (ay >= 0) {
      ctx.fillRect(ax - 2, ay, 5, 1);
      ctx.fillRect(ax - 1, ay + 1, 3, 1);
      ctx.fillRect(ax, ay + 2, 1, 1);
    }
    ctx.globalAlpha = 1;
  };

  /** Publica `agentId → { x, y, place }` para los agentes dibujados y borra los que ya no lo están. */
  const publishPositions = () => {
    if (!positions) return;
    for (const [id, st] of states) {
      if (!st.place) continue;
      st.posFrame = frameNo;
      let p = positions.get(id);
      if (!p) {
        p = { x: 0, y: 0, place: null, speech: null };
        positions.set(id, p);
      }
      p.x = Math.round(st.x);
      p.y = Math.round(st.y);
      p.place = st.place;
      // Caja del bocadillo de speech (layout del renderer) para el picking; null si no se pinta.
      p.speech = st.speechOn ? st.speechLayout : null;
    }
    for (const id of positions.keys()) {
      const st = states.get(id);
      if (!st || st.posFrame !== frameNo) positions.delete(id);
    }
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

    const agents = getAgents();
    const names = agentNames(agents);
    const { seated, overflow } = assignSeatsMemo(agents);
    frameNo++;
    for (const d of DEPTS) {
      errorsByDept[d] = 0;
      deskTaken[d].fill(false);
    }
    loungeWaiting = 0;

    for (const seat of seated) {
      const { agentId, agent, index } = seat;
      const sp = seatPosition(agent.department, index);
      const goal = goalFor(agent, now);
      let st = states.get(agentId);
      const name = names.get(agentId);
      if (!st) {
        st = newState(agentId, agent, now, name);
        states.set(agentId, st);
        st.deskIndex = index;
        placeNew(st, sp, goal, now);
      } else {
        syncState(st, seat, now);
        if (st.name !== name) {
          st.name = name;
          st.nameCanvas = textCanvas(name, 1, PALETTE.w);
        }
      }
      st.seen = frameNo;
      st.deskIndex = index;
      if (agent.status === 'error') errorsByDept[agent.department]++;
      tick(st, sp, goal, now, dt);
      if (st.place === 'desk') deskTaken[agent.department][index] = true;
    }
    // Agentes sin puesto (overflow) o desaparecidos: sin dibujo y con su punto de sala liberado.
    for (const [id, st] of states) {
      if (st.seen !== frameNo) {
        lounge.release(id);
        states.delete(id);
      }
    }

    // Speech de CLAUDE y celebración al llegar un turnEndAt nuevo y reciente.
    const speech = getSpeech ? getSpeech() : null;
    if (speech?.text !== speechRaw) {
      speechRaw = speech?.text;
      const clean = typeof speechRaw === 'string' ? normalizeText(speechRaw) : '';
      speechClean = clean === '' ? null : clean;
    }
    const speechSrc = speechClean;
    const turnEnd = speech?.turnEndAt ?? null;
    const speakerId = findSpeaker(agents, names);
    const speakerSt = speakerId === null ? undefined : states.get(speakerId);
    if (turnEnd !== seenTurnEnd) {
      const fresh = seenTurnEnd !== undefined && turnEnd !== null && now - turnEnd < TURN_WINDOW_MS;
      seenTurnEnd = turnEnd;
      if (fresh && speakerSt) {
        speakerSt.turnCheckAt = now;
        if (!reduced) {
          speakerSt.turnHopAt = now;
          burstConfetti(Math.round(speakerSt.x) + 8, Math.round(speakerSt.y) + 4);
        }
      }
    }

    particles.update(dt);
    ctx.drawImage(background, 0, 0);

    // Paredes vivas: ventanas (PM e Ingeniería), reloj, alarmas, LEDs y decoración navideña.
    const xmas = season === 'christmas';
    for (const zone of ZONE_LIST) {
      const A = ZONE_ANCHORS[zone.dept];
      if (A.window) {
        drawWindow(ctx, zone, t, cur, reduced);
        if (xmas) drawSnow(ctx, zone, t, reduced);
      }
      if (A.clock) drawWallClock(ctx, zone, cur.hours, cur.minutes);
      if (A.alarm) drawAlarm(ctx, zone, t, errorsByDept[zone.dept] > 0, reduced);
      if (A.decor?.kind === 'rack') paintRackLeds(ctx, zone, t, reduced);
      if (xmas) {
        if (A.garland) drawGarland(ctx, zone, t, reduced);
        drawTreeLights(ctx, zone, t, reduced);
      }
    }

    for (const dept of DEPTS) {
      const taken = deskTaken[dept];
      for (let i = 0; i < taken.length; i++) {
        if (!taken[i]) drawEmptySeat(ctx, dept, i);
      }
      if (overflow[dept] > 0) {
        const zone = ZONES[dept];
        const label = `+${overflow[dept]}`;
        drawText(ctx, label, zone.x + zone.w - textWidth(label) - 4, zone.y + 4, PALETTE.y);
      }
    }

    // Puestos con agente sentado.
    for (const st of states.values()) {
      if (st.place === 'desk') drawStation(st, t, now);
    }
    // Caminantes y agentes en la sala, por encima de los muebles y ordenados por y.
    freeList.length = 0;
    for (const st of states.values()) {
      if (st.place === 'walking' || st.place === 'lounge') freeList.push(st);
    }
    freeList.sort(byY);
    for (const st of freeList) drawFree(st, t, now);
    if (loungeWaiting > 0) {
      const label = `+${loungeWaiting}`;
      drawText(ctx, label, LOUNGE.x + LOUNGE.w - textWidth(label) - 4, LOUNGE.y + 4, PALETTE.y);
    }

    // Tinte nocturno y halos de las pantallas (aditivos, más visibles de noche).
    drawNightTint(ctx, cur.night);
    for (const st of states.values()) {
      if (st.place !== 'desk') continue;
      const kind = GLOW_FOR_STATUS[st.agent.status];
      if (!kind) continue;
      const base = st.agent.status === 'done' ? 0.35 : 0.5;
      // El halo de error parpadea salvo con reduced-motion (entonces queda fijo).
      const pulse = st.agent.status === 'error' && !reduced ? 0.7 + 0.3 * (Math.floor(t / 250) % 2) : 1;
      const strength = (base + 0.5 * cur.night) * pulse;
      drawGlow(ctx, kind, st.x + MONITOR_DX + 6, st.y + MONITOR_DY + 5, strength);
    }

    particles.draw(ctx);

    // Pasada final: bocadillos (solo en puesto) por encima de puestos y personajes.
    // El speech de CLAUDE sustituye a su bocadillo de tarea y va en cualquier sitio.
    for (const st of states.values()) {
      const isSpeaker = st === speakerSt && speechSrc !== null;
      st.speechOn = isSpeaker;
      if (isSpeaker) {
        drawSpeech(st, t, now, scale, speechSrc);
      } else {
        st.speechSrc = null;
        if (st.place === 'desk' && BUBBLE_STATUSES.has(st.agent.status)) drawBubble(st, t, now, scale);
      }
      if (st === speakerSt) drawTurnCheck(st, now);
    }
    const selSt = selected !== null ? states.get(selected) : undefined;
    if (selSt && selSt.place) drawSelection(selSt, t);

    publishPositions();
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
