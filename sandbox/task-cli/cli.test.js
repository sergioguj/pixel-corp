'use strict';

const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'task-cli-'));
const file = path.join(tmpDir, 'tasks.json');
process.env.TASKS_FILE = file;

const { main } = require('./cli');

async function run(...argv) {
  const out = [];
  const err = [];
  const log = console.log;
  const error = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  let code;
  try {
    code = await main(argv);
  } finally {
    console.log = log;
    console.error = error;
  }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

beforeEach(() => fs.rmSync(file, { force: true }));
after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

test('add muestra lo detectado', async () => {
  const r = await run('add', 'Llamar a Ana mañana 10:00 #Trabajo !alta');
  assert.strictEqual(r.code, 0);
  assert.match(r.out, /^Añadida #1: Llamar a Ana · mañana 10:00 · #trabajo · alta$/);
});

test('list --json, undo, rm, tag', async () => {
  await run('add', 'uno #a');
  await run('add', 'dos #b');
  await run('done', '1');
  let r = await run('list', '--json');
  const data = JSON.parse(r.out);
  assert.strictEqual(data[0].done, true);
  assert.ok(data[0].completedAt);
  r = await run('undo', '1');
  assert.match(r.out, /Reabierta #1/);
  assert.strictEqual(JSON.parse((await run('list', '--json')).out)[0].completedAt, null);
  r = await run('tag', '#B');
  assert.match(r.out, /dos/);
  assert.doesNotMatch(r.out, /uno/);
  r = await run('rm', '2');
  assert.match(r.out, /Eliminada #2/);
  assert.strictEqual((await run('rm', '2')).code, 1);
  assert.strictEqual((await run('undo')).code, 1);
});

test('today: vencidas + hoy, sin completadas ni futuras', async () => {
  await run('add', 'hoy1 hoy');
  await run('add', 'futura en 3 días');
  await run('add', 'sin fecha');
  await run('add', 'hecha hoy');
  await run('done', '4');
  const tasks = JSON.parse(fs.readFileSync(file, 'utf8'));
  tasks.push({ id: 9, title: 'vencida', done: false, createdAt: 'x', dueAt: '2000-01-01' });
  fs.writeFileSync(file, JSON.stringify(tasks));
  const r = await run('today', '--json');
  assert.deepStrictEqual(JSON.parse(r.out).map((t) => t.title).sort(), ['hoy1', 'vencida']);
  assert.match((await run('help')).out, /today/);
});
