import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shortLabel } from './label.js';

test('shortLabel sin sufijo trunca el id tal cual (no inventa abreviaturas)', () => {
  assert.equal(shortLabel('pm-main', 8), 'pm-main');
  assert.equal(shortLabel('dev-alpha', 8), 'dev-alph');
  assert.equal(shortLabel('abcdefghijk', 8), 'abcdefgh');
});

test('shortLabel con sufijo abrevia el tipo y conserva el sufijo', () => {
  assert.equal(shortLabel('dev-beta#be82', 8), 'bet be82');
  assert.equal(shortLabel('dev-alpha#9f3c', 8), 'alp 9f3c');
});

test('shortLabel pliega el tipo numérico sin perder el sufijo', () => {
  assert.equal(shortLabel('qa-1#9f3c', 8), 'qa1 9f3c');
});

test('instancias del mismo tipo dan etiquetas distintas', () => {
  assert.notEqual(shortLabel('dev-beta#be82', 8), shortLabel('dev-beta#4k2x', 8));
});

test('shortLabel nunca supera maxChars', () => {
  const ids = ['dev-beta#be82', 'docs-1#abcd', 'engineering-worker#zz99', 'x'.repeat(30), 'a-b-c-d-e-f#gh', 'pm-main', 'dev#'];
  for (const id of ids) {
    for (const max of [4, 8, 12]) {
      assert.ok(shortLabel(id, max).length <= max, `${id} @${max} -> ${shortLabel(id, max)}`);
    }
  }
});

test('shortLabel tolera valores nulos', () => {
  assert.equal(shortLabel(undefined, 8), '');
});
