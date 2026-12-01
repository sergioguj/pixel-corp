import { validateEvent } from '../contract.js';

/**
 * Estado inicial: Map<agentId, { department, status, task, ts, since, lastSeen }>.
 * - `ts`: timestamp del evento (remoto).
 * - `since`: hora local en la que el agente entró en su estado actual.
 * - `lastSeen`: hora local del último evento recibido (se actualiza en cada evento).
 */
export function createState() {
  return new Map();
}

function buildEntry(prev, ev, now) {
  return {
    department: ev.department,
    status: ev.status,
    task: ev.task,
    ts: ev.timestamp,
    since: prev && prev.status === ev.status ? prev.since : now,
    lastSeen: now,
  };
}

/**
 * Reducer puro: devuelve un Map nuevo con el evento aplicado.
 * Los eventos inválidos se ignoran y devuelven el mismo estado.
 */
export function applyEvent(state, event, now = Date.now()) {
  const result = validateEvent(event);
  if (!result.ok) return state;
  const next = new Map(state);
  next.set(result.event.agentId, buildEntry(state.get(result.event.agentId), result.event, now));
  return next;
}

/** Aplica una lista de eventos sobre el estado actual (modo fusión, p. ej. simulación). */
export function applyEvents(state, events, now = Date.now()) {
  return events.reduce((acc, ev) => applyEvent(acc, ev, now), state);
}

/**
 * Reemplaza el estado por un snapshot del servidor (fuente de verdad). Agentes que ya no
 * están en el snapshot desaparecen. Si un agente conserva su estado, mantiene `since`.
 */
export function applySnapshot(prev, events, now = Date.now()) {
  const next = new Map();
  for (const ev of events) {
    const result = validateEvent(ev);
    if (!result.ok) continue;
    next.set(result.event.agentId, buildEntry(prev.get(result.event.agentId), result.event, now));
  }
  return next;
}

const PRUNE_TTL_MS = 10 * 60_000;
const GHOST_TTL_MS = 30 * 60_000;
const PRUNABLE_STATUSES = new Set(['done', 'idle']);

/**
 * Elimina agentes obsoletos (nunca 'pm'):
 * - done/idle sin eventos por encima de `ttlMs`;
 * - cualquier estado sin eventos por encima de `ghostMs` (fantasmas, p. ej. working tras un Ctrl+C).
 * Usa `lastSeen`. Si no hay cambios devuelve el mismo Map (misma referencia).
 */
export function pruneStale(state, now = Date.now(), ttlMs = PRUNE_TTL_MS, ghostMs = GHOST_TTL_MS) {
  let next = null;
  for (const [agentId, agent] of state) {
    if (agent.department === 'pm') continue;
    const idle = now - (agent.lastSeen ?? agent.since);
    const stale = (PRUNABLE_STATUSES.has(agent.status) && idle > ttlMs) || idle > ghostMs;
    if (stale) {
      if (next === null) next = new Map(state);
      next.delete(agentId);
    }
  }
  return next ?? state;
}
