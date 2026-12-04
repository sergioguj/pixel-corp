// Nombres humanos y estables para los agentes. Módulo puro: sin DOM.
import { splitAgentId } from './agentId.js';
import { shortLabel } from './canvas/label.js';

// Roster fijo por tipo de agente (≤ 8 caracteres, sin tildes: fuente bitmap 3×5).
export const ROSTER = {
  'pm-main': ['CLAUDE'],
  'dev-alpha': ['ALBA', 'ANDRES', 'ADA'],
  'dev-beta': ['BRUNO', 'BERTA', 'BLAS'],
  'qa-1': ['QUINO', 'QUELA', 'KIKO'],
  'review-1': ['ROSA', 'RAUL', 'RITA'],
  'docs-1': ['DIANA', 'DARIO', 'DORA'],
};

const MAX_CHARS = 8;

/** Nombre n-ésimo (0-based) del roster; si se agota: "BRUNO2", "BRUNO3"… */
function nthName(roster, n) {
  if (n < roster.length) return roster[n];
  const suffix = String(Math.floor(n / roster.length) + 1);
  return roster[n % roster.length].slice(0, MAX_CHARS - suffix.length) + suffix;
}

/**
 * Registro de nombres: cada instancia conserva su nombre mientras siga en el Map de agentes.
 * Una instancia nueva recibe el primer nombre libre de su tipo (con una instancia por tipo,
 * siempre el primero del roster). Al desaparecer, su nombre queda libre. Tipos desconocidos
 * → shortLabel(agentId) en mayúsculas.
 */
export function createNameRegistry() {
  const slots = new Map(); // agentId → { type, n }
  let last = null;
  let names = new Map();

  const sync = (agents) => {
    if (agents === last) return names;
    last = agents;
    for (const id of slots.keys()) if (!agents.has(id)) slots.delete(id);
    const taken = new Map();
    for (const { type, n } of slots.values()) {
      if (!taken.has(type)) taken.set(type, new Set());
      taken.get(type).add(n);
    }
    names = new Map();
    for (const agentId of agents.keys()) {
      const { type } = splitAgentId(agentId);
      const roster = ROSTER[type];
      if (!roster) {
        names.set(agentId, shortLabel(agentId, MAX_CHARS).toUpperCase());
        continue;
      }
      let slot = slots.get(agentId);
      if (!slot) {
        if (!taken.has(type)) taken.set(type, new Set());
        const used = taken.get(type);
        let n = 0;
        while (used.has(n)) n++;
        used.add(n);
        slot = { type, n };
        slots.set(agentId, slot);
      }
      names.set(agentId, nthName(roster, slot.n));
    }
    return names;
  };

  return { sync };
}

const shared = createNameRegistry();

/** Nombres del Map actual de agentes (registro compartido; memoizado por identidad del Map). */
export function agentNames(agents) {
  return shared.sync(agents);
}

/**
 * Nombre de un agente concreto; si no está en el Map, el que tendría él solo. Solo sincroniza el
 * registro compartido con Maps que contienen al agente, para que un Map vacío o parcial (p. ej.
 * un contexto por defecto o entradas antiguas del log) no libere los nombres de los agentes vivos.
 */
export function nameOf(agents, agentId) {
  if (agents?.has(agentId)) return agentNames(agents).get(agentId);
  return createNameRegistry().sync(new Map([[agentId, null]])).get(agentId);
}
