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
    translate() {},
    scale() {},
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
const { LOUNGE_SPOTS } = await import('./lounge.js');
const { seatPosition } = await import('./office.js');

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

// Reloj simulado: el renderer usa Date.now() para el estado (sala, puesto, celebración).
function withClock(start, fn) {
  let clock = start;
  const realNow = Date.now;
  Date.now = () => clock;
  try {
    return fn((ms) => { clock += ms; return clock; });
  } finally {
    Date.now = realNow;
  }
}

const reducedWindow = () => {
  globalThis.window = { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) };
};

test('agente nuevo con evento reciente aparece en la sala y camina a su puesto', () => {
  withClock(1_000_000, (advance) => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    const agents = new Map([['dev-beta#a1b2', { department: 'engineering', status: 'working', task: 'Tarea', since: Date.now(), ts: Date.now() }]]);
    const positions = new Map();
    const stop = startRenderer(canvas, () => agents, () => 1, () => null, { season: null, positions });
    let t = 1000;
    frameCb?.(t);
    assert.equal(positions.get('dev-beta#a1b2').place, 'walking');
    for (let f = 0; f < 400 && positions.get('dev-beta#a1b2').place === 'walking'; f++) {
      t += 50;
      advance(50);
      frameCb?.(t);
    }
    const p = positions.get('dev-beta#a1b2');
    const seat = seatPosition('engineering', 0);
    assert.equal(p.place, 'desk');
    assert.deepEqual([p.x, p.y], [seat.x, seat.y]);
    stop();
  });
});

test('agente idle aparece directamente en un punto de la sala', () => {
  withClock(2_000_000, () => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    const agents = new Map([['qa-1', { department: 'qa', status: 'idle', task: 'Esperando', since: Date.now(), ts: Date.now() }]]);
    const positions = new Map();
    const stop = startRenderer(canvas, () => agents, () => 1, () => null, { season: null, positions });
    frameCb?.(1000);
    const p = positions.get('qa-1');
    assert.equal(p.place, 'lounge');
    assert.ok(LOUNGE_SPOTS.some((s) => s.x === p.x && s.y === p.y), 'en un punto de la sala');
    stop();
  });
});

test('snapshot antiguo (> 5 s) se coloca en el puesto sin caminar', () => {
  withClock(3_000_000, () => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    const old = Date.now() - 60_000;
    const agents = new Map([['docs-1', { department: 'docs', status: 'working', task: 'Doc', since: old, ts: old }]]);
    const positions = new Map();
    const stop = startRenderer(canvas, () => agents, () => 1, () => null, { season: null, positions });
    frameCb?.(1000);
    const seat = seatPosition('docs', 0);
    assert.equal(positions.get('docs-1').place, 'desk');
    assert.deepEqual([positions.get('docs-1').x, positions.get('docs-1').y], [seat.x, seat.y]);
    stop();
  });
});

test('prefers-reduced-motion: sin caminatas, el agente se coloca directamente', () => {
  reducedWindow();
  try {
    withClock(4_000_000, () => {
      const ctx = fakeCtx();
      const canvas = { width: 0, height: 0, getContext: () => ctx };
      const agents = new Map([['dev-alpha#c3d4', { department: 'engineering', status: 'working', task: 'Tarea', since: Date.now(), ts: Date.now() }]]);
      const positions = new Map();
      const stop = startRenderer(canvas, () => agents, () => 1, () => null, { season: null, positions });
      frameCb?.(1000);
      assert.equal(positions.get('dev-alpha#c3d4').place, 'desk');
      stop();
    });
  } finally {
    delete globalThis.window;
  }
});

test('un agente que pasa de sala a trabajo camina y al llegar queda en el puesto; el puesto vacío no falla', () => {
  withClock(5_000_000, (advance) => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    let agents = new Map([['dev-beta#e5f6', { department: 'engineering', status: 'idle', task: 'Esperando', since: Date.now(), ts: Date.now() }]]);
    const positions = new Map();
    const stop = startRenderer(canvas, () => agents, () => 2, () => 'dev-beta#e5f6', { season: null, positions });
    let t = 1000;
    frameCb?.(t);
    assert.equal(positions.get('dev-beta#e5f6').place, 'lounge');
    agents = new Map([['dev-beta#e5f6', { department: 'engineering', status: 'working', task: 'Vuelve', since: Date.now(), ts: Date.now() }]]);
    for (let f = 0; f < 400 && positions.get('dev-beta#e5f6').place !== 'desk'; f++) {
      t += 50;
      advance(50);
      frameCb?.(t);
      if (f === 0) assert.equal(positions.get('dev-beta#e5f6').place, 'walking');
    }
    assert.equal(positions.get('dev-beta#e5f6').place, 'desk');
    stop();
  });
});

