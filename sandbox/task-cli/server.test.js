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

// ---------- Fase 2: modelo ampliado, PATCH/DELETE, SSE ----------

const post = (title, extra) => request('POST', '/api/tasks', JSON.stringify(Object.assign({ title }, extra)));
const patch = (id, body) => request('PATCH', `/api/tasks/${id}`, JSON.stringify(body));

test('POST parsea fecha, etiquetas y prioridad', async () => {
  const r = await post('Llamar a Ana mañana 10:00 #Trabajo !alta');
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.json.title, 'Llamar a Ana');
  assert.match(r.json.dueAt, /^\d{4}-\d{2}-\d{2}T10:00$/);
  assert.deepStrictEqual(r.json.tags, ['trabajo']);
  assert.strictEqual(r.json.priority, 'high');
  assert.strictEqual(r.json.completedAt, null);
});

test('POST: campos explícitos ganan sobre lo parseado', async () => {
  const r = await post('x mañana #a !alta', { dueAt: '2030-01-02', tags: ['#B', 'c'], priority: 'low' });
  assert.strictEqual(r.json.dueAt, '2030-01-02');
  assert.deepStrictEqual(r.json.tags, ['b', 'c']);
  assert.strictEqual(r.json.priority, 'low');
  const n = await post('y mañana', { dueAt: null });
  assert.strictEqual(n.json.dueAt, null);
});

test('POST: título vacío tras parsear o campos inválidos -> 400', async () => {
  assert.strictEqual((await post('#solo !alta mañana')).status, 400);
  assert.strictEqual((await post('x', { priority: 'urgente' })).status, 400);
  assert.strictEqual((await post('x', { dueAt: '2026-02-30' })).status, 400);
  assert.strictEqual((await post('x', { tags: 'a' })).status, 400);
  assert.strictEqual((await post('x', { tags: ['a b'] })).status, 400);
  assert.strictEqual((await request('GET', '/api/tasks')).json.length, 0);
});

test('PATCH actualiza campos, done/undo gestionan completedAt', async () => {
  await post('a');
  let r = await patch(1, { title: ' b ', priority: 'high', tags: ['x'], dueAt: '2026-12-24T18:30' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.title, 'b');
  assert.strictEqual(r.json.priority, 'high');
  assert.strictEqual(r.json.dueAt, '2026-12-24T18:30');
  r = await patch(1, { done: true });
  assert.strictEqual(r.json.done, true);
  assert.ok(Date.parse(r.json.completedAt));
  r = await patch(1, { done: false });
  assert.strictEqual(r.json.done, false);
  assert.strictEqual(r.json.completedAt, null);
  r = await patch(1, { dueAt: null });
  assert.strictEqual(r.json.dueAt, null);
  assert.strictEqual(r.json.title, 'b');
});

test('PATCH: validación 400, 404, 415', async () => {
  await post('a');
  for (const body of [{ title: '  ' }, { done: 'si' }, { priority: 'x' }, { dueAt: 'mañana' }, { tags: [1] }, {}]) {
    assert.strictEqual((await patch(1, body)).status, 400, JSON.stringify(body));
  }
  assert.strictEqual((await patch(99, { done: true })).status, 404);
  assert.strictEqual((await patch('abc', { done: true })).status, 400);
  assert.strictEqual((await request('PATCH', '/api/tasks/1', '{no', undefined)).status, 400);
  const t = await request('PATCH', '/api/tasks/1', JSON.stringify({ done: true }), { 'Content-Type': 'text/plain' });
  assert.strictEqual(t.status, 415);
  assert.strictEqual((await request('GET', '/api/tasks')).json[0].done, false);
});

test('DELETE -> 204, luego 404', async () => {
  await post('a');
  await post('b');
  const r = await request('DELETE', '/api/tasks/1');
  assert.strictEqual(r.status, 204);
  assert.strictEqual(r.text, '');
  assert.strictEqual((await request('DELETE', '/api/tasks/1')).status, 404);
  assert.strictEqual((await request('DELETE', '/api/tasks/x')).status, 400);
  const list = await request('GET', '/api/tasks');
  assert.deepStrictEqual(list.json.map((t) => t.id), [2]);
  assert.strictEqual((await request('PUT', '/api/tasks/2', '{}')).status, 405);
});

test('POST /done mantiene compatibilidad y fija completedAt', async () => {
  await post('a');
  const r = await request('POST', '/api/tasks/1/done');
  assert.strictEqual(r.json.done, true);
  assert.ok(r.json.completedAt);
});

test('tasks.json antiguo se normaliza al cargar', async () => {
  fs.writeFileSync(tasksFile, JSON.stringify([
    { id: 1, title: 'vieja', done: false, createdAt: '2020-01-01T00:00:00.000Z' },
    { id: 2, title: 'hecha', done: true, createdAt: '2020-01-01T00:00:00.000Z', priority: 'rara', tags: 'x', dueAt: 'basura' },
  ]));
  const r = await request('GET', '/api/tasks');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.json[0], {
    id: 1, title: 'vieja', done: false, createdAt: '2020-01-01T00:00:00.000Z',
    completedAt: null, dueAt: null, tags: [], priority: 'normal',
  });
  assert.deepStrictEqual([r.json[1].tags, r.json[1].priority, r.json[1].dueAt], [[], 'normal', null]);
  const n = await post('nueva');
  assert.strictEqual(n.json.id, 3);
  fs.writeFileSync(tasksFile, JSON.stringify([{ id: 1, title: 5, done: false }]));
  assert.strictEqual((await request('GET', '/api/tasks')).status, 500);
});

