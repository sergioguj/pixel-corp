import { isConsoleMode } from '../state/consoleStore.js';

// Respondedor simulado de la consola para el modo mock: misma interfaz que consoleSource
// ({ send, close }) y mismos mensajes del protocolo, sin red ni tokens. Las respuestas de CLAUDE
// llegan en streaming (sayStart → sayDelta* → say final con el mismo id), como en el servidor real.

/** Respuesta larga con markdown y bloque de código: prueba la paginación, el limpiado y el historial. */
export const MOCK_LONG_REPLY = [
  '## Resumen del cambio',
  '',
  'He revisado **App.jsx** y el flujo de `consoleStore`. Los cambios principales son:',
  '',
  '- La cola de diálogo ya **no pisa** mensajes: cada beat sale en orden.',
  '- Los fragmentos llegan en streaming y la página espera a que el texto esté completo.',
  '- El [historial](docs/console.md) conserva el texto original con el código intacto.',
  '',
  'La parte que cambia es esta función:',
  '',
  '```js',
  'export function advance(queue) {',
  '  return queue.slice(1);',
  '}',
  '```',
  '',
  '> Pendiente: validar con QA antes de pasar a la documentación. Después seguimos con el siguiente punto del sprint.',
].join('\n');

/** Respuestas enlatadas; se rotan turno a turno. La última es la larga con markdown. */
export const MOCK_REPLIES = [
  'Entendido. Lo desgloso en tres pasos: primero reviso el estado actual del repositorio, después aplico el cambio mínimo y por último compruebo que todo sigue funcionando.',
  'Hecho. El cambio está aplicado y los tests del cliente pasan. Si quieres, lo reviso también con QA antes de pasar a la documentación.',
  'Ahora mismo no tengo nada más que tocar en esta tarea. ¿Seguimos con el siguiente punto del sprint o prefieres revisar primero lo que he hecho?',
  MOCK_LONG_REPLY,
];

/** Dos preguntas: una de opción única (con "Otro…") y una de multiselección. */
export const MOCK_QUESTIONS = [
  {
    question: '¿Qué quieres que revise primero?',
    header: 'Alcance',
    multiSelect: false,
    options: [
      { label: 'Solo App.jsx', description: 'Lo justo para este cambio.' },
      { label: 'Todo el cliente', description: 'Más lento, pero completo.' },
    ],
  },
  {
    question: '¿Qué comprobaciones quieres al final?',
    header: 'Pruebas',
    multiSelect: true,
    options: [
      { label: 'npm test', description: 'Tests unitarios del cliente.' },
      { label: 'npm run build', description: 'Compilación de producción.' },
      { label: 'Revisión manual', description: 'Recorrer la consola a mano.' },
    ],
  },
];

/** Plan de ejemplo con markdown y bloque de código (prueba limpieza y paginación). */
export const MOCK_PLAN = [
  '## Plan para la consola',
  '',
  'Voy a dejar la consola lista para preguntas y planes. Pasos:',
  '',
  '1. Revisar `consoleStore.js` y el protocolo actual.',
  '2. Añadir la petición de preguntas en el diálogo.',
  '3. Mostrar la memoria y avisar al cruzar el **70 %**.',
  '',
  '```js',
  'export const MEMORY_ALERT_PCT = 70;',
  '```',
  '',
  '> No toco el servidor ni el canvas.',
].join('\n');

/** Herramientas de un turno normal (en modo plan no se usan; en auto no piden permiso). */
const TOOL_STEPS = [
  { name: 'Read', input: 'client/src/App.jsx' },
  { name: 'Grep', input: 'createState' },
  { name: 'Read', input: 'client/src/state/consoleStore.js' },
];

const BASH_WORDS = /test|ejecut|comando/i;
const QUESTION_WORDS = /pregunta/i;
const PLAN_WORDS = /plan/i;
const HISTORY_TYPES = new Set(['say', 'tool', 'ask', 'askResolved', 'question', 'planReview', 'turnEnd', 'error']);
const TOOL_STEP_MS = 450;
const CHUNK_MS = 50;
const CHUNK_WORDS = 3;
const MAX_HISTORY = 200;
const COMPACT_MS = 500;

/** Memoria simulada: cada turno completado suma tokens; con 200 000 máximo, el tercer turno cruza el 70 %. */
export const MOCK_MAX_TOKENS = 200_000;
const START_TOKENS = 60_000;
const TURN_TOKENS = 30_000;
const COMPACT_TOKENS = 40_000;

