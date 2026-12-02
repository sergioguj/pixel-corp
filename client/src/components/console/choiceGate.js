// Reglas de teclado de ChoiceMenu, puras para poder probarlas sin DOM.
// Problema que resuelven: Enter/Espacio pulsados al aparecer un menú (p. ej. al acelerar el texto con
// la tecla mantenida) no deben elegir la opción enfocada, ni sus repeticiones automáticas, ni el keyup.

/** Teclas que activan la opción enfocada. */
export function isActivationKey(key) {
  return key === 'Enter' || key === ' ';
}

/**
 * Filtro de keydown. Devuelve `pass` (la pulsación puede elegir o marcar) y `arm` (el menú pasa a estar armado).
 * - Repetición automática (`repeat`) de Enter/Espacio: nunca pasa. Es una tecla que venía de antes.
 * - Primera pulsación nueva (no repetida) tras montar: pasa y arma el menú; no puede ser una tecla antigua.
 * - Resto de teclas: pasan sin armar.
 */
export function activationGate({ key, repeat = false, armed = false }) {
  if (!isActivationKey(key)) return { pass: true, arm: false };
  if (repeat) return { pass: false, arm: false };
  return { pass: true, arm: !armed };
}

/**
 * Filtro de keyup. Un keyup de Enter/Espacio antes de armar es el de una tecla que ya estaba pulsada al
 * montar: no debe activar el botón enfocado (en Espacio, el navegador dispara el clic en el keyup).
 */
export function blocksKeyUp({ key, armed = false }) {
  return !armed && isActivationKey(key);
}

/**
 * Clic generado por teclado (`detail` 0) antes de armar el menú: se ignora. El clic de ratón
 * (detail ≥ 1) siempre llega.
 */
export function blocksKeyboardClick({ detail, armed = false }) {
  return detail === 0 && !armed;
}
