'use strict';
// Ejecutar con: node --test .claude/hooks/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SCRIPT = path.join(__dirname, 'telemetry.js');

/** Ejecuta telemetry.js pasándole `payload` por stdin. */
function runHook(payload, url) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [SCRIPT], {
      env: { ...process.env, PIXEL_CORP_TELEMETRY_URL: url, PIXEL_CORP_USAGE_URL: '' },
    });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (out += c));
    child.on('close', (code) => resolve({ code, out, elapsed: Date.now() - started }));
    child.stdin.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
}

/** Servidor HTTP falso que captura los cuerpos recibidos en POST /event. */
async function fakeServer() {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, body: JSON.parse(body) });
      res.writeHead(202, { 'Content-Type': 'application/json' }).end('{"ok":true}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/event`;
  return { received, url, close: () => new Promise((r) => server.close(r)) };
}

const base = { session_id: 'abc123', transcript_path: '/tmp/t.jsonl', cwd: '/repo' };

const cases = [
  {
    name: 'UserPromptSubmit -> pm-main working',
    payload: { ...base, hook_event_name: 'UserPromptSubmit', prompt: 'Implementa el login' },
    expected: { agentId: 'pm-main', department: 'pm', status: 'working', task: 'Implementa el login' },
  },
  {
    name: 'SubagentStart dev-alpha -> engineering working',
    payload: { ...base, hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'dev-alpha' },
    expected: { agentId: 'dev-alpha#a1', department: 'engineering', status: 'working', task: 'Iniciando tarea' },
  },
  {
    name: 'PreToolUse dentro de dev-beta -> engineering working con la herramienta',
    payload: {
      ...base, hook_event_name: 'PreToolUse', agent_id: 'a2', agent_type: 'dev-beta',
      tool_name: 'Edit', tool_input: { file_path: 'client/src/App.jsx' }, tool_use_id: 't1',
    },
    expected: { agentId: 'dev-beta#a2', department: 'engineering', status: 'working', task: 'Edit: client/src/App.jsx' },
  },
  {
    name: 'PreToolUse dentro de qa-1 -> qa reviewing',
    payload: {
      ...base, hook_event_name: 'PreToolUse', agent_id: 'a3', agent_type: 'qa-1',
      tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_use_id: 't2',
    },
    expected: { agentId: 'qa-1#a3', department: 'qa', status: 'reviewing', task: 'Bash: npm test' },
  },
  {
    name: 'PreToolUse dentro de review-1 -> qa reviewing',
    payload: {
      ...base, hook_event_name: 'PreToolUse', agent_id: 'r7', agent_type: 'review-1',
      tool_name: 'Read', tool_input: { file_path: 'server/src/app.js' }, tool_use_id: 't9',
    },
    expected: { agentId: 'review-1#r7', department: 'qa', status: 'reviewing', task: 'Read: server/src/app.js' },
  },
  {
    name: 'SubagentStop docs-1 -> docs done',
    payload: { ...base, hook_event_name: 'SubagentStop', agent_id: 'a4', agent_type: 'docs-1', stop_hook_active: false },
    expected: { agentId: 'docs-1#a4', department: 'docs', status: 'done', task: 'Tarea completada' },
  },
  {
    name: 'Stop -> pm-main idle',
    payload: { ...base, hook_event_name: 'Stop', stop_hook_active: false },
    expected: { agentId: 'pm-main', department: 'pm', status: 'idle', task: 'Esperando instrucciones' },
  },
];

for (const { name, payload, expected } of cases) {
  test(name, async () => {
    const srv = await fakeServer();
    try {
      const { code, out } = await runHook(payload, srv.url);
      assert.equal(code, 0);
      assert.equal(out, '', 'el hook no debe escribir nada en stdout/stderr');
      assert.equal(srv.received.length, 1);
      const [{ method, url, body }] = srv.received;
      assert.equal(method, 'POST');
      assert.equal(url, '/event');
      const { timestamp, ...rest } = body;
      assert.deepEqual(rest, expected);
      assert.ok(Number.isFinite(timestamp));

      // El evento debe pasar el validador real del servidor.
      const { validateEvent } = await import('../../server/src/contract.js');
      assert.deepEqual(validateEvent(body).ok, true);
    } finally {
      await srv.close();
    }
  });
}

