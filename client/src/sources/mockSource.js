import { splitAgentId } from '../agentId.js';

/**
 * Guion de una jornada (~30 s a speed=1). Cada paso: [segundo, agentId, department, status, task].
 * PM planifica → 2 devs → QA revisa → un dev falla y reintenta → Docs → todos done → PM idle.
 * dev-beta#a1b2 es una instancia extra: entra a mitad de jornada, termina y queda idle (ida y vuelta a la sala).
 */
const SCRIPT = [
  [0, 'pm-main', 'pm', 'working', 'Planificando el sprint'],
  [3, 'dev-alpha', 'engineering', 'working', 'Implementando endpoint /login'],
  [4, 'dev-beta', 'engineering', 'working', 'Maquetando dashboard'],
  [5, 'pm-main', 'pm', 'reviewing', 'Supervisando avance'],
  [6, 'dev-beta#a1b2', 'engineering', 'working', 'Revisando CI del dashboard'],
  [9, 'qa-1', 'qa', 'reviewing', 'Revisando /login'],
  [12, 'dev-alpha', 'engineering', 'error', 'Test de /login falla'],
  [13, 'qa-1', 'qa', 'working', 'Reportando bug en /login'],
  [15, 'dev-alpha', 'engineering', 'working', 'Reintento: corrigiendo /login'],
  [17, 'dev-beta', 'engineering', 'done', 'Dashboard terminado'],
  [19, 'dev-beta#a1b2', 'engineering', 'done', 'CI en verde'],
  [18, 'docs-1', 'docs', 'working', 'Documentando API de auth'],
  [20, 'qa-1', 'qa', 'reviewing', 'Re-test de /login'],
  [22, 'dev-alpha', 'engineering', 'done', '/login corregido'],
  [24, 'qa-1', 'qa', 'done', 'QA aprobado'],
  [26, 'docs-1', 'docs', 'done', 'Docs publicadas'],
  [27, 'pm-main', 'pm', 'done', 'Sprint cerrado'],
  [30, 'pm-main', 'pm', 'idle', 'Fin de la jornada'],
  [30, 'dev-alpha', 'engineering', 'idle', 'Esperando tareas'],
  [30, 'dev-beta', 'engineering', 'idle', 'Esperando tareas'],
  [30, 'dev-beta#a1b2', 'engineering', 'idle', 'Esperando tareas'],
  [30, 'qa-1', 'qa', 'idle', 'Esperando tareas'],
  [30, 'docs-1', 'docs', 'idle', 'Esperando tareas'],
];

export const DAY_DURATION_S = 30;

// Modelo por tipo de agente; las instancias (`tipo#sufijo`) heredan el de su tipo.
export const MOCK_MODELS = {
  'pm-main': 'claude-sonnet-5-5',
  'dev-alpha': 'claude-sonnet-5-5',
  'dev-beta': 'claude-haiku-5-5',
  'qa-1': 'claude-haiku-5-5',
  'docs-1': 'claude-haiku-5-5',
};
const MOCK_SESSION_ID = 'mock';
const USAGE_TICK_MS = 1500;
const ACTIVE_STATUSES = new Set(['working', 'reviewing', 'error']);

/**
 * Incremento de tokens de un tick (cacheRead dominante, cifras verosímiles).
 * @param {() => number} rnd generador en [0, 1)
 */
export function usageIncrement(rnd = Math.random) {
  const range = (min, max) => min + Math.floor(rnd() * (max - min + 1));
  return {
    input: range(30, 120),
    output: range(40, 200),
    cacheRead: range(1000, 3000),
    cacheWrite: range(200, 600),
  };
}

/**
 * Emite los eventos del guion con el contrato real. Si hay `onUsage`, cada ~1,5 s (a speed=1)
 * emite el registro acumulado de cada agente que esté activo (working, reviewing o error).
 * @param {{ speed?: number, onEvent: (ev) => void, onUsage?: (record) => void, onEnd?: () => void }} opts
 * @returns {() => void} cancel()
 */
export function simulateDay({ speed = 1, onEvent, onUsage, onEnd }) {
  // agentId → department de los agentes activos; agentId → consumo acumulado.
  const active = new Map();
  const totals = new Map();

  const timers = SCRIPT.map(([sec, agentId, department, status, task]) =>
    setTimeout(() => {
      if (ACTIVE_STATUSES.has(status)) active.set(agentId, department);
      else active.delete(agentId);
      onEvent({ agentId, department, status, task, timestamp: Date.now() });
    }, (sec * 1000) / speed),
  );

  const ticker = onUsage
    ? setInterval(() => {
      for (const [agentId, department] of active) {
        const inc = usageIncrement();
        const prev = totals.get(agentId) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
        const next = {
          input: prev.input + inc.input,
          output: prev.output + inc.output,
          cacheRead: prev.cacheRead + inc.cacheRead,
          cacheWrite: prev.cacheWrite + inc.cacheWrite,
        };
        totals.set(agentId, next);
        onUsage({
          agentId,
          department,
          sessionId: MOCK_SESSION_ID,
          model: MOCK_MODELS[splitAgentId(agentId).type] ?? 'claude-haiku-5-5',
          ...next,
          timestamp: Date.now(),
        });
      }
    }, USAGE_TICK_MS / speed)
    : null;

  const stop = () => {
    timers.forEach(clearTimeout);
    if (ticker !== null) clearInterval(ticker);
  };
  if (onEnd) {
    timers.push(setTimeout(() => {
      stop();
      onEnd();
    }, (DAY_DURATION_S * 1000) / speed + 50));
  }
  return stop;
}
