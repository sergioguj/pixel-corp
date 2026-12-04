// Estado puro de la consola de prompts: reducer de la conversación, cola de diálogo (beats),
// paginación, ticker de herramientas, peticiones (permiso, preguntas, plan), memoria y modos.
// Sin DOM ni red. El origen (consoleSource / consoleMock) entrega mensajes del protocolo; la UI
// despacha acciones locales con prefijo '@'.
import { humanizeTask } from './narrate.js';

export const CONSOLE_MODES = Object.freeze(['manual', 'acceptEdits', 'plan', 'auto']);

/** Etiqueta corta (UI) y descripción de una línea por modo de permisos. */
export const MODE_INFO = Object.freeze({
  manual: { label: 'MANUAL', hint: 'Pregunta antes de usar cada herramienta.' },
  acceptEdits: { label: 'EDITAR', hint: 'Acepta ediciones de archivos y pregunta por lo demás.' },
  plan: { label: 'PLAN', hint: 'Solo analiza y propone, sin tocar nada.' },
  auto: { label: 'AUTO', hint: 'Usa las herramientas sin preguntar.' },
});

export const GREETING = 'Hola, soy CLAUDE. Escribe abajo lo que necesitas y lo reviso en el repositorio.';
export const DISABLED_TEXT = 'La consola está desactivada. Se activa con "npm run start:console" en server/.';
export const MAX_MESSAGES = 200;
/** Longitud máxima de la frase que se muestra en el bocadillo de la oficina. */
export const SPEECH_MAX = 60;
/** Porcentaje de memoria por encima del cual CLAUDE propone compactar (una vez por cruce). */
export const MEMORY_ALERT_PCT = 70;
/** Valor de la opción "Otro…" de una pregunta (texto libre). */
export const OTHER_OPTION = '__otro__';
/** Opciones de la revisión del plan. `feedback` no aprueba: pide un comentario opcional. */
export const PLAN_CHOICES = Object.freeze([
  { value: 'acceptEdits', label: 'Sí, y acepta ediciones (EDITAR)', hint: 'Aplica cambios en archivos sin preguntar cada uno.' },
  { value: 'manual', label: 'Sí, preguntando cada paso (MANUAL)', hint: 'Te pide permiso para cada herramienta.' },
  { value: 'auto', label: 'Sí, en AUTO', hint: 'Ejecuta el plan sin preguntar.' },
  { value: 'feedback', label: 'No, sigue planificando…', hint: 'Déjame un comentario para ajustar el plan.' },
]);

const ROLES = ['claude', 'user', 'system'];
/** Tipos de mensaje de la conversación que pueden recibir una respuesta (permiso, pregunta, plan). */
const ASK_KINDS = new Set(['ask', 'plan']);

export function isConsoleMode(mode) {
  return CONSOLE_MODES.includes(mode);
}

/** Siguiente modo en el ciclo (Shift+Tab). Un modo desconocido vuelve al primero. */
export function nextMode(mode) {
  return CONSOLE_MODES[(CONSOLE_MODES.indexOf(mode) + 1) % CONSOLE_MODES.length];
}

