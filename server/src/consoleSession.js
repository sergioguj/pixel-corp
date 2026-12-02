import { randomUUID } from 'node:crypto';

/**
 * Sesión de consola: una única conversación viva con Claude Code vía Agent SDK.
 * `query` es inyectable (en producción el de @anthropic-ai/claude-agent-sdk; en tests, uno falso).
 * La telemetría de la oficina sigue saliendo de los hooks del proyecto (cwd = raíz del repo).
 */

export const HISTORY_LIMIT = 200;
export const DEFAULT_PERMISSION_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_PROMPT_CHARS = 20_000;
const MAX_SUMMARY = 120;

// Modos del protocolo -> PermissionMode del SDK (sdk.d.ts: 'default' | 'acceptEdits' |
// 'bypassPermissions' | 'plan' | 'dontAsk' | 'auto'). bypassPermissions y dontAsk NO se exponen.
export const MODE_MAP = Object.freeze({
  manual: 'default',
  acceptEdits: 'acceptEdits',
  plan: 'plan',
  auto: 'auto',
});

const clip = (s) => {
  const str = String(s).replace(/\s+/g, ' ').trim();
  return str.length > MAX_SUMMARY ? `${str.slice(0, MAX_SUMMARY - 1)}…` : str;
};

/** Resumen corto (≤120 chars) de la entrada de una herramienta. */
export function summarizeInput(input) {
  if (input == null) return '';
  if (typeof input !== 'object') return clip(input);
  for (const key of ['command', 'file_path', 'path', 'notebook_path', 'pattern', 'url', 'query', 'description', 'prompt']) {
    if (typeof input[key] === 'string' && input[key]) return clip(input[key]);
  }
  try {
    return clip(JSON.stringify(input));
  } catch {
    return '';
  }
}

/** Cola async de mensajes de usuario consumible como AsyncIterable. */
function createQueue() {
  const items = [];
  const waiters = [];
  let closed = false;
  return {
    push(item) {
      if (closed) return;
      const w = waiters.shift();
      if (w) w({ value: item, done: false });
      else items.push(item);
    },
    close() {
      closed = true;
      while (waiters.length) waiters.shift()({ value: undefined, done: true });
    },
    [Symbol.asyncIterator]() {
      return {
        next: () => {
          if (items.length) return Promise.resolve({ value: items.shift(), done: false });
          if (closed) return Promise.resolve({ value: undefined, done: true });
          return new Promise((resolve) => waiters.push(resolve));
        },
        return: () => {
          closed = true;
          return Promise.resolve({ value: undefined, done: true });
        },
      };
    },
  };
}

