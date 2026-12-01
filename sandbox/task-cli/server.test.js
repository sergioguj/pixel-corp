'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-gui-'));
const tasksFile = path.join(tmpDir, 'tasks.json');
process.env.TASKS_FILE = tasksFile;

const { createServer } = require('./server');
let server;
let port;

function request(method, url, body, extraHeaders) {
  return new Promise((resolve, reject) => {
    const headers = Object.assign({ 'Content-Type': 'application/json' }, extraHeaders);
    for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch (e) { /* no JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(() => {
  fs.rmSync(tasksFile, { force: true });
});

test('GET /api/tasks vacío', async () => {
  const r = await request('GET', '/api/tasks');
  assert.strictEqual(r.status, 200);
  assert.match(r.headers['content-type'], /application\/json; charset=utf-8/);
  assert.deepStrictEqual(r.json, []);
});

test('POST /api/tasks válido -> 201', async () => {
  const r = await request('POST', '/api/tasks', JSON.stringify({ title: ' Comprar pan ' }));
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.json.title, 'Comprar pan');
  assert.strictEqual(r.json.done, false);
  assert.strictEqual(r.json.id, 1);
  assert.ok(r.json.createdAt);
  const list = await request('GET', '/api/tasks');
  assert.strictEqual(list.json.length, 1);
});

test('POST con título vacío -> 400', async () => {
  const r = await request('POST', '/api/tasks', JSON.stringify({ title: '   ' }));
  assert.strictEqual(r.status, 400);
  assert.ok(r.json.error);
});

test('POST con JSON inválido -> 400', async () => {
  const r = await request('POST', '/api/tasks', '{no es json');
  assert.strictEqual(r.status, 400);
  assert.ok(r.json.error);
});

test('POST con body > 10 KB -> 413', async () => {
  const r = await request('POST', '/api/tasks', JSON.stringify({ title: 'x'.repeat(11 * 1024) }));
  assert.strictEqual(r.status, 413);
});

test('POST /api/tasks/:id/done -> 200', async () => {
  await request('POST', '/api/tasks', JSON.stringify({ title: 'a' }));
  const r = await request('POST', '/api/tasks/1/done');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.done, true);
});

test('done de id inexistente -> 404', async () => {
  const r = await request('POST', '/api/tasks/99/done');
  assert.strictEqual(r.status, 404);
  assert.ok(r.json.error);
});

test('done de id inválido -> 400', async () => {
  for (const id of ['abc', '0', '-1']) {
    const r = await request('POST', `/api/tasks/${id}/done`);
    assert.strictEqual(r.status, 400, id);
  }
});

test('archivo corrupto -> 500', async () => {
  fs.writeFileSync(tasksFile, '{corrupto');
  const r = await request('GET', '/api/tasks');
  assert.strictEqual(r.status, 500);
  assert.ok(r.json.error);
});

test('método no soportado -> 405', async () => {
  const r = await request('DELETE', '/api/tasks');
  assert.strictEqual(r.status, 405);
});

test('ruta desconocida -> 404', async () => {
  const r = await request('GET', '/api/nope');
  assert.strictEqual(r.status, 404);
  const s = await request('GET', '/no-existe.html');
  assert.strictEqual(s.status, 404);
});

test('path traversal no devuelve el código', async () => {
  const source = fs.readFileSync(path.join(__dirname, 'store.js'), 'utf8');
  for (const url of ['/../store.js', '/%2e%2e/store.js', '/..%2fstore.js', '/%2e%2e%2fstore.js']) {
    const r = await request('GET', url);
    assert.ok([400, 403, 404].includes(r.status), `${url} -> ${r.status}`);
    assert.notStrictEqual(r.text, source);
  }
});

test('/ sirve HTML', async (t) => {
  if (!fs.existsSync(path.join(__dirname, 'public', 'index.html'))) {
    return t.skip('public/index.html aún no existe');
  }
  const r = await request('GET', '/');
  assert.strictEqual(r.status, 200);
  assert.match(r.headers['content-type'], /text\/html/);
  assert.strictEqual(r.headers['cache-control'], 'no-cache');
});

test('POST con text/plain -> 415 y no crea la tarea', async () => {
  const r = await request('POST', '/api/tasks', JSON.stringify({ title: 'csrf' }), { 'Content-Type': 'text/plain' });
  assert.strictEqual(r.status, 415);
  assert.ok(r.json.error);
  assert.deepStrictEqual((await request('GET', '/api/tasks')).json, []);
});

test('POST sin Content-Type -> 415, y done también', async () => {
  const r = await request('POST', '/api/tasks', '{}', { 'Content-Type': null });
  assert.strictEqual(r.status, 415);
  await request('POST', '/api/tasks', JSON.stringify({ title: 'a' }));
  const d = await request('POST', '/api/tasks/1/done', undefined, { 'Content-Type': 'text/plain' });
  assert.strictEqual(d.status, 415);
});

test('application/json con charset se admite', async () => {
  const r = await request('POST', '/api/tasks', JSON.stringify({ title: 'x' }), { 'Content-Type': 'application/json; charset=utf-8' });
  assert.strictEqual(r.status, 201);
});

test('Host no permitido -> 403 en API y estáticos', async () => {
  for (const url of ['/api/tasks', '/']) {
    const r = await request('GET', url, undefined, { Host: 'evil.example' });
    assert.strictEqual(r.status, 403, url);
  }
  const ok = await request('GET', '/api/tasks', undefined, { Host: `localhost:${port}` });
  assert.strictEqual(ok.status, 200);
  const ok6 = await request('GET', '/api/tasks', undefined, { Host: `[::1]:${port}` });
  assert.strictEqual(ok6.status, 200);
  const bad = await request('GET', '/api/tasks', undefined, { Host: `localhost:${port + 1}` });
  assert.strictEqual(bad.status, 403);
});

test('500 por archivo corrupto no expone la ruta', async () => {
  fs.writeFileSync(tasksFile, '{corrupto');
  const orig = console.error;
  console.error = () => {};
  let r;
  try { r = await request('GET', '/api/tasks'); } finally { console.error = orig; }
  assert.strictEqual(r.status, 500);
  assert.strictEqual(r.json.error, 'El archivo de tareas está corrupto');
  assert.ok(!r.text.includes(tmpDir));
  assert.ok(!r.text.includes('tasks.json'));
});

test('cabeceras de seguridad', async () => {
  const api = await request('GET', '/api/tasks');
  assert.strictEqual(api.headers['x-content-type-options'], 'nosniff');
  assert.strictEqual(api.headers['referrer-policy'], 'no-referrer');
  const nf = await request('GET', '/no-existe.html');
  assert.strictEqual(nf.headers['x-content-type-options'], 'nosniff');
  if (fs.existsSync(path.join(__dirname, 'public', 'index.html'))) {
    const html = await request('GET', '/');
    assert.match(html.headers['content-security-policy'], /default-src 'self'.*frame-ancestors 'none'/);
    assert.match(html.headers['content-security-policy'], /img-src 'self' data:/);
  }
});