test('/parse.js se sirve como estático y la CSP permite connect-src self', async () => {
  const r = await request('GET', '/parse.js');
  assert.strictEqual(r.status, 200);
  assert.match(r.headers['content-type'], /text\/javascript/);
  assert.match(r.text, /TaskParse/);
  if (fs.existsSync(path.join(__dirname, 'public', 'index.html'))) {
    const html = await request('GET', '/');
    assert.match(html.headers['content-security-policy'], /connect-src 'self'/);
  }
});

// Cliente SSE mínimo: acumula eventos `tasks` ya parseados.
function openEvents() {
  return new Promise((resolve, reject) => {
    const events = [];
    const waiters = [];
    let buf = '';
    const req = http.get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) !== -1) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const m = /^event: tasks\ndata: (.*)$/m.exec(frame);
          if (m) events.push(JSON.parse(m[1]));
        }
        for (const w of waiters.splice(0)) w();
      });
      const waitFor = async (n, ms = 3000) => {
        const end = Date.now() + ms;
        while (events.length < n) {
          if (Date.now() > end) throw new Error(`timeout esperando evento ${n}; recibidos ${events.length}`);
          await new Promise((r) => { waiters.push(r); setTimeout(r, 50); });
        }
      };
      resolve({ res, req, events, waitFor, headers: res.headers, close: () => req.destroy() });
    });
    req.on('error', reject);
  });
}

test('SSE: envía el estado inicial y emite tras un POST', async () => {
  await post('inicial');
  const es = await openEvents();
  try {
    assert.match(es.headers['content-type'], /text\/event-stream/);
    await es.waitFor(1);
    assert.strictEqual(es.events[0].length, 1);
    await post('segunda #tag');
    await es.waitFor(2);
    assert.deepStrictEqual(es.events[1].map((t) => t.title), ['inicial', 'segunda']);
    await patch(1, { done: true });
    await es.waitFor(3);
    assert.strictEqual(es.events[2][0].done, true);
    await request('DELETE', '/api/tasks/1');
    await es.waitFor(4);
    assert.strictEqual(es.events[3].length, 1);
  } finally {
    es.close();
  }
});

test('SSE: emite tras una escritura externa al archivo (p. ej. la CLI)', async () => {
  const es = await openEvents();
  try {
    await es.waitFor(1);
    assert.deepStrictEqual(es.events[0], []);
    const store = require('./store');
    store.addTask('desde la cli mañana #ext');
    await es.waitFor(2);
    assert.strictEqual(es.events[1][0].title, 'desde la cli');
    assert.deepStrictEqual(es.events[1][0].tags, ['ext']);
    fs.writeFileSync(tasksFile, '[]');
    await es.waitFor(3);
    assert.deepStrictEqual(es.events[2], []);
  } finally {
    es.close();
  }
});

test('SSE: método no GET -> 405 y server.close() cierra los streams', async () => {
  assert.strictEqual((await request('POST', '/api/events', '{}')).status, 405);
  const s2 = createServer();
  await new Promise((r) => s2.listen(0, '127.0.0.1', r));
  const p2 = s2.address().port;
  const closed = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: p2, path: '/api/events' }, (res) => {
      res.on('data', () => {});
      res.on('close', () => resolve(true));
      s2.close();
    }).on('error', reject);
  });
  assert.ok(closed);
});

// ---------- Ronda de correcciones QA ----------

test('POST con parse:false usa el título literal y los campos explícitos', async () => {
  let r = await post('Hoy', { parse: false });
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.json.title, 'Hoy');
  assert.strictEqual(r.json.dueAt, null);
  r = await post(' Revisar #bug mañana ', { parse: false, dueAt: '2026-12-02', tags: ['bug'], priority: 'high' });
  assert.strictEqual(r.json.title, 'Revisar #bug mañana');
  assert.strictEqual(r.json.dueAt, '2026-12-02');
  assert.deepStrictEqual(r.json.tags, ['bug']);
  assert.strictEqual(r.json.priority, 'high');
  assert.strictEqual((await post('x', { parse: 'no' })).status, 400);
  assert.strictEqual((await post('   ', { parse: false })).status, 400);
});

test('título de más de 200 caracteres -> 400 (POST y PATCH)', async () => {
  const r = await post('x'.repeat(201));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /200/);
  assert.strictEqual((await post('x'.repeat(200))).status, 201);
  assert.strictEqual((await patch(1, { title: 'y'.repeat(201) })).status, 400);
});

test('SSE: un cliente que conecta durante el debounce no hace perder el cambio a los demás', async () => {
  const a = await openEvents();
  let b;
  try {
    await a.waitFor(1);
    require('./store').addTask('externa');
    await new Promise((r) => setTimeout(r, 30)); // dentro del debounce de 100 ms
    b = await openEvents();
    await b.waitFor(1);
    await a.waitFor(2);
    assert.strictEqual(a.events[1][0].title, 'externa');
  } finally {
    a.close();
    if (b) b.close();
  }
});
