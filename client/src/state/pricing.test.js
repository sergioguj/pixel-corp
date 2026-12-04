import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPrice, estimateCost } from './pricing.js';

const near = (actual, expected) => assert.ok(
  Math.abs(actual - expected) < 1e-9,
  `esperado ${expected}, obtenido ${actual}`,
);

test('resuelve por prefijo y la coincidencia más larga gana', () => {
  assert.equal(findPrice('claude-opus-5-5').input, 4);
  assert.equal(findPrice('claude-opus-5').input, 5);
  assert.equal(findPrice('claude-sonnet-5-5').cacheRead, 0.1);
  assert.equal(findPrice('claude-sonnet-5').cacheRead, 0.2);
});

test('un id con sufijo de fecha se resuelve por su familia', () => {
  assert.equal(findPrice('claude-sonnet-5-5-20260101').input, 2);
  assert.equal(findPrice('claude-sonnet-5-5-20260101').cacheRead, 0.1);
  assert.equal(findPrice('claude-sonnet-5-20250929').cacheRead, 0.2);
  assert.equal(findPrice('claude-haiku-4-20250101').output, 5);
});

test('un prefijo no coincide a mitad de segmento', () => {
  // "claude-opus-5-50" no es "claude-opus-5-5": cae en la familia opus-5.
  assert.equal(findPrice('claude-opus-5-50').input, 5);
  assert.equal(findPrice('claude-haiku-40'), null);
});

test('cacheWrite es 1.25 × input', () => {
  for (const model of ['claude-opus-4', 'claude-sonnet-4', 'claude-haiku-5-5']) {
    const price = findPrice(model);
    near(price.cacheWrite, price.input * 1.25);
  }
});

test('modelo desconocido o no válido: null', () => {
  assert.equal(findPrice('gpt-4o'), null);
  assert.equal(findPrice(''), null);
  assert.equal(findPrice(undefined), null);
  assert.equal(estimateCost({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, 'gpt-4o'), null);
});

test('estimateCost: USD por millón de tokens sumando los 4 campos', () => {
  // Sonnet 5.5: 1M input (2) + 1M output (10) + 1M cacheRead (0.1) + 1M cacheWrite (2.5).
  const cost = estimateCost(
    { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 },
    'claude-sonnet-5-5',
  );
  near(cost, 14.6);
});

test('estimateCost: consumo pequeño con caché dominante (haiku 5.5)', () => {
  // 10k input (0.1 $/M), 2k output (0.5 $/M), 500k cacheRead (0.01 $/M), 20k cacheWrite (0.125 $/M).
  const cost = estimateCost(
    { input: 10_000, output: 2_000, cacheRead: 500_000, cacheWrite: 20_000 },
    'claude-haiku-5-5-20260101',
  );
  near(cost, 0.001 + 0.001 + 0.005 + 0.0025);
});

test('estimateCost con ceros es 0', () => {
  assert.equal(estimateCost({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, 'claude-opus-4'), 0);
});
