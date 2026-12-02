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

// --- streaming de texto ---
const se = (event, parent = null) => ({ type: 'stream_event', event, parent_tool_use_id: parent, uuid: 'u', session_id: 'sess-1' });
const startEv = (index) => se({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } });
const deltaEv = (index, text, parent = null) => se({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } }, parent);
const stopEv = (index) => se({ type: 'content_block_stop', index });
const assistant = (text, parent = null) => ({ type: 'assistant', parent_tool_use_id: parent, message: { content: [{ type: 'text', text }] } });

function scriptedFake(script) {
  return {
    query({ prompt }) {
      return Object.assign((async function* () {
        yield { type: 'system', subtype: 'init', session_id: 'sess-1' };
        for await (const _m of prompt) {
          for (const item of typeof script === 'function' ? await script() : script) yield item;
          yield { type: 'result', subtype: 'success', is_error: false, session_id: 'sess-1' };
        }
      })(), { setPermissionMode: async () => {}, interrupt: async () => {}, close: () => {} });
    },
  };
}

test('streaming: sayStart + sayDelta(s) + say final con el mismo id; historial solo con el say', async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Script con pausas para que el throttle emita en varios lotes.
  const fake2 = {
    query({ prompt }) {
      return Object.assign((async function* () {
        yield { type: 'system', subtype: 'init', session_id: 'sess-1' };
        for await (const _m of prompt) {
          yield startEv(0);
          yield deltaEv(0, 'Hola ');
          yield deltaEv(0, 'mun');
          await sleep(120);
          yield deltaEv(0, 'do');
          yield stopEv(0);
          yield deltaEv(1, 'ignorado', 'toolu_1'); // subagente: sin bloque registrado
          yield assistant('texto de subagente', 'toolu_1');
          yield assistant('Hola mundo');
          yield { type: 'result', subtype: 'success', is_error: false, session_id: 'sess-1' };
        }
      })(), { setPermissionMode: async () => {}, interrupt: async () => {}, close: () => {} });
    },
  };
  const { open } = await start({ fake: fake2 });
  const c = await open();
  await c.waitFor((m) => m.type === 'hello');
  c.send({ type: 'prompt', text: 'x' });
  await c.waitFor((m) => m.type === 'turnEnd');
  const start1 = c.msgs.find((m) => m.type === 'sayStart');
  assert.equal(typeof start1.id, 'string');
  assert.deepEqual(Object.keys(start1).sort(), ['id', 'type']);
  const deltas = c.msgs.filter((m) => m.type === 'sayDelta');
  assert.ok(deltas.length >= 2, 'deltas agrupadas en varios lotes');
  assert.ok(deltas.every((d) => d.id === start1.id));
  assert.equal(deltas.map((d) => d.text).join(''), 'Hola mundo');
  const final = c.msgs.find((m) => m.type === 'say' && m.role === 'claude');
  assert.deepEqual(final, { type: 'say', role: 'claude', text: 'Hola mundo', id: start1.id });
  assert.ok(c.msgs.indexOf(start1) < c.msgs.indexOf(deltas[0]) && c.msgs.indexOf(deltas.at(-1)) < c.msgs.indexOf(final));
  assert.ok(!JSON.stringify(c.msgs).includes('subagente') && !JSON.stringify(c.msgs).includes('ignorado'));
  const h = await (await open()).waitFor((m) => m.type === 'hello');
  assert.ok(!h.history.some((m) => m.type === 'sayStart' || m.type === 'sayDelta'));
  assert.deepEqual(h.history.filter((m) => m.type === 'say' && m.role === 'claude'), [final]);
});

