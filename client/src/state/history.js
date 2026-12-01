// Derivados puros para la UI (sin React ni DOM). Probados con node:test.
// Convención del log: el evento más nuevo va en la posición 0.

const ELAPSED_CAP_MS = 5 * 60 * 1000;

/** Iniciales para el avatar: "dev-alpha" → "DA", "qa-1" → "Q1", "pm" → "PM". */
export function initials(agentId) {
  const parts = String(agentId ?? '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Duración legible: "12 s", "3 min 05 s", "1 h 02 min". Nunca negativa. */
export function formatElapsed(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ${String(sec % 60).padStart(2, '0')} s`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Fracción 0..1 del tiempo en estado sobre un tope (para la barra). */
export function elapsedFraction(ms, capMs = ELAPSED_CAP_MS) {
  return Math.min(1, Math.max(0, ms / capMs));
}

/** Hora local HH:MM:SS para el log. */
export function formatClock(timestamp) {
  return new Date(timestamp).toLocaleTimeString('es-ES', { hour12: false });
}

/**
 * Últimas tareas distintas de un agente. Colapsa eventos consecutivos con la misma
 * tarea (working → done de una misma tarea cuenta como una). Ignora tareas vacías.
 * @returns {Array<{id, task, status, timestamp}>} más reciente primero
 */
export function recentTasks(log, agentId, limit = 5) {
  const out = [];
  let lastTask = null;
  for (const e of log) {
    if (e.agentId !== agentId) continue;
    const task = (e.task ?? '').trim();
    if (!task || task === lastTask) continue;
    lastTask = task;
    out.push({ id: e.id, task, status: e.status, timestamp: e.timestamp });
    if (out.length >= limit) break;
  }
  return out;
}

/** Filtra por departamento. Un Set vacío significa "sin filtro". */
export function filterLog(log, depts) {
  if (!depts || depts.size === 0) return log;
  return log.filter((e) => depts.has(e.department));
}

/** Marca `cont: true` en las entradas cuyo predecesor (más nuevo) es del mismo agente. */
export function markContinuations(entries) {
  return entries.map((e, i) => ({
    ...e,
    cont: i > 0 && entries[i - 1].agentId === e.agentId,
  }));
}

/**
 * Sprint cerrado: hay al menos un agente de trabajo (no-pm) y todos los no-pm están en 'done'.
 * 'pm' (orquestador) se ignora: nunca emite 'done'.
 */
export function isSprintDone(agents) {
  let work = 0;
  for (const agent of agents.values()) {
    if (agent.department === 'pm') continue;
    if (agent.status !== 'done') return false;
    work++;
  }
  return work > 0;
}

/**
 * Segmentos de la barra de jornada: como mucho `max` bloques, con `filled` encendidos
 * proporcionales a done/total.
 */
export function progressSegments(done, total, max = 20) {
  if (total <= 0) return { count: 0, filled: 0 };
  const count = Math.min(total, max);
  const clamped = Math.min(Math.max(done, 0), total);
  return { count, filled: Math.round((clamped / total) * count) };
}