/**
 * @param {{ onMessage: (msg) => void, onStatus: (connected: boolean) => void, mode?: string }} handlers
 * @returns {{ send: (msg: object) => boolean, close: () => void }}
 */
export function createConsoleMock({ onMessage, onStatus, mode = 'manual' }) {
  let closed = false;
  let currentMode = isConsoleMode(mode) ? mode : 'manual';
  let busy = false;
  let timers = [];
  let pending = null; // { id, kind, done } de la petición en curso (permiso, pregunta o plan)
  let askSeq = 0;
  let streamSeq = 0;
  let replyIdx = 0;
  let usedTokens = START_TOKENS;
  const queue = [];
  const history = [];

  const later = (ms, fn) => {
    timers.push(setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };
  const emit = (msg) => {
    if (closed) return;
    if (HISTORY_TYPES.has(msg.type)) {
      history.push(msg);
      if (history.length > MAX_HISTORY) history.shift();
    }
    onMessage(msg);
  };
  const emitContext = () => emit({ type: 'context', usedTokens, maxTokens: MOCK_MAX_TOKENS });
  const setBusy = (value) => {
    busy = value;
    emit({ type: 'busy', busy: value });
  };
  const finishTurn = (ok = true, grows = true) => {
    if (ok && grows) {
      usedTokens += TURN_TOKENS;
      emitContext();
    }
    emit({ type: 'turnEnd', ok, costUsd: 0 });
    setBusy(false);
    drain();
  };
  const nextReply = () => MOCK_REPLIES[replyIdx++ % MOCK_REPLIES.length];

  /** Emite el texto en fragmentos (sayStart, sayDelta…, say final con el mismo id) y luego llama a onDone. */
  function streamText(text, onDone) {
    const id = ++streamSeq;
    emit({ type: 'sayStart', id });
    const words = text.match(/\S+\s*/g) ?? [];
    let step = 0;
    for (let i = 0; i < words.length; i += CHUNK_WORDS) {
      const chunk = words.slice(i, i + CHUNK_WORDS).join('');
      later(++step * CHUNK_MS, () => emit({ type: 'sayDelta', id, text: chunk }));
    }
    later((step + 1) * CHUNK_MS, () => {
      emit({ type: 'say', role: 'claude', text, id });
      onDone();
    });
  }

  /** Abre una petición pendiente. `done(result)` se llama al resolverse (permiso: allow; pregunta: answers|null; plan: decisión). */
  function openAsk(kind, msg, done) {
    const id = ++askSeq;
    pending = { id, kind, done };
    emit({ ...msg, id });
  }

  function resolvePending(result, extra = {}) {
    const { id, done } = pending;
    pending = null;
    emit({ type: 'askResolved', id, ...extra });
    done(result);
  }

  function askPermission(cb) {
    openAsk('permission', { type: 'ask', tool: 'Bash', input: 'npm test' }, cb);
  }

  function runQuestion(done) {
    openAsk('question', { type: 'question', questions: MOCK_QUESTIONS }, done);
  }

  function runPlan(done) {
    openAsk('plan', { type: 'planReview', plan: MOCK_PLAN }, done);
  }

  function runPrompt(text) {
    const readOnly = currentMode === 'plan';
    const reply = readOnly ? `En modo PLAN solo propongo. ${nextReply()}` : nextReply();
    const wantsBash = !readOnly && BASH_WORDS.test(text);
    const tools = readOnly ? [] : TOOL_STEPS;
    let i = 0;

    const afterTools = () => {
      if (QUESTION_WORDS.test(text)) {
        runQuestion((answers) => {
          if (!answers) {
            streamText('Vale, dejo la pregunta. Dime otra cosa cuando quieras.', () => finishTurn());
            return;
          }
          const summary = Object.values(answers).join(' · ');
          streamText(`Perfecto. Me quedo con: ${summary}.`, () => finishTurn());
        });
        return;
      }
      if (PLAN_WORDS.test(text) && !readOnly) {
        runPlan((decision) => {
          if (!decision.approve) {
            const note = decision.feedback ? ` Tendré en cuenta: ${decision.feedback}.` : '';
            streamText(`Vale, sigo planificando.${note}`, () => finishTurn());
            return;
          }
          if (decision.mode && isConsoleMode(decision.mode)) {
            currentMode = decision.mode;
            emit({ type: 'mode', mode: currentMode });
          }
          streamText('Plan aprobado. Empiezo con el primer paso.', () => finishTurn());
        });
        return;
      }
      if (!wantsBash) {
        streamText(reply, () => finishTurn());
        return;
      }
      const afterPermission = (allowed) => {
        if (!allowed) {
          streamText('Vale, no ejecuto nada. Dime otra cosa.', () => finishTurn());
          return;
        }
        emit({ type: 'tool', name: 'Bash', input: 'npm test' });
        later(TOOL_STEP_MS * 2, () => streamText(reply, () => finishTurn()));
      };
      // Bash pide permiso salvo en AUTO.
      if (currentMode === 'auto') afterPermission(true);
      else askPermission(afterPermission);
    };

    const runNextTool = () => {
      if (i >= tools.length) {
        afterTools();
        return;
      }
      const tool = tools[i++];
      emit({ type: 'tool', name: tool.name, input: tool.input });
      later(TOOL_STEP_MS, runNextTool);
    };
    later(TOOL_STEP_MS, runNextTool);
  }

  /** /compact simulado: mensajes del sistema, memoria que baja y el turno termina. */
  function runCompact() {
    setBusy(true);
    emit({ type: 'say', role: 'system', text: 'Compactando la conversación…' });
    later(COMPACT_MS, () => {
      usedTokens = COMPACT_TOKENS;
      emitContext();
      emit({ type: 'say', role: 'system', text: 'Listo. He resumido la conversación y conservo lo esencial.' });
      finishTurn(true, false);
    });
  }

  function drain() {
    if (busy || closed || queue.length === 0) return;
    const text = queue.shift();
    setBusy(true);
    runPrompt(text);
  }

  const statusTimer = setTimeout(() => {
    if (closed) return;
    onStatus(true);
    emit({
      type: 'hello',
      enabled: true,
      role: 'active',
      mode: currentMode,
      busy: false,
      sessionId: 'mock',
      context: { usedTokens, maxTokens: MOCK_MAX_TOKENS },
      history: [...history],
    });
  }, 250);

  return {
    send(msg) {
      if (closed || !msg || typeof msg !== 'object') return false;
      switch (msg.type) {
        case 'prompt':
          queue.push(String(msg.text ?? ''));
          drain();
          return true;
        case 'mode':
          if (!isConsoleMode(msg.mode)) {
            // Como el servidor real: el eco trae el modo vigente y un error explica el rechazo.
            emit({ type: 'mode', mode: currentMode });
            emit({ type: 'error', message: `modo desconocido: ${String(msg.mode)}` });
            return true;
          }
          currentMode = msg.mode;
          emit({ type: 'mode', mode: currentMode });
          return true;
        case 'permission': {
          if (!pending || pending.id !== msg.id) return false;
          if (pending.kind === 'permission') {
            resolvePending(msg.allow === true, { allow: msg.allow === true });
            return true;
          }
          // Cancelar una pregunta: allow:false (lo que hace el servidor real).
          if (pending.kind === 'question' && msg.allow === false) {
            resolvePending(null);
            return true;
          }
          return false;
        }
        case 'answer': {
          if (!pending || pending.kind !== 'question' || pending.id !== msg.id) return false;
          if (!msg.answers || typeof msg.answers !== 'object') return false;
          resolvePending(msg.answers);
          return true;
        }
        case 'planDecision': {
          if (!pending || pending.kind !== 'plan' || pending.id !== msg.id) return false;
          resolvePending({
            approve: msg.approve === true,
            mode: msg.mode,
            feedback: typeof msg.feedback === 'string' ? msg.feedback : undefined,
          });
          return true;
        }
        case 'compact':
          if (busy) return false;
          runCompact();
          return true;
        case 'interrupt':
          if (!busy) return true;
          clearTimers();
          if (pending) {
            // Sin llamar al callback: el turno se corta aquí y no debe reanudarse.
            const { id, kind } = pending;
            pending = null;
            emit({ type: 'askResolved', id, ...(kind === 'permission' ? { allow: false } : {}) });
          }
          emit({ type: 'say', role: 'system', text: 'Turno interrumpido.' });
          emit({ type: 'turnEnd', ok: false, costUsd: 0 });
          setBusy(false);
          drain();
          return true;
        case 'reset':
          clearTimers();
          pending = null;
          queue.length = 0;
          history.length = 0;
          usedTokens = START_TOKENS;
          if (busy) setBusy(false);
          return true;
        default:
          return false;
      }
    },
    close() {
      closed = true;
      clearTimeout(statusTimer);
      clearTimers();
      pending = null;
      queue.length = 0;
    },
  };
}
