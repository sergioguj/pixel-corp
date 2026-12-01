import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitAgentId } from './agentId.js';

test('splitAgentId separa tipo y sufijo por el #', () => {
  assert.deepEqual(splitAgentId('dev-beta#be82'), { type: 'dev-beta', suffix: 'be82' });
});

test('splitAgentId usa el último # si hay varios', () => {
  assert.deepEqual(splitAgentId('a#b#cd'), { type: 'a#b', suffix: 'cd' });
});

test('splitAgentId sin # devuelve suffix null y el id completo', () => {
  assert.deepEqual(splitAgentId('pm-main'), { type: 'pm-main', suffix: null });
  assert.deepEqual(splitAgentId('dev-alpha'), { type: 'dev-alpha', suffix: null });
});

test('splitAgentId tolera valores nulos', () => {
  assert.deepEqual(splitAgentId(undefined), { type: '', suffix: null });
});
