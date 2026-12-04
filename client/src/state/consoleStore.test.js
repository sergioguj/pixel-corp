import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyConsoleMessage,
  reduceConsole,
  initialConsoleState,
  currentDialog,
  cleanDialogText,
  splitCodeBlocks,
  firstSentence,
  speechOf,
  paginate,
  wrapLines,
  nextMode,
  toolPhrase,
  CONSOLE_MODES,
  DISABLED_TEXT,
  GREETING,
} from './consoleStore.js';

const apply = (state, ...msgs) => msgs.reduce((s, m) => applyConsoleMessage(s, m), state);

test('wrapLines corta por palabras y parte las palabras demasiado largas', () => {
  assert.deepEqual(wrapLines('uno dos tres', 7), ['uno dos', 'tres']);
  assert.deepEqual(wrapLines('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
  assert.deepEqual(wrapLines('a\n\nb', 10), ['a', '', 'b']);
  assert.deepEqual(wrapLines('', 10), ['']);
});

test('paginate reparte en páginas de como mucho `rows` líneas de `cols` caracteres', () => {
  const text = 'Esta es una frase bastante larga para comprobar que la paginación parte el texto en varias páginas de diálogo.';
  const pages = paginate(text, 16, 2);
  assert.ok(pages.length > 1);
  for (const page of pages) {
    const lines = page.split('\n');
    assert.ok(lines.length <= 2);
    for (const line of lines) assert.ok(line.length <= 16, `línea demasiado larga: "${line}"`);
  }
  assert.equal(pages.join(' ').replace(/\s+/g, ' '), text);
});

test('paginate devuelve siempre al menos una página', () => {
  assert.deepEqual(paginate('', 20, 3), ['']);
  assert.deepEqual(paginate('corto', 20, 3), ['corto']);
});

test('nextMode cicla los modos y un modo desconocido vuelve al primero', () => {
  assert.deepEqual(CONSOLE_MODES, ['manual', 'acceptEdits', 'plan', 'auto']);
  assert.equal(nextMode('manual'), 'acceptEdits');
  assert.equal(nextMode('acceptEdits'), 'plan');
  assert.equal(nextMode('plan'), 'auto');
  assert.equal(nextMode('auto'), 'manual');
  assert.equal(nextMode('bypassPermissions'), 'manual');
});

test('hello reconstruye la conversación desde el historial y fija modo, busy y sesión', () => {
  const state = apply(initialConsoleState(), { type: 'busy', busy: true }, {
    type: 'hello',
    enabled: true,
    mode: 'plan',
    busy: false,
    sessionId: 's-1',
    history: [
      { type: 'say', role: 'user', text: 'hola' },
      { type: 'say', role: 'claude', text: '¿Qué necesitas?' },
      { type: 'tool', name: 'Read', input: 'client/src/App.jsx' },
      { type: 'turnEnd', ok: true },
    ],
  });
  assert.equal(state.enabled, true);
  assert.equal(state.mode, 'plan');
  assert.equal(state.busy, false);
  assert.equal(state.sessionId, 's-1');
  assert.deepEqual(state.messages.map((m) => m.kind), ['say', 'say', 'tool']);
  assert.equal(state.messages[2].text, 'CLAUDE está leyendo App.jsx…');
});

test('hello con enabled false añade el aviso del sistema', () => {
  const state = applyConsoleMessage(initialConsoleState(), { type: 'hello', enabled: false, mode: 'manual', busy: false, history: [] });
  assert.equal(state.enabled, false);
  assert.equal(state.messages.at(-1).role, 'system');
  assert.equal(state.messages.at(-1).text, DISABLED_TEXT);
});

test('say, tool y turnEnd: el turno empieza y termina con busy', () => {
  const started = reduceConsole(initialConsoleState(), { type: '@prompt', text: 'ejecuta los tests' });
  assert.equal(started.busy, true);
  assert.equal(started.messages[0].role, 'user');

  const state = apply(started,
    { type: 'tool', name: 'Bash', input: 'npm test' },
    { type: 'say', role: 'claude', text: 'Todo en verde.' },
    { type: 'turnEnd', ok: true, costUsd: 0.01 },
  );
  assert.equal(state.busy, false);
  assert.equal(state.messages[1].text, 'CLAUDE está pasando los tests…');
  assert.equal(state.messages[2].text, 'Todo en verde.');
});

test('el eco del prompt del servidor no duplica el mensaje local', () => {
  const state = apply(reduceConsole(initialConsoleState(), { type: '@prompt', text: 'hola' }), { type: 'say', role: 'user', text: 'hola' });
  assert.equal(state.messages.length, 1);
});

test('ask queda pendiente hasta askResolved o respuesta local', () => {
  const asked = applyConsoleMessage(initialConsoleState(), { type: 'ask', id: 7, tool: 'Bash', input: 'npm test' });
  assert.equal(asked.pendingAsk.id, 7);
  assert.equal(asked.pendingAsk.text, 'Quiero ejecutar `npm test`. ¿Me dejas?');
  assert.equal(currentDialog(asked).text, 'Quiero ejecutar npm test. ¿Me dejas?');
  assert.equal(currentDialog(asked).interactive, 'permission');

  const answered = reduceConsole(asked, { type: '@answer', id: 7, allow: false });
  assert.equal(answered.pendingAsk, null);
  assert.equal(answered.messages.at(-1).answer, false);

  const resolvedByServer = applyConsoleMessage(asked, { type: 'askResolved', id: 7, allow: true });
  assert.equal(resolvedByServer.pendingAsk, null);
  assert.equal(resolvedByServer.messages.at(-1).answer, true);
});

test('mode válido cambia el modo y uno inválido se ignora', () => {
  const state = initialConsoleState();
  assert.equal(applyConsoleMessage(state, { type: 'mode', mode: 'auto' }).mode, 'auto');
  assert.equal(applyConsoleMessage(state, { type: 'mode', mode: 'dontAsk' }), state);
});

test('mensajes desconocidos devuelven el mismo estado', () => {
  const state = initialConsoleState();
  assert.equal(applyConsoleMessage(state, { type: 'ping' }), state);
  assert.equal(applyConsoleMessage(state, null), state);
});

test('error del servidor se muestra como mensaje del sistema', () => {
  const state = applyConsoleMessage(initialConsoleState(), { type: 'error', message: 'cola llena' });
  assert.equal(state.messages[0].role, 'system');
  assert.equal(state.messages[0].text, 'Error: cola llena');
});

test('@status y @clear conservan conexión, modo y disponibilidad', () => {
  const connected = reduceConsole(initialConsoleState(), { type: '@status', connected: true });
  assert.equal(connected.connected, true);
  const busy = reduceConsole(apply(connected, { type: 'mode', mode: 'plan' }, { type: 'hello', enabled: true, history: [] }), { type: '@prompt', text: 'x' });
  const cleared = reduceConsole(busy, { type: '@clear' });
  assert.equal(cleared.messages.length, 0);
  assert.equal(cleared.busy, false);
  assert.equal(cleared.connected, true);
  assert.equal(cleared.enabled, true);
  assert.equal(cleared.mode, 'plan');
});

test('currentDialog: saludo, última frase de CLAUDE y "Trabajando en ello…" mientras hay turno', () => {
  const initial = initialConsoleState();
  assert.equal(currentDialog(initial).text, GREETING);

  const sent = reduceConsole(initial, { type: '@prompt', text: 'hola' });
  assert.equal(currentDialog(sent).text, '');
  assert.equal(currentDialog(sent).thinking, true);
  assert.equal(currentDialog(sent).speaker, 'CLAUDE');

  const replied = apply(sent, { type: 'say', role: 'claude', text: 'Aquí estoy.' }, { type: 'turnEnd', ok: true });
  assert.equal(currentDialog(replied).text, 'Aquí estoy.');
  assert.equal(currentDialog(replied).speaker, 'CLAUDE');
});

test('toolPhrase sin detalle usa una frase genérica', () => {
  assert.equal(toolPhrase('Foo', ''), 'usando una herramienta');
  assert.equal(toolPhrase('Grep', 'createState'), 'buscando «createState»');
});

test('role: hello sin role es active; readonly se fija desde hello o mensaje role', () => {
  assert.equal(initialConsoleState().role, 'active');
  assert.equal(apply(initialConsoleState(), { type: 'hello', enabled: true, history: [] }).role, 'active');
  const ro = apply(initialConsoleState(), { type: 'hello', enabled: true, role: 'readonly', history: [] });
  assert.equal(ro.role, 'readonly');
  assert.equal(applyConsoleMessage(ro, { type: 'role', role: 'active' }).role, 'active');
  assert.equal(applyConsoleMessage(initialConsoleState(), { type: 'role', role: 'readonly' }).role, 'readonly');
});

test('readonly: no se optimiza @prompt, @answer ni @clear', () => {
  const ro = apply(initialConsoleState(), { type: 'hello', enabled: true, role: 'readonly', history: [] }, { type: 'ask', id: 1, tool: 'Bash', input: 'x' });
  assert.equal(reduceConsole(ro, { type: '@prompt', text: 'hola' }), ro);
  assert.equal(reduceConsole(ro, { type: '@answer', id: 1, allow: true }), ro);
  assert.equal(reduceConsole(ro, { type: '@clear' }), ro);
  assert.equal(ro.pendingAsk.id, 1);
});

test('@prompt no se aplica mientras hay turno en curso', () => {
  const busy = apply(initialConsoleState(), { type: 'busy', busy: true });
  assert.equal(reduceConsole(busy, { type: '@prompt', text: 'otro' }), busy);
});

test('@promptFailed retira el prompt optimista y revierte busy', () => {
  const sent = reduceConsole(initialConsoleState(), { type: '@prompt', text: 'hola' });
  const failed = reduceConsole(sent, { type: '@promptFailed' });
  assert.equal(failed.busy, false);
  assert.equal(failed.messages.length, 0);
});

test('error con prompt optimista sin confirmar: revierte busy y retira el prompt', () => {
  const sent = reduceConsole(initialConsoleState(), { type: '@prompt', text: 'hola' });
  const errored = applyConsoleMessage(sent, { type: 'error', message: 'solo lectura' });
  assert.equal(errored.busy, false);
  assert.equal(errored.optimisticId, null);
  assert.deepEqual(errored.messages.map((m) => m.text), ['Error: solo lectura']);
});

test('error sin prompt optimista no toca busy', () => {
  const busy = apply(initialConsoleState(), { type: 'busy', busy: true });
  const errored = applyConsoleMessage(busy, { type: 'error', message: 'fallo' });
  assert.equal(errored.busy, true);
});

test('una respuesta del servidor confirma el prompt: un error posterior no lo retira', () => {
  const sent = reduceConsole(initialConsoleState(), { type: '@prompt', text: 'hola' });
  const acked = applyConsoleMessage(sent, { type: 'busy', busy: true });
  assert.equal(acked.optimisticId, null);
  const errored = applyConsoleMessage(acked, { type: 'error', message: 'otro' });
  assert.equal(errored.messages[0].text, 'hola');
  assert.equal(errored.busy, true);
});

test('dedupe del eco: el eco del servidor confirma sin duplicar el mensaje', () => {
  const sent = reduceConsole(initialConsoleState(), { type: '@prompt', text: 'hola' });
  const echoed = applyConsoleMessage(sent, { type: 'say', role: 'user', text: 'hola' });
  assert.equal(echoed.messages.length, 1);
  assert.equal(echoed.optimisticId, null);
});

const stream = (state, id, text) => applyConsoleMessage(state, { type: 'sayDelta', id, text });
const beatText = (state) => currentDialog(state).text;

test('cola: dos beats completos no se pisan y salen en orden', () => {
  const state = apply(initialConsoleState(),
    { type: 'say', role: 'claude', text: 'Primero.' },
    { type: 'say', role: 'claude', text: 'Segundo.' },
  );
  assert.equal(beatText(state), 'Primero.');
  const next = reduceConsole(state, { type: '@advanceBeat' });
  assert.equal(beatText(next), 'Segundo.');
  assert.equal(currentDialog(next).hasNext, false);
});

test('cola: un beat en streaming crece con los deltas y no se da por terminado sin say final', () => {
  let state = apply(initialConsoleState(), { type: 'sayStart', id: 'a' });
  state = stream(state, 'a', 'Hola ');
  state = stream(state, 'a', 'mundo.');
  assert.equal(beatText(state), 'Hola mundo.');
  assert.equal(currentDialog(state).final, false);
  // Un @advanceBeat sobre un beat que aún crece no lo quita de la cola.
  assert.equal(reduceConsole(state, { type: '@advanceBeat' }), state);
  state = stream(state, 'a', ' Seguimos.');
  assert.equal(beatText(state), 'Hola mundo. Seguimos.');
});

test('cola: el say final reemplaza el texto acumulado y cierra el beat', () => {
  let state = apply(initialConsoleState(), { type: 'sayStart', id: 'a' });
  state = stream(state, 'a', 'Hola ');
  state = stream(state, 'a', 'wor');
  state = applyConsoleMessage(state, { type: 'say', role: 'claude', text: 'Hola **mundo**.', id: 'a' });
  assert.equal(state.messages.filter((m) => m.kind === 'say').length, 1);
  assert.equal(state.messages[0].text, 'Hola **mundo**.');
  assert.equal(currentDialog(state).final, true);
  assert.equal(beatText(state), 'Hola mundo.');
});

test('cola: un say sin sayStart previo es un mensaje completo', () => {
  const state = applyConsoleMessage(initialConsoleState(), { type: 'say', role: 'claude', text: 'Completo.' });
  assert.equal(currentDialog(state).final, true);
  assert.equal(state.queue.length, 1);
});

test('cola: @prompt descarta los beats pendientes de turnos anteriores', () => {
  let state = apply(initialConsoleState(), { type: 'say', role: 'claude', text: 'Uno.' }, { type: 'say', role: 'claude', text: 'Dos.' }, { type: 'turnEnd', ok: true });
  assert.equal(state.queue.length, 2);
  state = reduceConsole(state, { type: '@prompt', text: 'nuevo' });
  assert.deepEqual(state.queue, []);
  assert.equal(currentDialog(state).thinking, true);
});

test('cola: @skipToLast salta al último beat visible', () => {
  const state = apply(initialConsoleState(), { type: 'say', role: 'claude', text: 'A.' }, { type: 'say', role: 'claude', text: 'B.' }, { type: 'say', role: 'claude', text: 'C.' });
  const skipped = reduceConsole(state, { type: '@skipToLast' });
  assert.equal(beatText(skipped), 'C.');
  assert.equal(skipped.queue.length, 1);
});

test('vacío: un sayStart sin texto que nunca recibe say final no bloquea la cola ni se muestra', () => {
  let state = apply(initialConsoleState(), { type: 'say', role: 'claude', text: 'Antes.' });
  state = applyConsoleMessage(state, { type: 'sayStart', id: 'vacio' });
  state = stream(state, 'vacio', '  ');
  // El beat vacío no se muestra: sigue visible el anterior y no hay "hasNext" fantasma.
  assert.equal(beatText(state), 'Antes.');
  assert.equal(currentDialog(state).hasNext, false);
  // Un beat posterior sí sale aunque el vacío siga abierto.
  state = applyConsoleMessage(state, { type: 'say', role: 'claude', text: 'Después.' });
  const advanced = reduceConsole(state, { type: '@advanceBeat' });
  assert.equal(beatText(advanced), 'Después.');
});

test('vacío: turnEnd descarta el beat abierto sin texto y consolida el que sí lo tiene', () => {
  let state = apply(initialConsoleState(), { type: 'busy', busy: true });
  state = applyConsoleMessage(state, { type: 'sayStart', id: 'vacio' });
  state = applyConsoleMessage(state, { type: 'sayStart', id: 'con' });
  state = stream(state, 'con', 'Texto sin final');
  state = applyConsoleMessage(state, { type: 'turnEnd', ok: true });
  assert.equal(state.messages.some((m) => m.sid === 'vacio'), false);
  assert.equal(state.messages.some((m) => m.streaming), false);
  assert.deepEqual(state.queue.map((id) => state.messages.find((m) => m.id === id).text), ['Texto sin final']);
  assert.equal(currentDialog(state).final, true);
  assert.equal(currentDialog(state).thinking, false);
});

test('vacío: turnEnd sin nada visible descarta el beat vacío y el diálogo vuelve a la última frase', () => {
  let state = apply(initialConsoleState(), { type: 'say', role: 'claude', text: 'Hecho.' });
  state = reduceConsole(state, { type: '@prompt', text: 'x' });
  state = applyConsoleMessage(state, { type: 'sayStart', id: 'vacio' });
  state = applyConsoleMessage(state, { type: 'turnEnd', ok: true });
  assert.equal(state.messages.some((m) => m.sid === 'vacio'), false);
  assert.equal(currentDialog(state).text, 'Hecho.');
});

test('cleanDialogText quita markdown y resume los bloques de código', () => {
  assert.equal(cleanDialogText('**negrita** y __otra__'), 'negrita y otra');
  assert.equal(cleanDialogText('usa `npm test` ya'), 'usa npm test ya');
  assert.equal(cleanDialogText('# Título\n> cita'), 'Título\ncita');
  assert.equal(cleanDialogText('- uno\n* dos'), '• uno\n• dos');
  assert.equal(cleanDialogText('mira [la doc](https://x.dev) ya'), 'mira la doc ya');
  assert.equal(cleanDialogText('antes\n```js\na()\nb()\n```\ndespués'), 'antes\n[código: 2 líneas · ver historial]\ndespués');
  assert.equal(cleanDialogText('x\n```\nsin cerrar\nmás'), 'x\n[código: 2 líneas · ver historial]');
  assert.equal(cleanDialogText('snake_case se mantiene'), 'snake_case se mantiene');
});

test('splitCodeBlocks separa texto y código para el historial', () => {
  assert.deepEqual(splitCodeBlocks('hola\n```py\nx=1\n```\nfin'), [
    { type: 'text', text: 'hola' },
    { type: 'code', lang: 'py', text: 'x=1' },
    { type: 'text', text: 'fin' },
  ]);
  assert.deepEqual(splitCodeBlocks('```\nabierto'), [{ type: 'code', lang: '', text: 'abierto' }]);
});

test('firstSentence: primera frase, sin cortar "App.jsx" y con tope de 60 caracteres', () => {
  assert.equal(firstSentence('Miro App.jsx ahora. Luego sigo.'), 'Miro App.jsx ahora.');
  assert.equal(firstSentence('   '), null);
  const long = firstSentence('a'.repeat(100));
  assert.equal(long.length, 60);
  assert.ok(long.endsWith('…'));
});

test('speechOf: frase del beat visible de CLAUDE, ticker en curso y turnEnd', () => {
  const idle = speechOf(initialConsoleState());
  assert.equal(idle.text, 'Hola, soy CLAUDE.');
  assert.equal(idle.turnEndAt, null);

  // Turno en curso sin texto todavía: nada que decir.
  const user = apply(initialConsoleState(), { type: 'busy', busy: true }, { type: 'say', role: 'user', text: 'hola' });
  assert.equal(speechOf(user).text, null);

  const sys = applyConsoleMessage(initialConsoleState(), { type: 'error', message: 'fallo' });
  assert.equal(speechOf(sys).text, null);

  const tool = applyConsoleMessage(initialConsoleState(), { type: 'tool', name: 'Read', input: 'client/src/App.jsx' });
  assert.equal(speechOf(tool).text, 'Leyendo App.jsx…');

  const done = apply(initialConsoleState(), { type: 'say', role: 'claude', text: 'Listo. Todo bien.' }, { type: 'turnEnd', ok: true });
  assert.equal(speechOf(done).text, 'Listo.');
  assert.equal(typeof speechOf(done).turnEndAt, 'number');

  const failed = applyConsoleMessage(initialConsoleState(), { type: 'turnEnd', ok: false });
  assert.equal(failed.turnEndAt, null);
});

test('hello: el historial no se reproduce como diálogo', () => {
  const state = applyConsoleMessage(initialConsoleState(), { type: 'hello', enabled: true, busy: false, history: [
    { type: 'say', role: 'claude', text: 'Antiguo.' },
  ] });
  assert.deepEqual(state.queue, []);
  assert.equal(currentDialog(state).text, 'Antiguo.');
  assert.equal(currentDialog(state).instant, true);
});
