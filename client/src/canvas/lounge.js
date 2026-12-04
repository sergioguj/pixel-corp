// Sala de descanso y caminatas entre puestos y sala. Módulo puro: sin DOM ni canvas.
import { LOUNGE, WALL_H, ZONES, CORRIDOR, DOORS, DOOR_W, WALLS, seatsFor } from './office.js';
import { ZONE_ANCHORS, DECOR_SIZE, STATION } from './anchors.js';

export const WALK_SPEED = 60; // px/s

// Carril horizontal de la sala: justo bajo la franja de pared. Nada de mobiliario por encima de y=208.
export const LANE_Y = LOUNGE.y + WALL_H;

// Puntos de descanso. `kind` decide el sprite y la actividad. Origen del personaje (esquina sup. izq.).
export const LOUNGE_SPOTS = Object.freeze([
  { kind: 'sleep', x: 12, y: 208 },
  { kind: 'sleep', x: 76, y: 208 },
  { kind: 'chat', x: 110, y: 208 },
  { kind: 'chat', x: 146, y: 208 },
  { kind: 'chat', x: 40, y: 224 },
  { kind: 'chat', x: 166, y: 224 },
  { kind: 'coffee', x: 226, y: 208 },
  { kind: 'coffee', x: 262, y: 208 },
  { kind: 'read', x: 188, y: 208 },
  { kind: 'read', x: 300, y: 208 },
]);

// Muebles estáticos de la sala (tamaños en FURNITURE_SIZE). Todos empiezan en y ≥ 216.
export const LOUNGE_FURNITURE = Object.freeze([
  { kind: 'sofa', x: 4, y: 216 },
  { kind: 'sofa', x: 68, y: 216 },
  { kind: 'table', x: 122, y: 218 },
  { kind: 'counter', x: 232, y: 218 },
  { kind: 'armchair', x: 186, y: 216 },
  { kind: 'armchair', x: 296, y: 216 },
]);

export const FURNITURE_SIZE = Object.freeze({
  sofa: { w: 32, h: 12 },
  table: { w: 20, h: 10 },
  counter: { w: 52, h: 10 },
  armchair: { w: 16, h: 14 },
});

/**
 * Asignador estable de puntos de la sala. `acquire(agentId)` devuelve el índice del punto libre
 * más bajo (o el que ya ocupa ese agente); `null` si no queda sitio. `release` lo libera.
 */
export function createLoungeAllocator(n) {
  const owner = new Array(n).fill(null);
  const byAgent = new Map();
  return {
    acquire(agentId) {
      const current = byAgent.get(agentId);
      if (current !== undefined) return current;
      for (let i = 0; i < n; i++) {
        if (owner[i] === null) {
          owner[i] = agentId;
          byAgent.set(agentId, i);
          return i;
        }
      }
      return null;
    },
    release(agentId) {
      const i = byAgent.get(agentId);
      if (i === undefined) return;
      owner[i] = null;
      byAgent.delete(agentId);
    },
    /** Índice ocupado por un agente, o null. */
    indexOf(agentId) {
      return byAgent.get(agentId) ?? null;
    },
    get free() {
      return n - byAgent.size;
    },
  };
}

// Salida de cada zona hacia la sala: y de las puertas horizontales que hay que cruzar, en orden.
const EXIT_DOORS = {
  pm: [89, 179],
  qa: [179],
  engineering: [89, 179],
  docs: [179],
};

// Carril de los puestos (y local a la zona). Entre la fila de escritorios de arriba (que acaba en
// y=40) y los personajes de la fila de abajo (que empiezan en y=56) queda un hueco libre de 16 px:
// un caminante a esa altura no toca escritorios ni personajes sentados.
export const SEAT_LANE_DY = 40;

/**
 * Polilínea de un puesto (`seat`, con dept) a un punto de la sala (`spot`):
 * puesto → carril libre de la zona → pasillo → puertas → carril de la sala → punto.
 * Todos los tramos son ortogonales.
 */
export function routeSeatToSpot(dept, seat, spot) {
  const cx = CORRIDOR[dept];
  const lane = ZONES[dept].y + SEAT_LANE_DY;
  const pts = [{ x: seat.x, y: seat.y }];
  if (seat.y !== lane) pts.push({ x: seat.x, y: lane });
  pts.push({ x: cx, y: lane });
  for (const y of EXIT_DOORS[dept] ?? []) pts.push({ x: cx, y });
  pts.push({ x: cx, y: LANE_Y }, { x: spot.x, y: LANE_Y }, { x: spot.x, y: spot.y });
  return pts;
}