/** Trocea el texto en líneas de como máximo `cols` caracteres (corte por palabras; palabras largas se parten). */
export function wrapLines(text, cols) {
  const width = Math.max(1, Math.floor(Number(cols) || 1));
  const body = String(text ?? '').replace(/\s+$/, '');
  const out = [];
  for (const paragraph of body.split('\n')) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (let word of words) {
      while (word.length > width) {
        if (line) {
          out.push(line);
          line = '';
        }
        out.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ` ${word}`;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

/**
 * Páginas de un cuadro de diálogo: cada página tiene como mucho `rows` líneas de `cols` caracteres.
 * @returns {string[]} al menos una página (cadena vacía si no hay texto)
 */
export function paginate(text, cols, rows) {
  const perPage = Math.max(1, Math.floor(Number(rows) || 1));
  const lines = wrapLines(text, cols);
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage).join('\n'));
  return pages.length > 0 ? pages : [''];
}

/** Frase de una herramienta narrada ("pasando los tests", "leyendo App.jsx"…). */
export function toolPhrase(name, input) {
  const detail = String(input ?? '').trim();
  return detail ? humanizeTask(`${name}: ${detail}`) : 'usando una herramienta';
}

/**
 * Frase en lenguaje natural para una petición de permiso, por herramienta.
 * `input` es un resumen humano (comando, ruta, url). Si hay `detail`, va como segunda línea.
 * askPhrase('Bash', 'npm test') → "Quiero ejecutar `npm test`. ¿Me dejas?"
 */
export function askPhrase(tool, input, detail) {
  const main = permissionSentence(String(tool ?? '').trim(), String(input ?? '').trim());
  const extra = String(detail ?? '').trim();
  return extra ? `${main}\n${extra}` : main;
}

function permissionSentence(name, what) {
  switch (name) {
    case 'Bash':
      return what ? `Quiero ejecutar \`${what}\`. ¿Me dejas?` : 'Quiero ejecutar un comando. ¿Me dejas?';
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
    case 'NotebookEdit':
      return what ? `Quiero modificar ${what}. ¿Te parece bien?` : 'Quiero modificar un archivo. ¿Te parece bien?';
    case 'Read':
      return what ? `¿Puedo leer ${what}?` : '¿Puedo leer un archivo?';
    case 'WebFetch':
      return what ? `¿Puedo consultar ${what}?` : '¿Puedo consultar una página web?';
    case 'WebSearch':
      return what ? `¿Puedo buscar en la web «${what}»?` : '¿Puedo buscar en la web?';
    case 'Agent':
    case 'Task':
      return what ? `Quiero pedirle ayuda a un compañero: ${what}. ¿Me dejas?` : 'Quiero pedirle ayuda a un compañero. ¿Me dejas?';
    default:
      return name ? `Quiero usar la herramienta ${name}. ¿Me dejas?` : 'Quiero usar una herramienta. ¿Me dejas?';
  }
}

/**
 * Markdown → texto plano para el cuadro de diálogo (la caja pixel no lo renderiza).
 * Quita **, __, `, # y >; viñetas → "• "; [t](u) → t; bloques ``` → "[código: N líneas · ver historial]".
 * Un bloque sin cerrar (texto en streaming) se trata como código hasta el final.
 */
export function cleanDialogText(md) {
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let code = null;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      if (code === null) code = 0;
      else {
        out.push(codePlaceholder(code));
        code = null;
      }
      return;
    }
    if (code !== null) {
      // La última línea vacía es el final del texto, no una línea de código.
      if (!(i === lines.length - 1 && line === '')) code += 1;
      return;
    }
    out.push(plainLine(line));
  });
  if (code !== null) out.push(codePlaceholder(code));
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function codePlaceholder(count) {
  return `[código: ${count} ${count === 1 ? 'línea' : 'líneas'} · ver historial]`;
}

function plainLine(line) {
  return line
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/^\s*[-*+]\s+/, '• ')
    .replace(/!?\[([^\]]*)\]\(([^)\s]*)\)/g, '$1')
    .replace(/\*\*(?=\S)(.+?)\*\*/g, '$1')
    .replace(/__(?=\S)(.+?)__/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+$/, '');
}

/**
 * Trocea el texto original (historial) en segmentos de texto y bloques de código.
 * Un bloque sin cerrar se considera código hasta el final.
 * @returns {({ type: 'text', text: string } | { type: 'code', lang: string, text: string })[]}
 */
