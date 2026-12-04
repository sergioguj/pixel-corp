// Preferencias de la UI persistidas en localStorage. Nunca lanzan: si no hay storage, usan valores por defecto.
import { CONSOLE_MODES } from './consoleStore.js';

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

export const CONSOLE_MODE_KEY = 'pixelcorp.console.mode';
export const CONSOLE_OPEN_KEY = 'pixelcorp.console.open';

/** Modo de permisos preferido de la consola (por defecto, manual). */
export function readConsoleMode(storage = defaultStorage()) {
  try {
    const value = storage?.getItem(CONSOLE_MODE_KEY);
    return CONSOLE_MODES.includes(value) ? value : 'manual';
  } catch {
    return 'manual';
  }
}

/** Guarda el modo preferido (ignora valores fuera de CONSOLE_MODES). */
export function writeConsoleMode(mode, storage = defaultStorage()) {
  if (!CONSOLE_MODES.includes(mode)) return;
  try {
    storage?.setItem(CONSOLE_MODE_KEY, mode);
  } catch {
    // Storage lleno o bloqueado: la preferencia solo vive en memoria.
  }
}

/** Lee si la consola está ampliada (por defecto, plegada). */
export function readConsoleOpen(storage = defaultStorage()) {
  try {
    return storage?.getItem(CONSOLE_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** Guarda si la consola está ampliada. */
export function writeConsoleOpen(on, storage = defaultStorage()) {
  try {
    storage?.setItem(CONSOLE_OPEN_KEY, on ? '1' : '0');
  } catch {
    // Sin persistencia: solo en memoria.
  }
}

export const PANEL_TAB_KEY = 'pixelcorp.panel.tab';
export const PANEL_TABS = ['office', 'tokens', 'plan'];

/** Pestaña del panel lateral preferida (por defecto, la oficina). */
export function readPanelTab(storage = defaultStorage()) {
  try {
    const value = storage?.getItem(PANEL_TAB_KEY);
    return PANEL_TABS.includes(value) ? value : 'office';
  } catch {
    return 'office';
  }
}

/** Guarda la pestaña del panel (ignora valores fuera de PANEL_TABS). */
export function writePanelTab(tab, storage = defaultStorage()) {
  if (!PANEL_TABS.includes(tab)) return;
  try {
    storage?.setItem(PANEL_TAB_KEY, tab);
  } catch {
    // Sin persistencia: solo en memoria.
  }
}
