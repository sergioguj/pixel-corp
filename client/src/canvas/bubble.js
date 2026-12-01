import { FONT_H, textWidth } from './sprites.js';
import { WIDTH } from './office.js';

// Medidas del bocadillo en píxeles lógicos. Módulo puro: sin OffscreenCanvas ni document.
export const BUBBLE = {
  PAD_X: 1,
  PAD_Y: 1,
  TAIL_ROWS: 2, // filas de colita bajo el cuerpo
  MAX_TEXT_W: 60,
};
const ELLIPSIS = '..';

// Animación de aparición (pop-in): el bocadillo crece en 3 pasos de ~3 frames.
export const POP_MS = 90;

/** Fracción de tamaño del bocadillo a `ageMs` del pop-in (1 cuando ya ha terminado). */
export function popScale(ageMs) {
  if (ageMs < 0 || ageMs >= POP_MS) return 1;
  if (ageMs < POP_MS / 2) return 0.4;
  return 0.7;
}

/**
 * Tamaño de cada píxel de fuente del bocadillo, en píxeles de pantalla.
 * Es ~2/3 de la escala lógica (mínimo 1), así el texto es más pequeño que la rejilla
 * 3×5 lógica pero sigue siendo entero y nítido. A scale 1 coincide con la fuente lógica.
 */
export function glyphPixel(scale = 1) {
  return Math.max(1, Math.floor((scale * 2) / 3));
}

/** Caja del texto en píxeles lógicos (redondeada hacia arriba). */
export function textBox(text, scale = 1) {
  const px = glyphPixel(scale);
  return {
    w: Math.ceil((textWidth(text) * px) / scale),
    h: Math.ceil((FONT_H * px) / scale),
  };
}

/** Quita diacríticos (á→a, ñ→n) y colapsa espacios. */
export function normalizeText(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Recorta el texto para que quepa en `maxW` píxeles lógicos, terminando en "..". */
export function truncateText(text, maxW = BUBBLE.MAX_TEXT_W, scale = 1) {
  const str = String(text);
  if (textBox(str, scale).w <= maxW) return str;
  for (let end = str.length; end > 0; end--) {
    const candidate = str.slice(0, end).trimEnd() + ELLIPSIS;
    if (textBox(candidate, scale).w <= maxW) return candidate;
  }
  return textBox(ELLIPSIS, scale).w <= maxW ? ELLIPSIS : '';
}

/**
 * Texto final del bocadillo: la tarea normalizada y truncada, o el estado si no hay tarea.
 */
export function bubbleText(task, status, maxW = BUBBLE.MAX_TEXT_W, scale = 1) {
  const label = normalizeText(task) || String(status ?? '');
  return truncateText(label, maxW, scale);
}

/**
 * Calcula el rectángulo del bocadillo sobre la cabeza (headX, headY = fila superior del pelo).
 * El rect queda centrado en la cabeza, pero clampeado a [0, canvasW] horizontalmente y a y >= 0.
 * `tailX` es la columna donde nace la colita, también acotada al cuerpo.
 * @returns {{ x, y, w, h, tailX, text }}
 */
export function layoutBubble({ text, headX, headY, canvasW = WIDTH, scale = 1 }) {
  const box = textBox(text, scale);
  const w = box.w + 2 + 2 * BUBBLE.PAD_X;
  const h = box.h + 2 + 2 * BUBBLE.PAD_Y;

  const rawX = Math.round(headX - w / 2);
  const x = Math.min(Math.max(rawX, 0), Math.max(0, canvasW - w));
  // La punta de la colita queda justo encima del pelo (headY - 1).
  const y = Math.max(0, headY - h - BUBBLE.TAIL_ROWS);
  const tailX = Math.min(Math.max(headX, x + 2), x + w - 3);

  return { x, y, w, h, tailX, text };
}