export function splitCodeBlocks(md) {
  const parts = [];
  let buf = [];
  let code = null;
  let lang = '';
  const flushText = () => {
    const text = buf.join('\n');
    if (text.trim()) parts.push({ type: 'text', text });
    buf = [];
  };
  for (const line of String(md ?? '').split('\n')) {
    const fence = /^\s*```(.*)$/.exec(line);
    if (fence) {
      if (code === null) {
        flushText();
        code = [];
        lang = fence[1].trim();
      } else {
        parts.push({ type: 'code', lang, text: code.join('\n') });
        code = null;
      }
      continue;
    }
    if (code !== null) code.push(line);
    else buf.push(line);
  }
  if (code !== null) parts.push({ type: 'code', lang, text: code.join('\n') });
  else flushText();
  return parts;
}

/** Primera frase de un texto ya limpio, recortada a `max` caracteres. null si no hay texto. */
export function firstSentence(text, max = SPEECH_MAX) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!flat) return null;
  const match = /^.*?[.!?…](?=\s|$)/.exec(flat);
  const sentence = match ? match[0] : flat;
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}

/** Frase de una herramienta en el ticker: "Leyendo App.jsx…". */
function tickerPhrase(name, input) {
  const phrase = toolPhrase(name, input);
  return `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}…`;
}

/* ---------- Memoria de contexto ---------- */

/** Porcentaje de memoria usada, o null si no se conoce el máximo. */
export function memoryPercent(context) {
  if (!context || !context.maxTokens) return null;
  return Math.min(100, Math.max(0, (context.usedTokens / context.maxTokens) * 100));
}

/** Nivel de color de la barra: ok (<50 %), warn (50–70 %), danger (>70 %). null sin datos. */
export function memoryLevel(pct) {
  if (pct === null || pct === undefined) return null;
  if (pct > MEMORY_ALERT_PCT) return 'danger';
  if (pct >= 50) return 'warn';
  return 'ok';
}

function isMemoryHigh(context) {
  const pct = memoryPercent(context);
  return pct !== null && pct > MEMORY_ALERT_PCT;
}

function normalizeContext(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const usedTokens = Number(raw.usedTokens);
  if (!Number.isFinite(usedTokens) || usedTokens < 0) return null;
  const max = Number(raw.maxTokens);
  return { usedTokens, maxTokens: Number.isFinite(max) && max > 0 ? max : null };
}

/* ---------- Preguntas y plan ---------- */

/** Texto que se muestra cuando CLAUDE envía una pregunta sin texto (la pregunta no se descarta). */
export const QUESTION_FALLBACK = 'CLAUDE tiene una pregunta, pero el texto llegó vacío.';

function normalizeQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const q of raw) {
    if (!q || typeof q !== 'object') continue;
    // `rawQuestion` es el texto tal cual llegó: es la clave de `answers`. `question` solo se muestra.
    const rawQuestion = String(q.question ?? '');
    const question = rawQuestion.trim() || QUESTION_FALLBACK;
    const options = Array.isArray(q.options)
      ? q.options
        .map((o) => ({ label: String(o?.label ?? '').trim(), description: String(o?.description ?? '').trim() }))
        .filter((o) => o.label && o.label !== OTHER_OPTION)
      : [];
    out.push({ question, rawQuestion, header: String(q.header ?? '').trim(), multiSelect: q.multiSelect === true, options });
  }
  return out;
}

/** Pregunta activa de una petición `question` (null si no hay). */
export function currentQuestion(ask) {
  if (ask?.kind !== 'question') return null;
  return ask.questions[ask.step] ?? null;
}

/** Opciones del menú de una pregunta: sus opciones y, siempre al final, "Otro…" (texto libre). */
export function questionMenu(question) {
  return [
    ...question.options.map((o) => ({ value: o.label, label: o.label, hint: o.description || undefined })),
    { value: OTHER_OPTION, label: 'Otro…', hint: 'Escribe tu propia respuesta', other: true },
  ];
}

/** Cierra la pregunta actual y pasa a la siguiente. Si era la última, `answers` tiene el resultado completo. */
function recordAnswer(ask, value) {
  const question = currentQuestion(ask);
  const answers = { ...ask.answers, [question.rawQuestion ?? question.question]: value };
  const step = ask.step + 1;
  return {
    ask: { ...ask, answers, step, picked: [], other: false },
    answers: step >= ask.questions.length ? answers : null,
  };
}

/** Pulsa una opción de la pregunta actual: en multiselección marca/desmarca; si no, responde. */
export function chooseOption(ask, value) {
  const question = currentQuestion(ask);
  if (!question) return { ask, answers: null };
  if (value === OTHER_OPTION) return { ask: { ...ask, other: true }, answers: null };
  if (!question.multiSelect) return recordAnswer(ask, value);
  const picked = ask.picked.includes(value) ? ask.picked.filter((v) => v !== value) : [...ask.picked, value];
  return { ask: { ...ask, picked }, answers: null };
}

/** Confirma la multiselección (Enter). Sin nada marcado no hace nada. Las etiquetas van en orden de opciones. */
export function confirmPicked(ask) {
  const question = currentQuestion(ask);
  if (!question?.multiSelect || ask.picked.length === 0) return { ask, answers: null };
  const labels = question.options.map((o) => o.label).filter((l) => ask.picked.includes(l));
  return recordAnswer(ask, labels.join(', '));
}

/** Respuesta de texto libre ("Otro…"). Un texto vacío no cuenta. */
export function answerOther(ask, text) {
  const value = String(text ?? '').trim();
  if (!currentQuestion(ask) || !ask.other || !value) return { ask, answers: null };
  return recordAnswer(ask, value);
}

/** Resumen de las respuestas para el historial y el envío. */
export function answerSummary(answers) {
  return Object.values(answers ?? {}).join(' · ');
}

/** Etiqueta del historial para una decisión sobre el plan. */
export function planAnswerLabel(approve, mode, feedback) {
  if (!approve) return feedback ? 'sigue planificando (con comentario)' : 'sigue planificando';
  return `aprobado · ${MODE_INFO[mode]?.label ?? MODE_INFO.manual.label}`;
}

/** Tipos que confirman que el servidor ha aceptado el último prompt optimista. */
const ACK_TYPES = new Set(['busy', 'say', 'sayStart', 'sayDelta', 'tool', 'ask', 'question', 'planReview', 'turnEnd']);

export function initialConsoleState() {
  return {
    connected: false,
    /** 'active' (puede enviar y responder) o 'readonly' (otra pestaña tiene el control). */
    role: 'active',
    /** id del mensaje de usuario añadido de forma optimista y aún sin confirmar; null si no hay. */
    optimisticId: null,
    enabled: null,
    /** Modo que se muestra: el confirmado por el servidor o, mientras hay un cambio pendiente, el elegido. */
    mode: 'manual',
    /** Último modo confirmado por el servidor (eco `mode`). Fuente de verdad; a él se revierte si falla. */
    confirmedMode: 'manual',
    /** Modo elegido por el usuario aún sin eco del servidor; null si no hay cambio pendiente. */
    pendingMode: null,
    busy: false,
    sessionId: null,
    messages: [],
    /** Petición pendiente: { kind: 'permission'|'question'|'plan', id, ... } o null. */
    pendingAsk: null,
    seq: 0,
    /** Cola de diálogo: ids de mensajes de CLAUDE/sistema pendientes de mostrar, en orden. */
    queue: [],
    /** Número de turno (sube con cada prompt aceptado). */
    turn: 0,
    /** Herramienta en curso para el ticker: { name, phrase } o null. */
    activeTool: null,
    /** Date.now() del último turnEnd correcto; null si no hay. */
    turnEndAt: null,
    /** Memoria de contexto: { usedTokens, maxTokens|null } o null si no se conoce. */
    context: null,
    /** true mientras la memoria está por encima del umbral (para avisar una sola vez por cruce). */
    memoryHigh: false,
    /** Propuesta de compactar pendiente: { id, text } o null. */
    offer: null,
    /** true tras enviar /compact hasta que el turno termina o llega un error. */
    compacting: false,
  };
}

function addMessage(state, message) {
  const id = state.seq + 1;
  const all = [...state.messages, { id, ...message }];
  if (all.length <= MAX_MESSAGES) return { ...state, seq: id, messages: all };
  const messages = all.slice(-MAX_MESSAGES);
  const kept = new Set(messages.map((m) => m.id));
  return { ...state, seq: id, messages, queue: state.queue.filter((i) => kept.has(i)) };
}

const isBlankStream = (m) => m.streaming === true && String(m.text ?? '').trim() === '';

/** Cierra los beats en streaming: los vacíos se descartan (mensaje y cola); los con texto pasan a completos. */
function settleStreams(state) {
  if (!state.messages.some((m) => m.streaming)) return state;
  const drop = new Set(state.messages.filter(isBlankStream).map((m) => m.id));
  return {
    ...state,
    messages: state.messages
      .filter((m) => !drop.has(m.id))
      .map((m) => (m.streaming ? { ...m, streaming: false } : m)),
    queue: state.queue.filter((id) => !drop.has(id)),
  };
}

/** Abre un beat de CLAUDE/sistema: se encola al final sin tocar el beat que se muestra. */
function openBeat(prev, fields) {
  const state = settleStreams(prev);
  const next = addMessage(state, { kind: 'say', ...fields });
  return { ...next, queue: [...next.queue, next.seq] };
}

/**
 * Índice del beat de CLAUDE con ese sid que aún NO tiene su say final (`final !== true`), esté o no en streaming.
 * Un beat cerrado por otro bloque (settleStreams) sigue esperando su say final; uno ya final no se sobrescribe.
 */
function findBeat(messages, sid) {
  if (sid === undefined || sid === null) return -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.kind === 'say' && m.sid === sid && m.role !== 'user' && m.final !== true) return i;
  }
  return -1;
}

function updateMessage(state, index, patch) {
  const messages = state.messages.map((m, i) => (i === index ? { ...m, ...patch } : m));
  return { ...state, messages };
}

/** Quita un mensaje (y su entrada en la cola) de la conversación. */
function dropMessage(state, id) {
  return {
    ...state,
    messages: state.messages.filter((m) => m.id !== id),
    queue: state.queue.filter((i) => i !== id),
  };
}

/** Beats visibles en orden: un beat abierto sin texto no se muestra ni bloquea la cola. */
export function visibleQueue(state) {
  return state.queue.filter((id) => {
    const m = state.messages.find((x) => x.id === id);
    return m !== undefined && !isBlankStream(m);
  });
}

/** Resuelve una petición en el historial (solo si aún no tiene respuesta) y la quita de pendiente. */
function resolveAsk(state, id, answer) {
  const messages = state.messages.map((m) => (
    ASK_KINDS.has(m.kind) && m.askId === id && m.answer === null ? { ...m, answer } : m
  ));
  return {
    ...state,
    messages,
    pendingAsk: state.pendingAsk?.id === id ? null : state.pendingAsk,
  };
}

function normalizeAskAnswer(allow) {
  return typeof allow === 'boolean' ? allow : 'resuelta';
}

/** Estado tras el saludo: el historial reconstruye la conversación y `enabled: false` avisa al usuario. */
function applyHello(state, msg) {
  const history = Array.isArray(msg.history) ? msg.history : [];
  let next = { ...initialConsoleState(), connected: state.connected, seq: state.seq };
  for (const item of history) {
    if (item && typeof item === 'object' && item.type !== 'hello') next = applyConsoleMessage(next, item);
  }
  const context = normalizeContext(msg.context);
  next = {
    ...next,
    // El historial no se reproduce como diálogo: solo queda como conversación.
    queue: [],
    activeTool: null,
    turnEndAt: null,
    role: msg.role === 'readonly' ? 'readonly' : 'active',
    enabled: typeof msg.enabled === 'boolean' ? msg.enabled : state.enabled,
    // El hello trae el modo real del servidor: un cambio pendiente queda descartado.
    mode: isConsoleMode(msg.mode) ? msg.mode : state.confirmedMode,
    confirmedMode: isConsoleMode(msg.mode) ? msg.mode : state.confirmedMode,
    pendingMode: null,
    busy: msg.busy === true,
    sessionId: msg.sessionId ?? null,
    // Al reconectar, la memoria ya alta no vuelve a avisar: solo cuenta el cruce en vivo.
    context,
    memoryHigh: isMemoryHigh(context),
    offer: null,
    compacting: false,
  };
  return withDisabledNotice(next);
}

function withDisabledNotice(state) {
  if (state.enabled !== false) return state;
  return addMessage(state, { kind: 'say', role: 'system', text: DISABLED_TEXT });
}

/** Mensaje `context`: actualiza la memoria y propone compactar una vez por cruce del umbral. */
function applyContext(state, raw) {
  const context = normalizeContext(raw);
  if (!context) return state;
  const high = isMemoryHigh(context);
  const base = { ...state, context, memoryHigh: high };
  if (!high || state.memoryHigh || state.role === 'readonly') return base;
  const text = `Mi memoria está casi llena (${Math.round(memoryPercent(context))} %). ¿Compacto la conversación para seguir con fluidez?`;
  const withText = addMessage(base, { kind: 'say', role: 'claude', text });
  return { ...withText, offer: { id: withText.seq, text } };
}

/** Reducer de los mensajes del protocolo servidor → cliente. Tipos desconocidos no cambian el estado. */
export function applyConsoleMessage(prev, msg) {
  if (!msg || typeof msg !== 'object') return prev;
  // Cualquier respuesta real del servidor confirma el prompt optimista pendiente.
  const state = ACK_TYPES.has(msg.type) && prev.optimisticId !== null ? { ...prev, optimisticId: null } : prev;
  switch (msg.type) {
    case 'role':
      return { ...state, role: msg.role === 'readonly' ? 'readonly' : 'active' };
    case 'hello':
      return applyHello(state, msg);
    case 'busy': {
      if (msg.busy === true) return { ...state, busy: true };
      // Fin del turno sin turnEnd: los beats abiertos se cierran igual que en turnEnd.
      return settleStreams({ ...state, busy: false, compacting: false });
    }
    case 'context':
      return applyContext(state, msg);
    case 'sayStart': {
      if (findBeat(state.messages, msg.id) >= 0) return state;
      return {
        ...openBeat(state, { role: 'claude', text: '', sid: msg.id, streaming: true, final: false }),
        activeTool: null,
      };
    }
    case 'sayDelta': {
      const delta = String(msg.text ?? '');
      const index = findBeat(state.messages, msg.id);
      if (index < 0) {
        return delta ? openBeat(state, { role: 'claude', text: delta, sid: msg.id, streaming: true, final: false }) : state;
      }
      const current = state.messages[index];
      return updateMessage(state, index, { text: current.text + delta });
    }
    case 'say': {
      const role = ROLES.includes(msg.role) ? msg.role : 'system';
      const text = String(msg.text ?? '');
      const hasId = msg.id !== undefined && msg.id !== null;
      if (hasId) {
        const index = findBeat(state.messages, msg.id);
        if (index >= 0) {
          // El say final reemplaza al texto acumulado por los deltas y cierra el beat para siempre.
          if (!text.trim()) return dropMessage(state, state.messages[index].id);
          return updateMessage(state, index, { text, role, streaming: false, final: true });
        }
      }
      if (role === 'user') {
        // El servidor puede devolver el prompt del usuario que ya añadimos al enviar: no se duplica.
        const last = state.messages[state.messages.length - 1];
        if (last?.kind === 'say' && last.role === 'user' && last.text === text) return state;
        return addMessage(state, { kind: 'say', role, text, ...(hasId ? { sid: msg.id } : {}) });
      }
      if (!text.trim()) return settleStreams(state);
      // Un say sin sayStart previo es un mensaje completo: entra en la cola como beat cerrado.
      return openBeat(state, { role, text, ...(hasId ? { sid: msg.id } : {}), streaming: false, final: true });
    }
    case 'tool': {
      const name = String(msg.name ?? 'herramienta');
      const input = String(msg.input ?? '');
      // `detail` (opcional) es el mismo resumen que en las peticiones; si llega, es más preciso que `input`.
      const detail = String(msg.detail ?? '').trim();
      const shown = detail || input;
      const withTool = { ...state, activeTool: { name, phrase: tickerPhrase(name, shown) } };
      return addMessage(withTool, {
        kind: 'tool',
        name,
        input: shown,
        text: `CLAUDE está ${toolPhrase(name, shown)}…`,
      });
    }
    case 'ask': {
      const tool = String(msg.tool ?? 'una herramienta');
      const input = String(msg.input ?? '');
      const detail = String(msg.detail ?? '').trim() || null;
      const text = askPhrase(tool, input, detail ?? undefined);
      const pendingAsk = { kind: 'permission', id: msg.id, tool, input, detail, text };
      return addMessage({ ...state, pendingAsk }, { kind: 'ask', askId: msg.id, text, answer: null });
    }
    case 'question': {
      const questions = normalizeQuestions(msg.questions);
      if (questions.length === 0) {
        return openBeat(state, { role: 'system', text: 'CLAUDE quiso preguntarte algo, pero la pregunta llegó vacía.', streaming: false });
      }
      const text = questions.map((q) => q.question).join(' · ');
      const pendingAsk = {
        kind: 'question',
        id: msg.id,
        questions,
        step: 0,
        answers: {},
        picked: [],
        other: false,
        confirmCancel: false,
        text,
      };
      return addMessage({ ...state, pendingAsk }, { kind: 'ask', askId: msg.id, text, answer: null });
    }
    case 'planReview': {
      const plan = String(msg.plan ?? '');
      const pendingAsk = { kind: 'plan', id: msg.id, plan, stage: 'intro' };
      return addMessage({ ...state, pendingAsk }, { kind: 'plan', askId: msg.id, text: plan, answer: null });
    }
    case 'askResolved':
      return resolveAsk(state, msg.id, normalizeAskAnswer(msg.allow));
    case 'mode':
      // Eco del servidor con el modo real (también tras un fallo): manda sobre cualquier cambio pendiente.
      return isConsoleMode(msg.mode)
        ? { ...state, mode: msg.mode, confirmedMode: msg.mode, pendingMode: null }
        : state;
    case 'turnEnd': {
      const ok = msg.ok !== false;
      // Al terminar el turno no puede llegar ningún say final: los beats abiertos se cierran.
      const settled = settleStreams({
        ...state,
        busy: false,
        compacting: false,
        activeTool: null,
        turnEndAt: ok ? Date.now() : state.turnEndAt,
      });
      return ok ? settled : openBeat(settled, { role: 'system', text: 'El turno no se completó.', streaming: false });
    }
    case 'error': {
      // Si el error llega con un prompt optimista sin confirmar, ese prompt se retira y el turno no empieza.
      let base = state;
      if (state.optimisticId !== null) {
        base = {
          ...state,
          messages: state.messages.filter((m) => m.id !== state.optimisticId),
          busy: false,
          optimisticId: null,
        };
      }
      // Un /compact rechazado no deja la consola ocupada.
      if (state.compacting) base = { ...base, busy: false, compacting: false };
      return openBeat(base, { role: 'system', text: `Error: ${String(msg.message ?? 'desconocido')}`, streaming: false });
    }
    default:
      return state;
  }
}

/**
 * Reducer completo: mensajes del protocolo y acciones locales de la UI.
 * Acciones: @reset (cambio de origen), @status {connected}, @prompt {text}, @mode {mode},
 * @answer {id, allow} (permiso), @askUpdate {ask} (progreso de pregunta/plan/cancelación),
 * @askDone {id, answer} (pregunta o plan resueltos localmente), @offerDone (descarta la propuesta
 * de compactar), @compactSent (se envió /compact), @clear (nueva misión), @advanceBeat, @skipToLast.
 */
export function reduceConsole(state, action) {
  switch (action?.type) {
    case '@reset': {
      const mode = isConsoleMode(action.mode) ? action.mode : 'manual';
      return { ...initialConsoleState(), mode, confirmedMode: mode };
    }
    case '@status': {
      const connected = action.connected === true;
      return state.connected === connected ? state : { ...state, connected };
    }
    case '@prompt': {
      // Solo si el servidor lo aceptará: con control, sin turno en curso.
      if (state.role === 'readonly' || state.busy) return state;
      // Los beats pendientes de turnos anteriores se descartan: el nuevo turno no espera.
      const base = { ...state, busy: true, queue: [], turn: state.turn + 1, activeTool: null, offer: null };
      const next = addMessage(base, { kind: 'say', role: 'user', text: String(action.text ?? '') });
      return { ...next, optimisticId: next.seq };
    }
    case '@promptFailed': {
      if (state.optimisticId === null) return state;
      return {
        ...state,
        messages: state.messages.filter((m) => m.id !== state.optimisticId),
        busy: false,
        optimisticId: null,
      };
    }
    case '@advanceBeat': {
      // Intro de la revisión del plan: pasa a mostrar el plan.
      if (state.pendingAsk?.kind === 'plan' && state.pendingAsk.stage === 'intro') {
        return { ...state, pendingAsk: { ...state.pendingAsk, stage: 'plan' } };
      }
      const head = visibleQueue(state)[0];
      if (head === undefined) return state;
      // Un beat en streaming no se da por leído: su texto todavía puede crecer.
      const message = state.messages.find((m) => m.id === head);
      if (message?.streaming) return state;
      return { ...state, queue: state.queue.filter((id) => id !== head) };
    }
    case '@skipToLast': {
      const visible = visibleQueue(state);
      if (visible.length <= 1) return state;
      const last = visible[visible.length - 1];
      // Se conservan los beats posteriores al último visible (p. ej. uno aún vacío que está escribiéndose).
      return { ...state, queue: state.queue.slice(state.queue.indexOf(last)) };
    }
    case '@mode':
      // Cambio elegido por el usuario: se muestra ya, pero queda pendiente hasta el eco del servidor.
      return isConsoleMode(action.mode) ? { ...state, mode: action.mode, pendingMode: action.mode } : state;
    case '@modeFailed':
      // No se pudo enviar el cambio: vuelve al último modo confirmado.
      return state.pendingMode !== null ? { ...state, mode: state.confirmedMode, pendingMode: null } : state;
    case '@answer':
      return state.role === 'readonly' ? state : resolveAsk(state, action.id, action.allow === true);
    case '@askUpdate':
      if (state.role === 'readonly' || !action.ask || state.pendingAsk?.id !== action.ask.id) return state;
      return { ...state, pendingAsk: action.ask };
    case '@askDone':
      if (state.role === 'readonly') return state;
      return resolveAsk(state, action.id, action.answer ?? 'resuelta');
    case '@offerDone':
      return state.offer ? { ...state, offer: null } : state;
    case '@compactSent':
      return { ...state, offer: null, busy: true, compacting: true };
    case '@clear':
      if (state.role === 'readonly') return state;
      // Nueva misión: la memoria vuelve a vacía (el servidor no envía un context vacío).
      return withDisabledNotice({
        ...initialConsoleState(),
        connected: state.connected,
        enabled: state.enabled,
        mode: state.mode,
        confirmedMode: state.confirmedMode,
        pendingMode: state.pendingMode,
      });
    default:
      return applyConsoleMessage(state, action);
  }
}

function beatView(message, hasNext) {
  const final = !message.streaming;
  const text = cleanDialogText(message.text);
  return promptView({
    key: `m-${message.id}`,
    role: message.role === 'system' ? 'system' : 'claude',
    speaker: message.role === 'system' ? 'SISTEMA' : 'CLAUDE',
    text,
    final,
    thinking: !final && text === '',
    hasNext,
  });
}

/** Vista de un cuadro de diálogo con valores por defecto. `interactive` indica qué menú pide el diálogo. */
function promptView(fields) {
  return {
    key: 'greeting',
    role: 'claude',
    speaker: 'CLAUDE',
    text: '',
    tag: null,
    final: true,
    thinking: false,
    instant: false,
    hasNext: false,
    interactive: null,
    ...fields,
  };
}

/** Diálogo de una petición pendiente (permiso, pregunta, cancelación o plan). */
function askDialog(ask) {
  if (ask.kind === 'plan') {
    if (ask.stage === 'intro') {
      return promptView({ key: `ask-${ask.id}-intro`, text: 'Tengo un plan. ¿Lo ejecuto?', final: true, hasNext: true, instant: true, interactive: 'intro' });
    }
    // En 'plan' y 'feedback' el texto es el mismo: no se vuelve a escribir al pedir comentario.
    const plan = cleanDialogText(ask.plan) || 'He preparado un plan, pero el texto llegó vacío.';
    return promptView({ key: `ask-${ask.id}-plan`, text: plan, interactive: 'plan' });
  }
  if (ask.kind === 'question') {
    if (ask.confirmCancel) {
      return promptView({
        key: `ask-${ask.id}-cancel`,
        text: '¿Cancelo la pregunta? Sin tu respuesta no puedo seguir con esto.',
        interactive: 'cancel',
      });
    }
    const question = currentQuestion(ask);
    if (!question) return promptView({ key: `ask-${ask.id}`, text: cleanDialogText(ask.text), interactive: 'question' });
    const count = ask.questions.length > 1 ? `${ask.step + 1}/${ask.questions.length}` : null;
    const tag = [question.header, count].filter(Boolean).join(' · ') || null;
    return promptView({
      key: `ask-${ask.id}-${ask.step}`,
      text: cleanDialogText(question.question),
      tag,
      interactive: 'question',
    });
  }
  return promptView({ key: `ask-${ask.id}`, text: cleanDialogText(ask.text), interactive: 'permission' });
}

/**
 * Lo que muestra el cuadro de diálogo, por prioridad:
 * 1. la petición pendiente (permiso, pregunta, plan);
 * 2. el beat en curso de la cola (se escribe, o está abierto y vacío);
 * 3. "…" animado mientras hay turno sin texto visible;
 * 4. la propuesta de compactar, si la memoria está alta y no hay turno;
 * 5. el último mensaje de CLAUDE o del sistema, ya completo (instant);
 * 6. el saludo inicial.
 * `final` indica que el texto no va a crecer; `hasNext` que hay más beats detrás;
 * `interactive` qué menú debe aparecer cuando el texto esté completo (o null).
 * @returns {{ key: string, role: 'claude'|'system', speaker: string, tag: string|null, text: string, final: boolean,
 *             thinking: boolean, instant: boolean, hasNext: boolean, interactive: string|null }}
 */
export function currentDialog(state) {
  if (state.pendingAsk) return askDialog(state.pendingAsk);
  const visible = visibleQueue(state);
  if (visible.length > 0) {
    const head = state.messages.find((m) => m.id === visible[0]);
    return beatView(head, visible.length > 1);
  }
  if (state.busy) {
    return promptView({ key: `busy-${state.turn}`, text: '', final: false, thinking: true });
  }
  if (state.offer && state.role !== 'readonly') {
    return promptView({ key: `offer-${state.offer.id}`, text: state.offer.text, interactive: 'compact' });
  }
  const messages = state.messages;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.kind !== 'say' || m.role === 'user' || isBlankStream(m)) continue;
    const view = beatView(m, false);
    return { ...view, final: true, thinking: false, instant: true };
  }
  return promptView({ key: 'greeting', text: GREETING, instant: true });
}

/**
 * Frase para el bocadillo de la oficina: la herramienta en curso, o la primera frase del beat visible de CLAUDE.
 * `text` es null si no hay nada que decir (turno sin texto, o el beat visible es del sistema o del usuario).
 * `turnEndAt` es el Date.now() del último turnEnd correcto.
 * @returns {{ text: string|null, turnEndAt: number|null }}
 */
export function speechOf(state) {
  const turnEndAt = state.turnEndAt ?? null;
  if (state.activeTool) return { text: firstSentence(state.activeTool.phrase), turnEndAt };
  const dialog = currentDialog(state);
  if (dialog.role !== 'claude' || dialog.thinking) return { text: null, turnEndAt };
  return { text: firstSentence(dialog.text), turnEndAt };
}
