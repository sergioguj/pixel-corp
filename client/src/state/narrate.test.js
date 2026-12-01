import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  friendlyName, humanizeTask, joinList, relativeTimeNatural, startsWithInfinitive,
} from './narrate.js';

test('humanizeTask: ejemplos reales del hook', () => {
  const cases = [
    ['Edit: C:\\pixel-corp\\client\\src\\App.jsx', 'editando App.jsx'],
    ['Write: C:\\repo\\notas.md', 'editando notas.md'],
    ['MultiEdit: /repo/src/index.js', 'editando index.js'],
    ['Read: /repo/README.md', 'leyendo README.md'],
    ['Read: C:\\repo\\docs\\SPEC.md', 'leyendo SPEC.md'],
    ['Bash: cd server && npm test', 'pasando los tests'],
    ['Bash: npm test', 'pasando los tests'],
    ['Bash: node --test src/', 'pasando los tests'],
    ['Bash: npm run build', 'compilando'],
    ['Bash: git commit -m x', 'guardando cambios'],
    ['Bash: git status', 'revisando el historial'],
    ['Bash: curl -s http://localhost:3001/health', 'probando la API'],
    ['Bash: npm install', 'instalando dependencias'],
    ['Bash: ls -la', 'ejecutando un comando'],
    ['Bash', 'ejecutando un comando'],
    ['Grep: pickAgent', 'buscando «pickAgent»'],
    ['Glob: **/*.js', 'buscando archivos'],
    ['Agent: Revisar código', 'delegando: revisar código'],
    ['WebFetch', 'consultando la web'],
    ['TodoWrite', 'organizando el trabajo'],
    ['LS: /x/y', 'revisando una carpeta'],
    ['NotebookEdit: /repo/analisis.ipynb', 'editando un notebook'],
    ['WebSearch: vite 8 changelog', 'consultando la web'],
    ['ExitPlanMode: {"plan":"..."}', 'organizando el trabajo'],
    ['EnterPlanMode', 'organizando el trabajo'],
    ['ToolSearch: {"query":"x"}', 'organizando el trabajo'],
    ['mcp__github__create_issue: {"title":"x"}', 'usando una integración'],
    ['mcp__srv__tool', 'usando una integración'],
    ['FooTool: {"secret":1}', 'usando una herramienta'],
    ['Reintento: Revisar código', 'revisar código'],
    ['reintento: Edit: a.js', 'editando a.js'],
    ['Docs', 'docs'],
    ['Bash: cat C:\\Users\\git-tools\\notas.txt', 'ejecutando un comando'],
    ['Bash: cd server && git status', 'revisando el historial'],
    ['Bash: cd server; npm run build', 'compilando'],
    ['Implementando endpoint /login', 'implementando endpoint /login'],
    ['Test de /login falla', 'test de /login falla'],
    ['QA aprobado', 'QA aprobado'],
    ['Reintento: corrigiendo /login', 'corrigiendo /login'],
    ['', ''],
    [undefined, ''],
  ];
  for (const [task, expected] of cases) {
    assert.equal(humanizeTask(task), expected, `task: ${JSON.stringify(task)}`);
  }
});

test('humanizeTask: tarea truncada por el hook se recorta con "…" y no rompe', () => {
  const long = `Implementando ${'x'.repeat(110)} …`;
  const out = humanizeTask(long);
  assert.ok(out.endsWith('…'));
  assert.ok(out.length <= 60, `longitud ${out.length}`);
  assert.equal(humanizeTask(`Read: C:\\${'carpeta\\'.repeat(20)}archivo.ts`), 'leyendo archivo.ts');
});

test('humanizeTask: herramienta con ruta muy larga usa solo el nombre del archivo', () => {
  assert.equal(humanizeTask(`Edit: C:\\${'carpeta\\'.repeat(15)}App.jsx`), 'editando App.jsx');
});

