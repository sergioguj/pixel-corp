import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyConsoleMessage, reduceConsole, initialConsoleState, currentDialog } from './consoleStore.js';

const apply = (state, ...msgs) => msgs.reduce((s, m) => applyConsoleMessage(s, m), state);

/* ---------- H3: busy:false y beats en streaming ---------- */

test('busy:false sin turnEnd cierra el beat en streaming con texto y la cola puede avanzar', () => {
  let state = apply(
    initialConsoleState(),
    { type: 'busy', busy: true },
    { type: 'sayStart', id: 1 },
    { type: 'sayDelta', id: 1, text: 'hola' },
  );
  assert.equal(state.messages.at(-1).streaming, true);
  state = applyConsoleMessage(state, { type: 'busy', busy: false });
  assert.equal(state.busy, false);
  assert.equal(state.messages.at(-1).streaming, false);
  assert.equal(state.messages.at(-1).text, 'hola');
  assert.equal(currentDialog(state).final, true);
  state = reduceConsole(state, { type: '@advanceBeat' });
  assert.deepEqual(state.queue, []);
});

test('busy:false sin turnEnd descarta el beat en streaming vacío', () => {
  const state = apply(initialConsoleState(), { type: 'busy', busy: true }, { type: 'sayStart', id: 2 }, { type: 'busy', busy: false });
  assert.equal(state.messages.some((m) => m.streaming), false);
  assert.equal(state.messages.length, 0);
  assert.deepEqual(state.queue, []);
});

test('busy:true no cierra streams ni cambia compacting', () => {
  const compacting = { ...apply(initialConsoleState(), { type: 'sayStart', id: 3 }), compacting: true };
  const next = applyConsoleMessage(compacting, { type: 'busy', busy: true });
  assert.equal(next.messages.at(-1).streaming, true);
  assert.equal(next.compacting, true);
});

test('say con el id de un beat ya cerrado añade un mensaje nuevo y no sobrescribe el antiguo', () => {
  const state = apply(
    initialConsoleState(),
    { type: 'sayStart', id: 4 },
    { type: 'sayDelta', id: 4, text: 'primero' },
    { type: 'say', role: 'claude', id: 4, text: 'primero completo' },
  );
  const next = applyConsoleMessage(state, { type: 'say', role: 'claude', id: 4, text: 'segundo' });
  const claude = next.messages.filter((m) => m.kind === 'say' && m.role === 'claude');
  assert.deepEqual(claude.map((m) => m.text), ['primero completo', 'segundo']);
});

test('say final con el id de un stream abierto sí lo completa (no duplica)', () => {
  const state = apply(initialConsoleState(), { type: 'sayStart', id: 5 }, { type: 'sayDelta', id: 5, text: 'par' });
  const next = applyConsoleMessage(state, { type: 'say', role: 'claude', id: 5, text: 'parcial final' });
  assert.equal(next.messages.length, 1);
  assert.equal(next.messages[0].text, 'parcial final');
  assert.equal(next.messages[0].streaming, false);
});

/* ---------- H5: modo confirmado por el eco del servidor ---------- */

test('modo: @mode se muestra como pendiente y el eco del servidor lo confirma', () => {
  let state = apply(initialConsoleState(), { type: 'mode', mode: 'manual' });
  state = reduceConsole(state, { type: '@mode', mode: 'auto' });
  assert.equal(state.mode, 'auto');
  assert.equal(state.pendingMode, 'auto');
  assert.equal(state.confirmedMode, 'manual');
  state = applyConsoleMessage(state, { type: 'mode', mode: 'auto' });
  assert.equal(state.mode, 'auto');
  assert.equal(state.confirmedMode, 'auto');
  assert.equal(state.pendingMode, null);
});

test('modo: un error genérico no revierte; el eco del servidor (con el modo vigente) es la verdad', () => {
  let state = apply(initialConsoleState(), { type: 'mode', mode: 'plan' });
  state = reduceConsole(state, { type: '@mode', mode: 'auto' });
  state = applyConsoleMessage(state, { type: 'error', message: 'no permitido' });
  assert.equal(state.mode, 'auto');
  state = applyConsoleMessage(state, { type: 'mode', mode: 'plan' });
  assert.equal(state.mode, 'plan');
  assert.equal(state.confirmedMode, 'plan');
  assert.equal(state.pendingMode, null);
});

/* ---------- Point 1 de la revisión: beats con dos bloques y su say final tardío ---------- */

const claudeTexts = (state) => state.messages.filter((m) => m.kind === 'say' && m.role === 'claude').map((m) => m.text);

