import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyConsoleMessage,
  reduceConsole,
  initialConsoleState,
  currentDialog,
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
  assert.equal(asked.pendingAsk.text, 'CLAUDE quiere usar Bash: npm test. ¿Permitir?');
  assert.equal(currentDialog(asked).text, 'CLAUDE quiere usar Bash: npm test. ¿Permitir?');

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
  assert.equal(currentDialog(sent).text, 'Trabajando en ello…');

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
