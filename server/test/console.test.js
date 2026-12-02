import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createServer } from '../src/app.js';
import { createConsoleSession } from '../src/consoleSession.js';

const ORIGIN = 'http://localhost:5173';
const cleanup = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()();
});

/**
 * query FALSO (sin red ni tokens). Por cada prompt de usuario: init (1ª vez), tool_use Bash,
 * texto, y result. Si el texto del prompt empieza por "ask:", pide permiso con canUseTool
 * antes de responder y devuelve el resultado en el texto.
 */
function makeFakeQuery() {
  const calls = { modes: [], interrupts: 0, closes: 0, queries: [] };
  function query({ prompt, options }) {
    calls.queries.push(options);
    let closed = false;
    const it = (async function* () {
      yield { type: 'system', subtype: 'init', session_id: 'sess-1' };
      for await (const m of prompt) {
        const text = m.message.content;
        yield { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'thinking', thinking: 'secreto' }, { type: 'tool_use', name: 'Bash', input: { command: 'ls ' + 'x'.repeat(300) } }] } };
        yield { type: 'assistant', parent_tool_use_id: 'toolu_1', message: { content: [{ type: 'text', text: 'texto de subagente' }, { type: 'tool_use', name: 'Read', input: { file_path: 'a.txt' } }] } };
        let reply = `eco: ${text}`;
        if (text.startsWith('ask:')) {
          const r = await options.canUseTool('Bash', { command: 'npm test' }, { signal: new AbortController().signal });
          reply = `resultado: ${r.behavior}`;
        }
        yield { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: reply }] } };
        yield { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.0123, session_id: 'sess-1' };
      }
      void closed;
    })();
    return Object.assign(it, {
      setPermissionMode: async (m) => { calls.modes.push(m); },
      interrupt: async () => { calls.interrupts++; },
      close: () => { closed = true; calls.closes++; },
    });
  }
  return { query, calls };
}

function collector(ws) {
  const msgs = [];
  const waiters = [];
  ws.on('message', (d) => {
    msgs.push(JSON.parse(d.toString()));
    for (const w of [...waiters]) w();
  });
  return {
    msgs,
    async waitFor(pred, ms = 1500) {
      const t0 = Date.now();
      for (;;) {
        const f = msgs.find(pred);
        if (f) return f;
        if (Date.now() - t0 > ms) throw new Error('timeout; recibido: ' + JSON.stringify(msgs));
        await new Promise((r) => { waiters.push(r); setTimeout(r, 50); });
      }
    },
  };
}

