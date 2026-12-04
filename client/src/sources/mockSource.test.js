import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateDay, usageIncrement, MOCK_MODELS, DAY_DURATION_S } from './mockSource.js';
import { validateUsage, validatePlan } from '../contract.js';
import { crossings } from '../state/planStore.js';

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

// speed alto: la jornada entera dura ~30 ms reales.
const FAST = 1000;

function runDay() {
  return new Promise((resolve) => {
    const events = [];
    const plans = [];
    simulateDay({
      speed: FAST,
      onEvent: (ev) => events.push(ev),
      onPlan: (p) => plans.push(p),
      onEnd: () => resolve({ events, plans }),
    });
  });
}

test('sin onPlan no emite planes y sigue emitiendo eventos', async () => {
  const events = await new Promise((resolve) => {
    const got = [];
    simulateDay({ speed: FAST, onEvent: (ev) => got.push(ev), onEnd: () => resolve(got) });
  });
  assert.ok(events.length > 0);
});

test('emite planes válidos con el contrato y timestamps no decrecientes', async () => {
  const { plans } = await runDay();
  assert.ok(plans.length >= 2);
  for (const p of plans) {
    const r = validatePlan(p);
    assert.equal(r.ok, true, JSON.stringify(r.errors));
  }
  for (let i = 1; i < plans.length; i++) {
    assert.ok(plans[i].timestamp >= plans[i - 1].timestamp);
  }
});

test('la sesión sube de ~12 % a ~86 % y la semanal de ~40 % a ~47 %', async () => {
  const { plans } = await runDay();
  const first = plans[0];
  const last = plans[plans.length - 1];
  assert.equal(first.fiveHour.usedPercentage, 12);
  assert.equal(last.fiveHour.usedPercentage, 86);
  assert.equal(first.sevenDay.usedPercentage, 40);
  assert.equal(last.sevenDay.usedPercentage, 47);
  for (let i = 1; i < plans.length; i++) {
    assert.ok(plans[i].fiveHour.usedPercentage >= plans[i - 1].fiveHour.usedPercentage);
    assert.ok(plans[i].sevenDay.usedPercentage >= plans[i - 1].sevenDay.usedPercentage);
  }
});

test('la sesión cruza el 80 % (aviso warn) y el periodo no cambia durante la jornada', async () => {
  const { plans } = await runDay();
  const warnings = plans.slice(1).reduce(
    (acc, p, i) => acc.concat(crossings(plans[i], p)),
    crossings(null, plans[0]),
  );
  assert.deepEqual(warnings, [{ window: 'fiveHour', level: 'warn' }]);
  const resets = new Set(plans.map((p) => p.fiveHour.resetsAt));
  assert.equal(resets.size, 1);
});

test('los reinicios están en el futuro: horas para la sesión y días para la semanal', async () => {
  const { plans } = await runDay();
  const now = Date.now();
  const p = plans[0];
  const fiveHourInH = (p.fiveHour.resetsAt * 1000 - now) / 3_600_000;
  const sevenDayInD = (p.sevenDay.resetsAt * 1000 - now) / 86_400_000;
  assert.ok(fiveHourInH > 1 && fiveHourInH < 5, `sesión en ${fiveHourInH} h`);
  assert.ok(sevenDayInD > 1 && sevenDayInD < 5, `semanal en ${sevenDayInD} d`);
  assert.ok(DAY_DURATION_S > 0);
});

test('cancelar detiene los planes pendientes', async () => {
  const plans = [];
  const cancel = simulateDay({ speed: 1, onEvent() {}, onPlan: (p) => plans.push(p) });
  cancel();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(plans.length, 0);
});
