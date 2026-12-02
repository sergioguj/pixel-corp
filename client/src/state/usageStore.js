// Consumo de tokens por (sessionId, agentId, model). Módulo puro: sin DOM ni React.
import { validateUsage } from '../contract.js';

/** Clave de un registro: los valores son acumulados, así que un registro nuevo sustituye al anterior. */
const keyOf = ({ sessionId, agentId, model }) => `${sessionId}|${agentId}|${model}`;

/** Estado inicial: Map<sessionId|agentId|model, record>. */
export function createUsageState() {
  return new Map();
}

/**
 * Reducer puro: devuelve un Map nuevo con el registro aplicado (sustituye la misma clave).
 * Los registros inválidos se ignoran y devuelven el mismo estado.
 */
export function applyUsage(state, record) {
  const result = validateUsage(record);
  if (!result.ok) return state;
  const next = new Map(state);
  next.set(keyOf(result.record), result.record);
  return next;
}

/**
 * Reemplaza el estado por un snapshot del servidor (fuente de verdad).
 * Los registros inválidos se descartan.
 */
export function applyUsageSnapshot(_state, list) {
  const next = new Map();
  for (const item of list) {
    const result = validateUsage(item);
    if (!result.ok) continue;
    next.set(keyOf(result.record), result.record);
  }
  return next;
}

const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'];

/**
 * Acumulador de un grupo. `cost` suma solo los modelos con precio conocido (null si ninguno).
 * `unpriced` marca que algún registro del grupo no tiene precio: el coste es parcial.
 */
const emptyAcc = () => ({
  input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tokens: 0, cost: null, unpriced: false,
});

function addRecord(acc, record, cost) {
  for (const field of TOKEN_FIELDS) acc[field] += record[field];
  acc.tokens += TOKEN_FIELDS.reduce((sum, field) => sum + record[field], 0);
  if (cost === null) acc.unpriced = true;
  else acc.cost = (acc.cost ?? 0) + cost;
}

/** Totales finales: `costPartial` es true si hay coste conocido y, además, modelos sin precio. */
function finish({ unpriced, ...totals }) {
  return { ...totals, costPartial: totals.cost !== null && unpriced };
}

/**
 * Agrega el estado en totales globales, por departamento y por agente.
 * - `cost`: suma de los modelos con precio (`estimateCost`). Es null solo si ningún modelo tiene precio.
 *   Si solo algunos lo tienen, `costPartial` es true (el coste es una cota inferior).
 * - Listas ordenadas por `tokens` descendente (desempate por id, para ser estables).
 * @param {Map} state
 * @param {(tokens: object, model: string) => number | null} estimateCost
 */
export function aggregate(state, estimateCost) {
  const total = emptyAcc();
  const depts = new Map();
  const agents = new Map();

  for (const record of state.values()) {
    const cost = estimateCost(record, record.model);
    addRecord(total, record, cost);

    if (!depts.has(record.department)) depts.set(record.department, emptyAcc());
    addRecord(depts.get(record.department), record, cost);

    if (!agents.has(record.agentId)) {
      agents.set(record.agentId, { agentId: record.agentId, department: record.department, models: new Set(), acc: emptyAcc() });
    }
    const agent = agents.get(record.agentId);
    agent.models.add(record.model);
    addRecord(agent.acc, record, cost);
  }

  const byTokens = (a, b) => (b.tokens - a.tokens) || String(a.agentId ?? a.department).localeCompare(String(b.agentId ?? b.department));

  return {
    total: finish(total),
    byDepartment: [...depts.entries()]
      .map(([department, acc]) => ({ department, ...finish(acc) }))
      .sort(byTokens),
    byAgent: [...agents.values()]
      .map(({ agentId, department, models, acc }) => ({
        agentId,
        department,
        models: [...models].sort(),
        ...finish(acc),
      }))
      .sort(byTokens),
  };
}