test('un agente que deja de estar en la lista desaparece de positions y libera su punto', () => {
  withClock(6_000_000, () => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    let agents = new Map([
      ['qa-1', { department: 'qa', status: 'idle', task: 'a', since: Date.now(), ts: Date.now() }],
      ['docs-1', { department: 'docs', status: 'idle', task: 'b', since: Date.now(), ts: Date.now() }],
    ]);
    const positions = new Map();
    const stop = startRenderer(canvas, () => agents, () => 1, () => null, { season: null, positions });
    frameCb?.(1000);
    assert.equal(positions.size, 2);
    const docsSpot = { x: positions.get('docs-1').x, y: positions.get('docs-1').y };
    agents = new Map([['docs-1', agents.get('docs-1')]]);
    frameCb?.(1016);
    assert.equal(positions.has('qa-1'), false);
    assert.equal(positions.get('docs-1').x, docsSpot.x);
    stop();
  });
});

test('la sala desborda con +N: más agentes ociosos que puntos, el resto se queda en su puesto', () => {
  withClock(7_000_000, () => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    const agents = new Map();
    for (let i = 0; i < 11; i++) {
      const dept = i < 4 ? 'qa' : i < 8 ? 'docs' : 'engineering';
      agents.set(`${dept}-1#${i}x`, { department: dept, status: 'idle', task: 'z', since: Date.now(), ts: Date.now() });
    }
    const positions = new Map();
    const stop = startRenderer(canvas, () => agents, () => 1, () => null, { season: null, positions });
    frameCb?.(1000);
    frameCb?.(1016);
    const places = [...positions.values()].map((p) => p.place);
    assert.equal(places.filter((p) => p === 'lounge').length, LOUNGE_SPOTS.length);
    assert.equal(places.filter((p) => p === 'desk').length, 1);
    stop();
  });
});

// ---------- Bocadillo de speech (CLAUDE) y celebración de turno ----------

const { WIDTH } = await import('./office.js');
const { BUBBLE: BUBBLE_CFG } = await import('./bubble.js');

const CLAUDE_ID = 'pm-main#a1b2';
const claudeAgents = (status, task = 'Tarea de CLAUDE') => new Map([
  [CLAUDE_ID, { department: 'pm', status, task, since: Date.now(), ts: Date.now() }],
]);

test('getSpeech con texto: el bocadillo de CLAUDE muestra el texto en sala y al caminar hasta el puesto', () => {
  withClock(9_000_000, (advance) => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    let agents = claudeAgents('idle');
    const positions = new Map();
    const speech = { text: 'Hola, equipo', turnEndAt: null };
    const stop = startRenderer(canvas, () => agents, () => 1, () => null, { season: null, positions, getSpeech: () => speech });
    let t = 1000;
    frameCb?.(t);
    let p = positions.get(CLAUDE_ID);
    assert.equal(p.place, 'lounge');
    assert.equal(p.speech.text, 'Hola, equipo');
    assert.ok(p.speech.x >= 0 && p.speech.x + p.speech.w <= WIDTH, 'dentro del ancho del canvas');

    // Pasa a trabajar: camina al puesto y el bocadillo sigue a su posición real con el mismo texto.
    agents = claudeAgents('working');
    t += 16; advance(16); frameCb?.(t);
    assert.equal(positions.get(CLAUDE_ID).place, 'walking');
    assert.equal(positions.get(CLAUDE_ID).speech.text, 'Hola, equipo');
    for (let f = 0; f < 400 && positions.get(CLAUDE_ID).place !== 'desk'; f++) {
      t += 50; advance(50); frameCb?.(t);
    }
    p = positions.get(CLAUDE_ID);
    assert.equal(p.place, 'desk');
    assert.equal(p.speech.text, 'Hola, equipo', 'sustituye al texto de la tarea');
    stop();
  });
});

test('getSpeech: el texto largo se trunca con ".." y el bocadillo no supera el ancho máximo', () => {
  withClock(9_500_000, () => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    const positions = new Map();
    const stop = startRenderer(canvas, () => claudeAgents('idle'), () => 1, () => null, {
      season: null, positions, getSpeech: () => ({ text: 'M'.repeat(60), turnEndAt: null }),
    });
    frameCb?.(1000);
    const { speech } = positions.get(CLAUDE_ID);
    assert.ok(speech.text.endsWith('..'));
    assert.ok(speech.w <= BUBBLE_CFG.MAX_TEXT_W + 2 + 2 * BUBBLE_CFG.PAD_X);
    stop();
  });
});

