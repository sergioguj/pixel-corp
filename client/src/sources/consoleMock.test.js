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
  assert.equal(mock.send({ type: 'mode', mode: 'dontAsk' }), false);
  assert.equal(mock.send({ type: 'permission', id: 999, allow: true }), false);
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
