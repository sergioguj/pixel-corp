import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConsoleMock } from './consoleMock.js';

/** Recoge mensajes y resuelve cuando llega uno que cumple `predicate` (o falla por tiempo). */
function collector() {
  const messages = [];
  const waiters = [];
  const onMessage = (msg) => {
    messages.push(msg);
    for (const w of [...waiters]) {
      if (w.predicate(msg)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(msg);
      }
    }
  };
  const waitFor = (predicate, ms = 5000) => new Promise((resolve, reject) => {
    const found = messages.find(predicate);
    if (found) return resolve(found);
    const timer = setTimeout(() => reject(new Error('timeout esperando mensaje')), ms);
    waiters.push({ predicate, resolve: (m) => { clearTimeout(timer); resolve(m); } });
  });
  return { messages, onMessage, waitFor };
}

test('mock: hello al conectar y turno de prompt sin permisos en modo auto', async () => {
  const c = collector();
  let connected = false;
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: (v) => { connected = v; }, mode: 'auto' });
  const hello = await c.waitFor((m) => m.type === 'hello');
  assert.equal(connected, true);
  assert.equal(hello.enabled, true);
  assert.equal(hello.mode, 'auto');

  assert.equal(mock.send({ type: 'prompt', text: 'hola' }), true);
  const end = await c.waitFor((m) => m.type === 'turnEnd');
  assert.equal(end.ok, true);
  assert.ok(c.messages.some((m) => m.type === 'tool' && m.name === 'Read'));
  assert.ok(c.messages.some((m) => m.type === 'say' && m.role === 'claude'));
  mock.close();
});

test('mock: Bash pide permiso en modo manual y se puede denegar', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'manual' });
  await c.waitFor((m) => m.type === 'hello');
  mock.send({ type: 'prompt', text: 'ejecuta los tests' });
  const ask = await c.waitFor((m) => m.type === 'ask');
  assert.equal(ask.tool, 'Bash');
  assert.equal(mock.send({ type: 'permission', id: ask.id, allow: false }), true);
  const resolved = await c.waitFor((m) => m.type === 'askResolved');
  assert.equal(resolved.allow, false);
  await c.waitFor((m) => m.type === 'turnEnd');
  assert.equal(c.messages.some((m) => m.type === 'tool' && m.name === 'Bash'), false);
  mock.close();
});

test('mock: cambio de modo y permiso con id desconocido se rechaza', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'manual' });
  await c.waitFor((m) => m.type === 'hello');
  assert.equal(mock.send({ type: 'mode', mode: 'plan' }), true);
  assert.deepEqual(c.messages.at(-1), { type: 'mode', mode: 'plan' });
  assert.equal(mock.send({ type: 'permission', id: 999, allow: true }), false);
  mock.close();
});

test('mock: un modo inválido recibe eco con el modo real y un error (como el servidor)', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'acceptEdits' });
  await c.waitFor((m) => m.type === 'hello');
  assert.equal(mock.send({ type: 'mode', mode: 'plan' }), true);
  assert.equal(mock.send({ type: 'mode', mode: 'dontAsk' }), true);
  const echoes = c.messages.filter((m) => m.type === 'mode');
  assert.deepEqual(echoes.at(-1), { type: 'mode', mode: 'plan' });
  const errors = c.messages.filter((m) => m.type === 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /dontAsk/);
  mock.close();
});

test('mock: interrupt corta el turno en curso', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'auto' });
  await c.waitFor((m) => m.type === 'hello');
  mock.send({ type: 'prompt', text: 'hola' });
  await c.waitFor((m) => m.type === 'busy' && m.busy === true);
  mock.send({ type: 'interrupt' });
  const end = await c.waitFor((m) => m.type === 'turnEnd');
  assert.equal(end.ok, false);
  assert.equal(c.messages.filter((m) => m.type === 'say' && m.role === 'claude').length, 0);
  mock.close();
});

