import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createServer } from '../src/app.js';
import { validatePlan } from '../src/planContract.js';

let server;
const sockets = [];

before(async () => {
  server = await createServer({ port: 0 });
});

after(async () => {
  for (const s of sockets) s.terminate();
  await server.close();
});

const postPlan = (body) =>
  fetch(`http://localhost:${server.port}/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Abre un WS y devuelve una función next() sobre una cola de mensajes. */
function connect() {
  const socket = new WebSocket(`ws://localhost:${server.port}/ws`);
  sockets.push(socket);
  const queue = [];
  const waiters = [];
  socket.on('message', (d) => {
    const msg = JSON.parse(d.toString());
    const w = waiters.shift();
    w ? w(msg) : queue.push(msg);
  });
  const next = (ms = 1000) =>
    queue.length
      ? Promise.resolve(queue.shift())
      : new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('timeout esperando mensaje WS')), ms);
          waiters.push((m) => {
            clearTimeout(t);
            resolve(m);
          });
        });
  const opened = new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  return { opened, next, queue };
}

const W5 = { usedPercentage: 23.5, resetsAt: 1738425600 };
const W7 = { usedPercentage: 41.2, resetsAt: 1738857600 };

let ws;

test('snapshot inicial con plan null', async () => {
  ws = connect();
  await ws.opened;
  assert.deepEqual(await ws.next(), { type: 'snapshot', agents: [], usage: [], plan: null });
});

test('POST /plan válido -> 202 y broadcast {type:plan}', async () => {
  const res = await postPlan({ fiveHour: W5, sevenDay: W7, timestamp: 1000 });
  assert.equal(res.status, 202);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual(await ws.next(), { type: 'plan', plan: { fiveHour: W5, sevenDay: W7, timestamp: 1000 } });
});

test('un estado más antiguo se ignora (202, sin broadcast)', async () => {
  const res = await postPlan({ fiveHour: { usedPercentage: 99, resetsAt: 1738425600 }, sevenDay: null, timestamp: 500 });
  assert.equal(res.status, 202);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(ws.queue.length, 0);
});

test('una ventana sola y claves extra descartadas; el snapshot trae el último', async () => {
  const res = await postPlan({ fiveHour: { ...W5, extra: 1 }, sevenDay: null, timestamp: 2000, foo: 'x' });
  assert.equal(res.status, 202);
  assert.deepEqual(await ws.next(), { type: 'plan', plan: { fiveHour: W5, sevenDay: null, timestamp: 2000 } });
  const second = connect();
  await second.opened;
  assert.deepEqual(await second.next(), {
    type: 'snapshot',
    agents: [],
    usage: [],
    plan: { fiveHour: W5, sevenDay: null, timestamp: 2000 },
  });
});

test('sin timestamp se rellena con Date.now()', async () => {
  const before = Date.now();
  await postPlan({ fiveHour: W5, sevenDay: null });
  const msg = await ws.next();
  assert.ok(msg.plan.timestamp >= before);
});

test('casos inválidos -> 400 con errors', async () => {
  const bad = [
    {},
    { fiveHour: null, sevenDay: null },
    { fiveHour: { usedPercentage: -1, resetsAt: 1 } },
    { fiveHour: { usedPercentage: 'x', resetsAt: 1 } },
    { fiveHour: { usedPercentage: 1, resetsAt: 0 } },
    { sevenDay: { usedPercentage: 1 } },
    { sevenDay: 'x' },
    { fiveHour: W5, timestamp: 'ayer' },
    [],
  ];
  for (const body of bad) {
    const res = await postPlan(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    const json = await res.json();
    assert.equal(json.ok, false);
    assert.ok(json.errors.length > 0);
  }
});

test('validatePlan rechaza no-objetos y Infinity', () => {
  assert.equal(validatePlan(null).ok, false);
  assert.equal(validatePlan({ fiveHour: { usedPercentage: Infinity, resetsAt: 1 } }).ok, false);
});