test('dos bloques: sayStart del bloque 1 cierra el 0 sin duplicar su say final tardío', () => {
  const state = apply(
    initialConsoleState(),
    { type: 'sayStart', id: 0 },
    { type: 'sayDelta', id: 0, text: 'uno' },
    { type: 'sayStart', id: 1 },
    { type: 'sayDelta', id: 1, text: 'dos' },
    { type: 'say', role: 'claude', id: 0, text: 'uno' },
    { type: 'say', role: 'claude', id: 1, text: 'dos' },
    { type: 'turnEnd', ok: true },
  );
  assert.deepEqual(claudeTexts(state), ['uno', 'dos']);
  assert.equal(state.messages.some((m) => m.streaming), false);
  assert.deepEqual(state.queue.length, 2);
});

test('dos bloques con say final del 0 antes de que empiece el 1 (orden natural)', () => {
  const state = apply(
    initialConsoleState(),
    { type: 'sayStart', id: 0 },
    { type: 'sayDelta', id: 0, text: 'uno' },
    { type: 'say', role: 'claude', id: 0, text: 'uno' },
    { type: 'sayStart', id: 1 },
    { type: 'sayDelta', id: 1, text: 'dos' },
    { type: 'say', role: 'claude', id: 1, text: 'dos' },
    { type: 'turnEnd', ok: true },
  );
  assert.deepEqual(claudeTexts(state), ['uno', 'dos']);
});

test('error entre el delta y el say final no duplica el beat en streaming', () => {
  const state = apply(
    initialConsoleState(),
    { type: 'sayStart', id: 0 },
    { type: 'sayDelta', id: 0, text: 'uno' },
    { type: 'error', message: 'fallo puntual' },
    { type: 'say', role: 'claude', id: 0, text: 'uno' },
    { type: 'turnEnd', ok: true },
  );
  assert.deepEqual(claudeTexts(state), ['uno']);
  assert.equal(state.messages.filter((m) => m.text === 'uno').length, 1);
  assert.equal(state.messages.find((m) => m.text === 'Error: fallo puntual').role, 'system');
});

test('un say final ya completado no se sobrescribe: un say repetido con el mismo id añade mensaje', () => {
  const state = apply(
    initialConsoleState(),
    { type: 'sayStart', id: 7 },
    { type: 'sayDelta', id: 7, text: 'a' },
    { type: 'say', role: 'claude', id: 7, text: 'a' },
    { type: 'say', role: 'claude', id: 7, text: 'b' },
  );
  assert.deepEqual(claudeTexts(state), ['a', 'b']);
});

test('modo: el eco con el modo real tras un fallo manda sobre el elegido', () => {
  let state = apply(initialConsoleState(), { type: 'mode', mode: 'plan' });
  state = reduceConsole(state, { type: '@mode', mode: 'auto' });
  state = apply(state, { type: 'mode', mode: 'plan' }, { type: 'error', message: 'rechazado' });
  assert.equal(state.mode, 'plan');
  assert.equal(state.pendingMode, null);
});

test('modo: un error sin cambio pendiente no toca el modo', () => {
  const state = apply(initialConsoleState(), { type: 'mode', mode: 'acceptEdits' }, { type: 'error', message: 'x' });
  assert.equal(state.mode, 'acceptEdits');
  assert.equal(state.confirmedMode, 'acceptEdits');
});

test('modo: @modeFailed (envío fallido) vuelve al modo confirmado', () => {
  let state = apply(initialConsoleState(), { type: 'mode', mode: 'manual' });
  state = reduceConsole(state, { type: '@mode', mode: 'auto' });
  state = reduceConsole(state, { type: '@modeFailed' });
  assert.equal(state.mode, 'manual');
  assert.equal(state.pendingMode, null);
});

test('modo: hello con el modo real descarta el cambio pendiente', () => {
  let state = reduceConsole(initialConsoleState(), { type: '@mode', mode: 'auto' });
  state = applyConsoleMessage(state, { type: 'hello', enabled: true, mode: 'plan', busy: false, history: [] });
  assert.equal(state.mode, 'plan');
  assert.equal(state.confirmedMode, 'plan');
  assert.equal(state.pendingMode, null);
});

test('modo: @reset fija el modo confirmado y @clear conserva modo confirmado y pendiente', () => {
  const reset = reduceConsole(initialConsoleState(), { type: '@reset', mode: 'acceptEdits' });
  assert.equal(reset.confirmedMode, 'acceptEdits');
  assert.equal(reset.mode, 'acceptEdits');
  const pending = reduceConsole(apply(reset, { type: 'mode', mode: 'acceptEdits' }), { type: '@mode', mode: 'plan' });
  const cleared = reduceConsole(pending, { type: '@clear' });
  assert.equal(cleared.mode, 'plan');
  assert.equal(cleared.confirmedMode, 'acceptEdits');
  assert.equal(cleared.pendingMode, 'plan');
});
