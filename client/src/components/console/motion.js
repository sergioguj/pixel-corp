/** True si el usuario pide movimiento reducido: el texto sale de golpe y no hay animación de retrato. */
export function prefersReducedMotion() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}
