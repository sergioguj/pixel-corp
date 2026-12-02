import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createServer } from '../src/app.js';

const servers = [];
const sockets = [];
after(async () => {
  for (const s of sockets) s.terminate();
  for (const s of servers) await s.close();
});

async function start(opts = {}) {
  const srv = await createServer({ port: 0, ...opts });
  servers.push(srv);
  return srv;
}

const rec = (over = {}) => ({
  agentId: 'dev-alpha#ab12',
  department: 'engineering',
  sessionId: 's1',
  model: 'claude-sonnet',
  input: 10,
  output: 20,
  cacheRead: 30,
  cacheWrite: 40,
  timestamp: 1000,
  ...over,
});

const postUsage = (srv, body) =>
  fetch(`http://localhost:${srv.port}/usage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Conecta y devuelve el snapshot inicial más una función para esperar el siguiente mensaje. */
async function connect(srv) {
  const socket = new WebSocket(`ws://localhost:${srv.port}/ws`);
  sockets.push(socket);
  const queue = [];
  const waiters = [];
  socket.on('message', (d) => {
    const msg = JSON.parse(d.toString());
    const w = waiters.shift();
    w ? w(msg) : queue.push(msg);
  });
  const next = () =>
    queue.length ? Promise.resolve(queue.shift()) : new Promise((r) => waiters.push(r));
  const snapshot = await next();
  return { snapshot, next };
}

test('POST /usage responde 202 y emite {type:usage, record}', async () => {
  const srv = await start();
  const { next } = await connect(srv);
  const res = await postUsage(srv, rec());
  assert.equal(res.status, 202);
  assert.deepEqual(await next(), { type: 'usage', record: rec() });
});

test('un registro con la misma clave sustituye al anterior y aparece en el snapshot', async () => {
  const srv = await start();
  await postUsage(srv, rec());
  await postUsage(srv, rec({ input: 99, timestamp: 2000 }));
  await postUsage(srv, rec({ model: 'claude-haiku' }));
  const { snapshot } = await connect(srv);
  assert.equal(snapshot.type, 'snapshot');
  assert.equal(snapshot.usage.length, 2);
  assert.equal(snapshot.usage.find((r) => r.model === 'claude-sonnet').input, 99);
});

test('payloads inválidos devuelven 400', async () => {
  const srv = await start();
  for (const bad of [
    rec({ department: 'ventas' }),
    rec({ sessionId: '' }),
    rec({ model: undefined }),
    rec({ input: -1 }),
    rec({ output: 1.5 }),
    rec({ cacheRead: '3' }),
    rec({ timestamp: 'x' }),
    [],
  ]) {
    const res = await postUsage(srv, bad);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

test('sin timestamp se rellena con Date.now()', async () => {
  const srv = await start();
  const { timestamp, ...body } = rec();
  const { next } = await connect(srv);
  await postUsage(srv, body);
  const msg = await next();
  assert.equal(typeof msg.record.timestamp, 'number');
});

test('maxUsageRecords expulsa los más antiguos', async () => {
  const srv = await start({ maxUsageRecords: 2 });
  await postUsage(srv, rec({ sessionId: 'a' }));
  await postUsage(srv, rec({ sessionId: 'b' }));
  await postUsage(srv, rec({ sessionId: 'a', input: 5 })); // refresca a
  await postUsage(srv, rec({ sessionId: 'c' })); // expulsa b
  const { snapshot } = await connect(srv);
  assert.deepEqual(snapshot.usage.map((r) => r.sessionId), ['a', 'c']);
});