async function start({ enabled = true, fake = makeFakeQuery(), permissionTimeoutMs, origins } = {}) {
  const server = await createServer({
    port: 0,
    consoleEnabled: enabled,
    ...(origins ? { consoleOrigins: origins } : {}),
    consoleFactory: enabled
      ? ({ onMessage }) => createConsoleSession({ query: fake.query, cwd: process.cwd(), onMessage, permissionTimeoutMs })
      : undefined,
  });
  cleanup.push(() => server.close());
  const open = (origin = ORIGIN) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/console`, { headers: origin ? { Origin: origin } : {} });
      cleanup.push(async () => ws.terminate());
      const c = collector(ws);
      ws.once('open', () => resolve({ ws, ...c, send: (o) => ws.send(JSON.stringify(o)) }));
      ws.once('error', reject);
      ws.once('unexpected-response', (_req, res) => reject(Object.assign(new Error('rejected'), { status: res.statusCode })));
    });
  return { server, open, fake };
}

test('prompt -> say(user), tool, say(claude), turnEnd; sin thinking ni texto de subagente', async () => {
  const { open } = await start();
  const c = await open();
  const hello = await c.waitFor((m) => m.type === 'hello');
  assert.deepEqual({ enabled: hello.enabled, mode: hello.mode, busy: hello.busy, sessionId: hello.sessionId, history: hello.history }, { enabled: true, mode: 'manual', busy: false, sessionId: null, history: [] });
  c.send({ type: 'prompt', text: 'hola' });
  await c.waitFor((m) => m.type === 'turnEnd');
  const t = c.msgs.map((m) => m.type);
  assert.deepEqual(c.msgs.find((m) => m.type === 'say' && m.role === 'user'), { type: 'say', role: 'user', text: 'hola' });
  assert.ok(c.msgs.some((m) => m.type === 'say' && m.role === 'claude' && m.text === 'eco: hola'));
  const tool = c.msgs.find((m) => m.type === 'tool' && m.name === 'Bash');
  assert.ok(tool.input.length <= 120 && tool.input.startsWith('ls '));
  assert.ok(c.msgs.some((m) => m.type === 'tool' && m.name === 'Read' && m.input === 'a.txt'));
  assert.ok(!JSON.stringify(c.msgs).includes('secreto'));
  assert.ok(!JSON.stringify(c.msgs).includes('subagente'));
  assert.deepEqual(c.msgs.find((m) => m.type === 'turnEnd'), { type: 'turnEnd', ok: true, costUsd: 0.0123 });
  assert.deepEqual(c.msgs.filter((m) => m.type === 'busy').map((m) => m.busy), [true, false]);
  assert.ok(t.indexOf('busy') < t.indexOf('turnEnd'));
  // Un cliente nuevo recibe el historial y el sessionId.
  const c2 = await open();
  const h2 = await c2.waitFor((m) => m.type === 'hello');
  assert.equal(h2.sessionId, 'sess-1');
  assert.ok(h2.history.some((m) => m.type === 'turnEnd'));
});

test('canUseTool -> ask -> permission allow y deny', async () => {
  const { open } = await start();
  const c = await open();
  for (const allow of [true, false]) {
    const before = c.msgs.length;
    c.send({ type: 'prompt', text: 'ask:x' });
    const ask = await c.waitFor((m, i) => m.type === 'ask' && c.msgs.indexOf(m) >= before);
    assert.equal(ask.tool, 'Bash');
    assert.equal(ask.input, 'npm test');
    assert.ok(ask.id);
    c.send({ type: 'permission', id: ask.id, allow });
    await c.waitFor((m) => m.type === 'askResolved' && m.id === ask.id && m.allow === allow);
    await c.waitFor((m) => m.type === 'say' && m.text === `resultado: ${allow ? 'allow' : 'deny'}` && c.msgs.indexOf(m) >= before);
    await c.waitFor((m) => m.type === 'busy' && m.busy === false && c.msgs.indexOf(m) >= before);
  }
});

test('permiso sin respuesta caduca y se deniega', async () => {
  const { open } = await start({ permissionTimeoutMs: 40 });
  const c = await open();
  c.send({ type: 'prompt', text: 'ask:x' });
  const ask = await c.waitFor((m) => m.type === 'ask');
  await c.waitFor((m) => m.type === 'askResolved' && m.id === ask.id && m.allow === false);
  await c.waitFor((m) => m.type === 'say' && m.text === 'resultado: deny');
});

test('cambio de modo: válido (manual -> default) e inválido', async () => {
  const fake = makeFakeQuery();
  const { open } = await start({ fake });
  const c = await open();
  c.send({ type: 'mode', mode: 'plan' });
  await c.waitFor((m) => m.type === 'mode' && m.mode === 'plan');
  c.send({ type: 'prompt', text: 'hola' }); // abre la query con permissionMode 'plan'
  await c.waitFor((m) => m.type === 'turnEnd');
  assert.equal(fake.calls.queries[0].permissionMode, 'plan');
  c.send({ type: 'mode', mode: 'manual' });
  await c.waitFor((m) => m.type === 'mode' && m.mode === 'manual');
  assert.deepEqual(fake.calls.modes, ['default']);
  for (const bad of ['bypassPermissions', 'dontAsk', 'default', '', 7, undefined]) {
    const n = c.msgs.length;
    c.send({ type: 'mode', mode: bad });
    await c.waitFor((m) => m.type === 'error' && c.msgs.indexOf(m) >= n);
  }
  assert.deepEqual(fake.calls.modes, ['default']);
});

test('interrupt llega a la query mientras está ocupada', async () => {
  const fake = makeFakeQuery();
  const { open } = await start({ fake });
  const c = await open();
  c.send({ type: 'prompt', text: 'ask:x' });
  await c.waitFor((m) => m.type === 'ask');
  c.send({ type: 'interrupt' });
  await c.waitFor(() => fake.calls.interrupts === 1);
  assert.equal(fake.calls.interrupts, 1);
});

test('reset cierra la query, deniega asks pendientes y limpia el historial', async () => {
  const fake = makeFakeQuery();
  const { open } = await start({ fake });
  const c = await open();
  c.send({ type: 'prompt', text: 'ask:x' });
  const ask = await c.waitFor((m) => m.type === 'ask');
  c.send({ type: 'reset' });
  await c.waitFor((m) => m.type === 'askResolved' && m.id === ask.id && m.allow === false);
  await c.waitFor((m) => m.type === 'busy' && m.busy === false);
  assert.equal(fake.calls.closes, 1);
  const c2 = await open();
  const h = await c2.waitFor((m) => m.type === 'hello');
  assert.equal(h.sessionId, null);
  assert.deepEqual(h.history.map((m) => m.type), ['say']);
  // Tras reset se puede volver a hablar (query nueva, sin resume).
  c.send({ type: 'prompt', text: 'otra' });
  await c.waitFor((m) => m.type === 'say' && m.text === 'eco: otra');
  assert.equal(fake.calls.queries.length, 2);
  assert.equal(fake.calls.queries[1].resume, undefined);
});

test('Origin inválido o ausente -> 403', async () => {
  const { open } = await start();
  await assert.rejects(open('http://evil.example'), (e) => e.status === 403);
  await assert.rejects(open(null), (e) => e.status === 403);
  const { open: open2 } = await start({ origins: ['http://localhost:9999'] });
  const c = await open2('http://localhost:9999');
  await c.waitFor((m) => m.type === 'hello');
});

test('consola deshabilitada -> hello enabled:false y comandos rechazados', async () => {
  const { open } = await start({ enabled: false });
  const c = await open();
  const h = await c.waitFor((m) => m.type === 'hello');
  assert.equal(h.enabled, false);
  c.send({ type: 'prompt', text: 'hola' });
  await c.waitFor((m) => m.type === 'error');
  await assert.rejects(open('http://evil.example'), (e) => e.status === 403);
});

test('segundo cliente: solo lectura; al irse el activo, pasa a activo', async () => {
  const { open } = await start();
  const a = await open();
  await a.waitFor((m) => m.type === 'hello');
  const b = await open();
  await b.waitFor((m) => m.type === 'hello');
  b.send({ type: 'prompt', text: 'intruso' });
  const err = await b.waitFor((m) => m.type === 'error');
  assert.match(err.message, /solo lectura/);
  a.send({ type: 'prompt', text: 'hola' });
  await b.waitFor((m) => m.type === 'turnEnd'); // el pasivo recibe el broadcast
  assert.ok(!b.msgs.some((m) => m.type === 'say' && m.text === 'intruso'));
  a.ws.close();
  await new Promise((r) => a.ws.once('close', r));
  await new Promise((r) => setTimeout(r, 100));
  b.send({ type: 'prompt', text: 'ahora yo' });
  await b.waitFor((m) => m.type === 'say' && m.text === 'eco: ahora yo');
});

test('hello lleva role por cliente; el promovido recibe role active', async () => {
  const { open } = await start();
  const a = await open();
  assert.equal((await a.waitFor((m) => m.type === 'hello')).role, 'active');
  const b = await open();
  assert.equal((await b.waitFor((m) => m.type === 'hello')).role, 'readonly');
  b.send({ type: 'prompt', text: 'x' });
  await b.waitFor((m) => m.type === 'error');
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!a.msgs.some((m) => m.type === 'error'), 'el error de solo lectura no se difunde');
  a.ws.close();
  await b.waitFor((m) => m.type === 'role' && m.role === 'active');
});

test('los error no entran en el historial de hello', async () => {
  const { open } = await start();
  const a = await open();
  await a.waitFor((m) => m.type === 'hello');
  a.send({ type: 'mode', mode: 'dontAsk' });
  await a.waitFor((m) => m.type === 'error');
  const b = await open();
  const h = await b.waitFor((m) => m.type === 'hello');
  assert.ok(!h.history.some((m) => m.type === 'error'));
});

test('mensaje > 64 KB cierra la conexión', async () => {
  const { open } = await start();
  const a = await open();
  await a.waitFor((m) => m.type === 'hello');
  const closed = new Promise((r) => a.ws.once('close', (code) => r(code)));
  a.ws.send(JSON.stringify({ type: 'prompt', text: 'x'.repeat(70 * 1024) }));
  assert.equal(await closed, 1009);
});
