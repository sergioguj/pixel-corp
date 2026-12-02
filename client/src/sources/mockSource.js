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

/**
 * Emite los eventos del guion con el contrato real.
 * @param {{ speed?: number, onEvent: (ev) => void, onEnd?: () => void }} opts
 * @returns {() => void} cancel()
 */
export function simulateDay({ speed = 1, onEvent, onEnd }) {
  const timers = SCRIPT.map(([sec, agentId, department, status, task]) =>
    setTimeout(
      () => onEvent({ agentId, department, status, task, timestamp: Date.now() }),
      (sec * 1000) / speed,
    ),
  );
  if (onEnd) timers.push(setTimeout(onEnd, (DAY_DURATION_S * 1000) / speed + 50));
  return () => timers.forEach(clearTimeout);
}
