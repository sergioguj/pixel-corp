// Estado puro de la consola de prompts: reducer de la conversación, paginación del diálogo y modos.
// Sin DOM ni red. El origen (consoleSource / consoleMock) entrega mensajes del protocolo;
// la UI despacha acciones locales con prefijo '@' (envío, modo, respuesta de permiso…).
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

const ROLES = ['claude', 'user', 'system'];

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

/** Texto de la petición de permiso: "CLAUDE quiere usar Bash: npm test. ¿Permitir?". */
export function askText(tool, input) {
  const detail = String(input ?? '').trim();
  return `CLAUDE quiere usar ${tool}${detail ? `: ${detail}` : ''}. ¿Permitir?`;
}

/** Tipos que confirman que el servidor ha aceptado el último prompt optimista. */
const ACK_TYPES = new Set(['busy', 'say', 'tool', 'ask', 'turnEnd']);

export function initialConsoleState() {
  return {
    connected: false,
    /** 'active' (puede enviar y responder) o 'readonly' (otra pestaña tiene el control). */
    role: 'active',
    /** id del mensaje de usuario añadido de forma optimista y aún sin confirmar; null si no hay. */
    optimisticId: null,
    enabled: null,
    mode: 'manual',
    busy: false,
    sessionId: null,
    messages: [],
    pendingAsk: null,
    seq: 0,
  };
}

function addMessage(state, message) {
  const id = state.seq + 1;
  const messages = [...state.messages, { id, ...message }];
  return {
    ...state,
    seq: id,
    messages: messages.length > MAX_MESSAGES ? messages.slice(-MAX_MESSAGES) : messages,
  };
}

function resolveAsk(state, id, allow) {
  const messages = state.messages.map((m) => (m.kind === 'ask' && m.askId === id ? { ...m, answer: allow } : m));
  return {
    ...state,
    messages,
    pendingAsk: state.pendingAsk?.id === id ? null : state.pendingAsk,
  };
}

/** Estado tras el saludo: el historial reconstruye la conversación y `enabled: false` avisa al usuario. */
function applyHello(state, msg) {
  const history = Array.isArray(msg.history) ? msg.history : [];
  let next = { ...initialConsoleState(), connected: state.connected, seq: state.seq };
  for (const item of history) {
    if (item && typeof item === 'object' && item.type !== 'hello') next = applyConsoleMessage(next, item);
  }
  next = {
    ...next,
    role: msg.role === 'readonly' ? 'readonly' : 'active',
    enabled: typeof msg.enabled === 'boolean' ? msg.enabled : state.enabled,
    mode: isConsoleMode(msg.mode) ? msg.mode : state.mode,
    busy: msg.busy === true,
    sessionId: msg.sessionId ?? null,
  };
  return withDisabledNotice(next);
}

function withDisabledNotice(state) {
  if (state.enabled !== false) return state;
  return addMessage(state, { kind: 'say', role: 'system', text: DISABLED_TEXT });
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
    case 'busy':
      return { ...state, busy: msg.busy === true };
    case 'say': {
      const role = ROLES.includes(msg.role) ? msg.role : 'system';
      const text = String(msg.text ?? '');
      // El servidor puede devolver el prompt del usuario que ya añadimos al enviar: no se duplica.
      const last = state.messages[state.messages.length - 1];
      if (role === 'user' && last?.kind === 'say' && last.role === 'user' && last.text === text) return state;
      return addMessage(state, { kind: 'say', role, text });
    }
    case 'tool': {
      const name = String(msg.name ?? 'herramienta');
      const input = String(msg.input ?? '');
      return addMessage(state, {
        kind: 'tool',
        name,
        input,
        text: `CLAUDE está ${toolPhrase(name, input)}…`,
      });
    }
    case 'ask': {
      const tool = String(msg.tool ?? 'una herramienta');
      const input = String(msg.input ?? '');
      const pendingAsk = { id: msg.id, tool, input, text: askText(tool, input) };
      return addMessage({ ...state, pendingAsk }, { kind: 'ask', askId: msg.id, text: pendingAsk.text, answer: null });
    }
    case 'askResolved':
      return resolveAsk(state, msg.id, msg.allow === true);
    case 'mode':
      return isConsoleMode(msg.mode) ? { ...state, mode: msg.mode } : state;
    case 'turnEnd': {
      const next = { ...state, busy: false };
      return msg.ok === false
        ? addMessage(next, { kind: 'say', role: 'system', text: 'El turno no se completó.' })
        : next;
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
      return addMessage(base, { kind: 'say', role: 'system', text: `Error: ${String(msg.message ?? 'desconocido')}` });
    }
    default:
      return state;
  }
}

/**
 * Reducer completo: mensajes del protocolo y acciones locales de la UI.
 * Acciones: @reset (cambio de origen), @status {connected}, @prompt {text}, @mode {mode},
 * @answer {id, allow}, @clear (nueva conversación).
 */
export function reduceConsole(state, action) {
  switch (action?.type) {
    case '@reset':
      return { ...initialConsoleState(), mode: isConsoleMode(action.mode) ? action.mode : 'manual' };
    case '@status': {
      const connected = action.connected === true;
      return state.connected === connected ? state : { ...state, connected };
    }
    case '@prompt': {
      // Solo si el servidor lo aceptará: con control, sin turno en curso.
      if (state.role === 'readonly' || state.busy) return state;
      const next = addMessage({ ...state, busy: true }, { kind: 'say', role: 'user', text: String(action.text ?? '') });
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
    case '@mode':
      return isConsoleMode(action.mode) ? { ...state, mode: action.mode } : state;
    case '@answer':
      return state.role === 'readonly' ? state : resolveAsk(state, action.id, action.allow === true);
    case '@clear':
      if (state.role === 'readonly') return state;
      return withDisabledNotice({
        ...initialConsoleState(),
        connected: state.connected,
        enabled: state.enabled,
        mode: state.mode,
      });
    default:
      return applyConsoleMessage(state, action);
  }
}

/**
 * Lo que muestra el cuadro de diálogo: la petición pendiente, la última frase de CLAUDE o del sistema,
 * "Trabajando en ello…" si hay un turno sin respuesta todavía, o el saludo inicial.
 * @returns {{ key: string, role: 'claude'|'system', speaker: string, text: string }}
 */
export function currentDialog(state) {
  const ask = state.pendingAsk;
  if (ask) return { key: `ask-${ask.id}`, role: 'claude', speaker: 'CLAUDE', text: ask.text };
  const messages = state.messages;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.kind !== 'say') continue;
    if (m.role !== 'user') {
      const role = m.role === 'system' ? 'system' : 'claude';
      return { key: `m-${m.id}`, role, speaker: role === 'system' ? 'SISTEMA' : 'CLAUDE', text: m.text };
    }
    if (state.busy) return { key: `busy-${m.id}`, role: 'claude', speaker: 'CLAUDE', text: 'Trabajando en ello…' };
  }
  return { key: 'greeting', role: 'claude', speaker: 'CLAUDE', text: GREETING };
}
