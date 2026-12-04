import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParticles } from './particles.js';

const fakeCtx = () => {
  const rects = [];
  return { rects, fillStyle: '', fillRect(x, y, w, h) { rects.push({ x, y, w, h, color: this.fillStyle }); } };
};

test('emit respeta la capacidad máxima', () => {
  const p = createParticles(3);
  for (let i = 0; i < 3; i++) assert.equal(p.emit(0, 0, 0, 0, 0, 1, ['r']), true);
  assert.equal(p.emit(0, 0, 0, 0, 0, 1, ['r']), false);
  assert.equal(p.count, 3);
});

test('update elimina las partículas muertas y compacta el resto', () => {
  const p = createParticles(10);
  p.emit(0, 0, 0, 0, 0, 0.1, ['a']);
  p.emit(5, 5, 0, 0, 0, 1, ['b']);
  p.emit(9, 9, 0, 0, 0, 0.05, ['c']);
  p.update(0.2);
  assert.equal(p.count, 1);
  const ctx = fakeCtx();
  p.draw(ctx);
  assert.equal(ctx.rects.length, 1);
  assert.equal(ctx.rects[0].color, 'b');
});

test('update integra posición y gravedad', () => {
  const p = createParticles(4);
  p.emit(10, 10, 20, 0, 0, 5, ['x']);
  p.update(0.5);
  const ctx = fakeCtx();
  p.draw(ctx);
  assert.equal(ctx.rects[0].x, 20);
  assert.equal(ctx.rects[0].y, 10);
});

test('draw recorre la paleta a lo largo de la vida', () => {
  const p = createParticles(4);
  p.emit(0, 0, 0, 0, 0, 1, ['first', 'mid', 'last']);
  const ctx = fakeCtx();
  p.draw(ctx);
  assert.equal(ctx.rects[0].color, 'first');
  p.update(0.7);
  p.draw(ctx);
  assert.equal(ctx.rects[1].color, 'last');
});

test('clear vacía el sistema', () => {
  const p = createParticles(4);
  p.emit(0, 0, 0, 0, 0, 1, ['x']);
  p.clear();
  assert.equal(p.count, 0);
});
