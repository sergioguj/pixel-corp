// Resumen determinista del estado de la oficina en lenguaje natural (sin LLM, sin DOM ni React).
// Mismo estado + mismo `now` => mismo texto. Solo cambian los textos de tiempo relativo.
import { splitAgentId } from '../agentId.js';
import {
  capitalize, friendlyName, humanizeTask, isGenericTask, joinList, relativeTimeNatural,
  startsWithInfinitive,
} from './narrate.js';

const DEPT_ORDER = ['pm', 'engineering', 'qa', 'docs'];
export const DEPT_LABEL = {
  pm: 'PM', engineering: 'Ingeniería', qa: 'QA', docs: 'Documentación',
};
const MAX_HIGHLIGHTS = 4;

/** Predicado del PM por estado. Su tarea es el prompt del usuario, así que no se muestra. */
const PM_PREDICATE = {
  working: 'está planificando el trabajo',
  reviewing: 'está supervisando el avance',
  done: 'ha dado el trabajo por cerrado',
  error: 'tiene un problema',
  idle: 'espera instrucciones',
};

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

const isPm = (agent) => agent?.department === 'pm';
const isActive = (agent) => agent.status === 'working' || agent.status === 'reviewing';
const parens = (text) => (text ? ` (${text})` : '');

/** Instancias por tipo (p. ej. { 'dev-beta': 2 }) para desambiguar nombres. */
function countByType(agents) {
  const counts = {};
  for (const id of agents.keys()) {
    const { type } = splitAgentId(id);
    counts[type] = Object.hasOwn(counts, type) ? counts[type] + 1 : 1;
  }
  return counts;
}

/** Detalle legible de la tarea de un agente. Vacío para el PM o tareas genéricas. */
function detailOf(agent) {
  if (isPm(agent) || isGenericTask(agent.task)) return '';
  return humanizeTask(agent.task);
}

/** Acción en curso: "está editando App.jsx", o "trabaja en «revisar código»" si es infinitivo. */
function activity(detail, fallback) {
  if (!detail) return fallback;
  return startsWithInfinitive(detail) ? `trabaja en «${detail}»` : `está ${detail}`;
}

/** Predicado de una cláusula: "está editando App.jsx", "terminó (QA aprobado)". */
function predicate(agent) {
  if (isPm(agent)) return PM_PREDICATE[agent.status] ?? PM_PREDICATE.idle;
  const detail = detailOf(agent);
  switch (agent.status) {
    case 'working': return activity(detail, 'está trabajando');
    case 'reviewing': return activity(detail, 'está revisando');
    case 'done': return detail ? `terminó${parens(detail)}` : 'terminó su tarea';
    case 'error': return `tiene un problema${parens(detail)}`;
    default: return 'está libre';
  }
}

/**
 * Frase de balance: "Ya hay 2 tareas terminadas y todo va bien, sin errores.".
 * Con errores no se repite el recuento: la historia ya nombra a quién tiene problemas.
 */
function balanceSentence(done, errorCount) {
  const parts = [];
  if (done > 0) parts.push(`ya hay ${done} ${done === 1 ? 'tarea terminada' : 'tareas terminadas'}`);
  if (errorCount === 0) parts.push('todo va bien, sin errores');
  return parts.length > 0 ? `${capitalize(joinList(parts))}.` : '';
}

