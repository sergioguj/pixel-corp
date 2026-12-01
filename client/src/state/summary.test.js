import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, relativeTime, countStatuses, DEPT_LABEL } from './summary.js';

const NOW = 1_000_000;

const agent = (department, status, task = '') => ({ department, status, task });
const agentsOf = (entries) => new Map(entries);
const PM = ['pm-main', agent('pm', 'working', 'Planificando el sprint')];

test('vacía: no hay nadie y no se inventa actividad', () => {
  const s = summarize(new Map(), [], NOW);
  assert.equal(s.headline, 'La oficina está vacía: todavía no hay nadie trabajando.');
  assert.equal(s.story, 'Cuando empiece una tarea, aquí verás quién hace qué.');
  assert.deepEqual(s.departments, []);
  assert.deepEqual(s.highlights, []);
});

test('solo PM activo: el titular habla del PM y no menciona ids', () => {
  const s = summarize(agentsOf([PM]), [], NOW);
  assert.equal(s.headline, 'El PM está planificando el trabajo.');
  assert.match(s.story, /Todavía no ha arrancado ningún agente/);
  assert.equal(s.counts.total, 0);
});

test('solo PM libre: todo tranquilo con el PM', () => {
  const s = summarize(agentsOf([['pm-main', agent('pm', 'idle', 'Fin de la jornada')]]), [], NOW);
  assert.equal(s.headline, 'Todo tranquilo: el PM espera nuevas tareas.');
});