test('streaming: deltas de subagente (parent_tool_use_id) no emiten nada', async () => {
  const sub = (ev) => ({ ...ev, parent_tool_use_id: 'toolu_1' });
  const { open } = await start({ fake: scriptedFake([sub(startEv(0)), sub(deltaEv(0, 'sub')), sub(stopEv(0))]) });
  const c = await open();
  await c.waitFor((m) => m.type === 'hello');
  c.send({ type: 'prompt', text: 'x' });
  await c.waitFor((m) => m.type === 'turnEnd');
  assert.ok(!c.msgs.some((m) => m.type === 'sayStart' || m.type === 'sayDelta'));
});

test('streaming: say sin parciales sigue funcionando (sin id)', async () => {
  const { open } = await start({ fake: scriptedFake([assistant('completo')]) });
  const c = await open();
  await c.waitFor((m) => m.type === 'hello');
  c.send({ type: 'prompt', text: 'x' });
  await c.waitFor((m) => m.type === 'turnEnd');
  assert.ok(!c.msgs.some((m) => m.type === 'sayStart' || m.type === 'sayDelta'));
  assert.deepEqual(c.msgs.find((m) => m.type === 'say' && m.role === 'claude'), { type: 'say', role: 'claude', text: 'completo' });
});

test('includePartialMessages se pasa a la query', async () => {
  const seen = [];
  const inner = scriptedFake([]);
  const { open } = await start({ fake: { query: (a) => (seen.push(a.options), inner.query(a)) } });
  const c = await open();
  await c.waitFor((m) => m.type === 'hello');
  c.send({ type: 'prompt', text: 'x' });
  await c.waitFor((m) => m.type === 'turnEnd');
  assert.equal(seen[0].includePartialMessages, true);
});

// --- preguntas, planes, resúmenes, compactar y contexto ---
function toolFake(run, extra = {}) {
  const prompts = [];
  const self = { prompts, modes: [] };
  return Object.assign(self, {
    query({ prompt, options }) {
      return Object.assign((async function* () {
        yield { type: 'system', subtype: 'init', session_id: 'sess-1', slash_commands: ['compact', 'context'] };
        for await (const m of prompt) {
          prompts.push(m.message.content);
          for (const item of (await run(options, m.message.content)) ?? []) yield item;
          yield { type: 'result', subtype: 'success', is_error: false, session_id: 'sess-1', modelUsage: { m: { contextWindow: 200000 } } };
        }
      })(), { setPermissionMode: async (m) => { self.modes.push(m); }, interrupt: async () => {}, close: () => {}, ...extra });
    },
  });
}

const QS = [
  { question: '¿Qué librería?', header: 'Lib', multiSelect: false, options: [{ label: 'A', description: 'da', preview: 'x' }, { label: 'B', description: 'db' }] },
  { question: '¿Qué extras?', header: 'Extras', multiSelect: true, options: [{ label: 'X', description: 'dx' }, { label: 'Y', description: 'dy' }] },
];

test('AskUserQuestion -> question normalizada -> answer -> allow con updatedInput.answers', async () => {
  let result;
  const fake = toolFake(async (o) => {
    result = await o.canUseTool('AskUserQuestion', { questions: QS }, { signal: new AbortController().signal });
  });
  const { open } = await start({ fake });
  const c = await open();
  c.send({ type: 'prompt', text: 'x' });
  const q = await c.waitFor((m) => m.type === 'question');
  assert.deepEqual(q.questions[0], { question: '¿Qué librería?', header: 'Lib', multiSelect: false, options: [{ label: 'A', description: 'da' }, { label: 'B', description: 'db' }] });
  assert.equal(q.questions[1].multiSelect, true);
  const answers = { '¿Qué librería?': 'A', '¿Qué extras?': 'X, Y' };
  c.send({ type: 'answer', id: q.id, answers });
  await c.waitFor((m) => m.type === 'askResolved' && m.id === q.id && m.allow === true);
  await c.waitFor((m) => m.type === 'turnEnd');
  assert.equal(result.behavior, 'allow');
  assert.deepEqual(result.updatedInput, { questions: QS, answers });
});