function buildDepartments(entries) {
  const lines = [];
  for (const dept of DEPT_ORDER) {
    const clauses = entries
      .filter((e) => e.agent.department === dept)
      .map((e) => `${e.name} ${predicate(e.agent)}`);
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
function buildHighlights(log, agents, types, now) {
  const lastStatus = new Map();
  const found = [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    const prev = lastStatus.get(e.agentId);
    lastStatus.set(e.agentId, e.status);
    const pm = (e.department ?? agents.get(e.agentId)?.department) === 'pm';
    const detail = pm || isGenericTask(e.task) ? '' : humanizeTask(e.task);
    const who = friendlyName(e.agentId, types);
    let body = null;
    if (e.status === 'error') {
      body = `${who} tuvo un problema${parens(detail)}`;
    } else if (e.status === 'done') {
      body = pm
        ? `${who} ha dado el trabajo por cerrado`
        : `${who} terminó${detail ? parens(detail) : ' su tarea'}`;
    } else if (e.status === 'working' && prev === 'error') {
      body = `${who} volvió a intentarlo tras un error${parens(detail)}`;
    }
    if (body) found.push(`${capitalize(relativeTimeNatural(e.timestamp, now))}, ${body}.`);
  }
  return found.slice(-MAX_HIGHLIGHTS).reverse();
}

/**
 * Sintetiza el estado actual en lenguaje natural.
 * @param {Map<string, {department, status, task}>} agents
 * @param {Array<{agentId, department?, status, task, timestamp}>} log  más reciente primero
 * @param {number} [now]
 * @returns {{ headline: string, story: string, counts: object, departments: Array<{dept, label, text}>, highlights: string[] }}
 */
export function summarize(agents, log, now = Date.now()) {
  const counts = countStatuses(agents);
  const types = countByType(agents);
  const entries = [...agents].map(([id, agent]) => ({ agent, name: friendlyName(id, types) }));
  const pm = entries.find((e) => isPm(e.agent));
  const workers = entries.filter((e) => !isPm(e.agent));
  const errors = entries.filter((e) => e.agent.status === 'error');
  const active = workers.filter((e) => isActive(e.agent));
  const allDone = workers.length > 0 && counts.done === workers.length;

  // Historia general: quién está activo o con error, y el balance de la jornada.
  const clauses = entries
    .filter((e) => e.agent.status === 'error' || (!isPm(e.agent) && isActive(e.agent)))
    .map((e) => `${e.name} ${predicate(e.agent)}`);
  const general = [
    clauses.length > 0 ? `${capitalize(joinList(clauses))}.` : '',
    balanceSentence(counts.done, errors.length),
  ].filter(Boolean).join(' ');

  let headline;
  let story;
  if (errors.length > 0) {
    headline = errors.length === 1
      ? `Atención: ${errors[0].name} ${predicate(errors[0].agent)}.`
      : `Atención: ${joinList(errors.map((e) => e.name))} tienen problemas.`;
    story = general;
  } else if (workers.length === 0) {
    if (pm && isActive(pm.agent)) {
      headline = `${capitalize(pm.name)} ${predicate(pm.agent)}.`;
      story = 'Todavía no ha arrancado ningún agente. Cuando empiece el trabajo, verás aquí quién hace qué.';
    } else if (pm) {
      headline = `Todo tranquilo: ${pm.name} espera nuevas tareas.`;
      story = 'No hay agentes de trabajo en marcha ahora mismo.';
    } else {
      headline = 'La oficina está vacía: todavía no hay nadie trabajando.';
      story = 'Cuando empiece una tarea, aquí verás quién hace qué.';
    }
  } else if (active.length > 0) {
    const names = joinList(active.map((e) => e.name));
    headline = `El equipo está en marcha: ${names} ${active.length === 1 ? 'está activo' : 'están activos'}.`;
    story = general;
  } else if (allDone) {
    headline = '¡Sprint cerrado! Todo el trabajo está terminado.';
    story = general;
  } else if (pm && (pm.agent.status === 'working' || pm.agent.status === 'reviewing')) {
    // El PM sigue trabajando aunque el resto esté libre: su titular manda.
    headline = `${capitalize(pm.name)} ${predicate(pm.agent)}.`;
    story = general;
  } else {
    headline = 'Todo tranquilo: el equipo espera nuevas tareas.';
    story = general;
  }

  return {
    headline,
    story,
    counts,
    departments: buildDepartments(entries),
    highlights: buildHighlights(log, agents, types, now),
  };
}
