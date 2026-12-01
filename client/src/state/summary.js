// Resumen determinista del estado de la oficina (sin LLM, sin DOM ni React).

const DEPT_ORDER = ['pm', 'engineering', 'qa', 'docs'];
export const DEPT_LABEL = {
  pm: 'PM', engineering: 'Ingeniería', qa: 'QA', docs: 'Documentación',
};
const MAX_HIGHLIGHTS = 4;

/** "hace 5 s", "hace 3 min", "hace 2 h". Nunca negativo (desfase de reloj). */
export function relativeTime(timestamp, now) {
  const sec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (sec < 60) return `hace ${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `hace ${min} min`;
  return `hace ${Math.floor(min / 60)} h`;
}

/**
 * Cuenta agentes de trabajo por estado (y total). Excluye 'pm' (orquestador, nunca emite done),
 * así que el total de la jornada y los KPIs solo cuentan agentes no-pm.
 */
export function countStatuses(agents) {
  const counts = { idle: 0, working: 0, reviewing: 0, done: 0, error: 0, total: 0 };
  for (const agent of agents.values()) {
    if (agent.department === 'pm') continue;
    counts.total++;
    if (agent.status in counts) counts[agent.status]++;
  }
  return counts;
}

function buildHeadline(counts) {
  if (counts.total === 0) return 'Sin agentes conectados';
  const active = counts.working + counts.reviewing;
  const errorPart = counts.error > 0
    ? `${counts.error} ${counts.error === 1 ? 'con error' : 'con errores'}`
    : '';
  if (active === 0) {
    return errorPart ? `Oficina en reposo · ${errorPart}` : 'Oficina en reposo';
  }
  const parts = [];
  if (counts.working > 0) parts.push(`${counts.working} trabajando`);
  if (counts.reviewing > 0) parts.push(`${counts.reviewing} revisando`);
  const head = `${active} ${active === 1 ? 'agente activo' : 'agentes activos'}: ${parts.join(', ')}`;
  return errorPart ? `${head} · ${errorPart}` : head;
}

function describeAgent(agentId, agent) {
  const task = agent.task?.trim() ?? '';
  const withTask = (base) => (task ? `${base} ${task}` : base);
  switch (agent.status) {
    case 'working': return withTask(`${agentId} trabaja en`);
    case 'reviewing': return withTask(`${agentId} revisa`);
    case 'done': return withTask(`${agentId} terminó`);
    case 'error': return withTask(`${agentId} con error en`);
    default: return `${agentId} libre`;
  }
}

function buildDepartments(agents) {
  const lines = [];
  for (const dept of DEPT_ORDER) {
    const clauses = [];
    for (const [agentId, agent] of agents) {
      if (agent.department === dept) clauses.push(describeAgent(agentId, agent));
    }
    if (clauses.length > 0) {
      lines.push({ dept, label: DEPT_LABEL[dept], text: clauses.join('; ') });
    }
  }
  return lines;
}

/**
 * Hechos recientes del log: errores, tareas terminadas y reintentos
 * (un 'working' tras un 'error' del mismo agente). Devuelve los más recientes primero.
 * El log llega con el evento más nuevo en la posición 0.
 */
function buildHighlights(log, now) {
  const lastStatus = new Map();
  const found = [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    const prev = lastStatus.get(e.agentId);
    lastStatus.set(e.agentId, e.status);
    const task = e.task?.trim() ?? '';
    const suffix = task ? `: ${task}` : '';
    let text = null;
    if (e.status === 'error') text = `${e.agentId} con error${suffix}`;
    else if (e.status === 'done') text = `${e.agentId} terminó${suffix}`;
    else if (e.status === 'working' && prev === 'error') text = `${e.agentId} reintenta tras error${suffix}`;
    if (text) found.push(`${text} · ${relativeTime(e.timestamp, now)}`);
  }
  return found.slice(-MAX_HIGHLIGHTS).reverse();
}

/**
 * Sintetiza el estado actual en texto.
 * @param {Map<string, {department, status, task}>} agents
 * @param {Array<{agentId, status, task, timestamp}>} log  más reciente primero
 * @param {number} [now]
 * @returns {{ headline: string, counts: object, departments: Array<{dept, label, text}>, highlights: string[] }}
 */
export function summarize(agents, log, now = Date.now()) {
  const counts = countStatuses(agents);
  return {
    headline: buildHeadline(counts),
    counts,
    departments: buildDepartments(agents),
    highlights: buildHighlights(log, now),
  };
}
