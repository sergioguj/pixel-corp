// Helpers de lenguaje natural para el resumen (puro, sin DOM, sin dependencias, sin LLM).
// Traduce ids y tareas técnicas del hook a frases en español fáciles de leer.
import { splitAgentId } from '../agentId.js';

/** Nombre humano por tipo de agente. Los tipos desconocidos usan su propio nombre. */
const NAMES = {
  'pm-main': 'el PM',
  'dev-alpha': 'el dev backend',
  'dev-beta': 'el dev frontend',
  'qa-1': 'QA',
  'review-1': 'el revisor',
  'docs-1': 'Docs',
};

/** Longitud máxima de un detalle de tarea dentro de una frase. */
const MAX_DETAIL = 60;

/** Tareas que el hook emite sin detalle útil: no aportan nada a la frase. */
const GENERIC_TASKS = new Set(['', 'Iniciando tarea', 'Tarea completada']);

/** Reglas Bash, ancladas al inicio de cada segmento del comando (no dentro de rutas). */
const BASH_RULES = [
  [/^(npm\s+(run\s+)?test|node\s+--test)\b/, 'pasando los tests'],
  [/^npm\s+run\s+build\b/, 'compilando'],
  [/^git\s+commit\b/, 'guardando cambios'],
  [/^git\b/, 'revisando el historial'],
  [/^curl\b/, 'probando la API'],
  [/^npm\s+(install|i|ci)\b/, 'instalando dependencias'],
];

/** "<Herramienta>" o "<Herramienta>: <detalle>". El nombre es un identificador sin espacios. */
const TOOL_FORM = /^([A-Za-z_]\w*)(?::\s(.*))?$/s;

/** Recorta a `max` caracteres con "…" al final. */
function clip(text, max = MAX_DETAIL) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** "Revisar código" → "revisar código", pero "QA aprobado" se mantiene (siglas). */
function lowerFirst(text) {
  return /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

/** Último segmento de una ruta Windows o POSIX. */
function basename(path) {
  return String(path).split(/[\\/]/).filter(Boolean).pop() ?? '';
}

/** Segmentos de un comando sin los `cd …`, que no aportan la acción. */
function commandSegments(command) {
  return command
    .split(/&&|\|\||;|\|/)
    .map((s) => s.trim())
    .filter((s) => s && !/^cd\b/.test(s));
}

/** Clasifica un comando Bash por la acción de sus segmentos (p. ej. "cd server && npm test"). */
function classifyBash(command) {
  for (const segment of commandSegments(command)) {
    for (const [pattern, phrase] of BASH_RULES) {
      if (pattern.test(segment)) return phrase;
    }
  }
  return 'ejecutando un comando';
}

/** Frase de una herramienta conocida, o null si la herramienta no está en la tabla. */
function describeToolCall(name, detail) {
  if (name.startsWith('mcp__')) return 'usando una integración';
  switch (name) {
    case 'Edit':
    case 'MultiEdit':
    case 'Write': {
      const file = basename(detail);
      return file ? `editando ${clip(file)}` : 'editando un archivo';
    }
    case 'NotebookEdit':
      return 'editando un notebook';
    case 'Read': {
      const file = basename(detail);
      return file ? `leyendo ${clip(file)}` : 'leyendo un archivo';
    }
    case 'LS':
      return 'revisando una carpeta';
    case 'Grep':
      return detail ? `buscando «${clip(detail)}»` : 'buscando en el código';
    case 'Glob':
      return 'buscando archivos';
    case 'Agent':
    case 'Task':
      return detail ? `delegando: ${lowerFirst(clip(detail))}` : 'delegando una subtarea';
    case 'WebFetch':
    case 'WebSearch':
      return 'consultando la web';
    case 'TodoWrite':
    case 'ToolSearch':
    case 'ExitPlanMode':
    case 'EnterPlanMode':
      return 'organizando el trabajo';
    case 'Bash':
      return classifyBash(detail);
    default:
      return null;
  }
}

/** Texto libre (mock o prompt): sin prefijo de herramienta, con la inicial en minúscula. */
function plainText(text) {
  return clip(lowerFirst(text));
}

/** Capitaliza la primera letra. */
export function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

/** Une elementos en español: "A", "A y B", "A, B y C". Ignora elementos vacíos. */
export function joinList(items) {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list.join('');
  if (list.length === 2) return `${list[0]} y ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}`;
}

/** Tarea que no aporta detalle (vacía o genérica del hook). */
export function isGenericTask(task) {
  return GENERIC_TASKS.has(String(task ?? '').trim());
}

/**
 * True si el texto empieza por un infinitivo (-ar, -er, -ir). Un infinitivo no encaja
 * tras "está" ("está revisar código"), así que el resumen lo presenta de otra forma.
 * Los gerundios (-ando, -iendo) sí encajan.
 */
export function startsWithInfinitive(text) {
  const first = String(text ?? '').trim().split(/\s+/)[0] ?? '';
  return /^[a-záéíóúñ]+(ar|er|ir)$/i.test(first);
}

/**
 * Nombre legible de un agentId. Con varias instancias del mismo tipo a la vez,
 * añade el sufijo para distinguirlas: "el dev frontend (be82)".
 * @param {string} agentId  p. ej. "dev-beta#be82" o "pm-main"
 * @param {Record<string, number>} [countByType]  instancias por tipo
 */
export function friendlyName(agentId, countByType = {}) {
  const { type, suffix } = splitAgentId(agentId);
  const base = Object.hasOwn(NAMES, type) ? NAMES[type] : type || 'agente';
  const many = Object.hasOwn(countByType, type) && countByType[type] > 1;
  return suffix && many ? `${base} (${suffix})` : base;
}

/**
 * Traduce la tarea del hook ("<Herramienta>: <detalle>") a una frase.
 * Herramientas conocidas: acción en gerundio. Herramientas no contempladas: frase genérica.
 * Texto libre (sin prefijo de herramienta): se devuelve con la inicial en minúscula.
 * @param {string} task
 * @returns {string} p. ej. "editando App.jsx", "pasando los tests"; '' si no hay tarea
 */
export function humanizeTask(task) {
  const text = String(task ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  // "Reintento: <resto>" se quita y el resto se traduce igual que cualquier tarea.
  if (/^reintento:\s*/i.test(text)) return humanizeTask(text.replace(/^reintento:\s*/i, ''));
  const match = TOOL_FORM.exec(text);
  if (!match) return plainText(text);
  const [, name, detail] = match;
  const phrase = describeToolCall(name, (detail ?? '').trim());
  if (phrase) return phrase;
  // Herramienta sin traducción con detalle: nunca mostramos su nombre ni su entrada.
  if (detail !== undefined) return 'usando una herramienta';
  // Identificador suelto desconocido (p. ej. "Docs"): es texto libre.
  return plainText(text);
}

/** Tiempo relativo en lenguaje natural: "hace un momento", "hace 30 segundos", "hace 1 minuto". */
export function relativeTimeNatural(timestamp, now) {
  const sec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (sec < 10) return 'hace un momento';
  if (sec < 60) return `hace ${sec} segundos`;
  const min = Math.floor(sec / 60);
  if (min < 60) return min === 1 ? 'hace 1 minuto' : `hace ${min} minutos`;
  const hours = Math.floor(min / 60);
  return hours === 1 ? 'hace 1 hora' : `hace ${hours} horas`;
}
