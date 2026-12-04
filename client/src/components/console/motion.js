/** Milisegundos por carácter de la máquina de escribir. */
export const CHAR_MS = 12;
/** Multiplicador de velocidad mientras Enter o Espacio están pulsados. */
export const HOLD_SPEED = 4;
/** Avance automático de página/beat cuando la página está completa. */
export const AUTO_ADVANCE_MS = 10000;
/** Cada cuánto avanza la barra de cuenta atrás (y el reloj de auto-avance). */
export const TICK_MS = 250;
/** Cuánto tiempo se muestra "✔ Turno completado" en el ticker. */
export const TURN_DONE_MS = 2500;

/** True si el usuario pide movimiento reducido: el texto sale de golpe y no hay animación. */
export function prefersReducedMotion() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}
