import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateDay, usageIncrement, MOCK_MODELS } from './mockSource.js';
import { validateUsage } from '../contract.js';

test('usageIncrement: cifras en rango y cacheRead dominante', () => {
  const inc = usageIncrement(() => 0);
  assert.deepEqual(inc, { input: 30, output: 40, cacheRead: 1000, cacheWrite: 200 });
  const max = usageIncrement(() => 0.999999);
  assert.deepEqual(max, { input: 120, output: 200, cacheRead: 3000, cacheWrite: 600 });
  assert.ok(max.cacheRead > max.input + max.output + max.cacheWrite);
});

test('modelos del mock: sonnet para pm-main y dev-alpha, haiku para el resto', () => {
  assert.equal(MOCK_MODELS['pm-main'], 'claude-sonnet-5-5');
  assert.equal(MOCK_MODELS['dev-alpha'], 'claude-sonnet-5-5');
  assert.equal(MOCK_MODELS['dev-beta'], 'claude-haiku-5-5');
  assert.equal(MOCK_MODELS['qa-1'], 'claude-haiku-5-5');
  assert.equal(MOCK_MODELS['docs-1'], 'claude-haiku-5-5');
});

test('simulateDay emite registros de uso acumulados y válidos mientras los agentes trabajan', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const events = [];
  const usage = [];
  const cancel = simulateDay({
    speed: 1,
    onEvent: (ev) => events.push(ev),
    onUsage: (rec) => usage.push(rec),
  });

  // Tras 6 s: pm-main (working 0 s, reviewing 5 s) y dev-beta (working 4 s) están activos; dev-alpha entra a 3 s.
  t.mock.timers.tick(6000);
  assert.ok(events.length >= 4);
  assert.ok(usage.length > 0);
  assert.ok(usage.every((rec) => validateUsage(rec).ok), 'todos los registros cumplen el contrato');
  assert.ok(usage.every((rec) => rec.sessionId === 'mock'));

  const pmRecords = usage.filter((rec) => rec.agentId === 'pm-main');
  assert.equal(pmRecords[0].model, 'claude-sonnet-5-5');
  for (let i = 1; i < pmRecords.length; i++) {
    assert.ok(pmRecords[i].cacheRead > pmRecords[i - 1].cacheRead, 'los acumulados crecen');
  }
  const betaRecords = usage.filter((rec) => rec.agentId === 'dev-beta');
  assert.equal(betaRecords[0].model, 'claude-haiku-5-5');

  cancel();
  const count = usage.length;
  t.mock.timers.tick(60_000);
  assert.equal(usage.length, count, 'cancel detiene también el uso');
});

test('simulateDay sin onUsage no programa uso', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const events = [];
  const cancel = simulateDay({ speed: 1, onEvent: (ev) => events.push(ev) });
  t.mock.timers.tick(5000);
  assert.ok(events.length > 0);
  cancel();
});