test('AskUserQuestion: permission allow:false -> deny "El usuario no respondió"; timeout igual', async () => {
  const results = [];
  const fake = toolFake(async (o) => {
    results.push(await o.canUseTool('AskUserQuestion', { questions: QS }, {}));
  });
  const { open } = await start({ fake, permissionTimeoutMs: 300 });
  const c = await open();
  c.send({ type: 'prompt', text: 'x' });
  const q = await c.waitFor((m) => m.type === 'question');
  c.send({ type: 'permission', id: q.id, allow: false });
  await c.waitFor((m) => m.type === 'askResolved' && m.allow === false);
  await c.waitFor((m) => m.type === 'turnEnd');
  c.send({ type: 'prompt', text: 'y' });
  await c.waitFor(() => results.length === 2, 2000);
  assert.deepEqual(results.map((r) => r.message), ['El usuario no respondió', 'El usuario no respondió']);
  assert.ok(results.every((r) => r.behavior === 'deny'));
});

test('ExitPlanMode: approve con mode, y deny con feedback / por defecto', async () => {
  const results = [];
  const fake = toolFake(async (o) => {
    results.push(await o.canUseTool('ExitPlanMode', { plan: '# Plan\n1. hacer' }, {}));
  });
  const { open } = await start({ fake });
  const c = await open();
  const next = async (cmd) => {
    const before = c.msgs.length;
    c.send({ type: 'prompt', text: 'x' });
    const r = await c.waitFor((m) => m.type === 'planReview' && c.msgs.indexOf(m) >= before);
    assert.equal(r.plan, '# Plan\n1. hacer');
    c.send({ type: 'planDecision', id: r.id, ...cmd });
    await c.waitFor((m) => m.type === 'askResolved' && m.id === r.id);
    await c.waitFor((m) => m.type === 'busy' && m.busy === false && c.msgs.indexOf(m) >= before);
  };
  await next({ approve: true, mode: 'acceptEdits' });
  assert.deepEqual(fake.modes, ['acceptEdits']);
  assert.ok(c.msgs.some((m) => m.type === 'mode' && m.mode === 'acceptEdits'));
  assert.deepEqual(results[0], { behavior: 'allow', updatedInput: { plan: '# Plan\n1. hacer' } });
  await next({ approve: false, feedback: 'Añade tests' });
  assert.deepEqual(results[1], { behavior: 'deny', message: 'Añade tests' });
  await next({ approve: false });
  assert.equal(results[2].message, 'Sigue planificando');
  await next({ approve: true, mode: 'bypassPermissions' }); // modo inválido: se ignora
  assert.deepEqual(fake.modes, ['acceptEdits']);
  assert.equal(results[3].behavior, 'allow');
});

