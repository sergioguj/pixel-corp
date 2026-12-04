import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPlan, describeWindow, crossings, formatDuration } from './planStore.js';

const NOW = 1_800_000_000_000;
const EPOCH_S = NOW / 1000;
const win = (usedPercentage, resetsAt = EPOCH_S + 3600) => ({ usedPercentage, resetsAt });
const plan = (timestamp, fiveHour = null, sevenDay = null) => ({ fiveHour, sevenDay, timestamp });

test('applyPlan: sin plan previo, adopta el entrante', () => {
  const p = plan(1, win(10));
  assert.equal(applyPlan(null, p), p);
});

test('applyPlan: ignora un plan con timestamp menor y conserva la referencia', () => {
  const current = plan(200, win(50));
  const stale = plan(100, win(90));
  assert.equal(applyPlan(current, stale), current);
  const newer = plan(300, win(60));
  assert.equal(applyPlan(current, newer), newer);
});

test('describeWindow: null si la ventana no existe', () => {
  assert.equal(describeWindow(null, NOW), null);
});

test('describeWindow: porcentaje, nivel y cuenta atrás', () => {
  const d = describeWindow(win(42, EPOCH_S + 2 * 3600 + 13 * 60), NOW);
  assert.equal(d.percent, 42);
  assert.equal(d.level, 'ok');
  assert.equal(d.expired, false);
  assert.equal(d.resetsInMs, (2 * 3600 + 13 * 60) * 1000);
  assert.equal(d.resetsAtMs, (EPOCH_S + 2 * 3600 + 13 * 60) * 1000);
});

test('describeWindow: niveles warn (80–99) y over (≥100)', () => {
  assert.equal(describeWindow(win(79.9), NOW).level, 'ok');
  assert.equal(describeWindow(win(80), NOW).level, 'warn');
  assert.equal(describeWindow(win(99.9), NOW).level, 'warn');
  assert.equal(describeWindow(win(100), NOW).level, 'over');
});

test('describeWindow: el porcentaje para dibujar se limita a 0..100', () => {
  assert.equal(describeWindow(win(134), NOW).percent, 100);
  assert.equal(describeWindow(win(134), NOW).level, 'over');
  assert.equal(describeWindow(win(0), NOW).percent, 0);
});

test('describeWindow: ventana reiniciada (resetsAt <= ahora) es desconocida', () => {
  const d = describeWindow(win(90, EPOCH_S - 1), NOW);
  assert.equal(d.expired, true);
  assert.equal(d.percent, null);
  assert.equal(d.level, 'ok');
  assert.equal(d.resetsInMs, 0);
  assert.equal(describeWindow(win(90, EPOCH_S), NOW).expired, true);
});

test('crossings: sube de ok a warn en el mismo periodo', () => {
  const prev = plan(1, win(70), win(10));
  const next = plan(2, win(85), win(10));
  assert.deepEqual(crossings(prev, next), [{ window: 'fiveHour', level: 'warn' }]);
});

test('crossings: salto directo a over avisa solo una vez, con el nivel alcanzado', () => {
  const prev = plan(1, win(50), null);
  const next = plan(2, win(105), null);
  assert.deepEqual(crossings(prev, next), [{ window: 'fiveHour', level: 'over' }]);
});

test('crossings: no avisa si el nivel no sube o ya estaba en warn', () => {
  assert.deepEqual(crossings(plan(1, win(85)), plan(2, win(90))), []);
  assert.deepEqual(crossings(plan(1, win(85)), plan(2, win(85))), []);
  assert.deepEqual(crossings(plan(1, win(101)), plan(2, win(102))), []);
  assert.deepEqual(crossings(plan(1, win(50)), plan(2, win(60))), []);
});

test('crossings: cambio de periodo con nivel warn/over cuenta; con ok no', () => {
  const prev = plan(1, win(95, EPOCH_S + 100), null);
  assert.deepEqual(
    crossings(prev, plan(2, win(85, EPOCH_S + 18000), null)),
    [{ window: 'fiveHour', level: 'warn' }],
  );
  assert.deepEqual(crossings(prev, plan(2, win(5, EPOCH_S + 18000), null)), []);
});

test('crossings: sin plan previo cuenta el nivel actual; plan nulo no avisa', () => {
  assert.deepEqual(
    crossings(null, plan(1, win(81), win(120))),
    [{ window: 'fiveHour', level: 'warn' }, { window: 'sevenDay', level: 'over' }],
  );
  assert.deepEqual(crossings(null, null), []);
});

test('crossings: ventanas de ambos tipos se evalúan por separado', () => {
  const prev = plan(1, win(79), win(79));
  const next = plan(2, win(80), win(100));
  assert.deepEqual(crossings(prev, next), [
    { window: 'fiveHour', level: 'warn' },
    { window: 'sevenDay', level: 'over' },
  ]);
});

test('formatDuration: formatos en español', () => {
  const MIN = 60_000;
  const H = 60 * MIN;
  assert.equal(formatDuration((2 * H) + 13 * MIN), '2 h 13 min');
  assert.equal(formatDuration(45 * MIN), '45 min');
  assert.equal(formatDuration((3 * 24 + 4) * H), '3 d 4 h');
  assert.equal(formatDuration(2 * H), '2 h');
  assert.equal(formatDuration(3 * 24 * H), '3 d');
  assert.equal(formatDuration(59_999), 'menos de 1 min');
  assert.equal(formatDuration(-5), 'menos de 1 min');
});
