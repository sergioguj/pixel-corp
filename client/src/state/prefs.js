// Preferencias de la UI persistidas en localStorage. Nunca lanzan: si no hay storage, usan valores por defecto.

export const CRT_KEY = 'pixelcorp.crt';

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Lee si el overlay CRT está activado (por defecto, no). */
export function readCrtPref(storage = defaultStorage()) {
  try {
    return storage?.getItem(CRT_KEY) === '1';
  } catch {
    return false;
  }
}

/** Guarda el estado del overlay CRT. */
export function writeCrtPref(on, storage = defaultStorage()) {
  try {
    storage?.setItem(CRT_KEY, on ? '1' : '0');
  } catch {
    // Storage lleno o bloqueado: la preferencia solo vive en memoria.
  }
}