test('ask y tool llevan resúmenes humanos sin JSON', async () => {
  const cwd = process.cwd();
  const fake = toolFake(async (o) => {
    const sig = {};
    await Promise.all([
      o.canUseTool('Bash', { command: 'npm test', description: 'Ejecuta tests' }, sig),
      o.canUseTool('Edit', { file_path: `${cwd}${cwd.includes('\\') ? '\\' : '/'}src${cwd.includes('\\') ? '\\' : '/'}a.js`, old_string: 'a', new_string: 'b' }, sig),
      o.canUseTool('Grep', { pattern: 'foo' }, sig),
      o.canUseTool('WebFetch', { url: 'https://x.dev' }, sig),
      o.canUseTool('mcp__x__y', { a: 1 }, sig),
    ]);
  });
  const { open } = await start({ fake, permissionTimeoutMs: 400 });
  const c = await open();
  c.send({ type: 'prompt', text: 'x' });
  await c.waitFor((m) => m.type === 'ask' && m.tool === 'mcp__x__y');
  const asks = c.msgs.filter((m) => m.type === 'ask');
  const by = Object.fromEntries(asks.map((a) => [a.tool, a]));
  assert.equal(by.Bash.input, 'npm test');
  assert.equal(by.Bash.detail, 'Ejecuta tests');
  assert.equal(by.Edit.input.replace(/\\/g, '/'), 'src/a.js');
  assert.equal(by.Grep.input, 'foo');
  assert.equal(by.WebFetch.input, 'https://x.dev');
  assert.equal(by.mcp__x__y.input, '');
  assert.ok(!asks.some((a) => /[{[]"/.test(a.input)));
});

test('compact envía "/compact" (+ instrucciones), anuncia y emite context', async () => {
  const fake = toolFake(async () => [{ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 9 } }], {
    getContextUsage: async () => ({ totalTokens: 1234, maxTokens: 200000 }),
  });
  const { open } = await start({ fake });
  const c = await open();
  const hello = await c.waitFor((m) => m.type === 'hello');
  assert.equal(hello.context, null);
  c.send({ type: 'compact', instructions: 'conserva los tests' });
  await c.waitFor((m) => m.type === 'say' && m.text === 'Compactando la conversación…');
  await c.waitFor((m) => m.type === 'say' && m.text === 'Conversación compactada');
  const ctx = await c.waitFor((m) => m.type === 'context');
  assert.deepEqual(ctx, { type: 'context', usedTokens: 1234, maxTokens: 200000 });
  assert.deepEqual(fake.prompts, ['/compact conserva los tests']);
  const h2 = await (await open()).waitFor((m) => m.type === 'hello');
  assert.deepEqual(h2.context, { usedTokens: 1234, maxTokens: 200000 });
  await c.waitFor((m) => m.type === 'busy' && m.busy === false);
  c.send({ type: 'compact' });
  await c.waitFor(() => fake.prompts.length === 2);
  assert.equal(fake.prompts[1], '/compact');
});

test('compact: error si /compact no está en slash_commands; context por fallback con usage', async () => {
  const q = ({ prompt }) => Object.assign((async function* () {
    yield { type: 'system', subtype: 'init', session_id: 's', slash_commands: ['help'] };
    for await (const _m of prompt) {
      yield { type: 'assistant', parent_tool_use_id: null, message: { content: [], usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 5 } } };
      yield { type: 'result', subtype: 'success', is_error: false, session_id: 's' };
    }
  })(), { setPermissionMode: async () => {}, interrupt: async () => {}, close: () => {} });
  const { open } = await start({ fake: { query: q } });
  const c = await open();
  c.send({ type: 'prompt', text: 'hola' });
  const ctx = await c.waitFor((m) => m.type === 'context');
  assert.deepEqual(ctx, { type: 'context', usedTokens: 105, maxTokens: null });
  c.send({ type: 'compact' });
  await c.waitFor((m) => m.type === 'error' && /compact/.test(m.message));
});

// --- robustez del streaming y del modo (sesión directa, query falso) ---
const tick = async (pred, ms = 1500) => {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** Cada query nuevo consume el siguiente guion (array de mensajes por prompt, o función); `end` termina la query. */
function directSession(scripts, extra = {}) {
  const out = [];
  let n = 0;
  const query = ({ prompt }) => Object.assign((async function* () {
    const script = scripts[n++] ?? [];
    for await (const _m of prompt) {
      for (const item of script) {
        if (item === 'throw') throw new Error('boom');
        if (item === 'end') return;
        yield item;
      }
    }
  })(), { setPermissionMode: async () => {}, interrupt: async () => {}, close: () => {}, ...extra });
  const session = createConsoleSession({ query, cwd: process.cwd(), onMessage: (m) => out.push(m) });
  return { session, out };
}
const result = { type: 'result', subtype: 'success', is_error: false, session_id: 'sess-1' };

for (const ending of ['end', 'throw']) {
  test(`H3: fin de query (${ending}) tras content_block_stop y sin assistant no filtra el id al turno siguiente`, async () => {
    const { session, out } = directSession([
      [startEv(0), deltaEv(0, 'parcial'), stopEv(0), ending],
      [startEv(0), deltaEv(0, 'segundo'), stopEv(0), assistant('segundo'), result],
    ]);
    await session.handle({ type: 'prompt', text: 'a' });
    await tick(() => out.some((m) => m.type === 'busy' && m.busy === false));
    const id1 = out.find((m) => m.type === 'sayStart').id;
    // El beat abierto se cierra: say final con el texto acumulado y turnEnd ok:false.
    assert.deepEqual(out.find((m) => m.type === 'say' && m.role === 'claude'), { type: 'say', role: 'claude', text: 'parcial', id: id1 });
    assert.deepEqual(out.find((m) => m.type === 'turnEnd'), { type: 'turnEnd', ok: false });
    await session.handle({ type: 'prompt', text: 'b' });
    await tick(() => out.filter((m) => m.type === 'turnEnd').length === 2);
    const id2 = out.filter((m) => m.type === 'sayStart')[1].id;
    assert.notEqual(id1, id2);
    const says = out.filter((m) => m.type === 'say' && m.role === 'claude');
    assert.deepEqual(says[1], { type: 'say', role: 'claude', text: 'segundo', id: id2 });
    session.close();
  });
}

test('H4: emparejamiento robusto al orden (stop->assistant y assistant->stop) y con dos bloques de texto', async () => {
  const twoBlocks = { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: 'uno' }, { type: 'tool_use', name: 'Read', input: {} }, { type: 'text', text: 'dos' }] } };
  const orders = {
    'stop->assistant': [startEv(0), deltaEv(0, 'uno'), stopEv(0), startEv(1), deltaEv(1, 'dos'), stopEv(1), twoBlocks, result],
    'assistant->stop': [startEv(0), deltaEv(0, 'uno'), startEv(1), deltaEv(1, 'dos'), twoBlocks, stopEv(0), stopEv(1), result],
  };
  for (const [name, script] of Object.entries(orders)) {
    const { session, out } = directSession([script]);
    await session.handle({ type: 'prompt', text: 'x' });
    await tick(() => out.some((m) => m.type === 'turnEnd'));
    const starts = out.filter((m) => m.type === 'sayStart').map((m) => m.id);
    const says = out.filter((m) => m.type === 'say' && m.role === 'claude');
    assert.equal(starts.length, 2, name);
    assert.deepEqual(says.map((m) => [m.text, m.id]), [['uno', starts[0]], ['dos', starts[1]]], name);
    const deltas = out.filter((m) => m.type === 'sayDelta');
    assert.deepEqual(deltas.map((d) => [d.id, d.text]), [[starts[0], 'uno'], [starts[1], 'dos']], name);
    // Los deltas de cada bloque salen antes de su say final.
    assert.ok(out.indexOf(deltas[0]) < out.indexOf(says[0]) && out.indexOf(deltas[1]) < out.indexOf(says[1]), name);
    session.close();
  }
});

