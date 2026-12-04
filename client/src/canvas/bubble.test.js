import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeText, truncateText, bubbleText, layoutBubble, glyphPixel, textBox, BUBBLE, popScale, POP_MS,
} from './bubble.js';
import { textWidth, FONT_H } from './sprites.js';
import { WIDTH } from './office.js';

test('normalizeText quita acentos y ñ, y colapsa espacios', () => {
  assert.equal(normalizeText('  Revisión   ñandú  '), 'Revision nandu');
  assert.equal(normalizeText('Diseño de API para módulo'), 'Diseno de API para modulo');
  assert.equal(normalizeText(undefined), '');
});

test('glyphPixel: 1 a escala 1-2, ~2/3 de la escala a partir de 3', () => {
  assert.equal(glyphPixel(1), 1);
  assert.equal(glyphPixel(2), 1);
  assert.equal(glyphPixel(3), 2);
  assert.equal(glyphPixel(4), 2);
  assert.equal(glyphPixel(5), 3);
});

test('textBox en escala 1 coincide con la fuente lógica', () => {
  assert.deepEqual(textBox('ABC', 1), { w: textWidth('ABC'), h: FONT_H });
});

test('textBox a escala 3 es más pequeño en píxeles lógicos y cabe en la pantalla', () => {
  const box = textBox('ABCDEF', 3);
  // Cada píxel de fuente ocupa 2 px de pantalla: 6 glifos = 23 * 2 = 46 px de pantalla.
  assert.equal(box.w, Math.ceil((textWidth('ABCDEF') * 2) / 3));
  assert.equal(box.h, Math.ceil((FONT_H * 2) / 3));
  assert.ok(box.w < textWidth('ABCDEF'));
});

test('truncateText no toca textos que caben', () => {
  assert.equal(truncateText('ABC', 20), 'ABC');
  const exact = 'A'.repeat(5); // 5 glifos = 19 px
  assert.equal(truncateText(exact, textWidth(exact)), exact);
});

test('truncateText recorta y termina en ".." dentro del ancho máximo', () => {
  const out = truncateText('IMPLEMENTANDO ENDPOINT DE LOGIN', 30);
  assert.equal(out, 'IMPLE..');
  assert.ok(textWidth(out) <= 30, `ancho ${textWidth(out)}`);
});

test('truncateText con ancho insuficiente devuelve lo que quepa', () => {
  assert.equal(truncateText('ABCDEF', 7), '..');
  assert.equal(truncateText('ABCDEF', 3), '');
});

test('a escala 3 caben más letras antes de truncar', () => {
  const long = 'x'.repeat(100);
  const at1 = bubbleText(long, 'working', BUBBLE.MAX_TEXT_W, 1);
  const at3 = bubbleText(long, 'working', BUBBLE.MAX_TEXT_W, 3);
  assert.ok(at3.length > at1.length, `${at3.length} vs ${at1.length}`);
  assert.ok(textBox(at3, 3).w <= BUBBLE.MAX_TEXT_W);
  assert.ok(at3.endsWith('..'));
});

test('bubbleText usa la tarea normalizada o el estado si está vacía', () => {
  assert.equal(bubbleText('Revisión de PR', 'reviewing'), 'Revision de PR');
  assert.equal(bubbleText('   ', 'working'), 'working');
  const long = bubbleText('x'.repeat(100), 'working');
  assert.ok(textWidth(long) <= BUBBLE.MAX_TEXT_W);
  assert.ok(long.endsWith('..'));
});

test('layoutBubble centra el bocadillo sobre la cabeza', () => {
  const r = layoutBubble({ text: 'AB', headX: 160, headY: 50 });
  // w = texto (7) + borde (2) + 2*PAD_X
  assert.equal(r.w, 7 + 2 + 2 * BUBBLE.PAD_X);
  assert.equal(r.x, Math.round(160 - r.w / 2));
  // h = alto de texto (5) + borde (2) + 2*PAD_Y
  assert.equal(r.h, FONT_H + 2 + 2 * BUBBLE.PAD_Y);
  // La punta queda justo sobre el pelo: y = headY - h - TAIL_ROWS
  assert.equal(r.y, 50 - r.h - BUBBLE.TAIL_ROWS);
  assert.equal(r.tailX, 160);
});

test('layoutBubble a escala 3 es más compacto y el texto cabe en el cuerpo', () => {
  const text = 'REVISION DE PR';
  const r = layoutBubble({ text, headX: 160, headY: 50, scale: 3 });
  const textScreenW = textWidth(text) * glyphPixel(3);
  // El texto en pantalla debe caber dentro del interior del bocadillo (en píxeles de pantalla).
  assert.ok(textScreenW <= (r.w - 2 - 2 * BUBBLE.PAD_X) * 3);
  const textScreenH = FONT_H * glyphPixel(3);
  assert.ok(textScreenH <= (r.h - 2 - 2 * BUBBLE.PAD_Y) * 3);
});

test('layoutBubble no se sale por la izquierda ni por la derecha', () => {
  const left = layoutBubble({ text: 'HOLA', headX: 2, headY: 40 });
  assert.equal(left.x, 0);
  assert.ok(left.tailX >= left.x + 2 && left.tailX <= left.x + left.w - 3);

  const right = layoutBubble({ text: 'HOLA', headX: WIDTH - 2, headY: 40 });
  assert.equal(right.x + right.w, WIDTH);
  assert.ok(right.tailX >= right.x + 2 && right.tailX <= right.x + right.w - 3);
});

test('layoutBubble no queda por encima de y=0', () => {
  const r = layoutBubble({ text: 'HOLA', headX: 100, headY: 4 });
  assert.equal(r.y, 0);
});

test('layoutBubble ancho máximo cabe en el canvas', () => {
  const text = bubbleText('z'.repeat(200), 'working', BUBBLE.MAX_TEXT_W, 3);
  const r = layoutBubble({ text, headX: 0, headY: 30, scale: 3 });
  assert.ok(r.w <= WIDTH);
  assert.equal(r.x, 0);
});

test('popScale crece en tres pasos hasta el tamaño completo', () => {
  assert.equal(popScale(0), 0.4);
  assert.equal(popScale(POP_MS / 2 + 1), 0.7);
  assert.equal(popScale(POP_MS), 1);
  assert.equal(popScale(-5), 1);
});
