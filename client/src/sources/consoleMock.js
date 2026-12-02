import { isConsoleMode } from '../state/consoleStore.js';

// Respondedor simulado de la consola para el modo mock: misma interfaz que consoleSource
// ({ send, close }) y mismos mensajes del protocolo, sin red ni tokens.

/** Respuestas enlatadas; se rotan turno a turno. La última es larga a propósito (prueba la paginación). */
export const MOCK_REPLIES = [
  'Entendido. Lo desgloso en tres pasos: primero reviso el estado actual del repositorio, después aplico el cambio mínimo y por último compruebo que todo sigue funcionando.',
  'Hecho. El cambio está aplicado y los tests del cliente pasan. Si quieres, lo reviso también con QA antes de pasar a la documentación.',
  'Ahora mismo no tengo nada más que tocar en esta tarea. ¿Seguimos con el siguiente punto del sprint o prefieres revisar primero lo que he hecho?',
];

const BASH_WORDS = /test|ejecut|comando/i;
const HISTORY_TYPES = new Set(['say', 'tool', 'ask', 'askResolved', 'turnEnd', 'error']);
const STEP_MS = 450;
const MAX_HISTORY = 200;

/**
 * @param {{ onMessage: (msg) => void, onStatus: (connected: boolean) => void, mode?: string }} handlers
 * @returns {{ send: (msg: object) => boolean, close: () => void }}
 */
export function createConsoleMock({ onMessage, onStatus, mode = 'manual' }) {
  let closed = false;
  let currentMode = isConsoleMode(mode) ? mode : 'manual';
  let busy = false;
  let timers = [];
  let pending = null; // { id, cb } de la petición de permiso en curso
  let askSeq = 0;
  let replyIdx = 0;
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
  const setBusy = (value) => {
    busy = value;
    emit({ type: 'busy', busy: value });
  };
  const finishTurn = (text, ok = true) => {
    if (text) emit({ type: 'say', role: 'claude', text });
    emit({ type: 'turnEnd', ok, costUsd: 0 });
    setBusy(false);
    drain();
  };
  const nextReply = () => MOCK_REPLIES[replyIdx++ % MOCK_REPLIES.length];

  function askPermission(cb) {
    const id = ++askSeq;
    pending = { id, cb };
    emit({ type: 'ask', id, tool: 'Bash', input: 'npm test' });
  }

  function runPrompt(text) {
    const reply = nextReply();
    if (currentMode === 'plan') {
      later(STEP_MS, () => finishTurn(`En modo PLAN solo propongo. ${reply}`));
      return;
    }
    const wantsBash = BASH_WORDS.test(text);
    later(STEP_MS, () => {
      emit({ type: 'tool', name: 'Read', input: 'client/src/App.jsx' });
      later(STEP_MS, () => {
        if (!wantsBash) {
          finishTurn(reply);
          return;
        }
        const afterPermission = (allowed) => {
          if (!allowed) {
            finishTurn('Vale, no ejecuto nada. Dime otra cosa.');
            return;
          }
          emit({ type: 'tool', name: 'Bash', input: 'npm test' });
          later(STEP_MS * 2, () => finishTurn(reply));
        };
        // Bash pide permiso salvo en AUTO.
        if (currentMode === 'auto') afterPermission(true);
        else askPermission(afterPermission);
      });
    });
  }

  function resolvePermission(allow) {
    const { id, cb } = pending;
    pending = null;
    emit({ type: 'askResolved', id, allow });
    cb(allow);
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
    emit({ type: 'hello', enabled: true, role: 'active', mode: currentMode, busy: false, sessionId: 'mock', history: [...history] });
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
          if (!isConsoleMode(msg.mode)) return false;
          currentMode = msg.mode;
          emit({ type: 'mode', mode: currentMode });
          return true;
        case 'permission':
          if (!pending || pending.id !== msg.id) return false;
          resolvePermission(msg.allow === true);
          return true;
        case 'interrupt':
          if (!busy) return true;
          clearTimers();
          if (pending) {
            const { id } = pending;
            pending = null;
            emit({ type: 'askResolved', id, allow: false });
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