export function createConsoleSession({
  query,
  cwd,
  onMessage = () => {},
  permissionTimeoutMs = DEFAULT_PERMISSION_TIMEOUT_MS,
  pathToClaudeCodeExecutable,
} = {}) {
  if (typeof query !== 'function') throw new TypeError('createConsoleSession: query requerido');

  let mode = 'manual';
  let busy = false;
  let sessionId = null;
  let current = null; // { q, queue, gen }
  let gen = 0;
  const history = [];
  const pending = new Map(); // id -> { resolve, timer }

  function emit(msg) {
    // busy/mode los lleva hello; los error son efímeros (solo en vivo).
    if (msg.type !== 'busy' && msg.type !== 'mode' && msg.type !== 'error') {
      history.push(msg);
      if (history.length > HISTORY_LIMIT) history.splice(0, history.length - HISTORY_LIMIT);
    }
    onMessage(msg);
  }
  const say = (role, text) => emit({ type: 'say', role, text });
  const error = (message) => emit({ type: 'error', message });
  function setBusy(v) {
    if (busy === v) return;
    busy = v;
    onMessage({ type: 'busy', busy });
  }

  function settle(id, allow, message) {
    const p = pending.get(id);
    if (!p) return false;
    pending.delete(id);
    clearTimeout(p.timer);
    p.resolve(allow ? { behavior: 'allow', updatedInput: p.input } : { behavior: 'deny', message: message ?? 'Denegado desde la consola' });
    emit({ type: 'askResolved', id, allow });
    return true;
  }
  function denyAll(message) {
    for (const id of [...pending.keys()]) settle(id, false, message);
  }

  function canUseTool(toolName, input, { signal } = {}) {
    return new Promise((resolve) => {
      const id = randomUUID();
      const timer = setTimeout(() => settle(id, false, 'Sin respuesta en la consola (caducó)'), permissionTimeoutMs);
      timer.unref?.();
      pending.set(id, { resolve, timer, input });
      signal?.addEventListener('abort', () => settle(id, false, 'Cancelado'), { once: true });
      emit({ type: 'ask', id, tool: toolName, input: summarizeInput(input) });
    });
  }

  function translate(msg) {
    if (msg.type === 'system' && msg.subtype === 'init') {
      if (msg.session_id) sessionId = msg.session_id;
      return;
    }
    if (msg.type === 'assistant') {
      const isSub = msg.parent_tool_use_id != null;
      const content = msg.message?.content;
      if (!Array.isArray(content)) return;
      for (const block of content) {
        if (block.type === 'text' && !isSub && block.text?.trim()) say('claude', block.text);
        else if (block.type === 'tool_use') emit({ type: 'tool', name: block.name, input: summarizeInput(block.input) });
        // 'thinking' y demás bloques se ignoran a propósito.
      }
      return;
    }
    if (msg.type === 'result') {
      if (msg.session_id) sessionId = msg.session_id;
      const ok = msg.subtype === 'success' && !msg.is_error;
      emit({ type: 'turnEnd', ok, costUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : undefined });
      setBusy(false);
    }
  }

  async function pump(cur) {
    try {
      for await (const msg of cur.q) {
        if (cur.gen !== gen) return;
        translate(msg);
      }
    } catch (err) {
      if (cur.gen !== gen) return;
      error(`Error de la sesión: ${err?.message ?? err}`);
    }
    if (cur.gen !== gen) return;
    // La query terminó por sí sola: la siguiente petición abrirá otra (con resume).
    current = null;
    denyAll('Sesión terminada');
    setBusy(false);
  }

  function ensureQuery() {
    if (current) return current;
    const queue = createQueue();
    // settingSources: no se fija a propósito. Según sdk.d.ts, si se omite se cargan todas las
    // fuentes (user, project, local; igual que el CLI), lo que incluye los hooks de
    // .claude/settings.json necesarios para la telemetría. Pasar [] los desactivaría.
    const options = { cwd, permissionMode: MODE_MAP[mode], canUseTool };
    if (sessionId) options.resume = sessionId;
    if (pathToClaudeCodeExecutable) options.pathToClaudeCodeExecutable = pathToClaudeCodeExecutable;
    const q = query({ prompt: queue, options });
    current = { q, queue, gen };
    pump(current);
    return current;
  }

  function closeCurrent() {
    gen++;
    const cur = current;
    current = null;
    denyAll('Conversación reiniciada');
    if (cur) {
      cur.queue.close();
      try {
        cur.q.close?.();
      } catch {
        /* ignorar */
      }
    }
  }

  async function handle(cmd) {
    if (!cmd || typeof cmd !== 'object') return error('Mensaje inválido');
    switch (cmd.type) {
      case 'prompt': {
        const text = typeof cmd.text === 'string' ? cmd.text.trim() : '';
        if (!text) return error('Prompt vacío');
        if (text.length > MAX_PROMPT_CHARS) return error('Prompt demasiado largo');
        if (busy) return error('Claude está ocupado');
        say('user', text);
        setBusy(true);
        try {
          const cur = ensureQuery();
          cur.queue.push({
            type: 'user',
            message: { role: 'user', content: text },
            parent_tool_use_id: null,
          });
        } catch (err) {
          setBusy(false);
          error(`No se pudo iniciar Claude: ${err?.message ?? err}`);
        }
        return;
      }
      case 'mode': {
        if (typeof cmd.mode !== 'string' || !Object.hasOwn(MODE_MAP, cmd.mode)) return error(`Modo no permitido: ${String(cmd.mode).slice(0, 40)}`);
        if (current) {
          try {
            await current.q.setPermissionMode(MODE_MAP[cmd.mode]);
          } catch (err) {
            return error(`No se pudo cambiar el modo: ${err?.message ?? err}`);
          }
        }
        mode = cmd.mode;
        onMessage({ type: 'mode', mode });
        return;
      }
      case 'interrupt': {
        if (!current || !busy) return;
        try {
          await current.q.interrupt();
        } catch (err) {
          error(`No se pudo interrumpir: ${err?.message ?? err}`);
        }
        return;
      }
      case 'permission': {
        if (!settle(cmd.id, cmd.allow === true)) error('Petición de permiso desconocida o ya resuelta');
        return;
      }
      case 'reset': {
        closeCurrent();
        sessionId = null;
        history.length = 0;
        setBusy(false);
        say('system', 'Nueva conversación');
        return;
      }
      default:
        return error(`Tipo de mensaje desconocido: ${String(cmd.type).slice(0, 40)}`);
    }
  }

  return {
    handle,
    snapshot: () => ({ mode, busy, sessionId, history: history.slice() }),
    close() {
      closeCurrent();
      setBusy(false);
    },
  };
}
