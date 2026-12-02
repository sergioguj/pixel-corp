export const DEFAULT_CONSOLE_URL = 'ws://localhost:3001/console';

/**
 * Conecta a la consola (`/console`) y reconecta con backoff exponencial, como wsSource.
 * Mensajes servidor → cliente llegan a `onMessage` tal cual; `send` sólo funciona con el socket abierto.
 * @param {{ url?: string, onMessage: (msg) => void, onStatus: (connected: boolean) => void }} handlers
 * @returns {{ send: (msg: object) => boolean, close: () => void }}
 */
export function connectConsole({ url = DEFAULT_CONSOLE_URL, onMessage, onStatus }) {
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
      if (data && typeof data.type === 'string') onMessage(data);
    };

    socket.onclose = () => {
      socket = null;
      onStatus(false);
      scheduleRetry();
    };

    // onerror siempre va seguido de onclose; basta con no lanzar.
    socket.onerror = () => {};
  }

  open();

  return {
    send(msg) {
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(msg));
      return true;
    },
    close() {
      stopped = true;
      clearTimeout(retryTimer);
      if (socket) {
        socket.onclose = null;
        socket.close();
        socket = null;
      }
    },
  };
}
