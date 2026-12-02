export const DEFAULT_WS_URL = 'ws://localhost:3001/ws';

/**
 * Conecta al puente de telemetría y reconecta con backoff exponencial.
 * @param {{ url?: string, onEvent: (ev) => void, onSnapshot: (agents, usage) => void,
 *           onUsage?: (record) => void, onStatus: (online: boolean) => void }} handlers
 * `usage` del snapshot es opcional (servidores antiguos): si falta, se entrega [].
 * @returns {() => void} función para cerrar la conexión y detener reintentos.
 */
export function connectWs({ url = DEFAULT_WS_URL, onEvent, onSnapshot, onUsage, onStatus }) {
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
        onSnapshot(data.agents, Array.isArray(data.usage) ? data.usage : []);
      } else if (data && data.type === 'usage') {
        onUsage?.(data.record);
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