/**
 * Ruta entre un puesto y un punto de la sala, en cualquier sentido. Exactamente uno de los dos
 * extremos es un puesto (`{ dept, x, y }`); el otro es un punto de la sala (`{ x, y }`).
 * Si `from` es el puesto, la ruta va del puesto a la sala; si no, se invierte.
 */
export function buildPath(from, to) {
  const toLounge = from.dept !== undefined;
  const seat = toLounge ? from : to;
  const spot = toLounge ? to : from;
  const pts = routeSeatToSpot(seat.dept, seat, spot);
  return toLounge ? pts : pts.reverse();
}

/** Longitud total de una polilínea (px). */
export function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

/**
 * Caminante sobre una polilínea. Mutable y sin asignaciones por paso: `stepWalker` actualiza
 * `x`, `y`, `dir` (1 derecha, -1 izquierda) y `done`.
 * @param {Array<{x:number,y:number}>} points
 * @param {number} [speed=WALK_SPEED] px/s
 * @param {number} [dir=1] dirección inicial si el primer tramo es vertical
 */
export function createWalker(points, speed = WALK_SPEED, dir = 1) {
  const pts = [];
  for (const p of points) {
    const last = pts[pts.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) pts.push({ x: p.x, y: p.y });
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const total = cum[cum.length - 1];
  let d = dir;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].x !== pts[i - 1].x) {
      d = pts[i].x > pts[i - 1].x ? 1 : -1;
      break;
    }
  }
  const first = pts[0] ?? { x: 0, y: 0 };
  return { pts, cum, total, s: 0, seg: 0, speed, x: first.x, y: first.y, dir: d, done: total === 0 };
}

/** Avanza el caminante `dt` segundos. Devuelve el mismo objeto actualizado. */
export function stepWalker(w, dt) {
  if (w.done) return w;
  w.s = Math.min(w.total, w.s + w.speed * dt);
  const { pts, cum } = w;
  const n = pts.length;
  let i = w.seg;
  while (i < n - 2 && cum[i + 1] <= w.s) i++;
  w.seg = i;
  const a = pts[i];
  const b = pts[i + 1];
  const len = cum[i + 1] - cum[i];
  const f = len > 0 ? (w.s - cum[i]) / len : 1;
  w.x = a.x + (b.x - a.x) * f;
  w.y = a.y + (b.y - a.y) * f;
  if (b.x !== a.x) w.dir = b.x > a.x ? 1 : -1;
  if (w.s >= w.total) {
    w.done = true;
    w.x = pts[n - 1].x;
    w.y = pts[n - 1].y;
  }
  return w;
}

/**
 * Invierte un caminante a mitad de camino: vuelve por el mismo tramo recorrido (sin teletransporte).
 * El nuevo caminante empieza en la posición actual y termina en el punto de partida original.
 */
export function reverseWalker(w) {
  const pts = [{ x: w.x, y: w.y }];
  for (let j = w.seg; j >= 0; j--) pts.push(w.pts[j]);
  return createWalker(pts, w.speed, -w.dir);
}

/**
 * Rectángulos sólidos de la oficina para validar rutas: muros (bandas de pared de cada zona y
 * tabiques), puestos, decoración, plantas y muebles de la sala. Los huecos de puerta NO están aquí.
 */
export function solidRects() {
  const rects = [];
  for (const zone of Object.values(ZONES)) {
    rects.push({ x: zone.x, y: zone.y, w: zone.w, h: WALL_H });
    const A = ZONE_ANCHORS[zone.dept];
    if (A.decor) {
      const s = DECOR_SIZE[A.decor.kind];
      rects.push({ x: zone.x + A.decor.x, y: zone.y + A.decor.y, w: s.w, h: s.h });
    }
    rects.push({ x: zone.x + A.plant.x, y: zone.y + A.plant.y, w: 8, h: 11 });
    for (const seat of seatsFor(zone.dept)) {
      rects.push({ x: seat.x + STATION.DESK_DX, y: seat.y + STATION.DESK_DY, w: STATION.DESK_W, h: STATION.DESK_H });
    }
  }
  rects.push({ x: LOUNGE.x, y: LOUNGE.y, w: LOUNGE.w, h: WALL_H });
  for (const f of LOUNGE_FURNITURE) {
    const s = FURNITURE_SIZE[f.kind];
    rects.push({ x: f.x, y: f.y, w: s.w, h: s.h });
  }
  for (const wall of WALLS) rects.push({ ...wall });
  return rects;
}

/** Hueco de puerta que contiene el punto (x, y), con una fila de margen por encima y por debajo. */
export function inDoor(x, y) {
  return DOORS.some((d) => x >= d.x && x < d.x + DOOR_W && y >= d.y - 1 && y < d.y + 1 + WALL_H + 2);
}
