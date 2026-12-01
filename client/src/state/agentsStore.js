import { validateEvent } from '../contract.js';

/** Estado inicial: Map<agentId, { department, status, task, ts, since }>. */
export function createState() {
  return new Map();
}

/**
 * Reducer puro: devuelve un Map nuevo con el evento aplicado.
 * `ts` es el timestamp del evento; `since` es la hora local de recepción
 * (la usa el renderer para animaciones temporales sin depender del reloj remoto).
 * Los eventos inválidos se ignoran y devuelven el mismo estado.
 */
export function applyEvent(state, event, now = Date.now()) {
  const result = validateEvent(event);
  if (!result.ok) return state;
  const { agentId, department, status, task, timestamp } = result.event;
  const prev = state.get(agentId);
  const next = new Map(state);
  next.set(agentId, {
    department,
    status,
    task,
    ts: timestamp,
    since: prev && prev.status === status ? prev.since : now,
  });
  return next;
}

/** Aplica una lista de eventos (p. ej. el snapshot del servidor). */
export function applyEvents(state, events, now = Date.now()) {
  return events.reduce((acc, ev) => applyEvent(acc, ev, now), state);
}
