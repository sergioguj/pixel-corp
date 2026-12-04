import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activationGate, blocksKeyUp, blocksKeyboardClick, isActivationKey } from './choiceGate.js';

test('isActivationKey: solo Enter y Espacio', () => {
  assert.equal(isActivationKey('Enter'), true);
  assert.equal(isActivationKey(' '), true);
  assert.equal(isActivationKey('ArrowDown'), false);
  assert.equal(isActivationKey('Escape'), false);
});

test('activationGate: la repetición automática de Enter/Espacio nunca elige', () => {
  assert.deepEqual(activationGate({ key: 'Enter', repeat: true, armed: false }), { pass: false, arm: false });
  assert.deepEqual(activationGate({ key: ' ', repeat: true, armed: true }), { pass: false, arm: false });
});

test('activationGate: una tecla pulsada antes de montar (solo repeticiones) no arma ni elige', () => {
  // Sin armar: cualquier repetición se bloquea; ningún keydown de esa tecla arma el menú.
  for (let i = 0; i < 5; i++) {
    assert.equal(activationGate({ key: 'Enter', repeat: true, armed: false }).pass, false);
  }
});

test('activationGate: una pulsación nueva tras montar pasa y arma el menú', () => {
  assert.deepEqual(activationGate({ key: 'Enter', repeat: false, armed: false }), { pass: true, arm: true });
  assert.deepEqual(activationGate({ key: ' ', repeat: false, armed: true }), { pass: true, arm: false });
});

test('activationGate: otras teclas siempre pasan sin armar', () => {
  assert.deepEqual(activationGate({ key: 'ArrowDown', repeat: true, armed: false }), { pass: true, arm: false });
  assert.deepEqual(activationGate({ key: 'Escape', repeat: false, armed: false }), { pass: true, arm: false });
});

test('blocksKeyUp: el keyup de Espacio/Enter antes de armar no activa el botón', () => {
  assert.equal(blocksKeyUp({ key: ' ', armed: false }), true);
  assert.equal(blocksKeyUp({ key: 'Enter', armed: false }), true);
  assert.equal(blocksKeyUp({ key: ' ', armed: true }), false);
  assert.equal(blocksKeyUp({ key: 'ArrowUp', armed: false }), false);
});

test('blocksKeyboardClick: clic de teclado sin armar se ignora; el de ratón siempre llega', () => {
  assert.equal(blocksKeyboardClick({ detail: 0, armed: false }), true);
  assert.equal(blocksKeyboardClick({ detail: 0, armed: true }), false);
  assert.equal(blocksKeyboardClick({ detail: 1, armed: false }), false);
});
