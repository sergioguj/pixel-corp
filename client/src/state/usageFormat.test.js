import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTokens, formatCost } from './usageFormat.js';

test('formatTokens: formato compacto en es-ES', () => {
  assert.equal(formatTokens(0), '0');
  assert.equal(formatTokens(950), '950');
  assert.equal(formatTokens(12_345), '12,3k');
  assert.equal(formatTokens(1_000), '1k');
  assert.equal(formatTokens(1_200_000), '1,2M');
  assert.equal(formatTokens(999_960), '1M');
});

test('formatCost: dos decimales, guion si es null, resto pequeño', () => {
  assert.equal(formatCost(0.42), '$0.42');
  assert.equal(formatCost(0), '$0.00');
  assert.equal(formatCost(0.0095), '<$0.01');
  assert.equal(formatCost(null), '—');
});
