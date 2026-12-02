import { DEPARTMENTS } from '../contract.js';

// Layout lógico de la oficina (320×240). Todo se dibuja a esta resolución y se escala ×N entero.
//
//   +--------+---------------------------+  y=0
//   |  PM    |       INGENIERIA          |
//   |(desp.) |   6 puestos               |
//   +--[ ]---+--------+-----[ ]----------+  y=90   [ ] = puerta
//   |   QA   |  DOCS                     |
//   +--[ ]---+--------+-----[ ]----------+  y=180
//   |  SALA DE DESCANSO                  |
//   +------------------------------------+  y=240
export const WIDTH = 320;
export const HEIGHT = 240;
export const WALL_H = 12;

// Sala de descanso (interior, sin ventana): franja inferior.
export const LOUNGE = { x: 0, y: 180, w: 320, h: 60 };

// Definición de cada zona de trabajo. Los puestos son offsets relativos a la esquina de la zona
// (posición del personaje, en su esquina superior izquierda). Cada zona tiene su propia distribución.
const ZONE_DEFS = [
  { dept: 'pm', x: 0, y: 0, w: 96, h: 90, seats: [{ x: 12, y: 22 }] },
  {
    dept: 'engineering', x: 96, y: 0, w: 224, h: 90,
    // Dos columnas a la izquierda del pasillo (x 108–124 local) y una a la derecha.
    seats: [{ x: 10, y: 22 }, { x: 58, y: 22 }, { x: 140, y: 22 }, { x: 10, y: 56 }, { x: 58, y: 56 }, { x: 140, y: 56 }],
  },
  { dept: 'qa', x: 0, y: 90, w: 160, h: 90, seats: [{ x: 6, y: 22 }, { x: 84, y: 22 }, { x: 6, y: 56 }, { x: 84, y: 56 }] },
  { dept: 'docs', x: 160, y: 90, w: 160, h: 90, seats: [{ x: 6, y: 22 }, { x: 84, y: 22 }, { x: 6, y: 56 }, { x: 84, y: 56 }] },
];

// Zonas con sus puestos en coordenadas absolutas. Los puestos son objetos fijos (sin asignaciones
// en el bucle de render).
export const ZONES = Object.fromEntries(
  ZONE_DEFS.map(({ dept, x, y, w, h, seats }) => [
    dept,
    {
      dept,
      x,
      y,
      w,
      h,
      seats: Object.freeze(seats.map((s) => Object.freeze({ x: x + s.x, y: y + s.y }))),
    },
  ]),
);

// Pasillos verticales libres de muebles: x absoluta de la columna por la que sale cada zona.
export const CORRIDOR = { pm: 44, qa: 44, engineering: 204, docs: 204 };
export const DOOR_W = 16;

// Puertas: hueco de DOOR_W px en un tabique horizontal. `y` = fila superior del tabique.
export const DOORS = [
  { id: 'pm-qa', x: 44, y: 89 },
  { id: 'ing-docs', x: 204, y: 89 },
  { id: 'qa-lounge', x: 44, y: 179 },
  { id: 'docs-lounge', x: 204, y: 179 },
];

// Tabiques sólidos (sin contar huecos de puerta). Las franjas de pared de cada zona son
// obstáculos para los caminantes, salvo en los huecos de puerta (ver lounge.js).
export const WALLS = [
  { x: 95, y: 0, w: 2, h: 90 }, // PM | Ingeniería
  { x: 159, y: 90, w: 2, h: 90 }, // QA | Docs
  { x: 0, y: 89, w: WIDTH, h: 2 }, // PM/Ingeniería sobre QA/Docs
  { x: 0, y: 179, w: WIDTH, h: 2 }, // zonas de trabajo sobre la sala
];

export const SEATS_PER_ZONE = Math.max(...ZONE_DEFS.map((z) => z.seats.length));

/** Puestos de un departamento (coordenadas absolutas, orden fijo). */
export function seatsFor(dept) {
  return ZONES[dept]?.seats ?? [];
}

/** Número de puestos de un departamento. */
export function seatCount(dept) {
  return seatsFor(dept).length;
}

export function seatPosition(dept, index) {
  return seatsFor(dept)[index];
}

/**
 * Registro persistente de puestos (mismo patrón que agentNames.js). Un agente conserva su índice
 * mientras siga en el Map; los nuevos toman el hueco libre más bajo de su departamento. Si sale
 * un compañero, los demás NO cambian de puesto (no saltan sin caminar). Los que no caben quedan
 * en `overflow` y se reintentan en cada sincronización.
 */
export function createSeatRegistry() {
  const slots = new Map(); // agentId → { dept, index }
  let last = null;
  let result = null;

  const sync = (agents) => {
    if (agents === last) return result;
    last = agents;
    for (const [id, slot] of slots) {
      const agent = agents.get(id);
      if (!agent || agent.department !== slot.dept) slots.delete(id);
    }
    const taken = Object.fromEntries(DEPARTMENTS.map((d) => [d, new Set()]));
    for (const slot of slots.values()) taken[slot.dept]?.add(slot.index);

    const overflow = Object.fromEntries(DEPARTMENTS.map((d) => [d, 0]));
    const seated = [];
    for (const [agentId, agent] of agents) {
      const dept = agent.department;
      if (!taken[dept]) continue; // departamento desconocido: sin puesto
      let slot = slots.get(agentId);
      if (!slot) {
        let index = 0;
        while (index < seatCount(dept) && taken[dept].has(index)) index++;
        if (index < seatCount(dept)) {
          slot = { dept, index };
          slots.set(agentId, slot);
          taken[dept].add(index);
        }
      }
      if (slot) seated.push({ agentId, agent, index: slot.index });
      else overflow[dept]++;
    }
    result = { seated, overflow };
    return result;
  };

  return { sync };
}

const sharedSeats = createSeatRegistry();

/**
 * Asignación de puestos del Map actual (registro compartido por renderer y picking). Memoizado
 * por identidad del Map: mientras sea el mismo objeto se devuelve el mismo resultado, que es de
 * solo lectura para los llamadores.
 * @returns {{ seated: Array<{agentId, agent, index}>, overflow: Record<string, number> }}
 */
export function assignSeatsMemo(agents) {
  return sharedSeats.sync(agents);
}

/** Asignación sin estado previo (un registro nuevo): útil para tests y cálculos puntuales. */
export function assignSeats(agents) {
  return createSeatRegistry().sync(agents);
}