test('sin getSpeech o con text null, CLAUDE no tiene bocadillo de speech', () => {
  withClock(9_800_000, () => {
    for (const getSpeech of [undefined, () => null, () => ({ text: null, turnEndAt: null })]) {
      const ctx = fakeCtx();
      const canvas = { width: 0, height: 0, getContext: () => ctx };
      const positions = new Map();
      const options = { season: null, positions };
      if (getSpeech) options.getSpeech = getSpeech;
      const stop = startRenderer(canvas, () => claudeAgents('working'), () => 1, () => null, options);
      frameCb?.(1000);
      assert.equal(positions.get(CLAUDE_ID).speech, null);
      stop();
    }
  });
});

test('speech de otro agente pm (no CLAUDE) no se muestra', () => {
  withClock(9_900_000, () => {
    const ctx = fakeCtx();
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    const agents = new Map([
      [CLAUDE_ID, { department: 'pm', status: 'idle', task: 'a', since: Date.now(), ts: Date.now() }],
      ['pm-main#zz99', { department: 'pm', status: 'idle', task: 'b', since: Date.now(), ts: Date.now() }],
    ]);
    const positions = new Map();
    const stop = startRenderer(canvas, () => agents, () => 1, () => null, {
      season: null, positions, getSpeech: () => ({ text: 'Hola', turnEndAt: null }),
    });
    frameCb?.(1000);
    // Sin puesto (overflow) no aparece en positions; si aparece, no debe tener speech.
    assert.equal(positions.get('pm-main#zz99')?.speech ?? null, null);
    assert.equal(positions.get(CLAUDE_ID).speech.text, 'Hola');
    stop();
  });
});

/**
 * Dibujos (fillRect y drawImage) de CLAUDE en un turno: el fotograma en que llega turnEndAt
 * (`turnAge` ms de antigüedad; null = sin turno) y 2.1 s después.
 */
function turnDraws({ reduced, turnAge }) {
  return withClock(10_000_000, (advance) => {
    if (reduced) reducedWindow();
    try {
      const ctx = fakeCtx();
      const canvas = { width: 0, height: 0, getContext: () => ctx };
      const counts = () => ({ fill: ctx.calls.fillRect, img: ctx.calls.drawImage });
      let speech = { text: null, turnEndAt: null };
      const stop = startRenderer(canvas, () => claudeAgents('idle'), () => 1, () => null, {
        season: null, getSpeech: () => speech,
      });
      frameCb?.(1000);
      advance(16);
      if (turnAge !== null) speech = { text: null, turnEndAt: Date.now() - turnAge };
      const a = counts();
      frameCb?.(1016);
      const b = counts();
      advance(2100);
      const c0 = counts();
      frameCb?.(3116);
      const c = counts();
      stop();
      return {
        turn: { fill: b.fill - a.fill, img: b.img - a.img },
        later: { fill: c.fill - c0.fill, img: c.img - c0.img },
      };
    } finally {
      if (reduced) delete globalThis.window;
    }
  });
}

test('turno recién terminado: CLAUDE suelta 36 partículas de confeti y muestra ✔ ~2 s', () => {
  const control = turnDraws({ reduced: false, turnAge: null });
  const done = turnDraws({ reduced: false, turnAge: 0 });
  assert.equal(done.turn.fill - control.turn.fill, 36, 'una ráfaga de confeti');
  assert.equal(done.turn.img - control.turn.img, 1, 'icono ✔ sobre la cabeza');
  assert.equal(done.later.img, control.later.img, 'el ✔ desaparece tras 2 s');
});

test('turno recién terminado con reduced-motion: solo ✔, sin confeti', () => {
  const control = turnDraws({ reduced: true, turnAge: null });
  const done = turnDraws({ reduced: true, turnAge: 0 });
  assert.equal(done.turn.fill - control.turn.fill, 0, 'sin confeti');
  assert.equal(done.turn.img - control.turn.img, 1, 'el ✔ sigue');
});

test('turno antiguo (> 1.5 s) no celebra', () => {
  const control = turnDraws({ reduced: false, turnAge: null });
  const old = turnDraws({ reduced: false, turnAge: 5000 });
  assert.equal(old.turn.fill, control.turn.fill);
  assert.equal(old.turn.img, control.turn.img);
});
