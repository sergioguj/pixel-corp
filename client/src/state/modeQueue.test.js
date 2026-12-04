import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enqueueMode, cancelLastMode, consumeModeEcho, resolveHello } from './modeQueue.js';

test('un solo cambio: su eco vacía la cola y persiste ese modo', () => {
  const queue = enqueueMode([], 'auto');
  assert.deepEqual(consumeModeEcho(queue, 'auto'), { queue: [], persist: 'auto' });
});

test('dos cambios seguidos: el primer eco no persiste; el segundo persiste el último elegido', () => {
  let queue = enqueueMode(enqueueMode([], 'auto'), 'plan');
  let r = consumeModeEcho(queue, 'auto');
  assert.deepEqual(r, { queue: ['plan'], persist: null });
  r = consumeModeEcho(r.queue, 'plan');
  assert.deepEqual(r, { queue: [], persist: 'plan' });
});

test('un eco sin petición pendiente no cambia la cola ni persiste (cambios del servidor)', () => {
  assert.deepEqual(consumeModeEcho([], 'acceptEdits'), { queue: [], persist: null });
});

test('un eco inválido no se persiste aunque vacíe la cola', () => {
  assert.deepEqual(consumeModeEcho(['auto'], 'dontAsk'), { queue: [], persist: null });
});

test('cancelLastMode quita solo el último pedido (envío fallido)', () => {
  assert.deepEqual(cancelLastMode(['auto', 'plan']), ['auto']);
  assert.deepEqual(cancelLastMode([]), []);
});

test('hello sin cambios pendientes: vacía la cola, no persiste y permite sincronizar la preferencia', () => {
  assert.deepEqual(resolveHello([], 'plan'), { queue: [], persist: null, syncPref: true });
});

test('hello con cambio pendiente (corte): persiste el modo del hello y no reenvía la preferencia antigua', () => {
  assert.deepEqual(resolveHello(['auto'], 'plan'), { queue: [], persist: 'plan', syncPref: false });
});

test('hello con modo inválido y pendiente: no persiste nada basura', () => {
  assert.deepEqual(resolveHello(['auto'], 'dontAsk'), { queue: [], persist: null, syncPref: false });
});
