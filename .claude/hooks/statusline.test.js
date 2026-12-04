'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { buildPlan, formatLine, resolvePlanUrl } = require('./statusline');

const FULL = {
  model: { display_name: 'Opus' },
  rate_limits: {
    five_hour: { used_percentage: 23.5, resets_at: 1738425600 },
    seven_day: { used_percentage: 41.2, resets_at: 1738857600 },
  },
};

test('buildPlan: completo', () => {
  assert.deepEqual(buildPlan(FULL, 123), {
    fiveHour: { usedPercentage: 23.5, resetsAt: 1738425600 },
    sevenDay: { usedPercentage: 41.2, resetsAt: 1738857600 },
    timestamp: 123,
  });
});

test('buildPlan: una sola ventana', () => {
  const input = { rate_limits: { seven_day: FULL.rate_limits.seven_day } };
  assert.deepEqual(buildPlan(input, 1), {
    fiveHour: null,
    sevenDay: { usedPercentage: 41.2, resetsAt: 1738857600 },
    timestamp: 1,
  });
});

test('buildPlan: null sin rate_limits o con valores raros', () => {
  assert.equal(buildPlan({}, 1), null);
  assert.equal(buildPlan(null, 1), null);
  assert.equal(buildPlan('x', 1), null);
  assert.equal(buildPlan({ rate_limits: {} }, 1), null);
  assert.equal(buildPlan({ rate_limits: 5 }, 1), null);
  assert.equal(buildPlan({ rate_limits: { five_hour: { used_percentage: '3', resets_at: 1 } } }, 1), null);
  assert.equal(buildPlan({ rate_limits: { five_hour: { used_percentage: -1, resets_at: 1 } } }, 1), null);
  assert.equal(buildPlan({ rate_limits: { five_hour: { used_percentage: 1, resets_at: 0 } } }, 1), null);
  assert.equal(buildPlan({ rate_limits: { five_hour: { used_percentage: null, resets_at: 1 } } }, 1), null);
});

test('buildPlan: descarta solo la ventana inválida', () => {
  const input = { rate_limits: { five_hour: { used_percentage: NaN, resets_at: 1 }, seven_day: { used_percentage: 0, resets_at: 5 } } };
  assert.deepEqual(buildPlan(input, 1), { fiveHour: null, sevenDay: { usedPercentage: 0, resetsAt: 5 }, timestamp: 1 });
});

test('formatLine: completo, redondeado', () => {
  assert.equal(formatLine(FULL), 'Opus · 5h 24% · 7d 41%');
});

test('formatLine: una ventana, solo modelo, sin modelo', () => {
  assert.equal(formatLine({ model: { display_name: 'Opus' }, rate_limits: { five_hour: FULL.rate_limits.five_hour } }), 'Opus · 5h 24%');
  assert.equal(formatLine({ model: { display_name: 'Sonnet' } }), 'Sonnet');
  assert.equal(formatLine({ rate_limits: FULL.rate_limits }), '5h 24% · 7d 41%');
  assert.equal(formatLine({}), 'Pixel Corp');
  assert.equal(formatLine(null), 'Pixel Corp');
  assert.equal(formatLine({ model: { display_name: '  ' } }), 'Pixel Corp');
  assert.equal(formatLine({ model: 5 }), 'Pixel Corp');
});

test('resolvePlanUrl: explícita, derivada de telemetría, por defecto', () => {
  assert.equal(resolvePlanUrl({ PIXEL_CORP_PLAN_URL: 'http://x:1/p' }), 'http://x:1/p');
  assert.equal(resolvePlanUrl({ PIXEL_CORP_TELEMETRY_URL: 'http://h:9/event' }), 'http://h:9/plan');
  assert.equal(resolvePlanUrl({ PIXEL_CORP_TELEMETRY_URL: 'http://h:9/event/' }), 'http://h:9/plan');
  assert.equal(resolvePlanUrl({ PIXEL_CORP_TELEMETRY_URL: 'nope' }), 'http://127.0.0.1:3001/plan');
  assert.equal(resolvePlanUrl({}), 'http://127.0.0.1:3001/plan');
});

/** Ejecuta statusline.js como proceso; devuelve stdout, stderr, código y duración. */
function run(input, env) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, 'statusline.js')], {
      env: { ...process.env, ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ stdout, stderr, code, ms: Date.now() - start }));
    child.stdin.end(JSON.stringify(input));
  });
}

test('proceso: imprime la línea, hace POST conforme al contrato y sale con 0', async () => {
  let received;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received = { url: req.url, body: JSON.parse(body) };
      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { port } = server.address();
    const r = await run(FULL, { PIXEL_CORP_PLAN_URL: `http://127.0.0.1:${port}/plan` });
    assert.equal(r.code, 0);
    assert.equal(r.stdout, 'Opus · 5h 24% · 7d 41%\n');
    assert.equal(r.stderr, '');
    assert.equal(received.url, '/plan');
    const { fiveHour, sevenDay, timestamp, ...extra } = received.body;
    assert.deepEqual(extra, {});
    assert.deepEqual(fiveHour, { usedPercentage: 23.5, resetsAt: 1738425600 });
    assert.deepEqual(sevenDay, { usedPercentage: 41.2, resetsAt: 1738857600 });
    assert.ok(Number.isFinite(timestamp) && timestamp > 0);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('proceso: servidor caído -> sale rápido con 0 y con la línea', async () => {
  // Puerto libre y cerrado: se abre y se cierra para obtenerlo.
  const probe = http.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const { port } = probe.address();
  await new Promise((r) => probe.close(r));
  const r = await run(FULL, { PIXEL_CORP_PLAN_URL: `http://127.0.0.1:${port}/plan` });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'Opus · 5h 24% · 7d 41%\n');
  assert.equal(r.stderr, '');
  assert.ok(r.ms < 2000, `tardó ${r.ms} ms`);
});

test('proceso: sin rate_limits no hace POST y entrada inválida da fallback', async () => {
  const r = await run({ model: { display_name: 'Sonnet' } }, { PIXEL_CORP_PLAN_URL: 'http://127.0.0.1:1/plan' });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'Sonnet\n');
  const bad = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'statusline.js')]);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ out, code }));
    child.stdin.end('no es json');
  });
  assert.equal(bad.code, 0);
  assert.equal(bad.out, 'Pixel Corp\n');
});
