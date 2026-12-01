import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, relativeTime } from './summary.js';

const NOW = 1_000_000;

const agentsOf = (entries) => new Map(entries);
const agent = (department, status, task = '', since = 0) => ({ department, status, task, ts: NOW, since });

test('sin agentes: titular de sin conexión y sin líneas', () => {
  const s = summarize(new Map(), [], NOW);
  assert.equal(s.headline, 'Sin agentes conectados');
  assert.equal(s.counts.total, 0);
  assert.deepEqual(s.departments, []);
  assert.deepEqual(s.highlights, []);
});

test('todos idle: oficina en reposo', () => {
  const agents = agentsOf([
    ['dev-alpha', agent('engineering', 'idle')],
    ['qa-1', agent('qa', 'idle')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.headline, 'Oficina en reposo');
  assert.deepEqual(s.counts, { idle: 2, working: 0, reviewing: 0, done: 0, error: 0, total: 2 });
  assert.deepEqual(s.departments.map((d) => d.label), ['Ingeniería', 'QA']);
  assert.equal(s.departments[0].text, 'dev-alpha libre');
});

test('mezcla de estados: titular con activos y errores', () => {
  const agents = agentsOf([
    ['dev-alpha', agent('engineering', 'working', 'implementando endpoint /login')],
    ['dev-beta', agent('engineering', 'done', 'tests')],
    ['qa-1', agent('qa', 'reviewing', 'revisando PR')],
    ['docs-1', agent('docs', 'working', 'README')],
    ['pm-main', agent('pm', 'error', 'planificando')],
  ]);
  const s = summarize(agents, [], NOW);
  // El titular y los totales cuentan solo agentes de trabajo (no-pm).
  assert.equal(s.headline, '3 agentes activos: 2 trabajando, 1 revisando');
  assert.equal(s.counts.total, 4);
  assert.equal(s.counts.error, 0);
  assert.deepEqual(
    s.departments.map((d) => [d.dept, d.label, d.text]),
    [
      ['pm', 'PM', 'pm-main con error en planificando'],
      ['engineering', 'Ingeniería', 'dev-alpha trabaja en implementando endpoint /login; dev-beta terminó tests'],
      ['qa', 'QA', 'qa-1 revisa revisando PR'],
      ['docs', 'Documentación', 'docs-1 trabaja en README'],
    ],
  );
});

test('plurales: singular con un agente activo y un error', () => {
  const s = summarize(agentsOf([['dev-alpha', agent('engineering', 'working')]]), [], NOW);
  assert.equal(s.headline, '1 agente activo: 1 trabajando');

  const e = summarize(agentsOf([['dev-alpha', agent('engineering', 'error')]]), [], NOW);
  assert.equal(e.headline, 'Oficina en reposo · 1 con error');

  const many = summarize(agentsOf([
    ['a', agent('qa', 'reviewing')],
    ['b', agent('qa', 'reviewing')],
    ['c', agent('qa', 'error')],
    ['d', agent('qa', 'error')],
  ]), [], NOW);
  assert.equal(many.headline, '2 agentes activos: 2 revisando · 2 con errores');
});

test('highlights: errores, terminados y reintentos con antigüedad', () => {
  const agents = agentsOf([['dev-beta', agent('engineering', 'working', 'reintento')]]);
  // Log más reciente primero.
  const log = [
    { agentId: 'dev-beta', status: 'working', task: 'reintento', timestamp: NOW - 2000 },
    { agentId: 'dev-beta', status: 'error', task: 'tests rotos', timestamp: NOW - 10_000 },
    { agentId: 'dev-alpha', status: 'done', task: 'endpoint /login', timestamp: NOW - 90_000 },
    { agentId: 'dev-alpha', status: 'working', task: 'otra cosa', timestamp: NOW - 100_000 },
  ];
  const s = summarize(agents, log, NOW);
  assert.deepEqual(s.highlights, [
    'dev-beta reintenta tras error: reintento · hace 2 s',
    'dev-beta con error: tests rotos · hace 10 s',
    'dev-alpha terminó: endpoint /login · hace 1 min',
  ]);
});

test('highlights: se limitan a 4 y los errores aparecen aunque haya muchos eventos', () => {
  const log = Array.from({ length: 10 }, (_, i) => ({
    agentId: 'qa-1', status: 'error', task: `fallo ${i}`, timestamp: NOW - i * 1000,
  }));
  const s = summarize(agentsOf([['qa-1', agent('qa', 'error')]]), log, NOW);
  assert.equal(s.highlights.length, 4);
  assert.match(s.highlights[0], /^qa-1 con error: fallo 0 · hace 0 s$/);
  assert.ok(s.highlights.every((h) => h.includes('con error')));
});

test('relativeTime: segundos, minutos, horas y nunca negativo', () => {
  assert.equal(relativeTime(NOW - 5000, NOW), 'hace 5 s');
  assert.equal(relativeTime(NOW - 180_000, NOW), 'hace 3 min');
  assert.equal(relativeTime(NOW - 2 * 3600_000, NOW), 'hace 2 h');
  assert.equal(relativeTime(NOW + 5000, NOW), 'hace 0 s');
});
