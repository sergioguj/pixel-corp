import { test } from 'node:test';
import assert from 'node:assert/strict';

// Entorno mínimo sin DOM: contexto 2D falso que registra las llamadas de dibujo.
function fakeCtx() {
  const calls = { fillRect: 0, drawImage: 0 };
  return {
    calls,
    fillStyle: '',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    fillRect() { calls.fillRect++; },
    drawImage() { calls.drawImage++; },
    save() {},
    restore() {},
    setTransform() {},
    getContext() { return this; },
  };
}

let frameCb = null;
const realRaf = globalThis.requestAnimationFrame;
const realCaf = globalThis.cancelAnimationFrame;
const realOff = globalThis.OffscreenCanvas;

globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return fakeCtx(); } };
globalThis.requestAnimationFrame = (cb) => { frameCb = cb; return 1; };
globalThis.cancelAnimationFrame = () => { frameCb = null; };

const { startRenderer } = await import('./renderer.js');

test.after(() => {
  globalThis.requestAnimationFrame = realRaf;
  globalThis.cancelAnimationFrame = realCaf;
  globalThis.OffscreenCanvas = realOff;
});

test('el renderer dibuja todos los estados sin errores y con selección', () => {
  const ctx = fakeCtx();
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  let agents = new Map();
  const statuses = ['idle', 'working', 'reviewing', 'done', 'error'];
  const depts = ['pm', 'engineering', 'qa', 'docs'];
  const now = Date.now();
  statuses.forEach((status, i) => {
    agents.set(`${depts[i % 4]}-${i}-ab${i}c`, { department: depts[i % 4], status, task: 'Tarea de prueba', since: now });
  });
  let selected = 'qa-2-ab2c';
  const stop = startRenderer(canvas, () => agents, () => 3, () => selected);

  for (let f = 0; f < 5; f++) frameCb?.(1000 + f * 16);
  assert.ok(ctx.calls.fillRect > 0);
  assert.ok(ctx.calls.drawImage > 0);

  // Transición a done con agente recién cambiado: no debe fallar (confeti + salto).
  agents = new Map(agents);
  agents.set('pm-0-ab0c', { department: 'pm', status: 'done', task: 'Hecho', since: Date.now() });
  selected = null;
  frameCb?.(2000);
  frameCb?.(2016);

  stop();
  assert.equal(frameCb, null);
});

test('el renderer no dibuja mientras document.hidden', () => {
  const ctx = fakeCtx();
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  globalThis.document = { hidden: true };
  try {
    const stop = startRenderer(canvas, () => new Map(), () => 1);
    const before = ctx.calls.fillRect;
    frameCb?.(5000);
    assert.equal(ctx.calls.fillRect, before);
    stop();
  } finally {
    delete globalThis.document;
  }
});

test('temporada navideña forzada: dibuja sin errores, también con reduced-motion', () => {
  const agents = new Map();
  const depts = ['pm', 'engineering', 'qa', 'docs'];
  const statuses = ['working', 'idle', 'done', 'error', 'reviewing'];
  statuses.forEach((status, i) => {
    agents.set(`${depts[i % 4]}-x${i}-ab${i}c`, { department: depts[i % 4], status, task: 'Navidad', since: Date.now() });
  });
  const run = (reduced) => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    if (reduced) {
      globalThis.window = { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) };
    }
    try {
      const stop = startRenderer(canvas, () => agents, () => 2, () => 'qa-x2-ab2c', { season: 'christmas' });
      for (let f = 0; f < 4; f++) frameCb?.(1000 + f * 250);
      stop();
      assert.equal(frameCb, null);
    } finally {
      delete globalThis.window;
    }
    assert.ok(ctx.calls.fillRect > 0);
    assert.ok(ctx.calls.drawImage > 0);
  };
  run(false);
  run(true);
});

test('season: null fuerza la oficina normal aunque sea diciembre', () => {
  const ctx = fakeCtx();
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const stop = startRenderer(canvas, () => new Map(), () => 1, () => null, { season: null });
  frameCb?.(1000);
  stop();
  assert.ok(ctx.calls.fillRect > 0);
});