test('instancias paralelas del mismo agente -> agentId distinto y estable', async () => {
  const srv = await fakeServer();
  try {
    const mk = (hook, id, extra = {}) => ({ ...base, hook_event_name: hook, agent_type: 'dev-beta', agent_id: id, ...extra });
    const tool = { tool_name: 'Edit', tool_input: { file_path: 'a.js' } };
    await runHook(mk('SubagentStart', 'a3cdbaeb8a914be82'), srv.url);
    await runHook(mk('SubagentStart', 'ffff0000deadbeef'), srv.url);
    await runHook(mk('PreToolUse', 'a3cdbaeb8a914be82', tool), srv.url);
    await runHook(mk('SubagentStop', 'a3cdbaeb8a914be82'), srv.url);
    assert.deepEqual(
      srv.received.map((r) => r.body.agentId),
      ['dev-beta#be82', 'dev-beta#beef', 'dev-beta#be82', 'dev-beta#be82'],
    );
  } finally {
    await srv.close();
  }
});

test('payload sin agent_id -> agentId = agent_type', async () => {
  const srv = await fakeServer();
  try {
    await runHook({ ...base, hook_event_name: 'SubagentStart', agent_type: 'dev-alpha' }, srv.url);
    assert.equal(srv.received[0].body.agentId, 'dev-alpha');
  } finally {
    await srv.close();
  }
});

test('no emite nada para PreToolUse del agente principal ni para subagentes ajenos', async () => {
  const srv = await fakeServer();
  try {
    await runHook({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: {} }, srv.url);
    await runHook({ ...base, hook_event_name: 'SubagentStart', agent_type: 'Explore' }, srv.url);
    assert.equal(srv.received.length, 0);
  } finally {
    await srv.close();
  }
});

test('JSON inválido por stdin -> exit 0 sin salida', async () => {
  const { code, out } = await runHook('esto no es json', 'http://127.0.0.1:9/event');
  assert.equal(code, 0);
  assert.equal(out, '');
});

test('servidor apagado -> exit 0 en menos de 1 s', async () => {
  const srv = await fakeServer();
  const deadUrl = srv.url;
  await srv.close(); // puerto libre: conexión rechazada
  const { code, out, elapsed } = await runHook(
    { ...base, hook_event_name: 'UserPromptSubmit', prompt: 'hola' },
    deadUrl,
  );
  assert.equal(code, 0);
  assert.equal(out, '');
  assert.ok(elapsed < 1000, `tardó ${elapsed} ms`);
});

test('servidor que no responde -> corta por timeout (~500 ms) y sale con 0', async () => {
  const hanging = http.createServer(() => {}); // nunca responde
  await new Promise((r) => hanging.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${hanging.address().port}/event`;
    const { code, elapsed } = await runHook({ ...base, hook_event_name: 'Stop' }, url);
    assert.equal(code, 0);
    assert.ok(elapsed < 1500, `tardó ${elapsed} ms`);
  } finally {
    hanging.closeAllConnections();
    await new Promise((r) => hanging.close(r));
  }
});

test('SubagentStop con transcript -> envía evento a /event y uso a /usage', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'telemetry-'));
  const file = path.join(dir, 'sub.jsonl');
  fs.writeFileSync(
    file,
    JSON.stringify({ type: 'assistant', message: { id: 'm1', model: 'haiku', usage: { input_tokens: 3, output_tokens: 4 } } }),
  );
  const srv = await fakeServer();
  try {
    const payload = {
      ...base, hook_event_name: 'SubagentStop', agent_id: 'a4', agent_type: 'docs-1', agent_transcript_path: file,
    };
    const { code, out } = await runHook(payload, srv.url);
    assert.equal(code, 0);
    assert.equal(out, '');
    assert.equal(srv.received.length, 2);
    const ev = srv.received.find((r) => r.url === '/event');
    const us = srv.received.find((r) => r.url === '/usage');
    assert.equal(ev.body.status, 'done');
    assert.equal(us.body.agentId, 'docs-1#a4');
    assert.equal(us.body.model, 'haiku');
    assert.equal(us.body.input, 3);

    // El registro debe pasar el validador real del servidor.
    const { validateUsage } = await import('../../server/src/usageContract.js');
    assert.equal(validateUsage(us.body).ok, true);
  } finally {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