test('friendlyName: tipos conocidos, con y sin "#"', () => {
  assert.equal(friendlyName('dev-alpha'), 'el dev backend');
  assert.equal(friendlyName('dev-beta#be82'), 'el dev frontend');
  assert.equal(friendlyName('qa-1'), 'QA');
  assert.equal(friendlyName('qa-1#ab12'), 'QA');
  assert.equal(friendlyName('docs-1'), 'Docs');
  assert.equal(friendlyName('pm-main'), 'el PM');
});

test('friendlyName: sin desambiguar si hay una sola instancia', () => {
  assert.equal(friendlyName('dev-beta#be82', { 'dev-beta': 1 }), 'el dev frontend');
});

test('friendlyName: varias instancias del mismo tipo se distinguen con el sufijo', () => {
  assert.equal(friendlyName('dev-beta#be82', { 'dev-beta': 2 }), 'el dev frontend (be82)');
  assert.equal(friendlyName('dev-beta#7f01', { 'dev-beta': 2 }), 'el dev frontend (7f01)');
  // El conteo es por tipo: dev-alpha sigue siendo única aunque dev-beta tenga dos instancias.
  assert.equal(friendlyName('dev-alpha#aa11', { 'dev-beta': 2 }), 'el dev backend');
});

test('friendlyName: tipos desconocidos usan su nombre, sin el sufijo "#"', () => {
  assert.equal(friendlyName('foo-bot'), 'foo-bot');
  assert.equal(friendlyName('foo-bot#ab12'), 'foo-bot');
  assert.equal(friendlyName('foo-bot#ab12', { 'foo-bot': 2 }), 'foo-bot (ab12)');
  assert.equal(friendlyName(''), 'agente');
});

test('joinList: "A", "A y B", "A, B y C"', () => {
  assert.equal(joinList([]), '');
  assert.equal(joinList(['A']), 'A');
  assert.equal(joinList(['A', 'B']), 'A y B');
  assert.equal(joinList(['A', 'B', 'C']), 'A, B y C');
  assert.equal(joinList(['A', '', 'B']), 'A y B');
});

test('relativeTimeNatural: tramos de tiempo', () => {
  const now = 1_000_000_000;
  assert.equal(relativeTimeNatural(now - 3000, now), 'hace un momento');
  assert.equal(relativeTimeNatural(now - 10_000, now), 'hace 10 segundos');
  assert.equal(relativeTimeNatural(now - 30_000, now), 'hace 30 segundos');
  assert.equal(relativeTimeNatural(now - 60_000, now), 'hace 1 minuto');
  assert.equal(relativeTimeNatural(now - 180_000, now), 'hace 3 minutos');
  assert.equal(relativeTimeNatural(now - 3600_000, now), 'hace 1 hora');
  assert.equal(relativeTimeNatural(now - 2 * 3600_000, now), 'hace 2 horas');
  assert.equal(relativeTimeNatural(now + 5000, now), 'hace un momento');
});

test('humanizeTask: una herramienta desconocida nunca muestra su nombre ni su entrada', () => {
  const out = humanizeTask('LS: /x/y');
  assert.equal(out, 'revisando una carpeta');
  assert.doesNotMatch(humanizeTask('Otra_Cosa: {"a":[1,2]}'), /Otra_Cosa|\{/);
  assert.equal(humanizeTask('Otra_Cosa: {"a":[1,2]}'), 'usando una herramienta');
});

test('startsWithInfinitive: infinitivos frente a gerundios y sustantivos', () => {
  assert.equal(startsWithInfinitive('revisar código'), true);
  assert.equal(startsWithInfinitive('Editar README'), true);
  assert.equal(startsWithInfinitive('escribir tests'), true);
  assert.equal(startsWithInfinitive('editando App.jsx'), false);
  assert.equal(startsWithInfinitive('pasando los tests'), false);
  assert.equal(startsWithInfinitive('dashboard terminado'), false);
  assert.equal(startsWithInfinitive(''), false);
});
