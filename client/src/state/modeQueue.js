// Cola de cambios de modo enviados por esta pestaña y aún sin eco del servidor. Pura (sin storage ni red).
// Cada `mode` pedido se encola; cada eco `mode` consume el más antiguo. Cuando la cola se vacía, el eco
// es la verdad y su modo es el que se persiste como preferencia. Un `hello` descarta la cola.
import { isConsoleMode } from './consoleStore.js';

/** Añade un modo pedido al final de la cola. */
export function enqueueMode(queue, mode) {
  return [...queue, mode];
}

/** Quita el último pedido (p. ej. su envío ha fallado y no habrá eco). */
export function cancelLastMode(queue) {
  return queue.slice(0, -1);
}

/**
 * Procesa un eco `mode`. `persist` es el modo a guardar como preferencia: solo cuando el eco vacía la cola
 * (era respuesta a algo pedido). Un eco sin petición pendiente no cambia nada ni se guarda.
 * @returns {{ queue: string[], persist: string|null }}
 */
export function consumeModeEcho(queue, echoMode) {
  if (queue.length === 0) return { queue, persist: null };
  const rest = queue.slice(1);
  const persist = rest.length === 0 && isConsoleMode(echoMode) ? echoMode : null;
  return { queue: rest, persist };
}

/**
 * Procesa un `hello` (conexión nueva o reconexión). Siempre descarta la cola. Si había cambios pendientes,
 * el modo del hello (verdad del servidor) se persiste y NO se reenvía la preferencia antigua (`syncPref` false).
 * Sin cambios pendientes, `syncPref` indica que la preferencia puede enviarse si difiere del servidor.
 * @returns {{ queue: never[], persist: string|null, syncPref: boolean }}
 */
export function resolveHello(queue, helloMode) {
  const hadPending = queue.length > 0;
  return {
    queue: [],
    persist: hadPending && isConsoleMode(helloMode) ? helloMode : null,
    syncPref: !hadPending,
  };
}