test('H4: si el texto acumulado no es prefijo del final, el say sale sin id', async () => {
  const { session, out } = directSession([[startEv(0), deltaEv(0, 'otra cosa'), stopEv(0), assistant('texto distinto'), result]]);
  await session.handle({ type: 'prompt', text: 'x' });
  await tick(() => out.some((m) => m.type === 'turnEnd'));
  assert.deepEqual(out.find((m) => m.type === 'say' && m.role === 'claude'), { type: 'say', role: 'claude', text: 'texto distinto' });
});

test('H5: si setPermissionMode falla se emite error y el modo vigente (mode y planDecision)', async () => {
  let fail = false;
  const { session, out } = directSession([[
    { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', name: 'ExitPlanMode', input: {} }] } },
  ]], { setPermissionMode: async () => { if (fail) throw new Error('nope'); } });
  await session.handle({ type: 'prompt', text: 'x' }); // abre la query
  await session.handle({ type: 'mode', mode: 'acceptEdits' });
  assert.deepEqual(out.filter((m) => m.type === 'mode'), [{ type: 'mode', mode: 'acceptEdits' }]);
  fail = true;
  out.length = 0;
  await session.handle({ type: 'mode', mode: 'plan' });
  assert.ok(out.some((m) => m.type === 'error' && /No se pudo cambiar el modo/.test(m.message)));
  assert.deepEqual(out.filter((m) => m.type === 'mode'), [{ type: 'mode', mode: 'acceptEdits' }]);
  assert.equal(session.snapshot().mode, 'acceptEdits');
  session.close();
});

test('H5: planDecision approve con mode válido y setPermissionMode fallando -> error, mode vigente y el plan se deniega', async () => {
  // Comportamiento esperado: aprobar con el modo vigente no es seguro, así que el ExitPlanMode se deniega
  // (allow:false), se emite error y se reenvía el modo vigente para que el cliente se resincronice.
  let planResult;
  const out = [];
  const query = ({ prompt, options }) => Object.assign((async function* () {
    for await (const _m of prompt) {
      planResult = await options.canUseTool('ExitPlanMode', { plan: 'hacer X' }, { signal: new AbortController().signal });
      yield result;
    }
  })(), { setPermissionMode: async () => { throw new Error('nope'); }, interrupt: async () => {}, close: () => {} });
  const session = createConsoleSession({ query, cwd: process.cwd(), onMessage: (m) => out.push(m) });
  await session.handle({ type: 'prompt', text: 'x' });
  await tick(() => out.some((m) => m.type === 'planReview'));
  const { id } = out.find((m) => m.type === 'planReview');
  out.length = 0;
  await session.handle({ type: 'planDecision', id, approve: true, mode: 'acceptEdits' });
  const iErr = out.findIndex((m) => m.type === 'error' && /el plan no se ha ejecutado/.test(m.message));
  const iMode = out.findIndex((m) => m.type === 'mode');
  assert.ok(iErr >= 0 && iMode > iErr);
  assert.deepEqual(out[iMode], { type: 'mode', mode: 'manual' });
  assert.ok(out.some((m) => m.type === 'askResolved' && m.id === id && m.allow === false));
  await tick(() => planResult);
  assert.equal(planResult.behavior, 'deny');
  assert.match(planResult.message, /sigue en modo plan/);
  assert.equal(session.snapshot().mode, 'manual');
  session.close();
});

test('orden: throw a mitad de stream -> sayStart, sayDelta, say(id), error, turnEnd', async () => {
  const { session, out } = directSession([[startEv(0), deltaEv(0, 'a medias'), 'throw']]);
  await session.handle({ type: 'prompt', text: 'x' });
  await tick(() => out.some((m) => m.type === 'turnEnd'));
  const seq = out.filter((m) => ['sayStart', 'sayDelta', 'error', 'turnEnd'].includes(m.type) || (m.type === 'say' && m.role === 'claude')).map((m) => m.type);
  assert.deepEqual(seq, ['sayStart', 'sayDelta', 'say', 'error', 'turnEnd']);
  const id = out.find((m) => m.type === 'sayStart').id;
  assert.equal(out.find((m) => m.type === 'say' && m.role === 'claude').id, id);
  session.close();
});

test('orden: los deltas del bloque 0 salen antes del sayStart del bloque 1', async () => {
  const { session, out } = directSession([[startEv(0), deltaEv(0, 'uno'), startEv(1), deltaEv(1, 'dos'), stopEv(0), stopEv(1), result]]);
  await session.handle({ type: 'prompt', text: 'x' });
  await tick(() => out.some((m) => m.type === 'turnEnd'));
  const [s0, s1] = out.filter((m) => m.type === 'sayStart');
  const d0 = out.filter((m) => m.type === 'sayDelta' && m.id === s0.id);
  assert.ok(d0.length && d0.every((d) => out.indexOf(d) < out.indexOf(s1)));
  session.close();
});
