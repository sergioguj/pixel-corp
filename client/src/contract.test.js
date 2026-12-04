import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePlan } from './contract.js';

const W = { usedPercentage: 42, resetsAt: 1_800_000_000 };

test('plan válido con ambas ventanas: normaliza y no deja claves extra', () => {
  const r = validatePlan({ fiveHour: { ...W, extra: 1 }, sevenDay: W, timestamp: 5, junk: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.plan, { fiveHour: W, sevenDay: W, timestamp: 5 });
});

test('una ventana null es válida si la otra existe', () => {
  const r = validatePlan({ fiveHour: null, sevenDay: W, timestamp: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.plan.fiveHour, null);
});

test('admite porcentajes por encima de 100', () => {
  assert.equal(validatePlan({ fiveHour: { ...W, usedPercentage: 140 }, sevenDay: null, timestamp: 1 }).ok, true);
});

test('rechaza si ambas ventanas son null', () => {
  const r = validatePlan({ fiveHour: null, sevenDay: null, timestamp: 1 });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /al menos una ventana/);
});

test('rechaza valores fuera de regla', () => {
  const bad = [
    null,
    [],
    { fiveHour: { ...W, usedPercentage: -1 }, sevenDay: null, timestamp: 1 },
    { fiveHour: { ...W, usedPercentage: NaN }, sevenDay: null, timestamp: 1 },
    { fiveHour: { ...W, resetsAt: 0 }, sevenDay: null, timestamp: 1 },
    { fiveHour: { ...W, resetsAt: '1800000000' }, sevenDay: null, timestamp: 1 },
    { fiveHour: 'x', sevenDay: null, timestamp: 1 },
    { fiveHour: W, sevenDay: null, timestamp: Infinity },
    { fiveHour: W, sevenDay: null, timestamp: '1' },
  ];
  for (const input of bad) {
    const r = validatePlan(input);
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.ok(r.errors.length > 0);
  }
});

test('validatePlan: ventana ausente cuenta como null y sin timestamp usa Date.now() (paridad con el servidor)', () => {
  const W = { usedPercentage: 10, resetsAt: 1_800_000_000 };
  const r = validatePlan({ sevenDay: W });
  assert.equal(r.ok, true);
  assert.equal(r.plan.fiveHour, null);
  assert.equal(typeof r.plan.timestamp, 'number');
  assert.equal(validatePlan({ fiveHour: W, timestamp: null }).ok, true);
  assert.equal(validatePlan({ timestamp: 5 }).ok, false);
});
