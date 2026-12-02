import { randomUUID } from 'node:crypto';
import path from 'node:path';

/**
 * Sesión de consola: una única conversación viva con Claude Code vía Agent SDK.
 * `query` es inyectable (en producción el de @anthropic-ai/claude-agent-sdk; en tests, uno falso).
 * La telemetría de la oficina sigue saliendo de los hooks del proyecto (cwd = raíz del repo).
 */

export const HISTORY_LIMIT = 200;
export const DEFAULT_PERMISSION_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_PROMPT_CHARS = 20_000;
const MAX_SUMMARY = 120;
export const DELTA_THROTTLE_MS = 50;
const EPHEMERAL = new Set(['busy', 'mode', 'error', 'sayStart', 'sayDelta', 'context']);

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

const MAX_DETAIL = 200;
const clipTo = (s, n) => {
  const str = String(s).replace(/\s+/g, ' ').trim();
  return str.length > n ? `${str.slice(0, n - 1)}…` : str;
};
const str = (v) => (typeof v === 'string' && v ? v : '');

function relPath(p, cwd) {
  if (!p) return '';
  if (!path.isAbsolute(p)) return p;
  const rel = path.relative(cwd ?? process.cwd(), p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p;
}

/**
 * Resumen humano (≤120 chars, sin JSON) de la entrada de una herramienta, y `detail` opcional (≤200).
 * Campos según sdk-tools.d.ts: Bash.command/description, file_path, pattern, url, query, Agent.description/subagent_type.
 */
export function summarizeTool(name, input, cwd) {
  const i = input && typeof input === 'object' ? input : {};
  let summary = '';
  let detail = '';
  switch (name) {
    case 'Bash':
      summary = str(i.command);
      detail = str(i.description);
      break;
    case 'Read':
    case 'Write':
    case 'Edit':
      summary = relPath(str(i.file_path), cwd);
      break;
    case 'NotebookEdit':
      summary = relPath(str(i.notebook_path) || str(i.file_path), cwd);
      break;
    case 'Glob':
    case 'Grep':
      summary = str(i.pattern);
      detail = str(i.path) ? relPath(str(i.path), cwd) : '';
      break;
    case 'WebFetch':
      summary = str(i.url);
      break;
    case 'WebSearch':
      summary = str(i.query);
      break;
    case 'Agent':
    case 'Task':
      summary = str(i.description) || str(i.subagent_type);
      detail = str(i.description) ? str(i.subagent_type) : '';
      break;
    default:
  }
  return { summary: clip(summary), detail: detail ? clipTo(detail, MAX_DETAIL) : '' };
}

export const summarizeInput = (name, input, cwd) => summarizeTool(name, input, cwd).summary;

/** AskUserQuestionInput.questions -> [{question, header, multiSelect, options:[{label, description}]}] */
export function normalizeQuestions(questions) {
  if (!Array.isArray(questions)) return [];
  return questions
    .filter((q) => q && typeof q === 'object')
    .map((q) => ({
      question: String(q.question ?? ''),
      header: String(q.header ?? ''),
      multiSelect: q.multiSelect === true,
      options: (Array.isArray(q.options) ? q.options : [])
        .filter((o) => o && typeof o === 'object')
        .map((o) => ({ label: String(o.label ?? ''), description: String(o.description ?? '') })),
    }));
}

function normalizeAnswers(answers) {
  const out = {};
  if (!answers || typeof answers !== 'object') return out;
  for (const [k, v] of Object.entries(answers)) {
    if (Array.isArray(v)) out[k] = v.map(String).join(', ');
    else if (v != null) out[k] = String(v);
  }
  return out;
}

const PLAN_MODES = new Set(['manual', 'acceptEdits', 'auto']);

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
  let context = null; // { usedTokens, maxTokens }
  let lastUsage = null; // usage del último mensaje assistant principal
  let slashCommands = null;
  let gen = 0;
  const history = [];
  const pending = new Map(); // id -> { resolve, timer }

  function emit(msg) {
    // busy/mode los lleva hello; error/sayStart/sayDelta son efímeros (solo en vivo; el say final sí entra).
    if (!EPHEMERAL.has(msg.type)) {
      history.push(msg);
      if (history.length > HISTORY_LIMIT) history.splice(0, history.length - HISTORY_LIMIT);
    }
    onMessage(msg);
  }
  const say = (role, text, id) => emit(id ? { type: 'say', role, text, id } : { type: 'say', role, text });

  // Streaming de texto del asistente principal. `blocks` es la cola, en orden de content_block_start,
  // de los bloques de texto aún sin su `say` final; el `assistant` los empareja por orden (no depende
  // de que llegue antes o después el content_block_stop). `streaming` indexa por índice de bloque
  // solo para encaminar los deltas.
  const streaming = new Map(); // índice de bloque -> { id, buf, acc }
  const blocks = []; // { id, buf (sin enviar), acc (texto acumulado) }
  let deltaTimer = null;
  function flushDeltas() {
    clearTimeout(deltaTimer);
    deltaTimer = null;
    for (const b of blocks) {
      if (b.buf) {
        onMessage({ type: 'sayDelta', id: b.id, text: b.buf });
        b.buf = '';
      }
    }
  }
  function resetStreaming() {
    clearTimeout(deltaTimer);
    deltaTimer = null;
    streaming.clear();
    blocks.length = 0;
  }
  // Fin anormal de la query (sin `result`): cierra los beats abiertos con un say final del texto
  // acumulado (mismo id que su sayStart) y, si había turno en curso, un turnEnd {ok:false}.
  // Así el cliente cierra el beat y el id viejo no se reutiliza en el turno siguiente.
  function closeDanglingStreams(errMsg) {
    flushDeltas();
    for (const b of blocks) if (b.acc.trim()) say('claude', b.acc, b.id);
    resetStreaming();
    if (errMsg) error(errMsg); // orden: say(id) -> error -> turnEnd
    if (busy) emit({ type: 'turnEnd', ok: false });
  }
  function translateStream(msg) {
    if (msg.parent_tool_use_id != null) return;
    const ev = msg.event;
    if (!ev) return;
    if (ev.type === 'content_block_start' && ev.content_block?.type === 'text') {
      flushDeltas(); // los deltas pendientes del bloque anterior salen antes de este sayStart
      const b = { id: randomUUID(), buf: '', acc: '' };
      streaming.set(ev.index, b);
      blocks.push(b);
      emit({ type: 'sayStart', id: b.id });
    } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
      const b = streaming.get(ev.index);
      if (!b || !ev.delta.text) return;
      b.buf += ev.delta.text;
      b.acc += ev.delta.text;
      if (!deltaTimer) {
        deltaTimer = setTimeout(flushDeltas, DELTA_THROTTLE_MS);
        deltaTimer.unref?.();
      }
    } else if (ev.type === 'content_block_stop') {
      const b = streaming.get(ev.index);
      if (!b) return;
      flushDeltas();
      streaming.delete(ev.index);
    }
  }
  // Id del siguiente stream pendiente para un bloque `text` final, o undefined si no casan.
  function claimStreamId(text) {
    flushDeltas();
    const b = blocks.shift();
    if (!b) return undefined;
    for (const [k, v] of streaming) if (v === b) streaming.delete(k);
    const t = String(text ?? '');
    return t.startsWith(b.acc) || t.trim().startsWith(b.acc.trim()) ? b.id : undefined;
  }
  const error = (message) => emit({ type: 'error', message });
  function setBusy(v) {
    if (busy === v) return;
    busy = v;
    onMessage({ type: 'busy', busy });
  }

  function settle(id, allow, message, updatedInput) {
    const p = pending.get(id);
    if (!p) return false;
    pending.delete(id);
    clearTimeout(p.timer);
    p.resolve(allow ? { behavior: 'allow', updatedInput: updatedInput ?? p.input } : { behavior: 'deny', message: message ?? 'Denegado desde la consola' });
    emit({ type: 'askResolved', id, allow });
    return true;
  }
  function denyAll(message) {
    for (const id of [...pending.keys()]) settle(id, false, message);
  }

  function canUseTool(toolName, input, { signal } = {}) {
    return new Promise((resolve) => {
      const id = randomUUID();
      const kind = toolName === 'AskUserQuestion' ? 'question' : toolName === 'ExitPlanMode' ? 'plan' : 'ask';
      const deny = kind === 'question' ? 'El usuario no respondió' : kind === 'plan' ? 'Sigue planificando' : null;
      const timer = setTimeout(() => settle(id, false, deny ?? 'Sin respuesta en la consola (caducó)'), permissionTimeoutMs);
      timer.unref?.();
      pending.set(id, { resolve, timer, input, kind });
      signal?.addEventListener('abort', () => settle(id, false, deny ?? 'Cancelado'), { once: true });
      if (kind === 'question') emit({ type: 'question', id, questions: normalizeQuestions(input?.questions) });
      else if (kind === 'plan') emit({ type: 'planReview', id, plan: typeof input?.plan === 'string' ? input.plan : '' });
      else {
        const { summary, detail } = summarizeTool(toolName, input, cwd);
        emit({ type: 'ask', id, tool: toolName, input: summary, ...(detail ? { detail } : {}) });
      }
    });
  }

  async function refreshContext(cur, result) {
    let next = null;
    try {
      if (typeof cur.q.getContextUsage === 'function') {
        const u = await cur.q.getContextUsage({ detail: 'summary' });
        if (typeof u?.totalTokens === 'number') {
          next = { usedTokens: u.totalTokens, maxTokens: typeof u.maxTokens === 'number' && u.maxTokens > 0 ? u.maxTokens : null };
        }
      }
    } catch {
      /* cae al fallback */
    }
    if (!next && lastUsage) {
      const used = (lastUsage.input_tokens ?? 0) + (lastUsage.cache_read_input_tokens ?? 0) + (lastUsage.cache_creation_input_tokens ?? 0);
      const windows = Object.values(result?.modelUsage ?? {}).map((m) => m?.contextWindow).filter((n) => typeof n === 'number' && n > 0);
      next = { usedTokens: used, maxTokens: windows.length ? Math.max(...windows) : null };
    }
    if (!next || cur.gen !== gen) return;
    context = next;
    emit({ type: 'context', ...next });
  }

  function translate(msg, cur) {
    if (msg.type === 'system' && msg.subtype === 'init') {
      if (msg.session_id) sessionId = msg.session_id;
      if (Array.isArray(msg.slash_commands)) slashCommands = msg.slash_commands;
      return;
    }
    if (msg.type === 'system' && msg.subtype === 'compact_boundary') {
      say('system', 'Conversación compactada');
      return;
    }
    if (msg.type === 'stream_event') return translateStream(msg);
    if (msg.type === 'assistant') {
      const isSub = msg.parent_tool_use_id != null;
      const content = msg.message?.content;
      if (!isSub && msg.message?.usage) lastUsage = msg.message.usage;
      if (!Array.isArray(content)) return;
      for (const block of content) {
        if (block.type === 'text' && !isSub) {
          const id = claimStreamId(block.text);
          if (block.text?.trim()) say('claude', block.text, id);
        } else if (block.type === 'tool_use') {
          const { summary, detail } = summarizeTool(block.name, block.input, cwd);
          emit({ type: 'tool', name: block.name, input: summary, ...(detail ? { detail } : {}) });
        }
        // 'thinking' y demás bloques se ignoran a propósito.
      }
      return;
    }
    if (msg.type === 'result') {
      flushDeltas();
      resetStreaming();
      if (msg.session_id) sessionId = msg.session_id;
      const ok = msg.subtype === 'success' && !msg.is_error;
      emit({ type: 'turnEnd', ok, costUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : undefined });
      setBusy(false);
      refreshContext(cur, msg);
    }
  }

  async function pump(cur) {
    let errMsg = null;
    try {
      for await (const msg of cur.q) {
        if (cur.gen !== gen) return;
        translate(msg, cur);
      }
    } catch (err) {
      if (cur.gen !== gen) return;
      errMsg = `Error de la sesión: ${err?.message ?? err}`;
    }
    if (cur.gen !== gen) return;
    closeDanglingStreams(errMsg);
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
    const options = { cwd, permissionMode: MODE_MAP[mode], canUseTool, includePartialMessages: true };
    if (sessionId) options.resume = sessionId;
    if (pathToClaudeCodeExecutable) options.pathToClaudeCodeExecutable = pathToClaudeCodeExecutable;
    const q = query({ prompt: queue, options });
    current = { q, queue, gen };
    pump(current);
    return current;
  }

  function closeCurrent() {
    gen++;
    resetStreaming();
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
            error(`No se pudo cambiar el modo: ${err?.message ?? err}`);
            onMessage({ type: 'mode', mode }); // resincroniza al cliente con el modo vigente
            return;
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
        const p = pending.get(cmd.id);
        if (p && p.kind !== 'ask' && cmd.allow === true) return error('Usa answer/planDecision para esta petición');
        const denyMsg = p?.kind === 'question' ? 'El usuario no respondió' : p?.kind === 'plan' ? 'Sigue planificando' : undefined;
        if (!settle(cmd.id, cmd.allow === true, denyMsg)) error('Petición de permiso desconocida o ya resuelta');
        return;
      }
      case 'answer': {
        const p = pending.get(cmd.id);
        if (!p || p.kind !== 'question') return error('Pregunta desconocida o ya resuelta');
        const answers = normalizeAnswers(cmd.answers);
        settle(cmd.id, true, undefined, { ...p.input, answers });
        return;
      }
      case 'planDecision': {
        const p = pending.get(cmd.id);
        if (!p || p.kind !== 'plan') return error('Plan desconocido o ya resuelto');
        if (cmd.approve !== true) {
          settle(cmd.id, false, str(cmd.feedback).trim() ? clipTo(cmd.feedback, 2000) : 'Sigue planificando');
          return;
        }
        if (typeof cmd.mode === 'string' && PLAN_MODES.has(cmd.mode)) {
          if (current) {
            try {
              await current.q.setPermissionMode(MODE_MAP[cmd.mode]);
            } catch (err) {
              // Aprobar con el modo vigente no es seguro (p. ej. vigente auto y el usuario eligió manual):
              // se deniega el ExitPlanMode y el cliente se resincroniza con el modo vigente.
              error('No se pudo cambiar el modo; el plan no se ha ejecutado. Vuelve a intentarlo.');
              onMessage({ type: 'mode', mode });
              settle(cmd.id, false, 'No se pudo cambiar al modo elegido; sigue en modo plan y vuelve a pedir aprobación');
              return;
            }
          }
          mode = cmd.mode;
          onMessage({ type: 'mode', mode });
        }
        settle(cmd.id, true);
        return;
      }
      case 'compact': {
        if (busy) return error('Claude está ocupado');
        if (slashCommands && !slashCommands.includes('compact')) return error('El comando /compact no está disponible en esta sesión');
        const extra = typeof cmd.instructions === 'string' ? cmd.instructions.trim() : '';
        if (extra.length > MAX_PROMPT_CHARS) return error('Instrucciones demasiado largas');
        say('system', 'Compactando la conversación…');
        setBusy(true);
        try {
          const cur = ensureQuery();
          cur.queue.push({
            type: 'user',
            message: { role: 'user', content: extra ? `/compact ${extra}` : '/compact' },
            parent_tool_use_id: null,
          });
        } catch (err) {
          setBusy(false);
          error(`No se pudo compactar: ${err?.message ?? err}`);
        }
        return;
      }
      case 'reset': {
        closeCurrent();
        sessionId = null;
        context = null;
        lastUsage = null;
        slashCommands = null;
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
    snapshot: () => ({ mode, busy, sessionId, context: context ? { ...context } : null, history: history.slice() }),
    close() {
      closeCurrent();
      setBusy(false);
    },
  };
}