test('mock: la respuesta de CLAUDE llega en streaming: sayStart, deltas y say final con el mismo id', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'auto' });
  await c.waitFor((m) => m.type === 'hello');
  mock.send({ type: 'prompt', text: 'hola' });
  await c.waitFor((m) => m.type === 'turnEnd');
  const start = c.messages.find((m) => m.type === 'sayStart');
  const deltas = c.messages.filter((m) => m.type === 'sayDelta' && m.id === start.id);
  const final = c.messages.find((m) => m.type === 'say' && m.role === 'claude');
  assert.ok(deltas.length > 1);
  assert.equal(final.id, start.id);
  assert.equal(deltas.map((d) => d.text).join(''), final.text);
  // Los fragmentos y el final llegan antes del turnEnd y las herramientas varias veces por turno.
  assert.ok(c.messages.indexOf(final) < c.messages.findIndex((m) => m.type === 'turnEnd'));
  assert.equal(c.messages.filter((m) => m.type === 'tool').length, 3);
  // El historial solo guarda lo final: sayStart/sayDelta no entran en hello.
  mock.close();
});

test('mock: una pregunta se responde con answer y el turno sigue con el resumen', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'auto' });
  await c.waitFor((m) => m.type === 'hello');
  mock.send({ type: 'prompt', text: 'hazme una pregunta' });
  const q = await c.waitFor((m) => m.type === 'question');
  assert.equal(q.questions.length, 2);
  assert.equal(q.questions[1].multiSelect, true);
  assert.equal(mock.send({ type: 'answer', id: q.id, answers: { [q.questions[0].question]: 'Solo App.jsx' } }), true);
  const end = await c.waitFor((m) => m.type === 'turnEnd');
  assert.equal(end.ok, true);
  assert.ok(c.messages.some((m) => m.type === 'askResolved' && m.id === q.id));
  mock.close();
});

test('mock: cancelar una pregunta con permission allow:false cierra el turno', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'auto' });
  await c.waitFor((m) => m.type === 'hello');
  mock.send({ type: 'prompt', text: 'pregunta algo' });
  const q = await c.waitFor((m) => m.type === 'question');
  assert.equal(mock.send({ type: 'permission', id: q.id, allow: false }), true);
  await c.waitFor((m) => m.type === 'turnEnd');
  mock.close();
});

test('mock: planReview aprobado con modo y compact baja la memoria', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'manual' });
  await c.waitFor((m) => m.type === 'hello');
  mock.send({ type: 'prompt', text: 'muéstrame un plan' });
  const plan = await c.waitFor((m) => m.type === 'planReview');
  assert.ok(plan.plan.length > 0);
  mock.send({ type: 'planDecision', id: plan.id, approve: true, mode: 'acceptEdits' });
  await c.waitFor((m) => m.type === 'turnEnd');
  assert.ok(c.messages.some((m) => m.type === 'mode' && m.mode === 'acceptEdits'));

  const before = c.messages.filter((m) => m.type === 'context').at(-1).usedTokens;
  assert.equal(mock.send({ type: 'compact' }), true);
  await c.waitFor((m) => m.type === 'turnEnd' && c.messages.filter((x) => x.type === 'turnEnd').length === 2);
  const after = c.messages.filter((m) => m.type === 'context').at(-1).usedTokens;
  assert.ok(after < before);
  assert.ok(c.messages.some((m) => m.type === 'say' && m.role === 'system'));
  mock.close();
});

test('mock: la memoria cruza el 70 % tras varios turnos', async () => {
  const c = collector();
  const mock = createConsoleMock({ onMessage: c.onMessage, onStatus: () => {}, mode: 'auto' });
  await c.waitFor((m) => m.type === 'hello');
  for (let i = 0; i < 3; i++) {
    mock.send({ type: 'prompt', text: `turno ${i}` });
    const target = i + 1;
    await c.waitFor((m) => m.type === 'turnEnd' && c.messages.filter((x) => x.type === 'turnEnd').length >= target);
  }
  const last = c.messages.filter((m) => m.type === 'context').at(-1);
  assert.ok(last.usedTokens / last.maxTokens > 0.7);
  mock.close();
});
