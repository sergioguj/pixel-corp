export const DEFAULT_WS_URL = 'ws://localhost:3001/ws';

/**
 * Conecta al puente de telemetría y reconecta con backoff exponencial.
 * `onSnapshot(agents, usage, plan)`: en servidores antiguos `usage` puede faltar (llega []) y `plan` también (llega null).
 * `onUsage(record)` y `onPlan(plan)` son opcionales: los mensajes { type: 'usage' } y { type: 'plan' }
 * no se tratan como eventos de agente.
 * @param {{ url?: string, onEvent: (ev) => void, onSnapshot: (agents, usage, plan) => void,
 *           onUsage?: (record) => void, onPlan?: (plan) => void, onStatus: (online: boolean) => void }} handlers
 * @returns {() => void} función para cerrar la conexión y detener reintentos.
 */
export function connectWs({ url = DEFAULT_WS_URL, onEvent, onSnapshot, onUsage, onPlan, onStatus }) {
  let socket = null;
  let retryTimer = null;
  let delay = 500;
  let stopped = false;

  const scheduleRetry = () => {
    if (stopped) return;
    retryTimer = setTimeout(open, delay);
    delay = Math.min(delay * 2, 10_000);
  };

  function open() {
    if (stopped) return;
    try {
      socket = new WebSocket(url);
    } catch {
      onStatus(false);
      scheduleRetry();
      return;
    }

    socket.onopen = () => {
      delay = 500;
      onStatus(true);
    };

    socket.onmessage = (msg) => {
      let data;
      try {
        data = JSON.parse(msg.data);
      } catch {
        return;
      }
      if (data && data.type === 'snapshot' && Array.isArray(data.agents)) {
        onSnapshot(data.agents, Array.isArray(data.usage) ? data.usage : [], data.plan ?? null);
      } else if (data && data.type === 'usage') {
        onUsage?.(data.record);
      } else if (data && data.type === 'plan') {
        onPlan?.(data.plan);
      } else {
        onEvent(data);
      }
    };

    socket.onclose = () => {
      onStatus(false);
      scheduleRetry();
    };

    // onerror siempre va seguido de onclose; basta con no lanzar.
    socket.onerror = () => {};
  }

  open();

  return () => {
    stopped = true;
    clearTimeout(retryTimer);
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
  };
}
