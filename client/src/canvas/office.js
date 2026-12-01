import { DEPARTMENTS } from '../contract.js';

// Layout lógico de la oficina. Todo se dibuja a 320×180 y se escala ×N entero.
export const WIDTH = 320;
export const HEIGHT = 180;
export const ZONE_W = WIDTH / 2;
export const ZONE_H = HEIGHT / 2;
export const WALL_H = 12;

// Cuadrícula 2×2: PM | Ingeniería / QA | Docs.
const ZONE_ORDER = ['pm', 'engineering', 'qa', 'docs'];

export const ZONES = Object.fromEntries(
  ZONE_ORDER.map((dept, i) => [
    dept,
    { dept, x: (i % 2) * ZONE_W, y: Math.floor(i / 2) * ZONE_H, w: ZONE_W, h: ZONE_H },
  ]),
);

// Posición del personaje en cada puesto, relativa a la zona (4 puestos, 2×2).
const SEAT_OFFSETS = [
  { x: 12, y: 22 },
  { x: 88, y: 22 },
  { x: 12, y: 56 },
  { x: 88, y: 56 },
];
export const SEATS_PER_ZONE = SEAT_OFFSETS.length;

export const PLANT_OFFSET = { x: 140, y: 40 };

export function seatPosition(dept, index) {
  const zone = ZONES[dept];
  const off = SEAT_OFFSETS[index];
  return { x: zone.x + off.x, y: zone.y + off.y };
}

/**
 * Asigna puestos a los agentes en orden de llegada (el Map conserva el orden de inserción),
 * así que la asignación es estable entre frames. Los que no caben se cuentan en `overflow`.
 * @returns {{ seated: Array<{agentId, agent, index}>, overflow: Record<string, number> }}
 */
let seatMemo = { agents: null, result: null };

/**
 * Igual que assignSeats, pero memoizado por identidad del Map: el store crea un Map nuevo en
 * cada cambio, así que mientras el Map sea el mismo el resultado se reutiliza sin asignar.
 * El resultado es de solo lectura para los llamadores.
 */
export function assignSeatsMemo(agents) {
  if (seatMemo.agents !== agents) {
    seatMemo = { agents, result: assignSeats(agents) };
  }
  return seatMemo.result;
}

export function assignSeats(agents) {
  const used = Object.fromEntries(DEPARTMENTS.map((d) => [d, 0]));
  const overflow = Object.fromEntries(DEPARTMENTS.map((d) => [d, 0]));
  const seated = [];
  for (const [agentId, agent] of agents) {
    const dept = agent.department;
    if (used[dept] < SEATS_PER_ZONE) {
      seated.push({ agentId, agent, index: used[dept]++ });
    } else {
      overflow[dept]++;
    }
  }
  return { seated, overflow };
}
