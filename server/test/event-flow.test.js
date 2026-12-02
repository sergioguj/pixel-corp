import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createServer } from '../src/app.js';

let server;
let baseUrl;
let wsUrl;
const sockets = [];

before(async () => {
  server = await createServer({ port: 0 });
  baseUrl = `http://localhost:${server.port}`;
  wsUrl = `ws://localhost:${server.port}/ws`;
});

after(async () => {
  for (const s of sockets) s.terminate();
  await server.close();
});

/** Abre un cliente WS que acumula mensajes en una cola. */
function connect() {
  const socket = new WebSocket(wsUrl);
  sockets.push(socket);
  const queue = [];
  const waiters = [];
  socket.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    const waiter = waiters.shift();
    waiter ? waiter(msg) : queue.push(msg);
  });
  const next = (timeoutMs = 1000) =>
    queue.length > 0
      ? Promise.resolve(queue.shift())
      : new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            waiters.splice(waiters.indexOf(onMsg), 1);
            reject(new Error('timeout esperando mensaje WS'));
          }, timeoutMs);
          const onMsg = (msg) => {
            clearTimeout(timer);
            resolve(msg);
          };
          waiters.push(onMsg);
        });
  const opened = new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  return { socket, next, queue, opened };
}

function postEvent(body) {
  return fetch(`${baseUrl}/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const validEvent = {
  agentId: 'dev-agent-1',
  department: 'engineering',
  status: 'working',
  task: 'Implementar endpoint',
  timestamp: 1733000000000,
};

let first;

test('al conectar se recibe un snapshot vacío', async () => {
  first = connect();
  await first.opened;
  const msg = await first.next();
  assert.deepEqual(msg, { type: 'snapshot', agents: [], usage: [], plan: null });
});

test('POST /event válido -> 202 y broadcast exacto por WebSocket', async () => {
  const res = await postEvent(validEvent);
  assert.equal(res.status, 202);
  assert.deepEqual(await res.json(), { ok: true });

  const msg = await first.next();
  assert.deepEqual(msg, validEvent);
});

test('POST /event sin timestamp -> se rellena con Date.now()', async () => {
  const { timestamp, ...noTs } = validEvent;
  const before = Date.now();
  const res = await postEvent({ ...noTs, agentId: 'qa-agent-1', department: 'qa', status: 'reviewing' });
  assert.equal(res.status, 202);

  const msg = await first.next();
  assert.equal(msg.agentId, 'qa-agent-1');
  assert.ok(msg.timestamp >= before && msg.timestamp <= Date.now());
});

test('POST /event inválido -> 400 y no se emite nada', async () => {
  const res = await postEvent({ ...validEvent, department: 'hr' });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.ok(body.errors.some((e) => e.includes('department')));

  await assert.rejects(first.next(200), /timeout/);
});

test('JSON malformado -> 400', async () => {
  const res = await fetch(`${baseUrl}/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{ no es json',
  });
  assert.equal(res.status, 400);
});

test('un cliente nuevo recibe snapshot con el último estado de cada agente', async () => {
  const second = connect();
  await second.opened;
  const msg = await second.next();
  assert.equal(msg.type, 'snapshot');
  const ids = msg.agents.map((a) => a.agentId).sort();
  assert.deepEqual(ids, ['dev-agent-1', 'qa-agent-1']);
  assert.deepEqual(
    msg.agents.find((a) => a.agentId === 'dev-agent-1'),
    validEvent,
  );
});

test('GET /health informa de los clientes conectados', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, clients: 2 });
});

function prunerHarness(srv) {
  const post = (agentId, department, status) =>
    fetch(`http://localhost:${srv.port}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentId, department, status, task: 't', timestamp: 1 }),
    });
  const snapshotIds = () =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      ws.once('message', (d) => {
        ws.terminate();
        resolve(JSON.parse(d.toString()).agents.map((a) => a.agentId).sort());
      });
      ws.once('error', reject);
    });
  return { post, snapshotIds };
}

test('poda: agentes fantasma en working/reviewing/error caducan por agentStaleMs; pm nunca', async () => {
  const srv = await createServer({ port: 0, agentTtlMs: 1000, agentStaleMs: 80 });
  const { post, snapshotIds } = prunerHarness(srv);
  try {
    await post('dev-alpha#aaaa', 'engineering', 'working');
    await post('qa-1#bbbb', 'qa', 'reviewing');
    await post('docs-1#cccc', 'docs', 'error');
    await post('pm-main', 'pm', 'working');
    assert.equal((await snapshotIds()).length, 4);
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(await snapshotIds(), ['pm-main']);
  } finally {
    await srv.close();
  }
});

test('poda: elimina done/idle caducados; conserva pm y agentes activos', async () => {
  const srv = await createServer({ port: 0, agentTtlMs: 80 });
  const url = `http://localhost:${srv.port}/event`;
  const post = (agentId, department, status) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // timestamp antiguo: la poda debe usar la hora de recepción del servidor
      body: JSON.stringify({ agentId, department, status, task: 't', timestamp: 1 }),
    });
  const snapshotIds = () =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${srv.port}/ws`);
      ws.once('message', (d) => {
        ws.terminate();
        resolve(JSON.parse(d.toString()).agents.map((a) => a.agentId).sort());
      });
      ws.once('error', reject);
    });
  try {
    await post('dev-alpha-aaaa', 'engineering', 'done');
    await post('qa-1-bbbb', 'qa', 'idle');
    await post('dev-beta-cccc', 'engineering', 'working');
    await post('docs-1-dddd', 'docs', 'error');
    await post('pm-main', 'pm', 'idle');
    assert.equal((await snapshotIds()).length, 5); // aún dentro del TTL
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(await snapshotIds(), ['dev-beta-cccc', 'docs-1-dddd', 'pm-main']);
  } finally {
    await srv.close();
  }
});