test('equipo en marcha: el ejemplo del plan, sin ids ni rutas', () => {
  const agents = agentsOf([
    PM,
    ['dev-beta', agent('engineering', 'working', 'Edit: C:\\pixel-corp\\client\\src\\App.jsx')],
    ['qa-1', agent('qa', 'reviewing', 'Revisando los cambios')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.headline, 'El equipo está en marcha: el dev frontend y QA están activos.');
  assert.equal(
    s.story,
    'El dev frontend está editando App.jsx y QA está revisando los cambios. Todo va bien, sin errores.',
  );
  assert.deepEqual(s.departments, [
    { dept: 'pm', label: 'PM', text: 'el PM está planificando el trabajo' },
    { dept: 'engineering', label: 'Ingeniería', text: 'el dev frontend está editando App.jsx' },
    { dept: 'qa', label: 'QA', text: 'QA está revisando los cambios' },
  ]);
});

test('un solo agente activo: singular en titular', () => {
  const s = summarize(agentsOf([['dev-beta', agent('engineering', 'working', 'Edit: App.jsx')]]), [], NOW);
  assert.equal(s.headline, 'El equipo está en marcha: el dev frontend está activo.');
  assert.equal(s.story, 'El dev frontend está editando App.jsx. Todo va bien, sin errores.');
});

test('con errores: atención con el agente y su tarea entre paréntesis', () => {
  const agents = agentsOf([
    ['dev-alpha', agent('engineering', 'error', 'Test de /login falla')],
    ['dev-beta', agent('engineering', 'working', 'Edit: App.jsx')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.headline, 'Atención: el dev backend tiene un problema (test de /login falla).');
  // Los errores ya se nombran en la historia: no se repite el recuento.
  assert.equal(
    s.story,
    'El dev backend tiene un problema (test de /login falla) y el dev frontend está editando App.jsx.',
  );
});

test('con errores y tareas terminadas: el balance solo cuenta las terminadas', () => {
  const agents = agentsOf([
    ['dev-alpha', agent('engineering', 'done', 'Tarea completada')],
    ['qa-1', agent('qa', 'error', 'Test de /login falla')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.story, 'QA tiene un problema (test de /login falla). Ya hay 1 tarea terminada.');
});

test('PM trabajando con el resto libre: el titular es el del PM', () => {
  const agents = agentsOf([
    ['pm-main', agent('pm', 'working', 'Planificando el sprint')],
    ['dev-alpha', agent('engineering', 'idle', 'Esperando tareas')],
    ['qa-1', agent('qa', 'idle', 'Esperando tareas')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.headline, 'El PM está planificando el trabajo.');
  assert.equal(s.story, 'Todo va bien, sin errores.');
});

test('tarea en infinitivo (reintento de texto libre): "trabaja en «…»", no "está revisar"', () => {
  const agents = agentsOf([['dev-alpha', agent('engineering', 'working', 'Reintento: Revisar código')]]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.departments[0].text, 'el dev backend trabaja en «revisar código»');
  assert.equal(s.headline, 'El equipo está en marcha: el dev backend está activo.');
});

test('reintento con herramienta dentro: se traduce la herramienta', () => {
  const agents = agentsOf([['dev-alpha', agent('engineering', 'working', 'reintento: Edit: a.js')]]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.departments[0].text, 'el dev backend está editando a.js');
});

test('herramienta no contemplada: sin nombre ni entrada cruda en ningún texto', () => {
  const agents = agentsOf([['dev-alpha', agent('engineering', 'working', 'LS: /x/y')]]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.departments[0].text, 'el dev backend está revisando una carpeta');
  const raw = summarize(agentsOf([['dev-alpha', agent('engineering', 'working', 'FooTool: {"a":1}')]]), [], NOW);
  assert.equal(raw.departments[0].text, 'el dev backend está usando una herramienta');
  assert.ok(!raw.story.includes('{'));
});

test('varios errores: titular en plural y concordancia en la historia', () => {
  const agents = agentsOf([
    ['dev-alpha', agent('engineering', 'error')],
    ['qa-1', agent('qa', 'error')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.headline, 'Atención: el dev backend y QA tienen problemas.');
  assert.equal(s.story, 'El dev backend tiene un problema y QA tiene un problema.');
});

test('error del PM: también es atención', () => {
  const s = summarize(agentsOf([['pm-main', agent('pm', 'error', 'Planificando')]]), [], NOW);
  assert.equal(s.headline, 'Atención: el PM tiene un problema.');
});

test('sprint cerrado: todos los agentes terminados', () => {
  const agents = agentsOf([
    ['pm-main', agent('pm', 'done', 'Sprint cerrado')],
    ['dev-alpha', agent('engineering', 'done', 'Tarea completada')],
    ['dev-beta', agent('engineering', 'done', 'Dashboard terminado')],
    ['qa-1', agent('qa', 'done', 'QA aprobado')],
    ['docs-1', agent('docs', 'done', 'Docs publicadas')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.headline, '¡Sprint cerrado! Todo el trabajo está terminado.');
  assert.equal(s.story, 'Ya hay 4 tareas terminadas y todo va bien, sin errores.');
  assert.deepEqual(
    s.departments.map((d) => d.text),
    [
      'el PM ha dado el trabajo por cerrado',
      'el dev backend terminó su tarea; el dev frontend terminó (dashboard terminado)',
      'QA terminó (QA aprobado)',
      'Docs terminó (docs publicadas)',
    ],
  );
});

test('todos libres: todo tranquilo sin balance de tareas', () => {
  const agents = agentsOf([
    ['pm-main', agent('pm', 'idle', 'Fin de la jornada')],
    ['dev-alpha', agent('engineering', 'idle', 'Esperando tareas')],
    ['qa-1', agent('qa', 'idle', 'Esperando tareas')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.headline, 'Todo tranquilo: el equipo espera nuevas tareas.');
  assert.equal(s.story, 'Todo va bien, sin errores.');
});

test('plurales: una tarea terminada en singular, y varias con activos', () => {
  const s = summarize(agentsOf([
    ['dev-alpha', agent('engineering', 'done', 'Tarea completada')],
    ['dev-beta', agent('engineering', 'working', 'Edit: App.jsx')],
  ]), [], NOW);
  assert.equal(s.story, 'El dev frontend está editando App.jsx. Ya hay 1 tarea terminada y todo va bien, sin errores.');
});

test('instancias repetidas del mismo tipo se distinguen con su sufijo', () => {
  const agents = agentsOf([
    ['dev-beta#be82', agent('engineering', 'working', 'Edit: App.jsx')],
    ['dev-beta#7f01', agent('engineering', 'working', 'Bash: npm run build')],
  ]);
  const s = summarize(agents, [], NOW);
  assert.equal(s.headline, 'El equipo está en marcha: el dev frontend (be82) y el dev frontend (7f01) están activos.');
  assert.equal(
    s.departments[0].text,
    'el dev frontend (be82) está editando App.jsx; el dev frontend (7f01) está compilando',
  );
});

test('ningún texto muestra ids crudos ni rutas completas', () => {
  const agents = agentsOf([
    PM,
    ['dev-beta#be82', agent('engineering', 'working', 'Edit: C:\\pixel-corp\\client\\src\\App.jsx')],
    ['dev-alpha#aa11', agent('engineering', 'error', 'Bash: cd server && npm test')],
  ]);
  const log = [{ agentId: 'dev-alpha#aa11', status: 'error', task: 'Bash: cd server && npm test', timestamp: NOW - 5000 }];
  const s = summarize(agents, log, NOW);
  const texts = [s.headline, s.story, ...s.departments.map((d) => d.text), ...s.highlights];
  for (const t of texts) {
    assert.ok(!t.includes('#'), `id crudo en: ${t}`);
    assert.ok(!t.includes('C:\\'), `ruta completa en: ${t}`);
  }
  assert.match(s.departments[1].text, /pasando los tests/);
});

test('highlights: frases que empiezan por el tiempo, con reintento tras error', () => {
  const agents = agentsOf([
    ['dev-alpha', agent('engineering', 'working', 'Reintento: corrigiendo /login')],
    ['dev-beta', agent('engineering', 'done', 'Dashboard terminado')],
  ]);
  // Log más reciente primero.
  const log = [
    { agentId: 'dev-alpha', status: 'working', task: 'Reintento: corrigiendo /login', timestamp: NOW - 2000 },
    { agentId: 'dev-alpha', status: 'error', task: 'Test de /login falla', timestamp: NOW - 40_000 },
    { agentId: 'dev-beta', status: 'done', task: 'Dashboard terminado', timestamp: NOW - 120_000 },
  ];
  const s = summarize(agents, log, NOW);
  assert.deepEqual(s.highlights, [
    'Hace un momento, el dev backend volvió a intentarlo tras un error (corrigiendo /login).',
    'Hace 40 segundos, el dev backend tuvo un problema (test de /login falla).',
    'Hace 2 minutos, el dev frontend terminó (dashboard terminado).',
  ]);
  assert.equal(s.story, 'El dev backend está corrigiendo /login. Ya hay 1 tarea terminada y todo va bien, sin errores.');
});

test('highlights: se limitan a 4 y son los más recientes', () => {
  const log = Array.from({ length: 10 }, (_, i) => ({
    agentId: 'qa-1', status: 'error', task: `Fallo ${i}`, timestamp: NOW - i * 1000,
  }));
  const s = summarize(agentsOf([['qa-1', agent('qa', 'error')]]), log, NOW);
  assert.equal(s.highlights.length, 4);
  assert.equal(s.highlights[0], 'Hace un momento, QA tuvo un problema (fallo 0).');
});

test('mismo estado y mismo instante: mismo texto', () => {
  const build = () => agentsOf([
    PM,
    ['dev-alpha', agent('engineering', 'error', 'Test de /login falla')],
    ['qa-1', agent('qa', 'reviewing', 'Revisando /login')],
  ]);
  const log = [{ agentId: 'dev-alpha', status: 'error', task: 'Test de /login falla', timestamp: NOW - 9000 }];
  assert.deepEqual(summarize(build(), log, NOW), summarize(build(), log, NOW));
});

test('ticks sin cambios de estado: solo cambian los textos de tiempo', () => {
  const agents = agentsOf([
    ['dev-beta', agent('engineering', 'working', 'Edit: App.jsx')],
    ['qa-1', agent('qa', 'reviewing', 'Revisando /login')],
  ]);
  const a = summarize(agents, [], NOW);
  const b = summarize(agents, [], NOW + 1000);
  assert.deepEqual(a, b);
});

test('countStatuses excluye al PM y relativeTime conserva su formato', () => {
  const agents = agentsOf([
    PM,
    ['dev-alpha', agent('engineering', 'working')],
    ['qa-1', agent('qa', 'done')],
  ]);
  assert.deepEqual(countStatuses(agents), { idle: 0, working: 1, reviewing: 0, done: 1, error: 0, total: 2 });
  assert.equal(relativeTime(NOW - 5000, NOW), 'hace 5 s');
  assert.equal(relativeTime(NOW - 180_000, NOW), 'hace 3 min');
  assert.equal(relativeTime(NOW - 2 * 3600_000, NOW), 'hace 2 h');
  assert.equal(relativeTime(NOW + 5000, NOW), 'hace 0 s');
  assert.equal(DEPT_LABEL.docs, 'Documentación');
});
