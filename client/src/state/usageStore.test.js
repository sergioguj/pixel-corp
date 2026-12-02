import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createUsageState, applyUsage, applyUsageSnapshot, aggregate,
} from './usageStore.js';
import { estimateCost } from './pricing.js';

const rec = (over = {}) => ({
  agentId: 'dev-alpha',
  department: 'engineering',
  sessionId: 'mock',
  model: 'claude-sonnet-5-5',
  input: 1000,
  output: 500,
  cacheRead: 20000,
  cacheWrite: 2000,
  timestamp: 1,
  ...over,
});

test('un registro nuevo con la misma clave sustituye (no suma) y no muta el original', () => {
  const s0 = createUsageState();
  const s1 = applyUsage(s0, rec({ input: 100 }));
  const s2 = applyUsage(s1, rec({ input: 300 }));
  assert.equal(s0.size, 0);
  assert.equal(s1.get('mock|dev-alpha|claude-sonnet-5-5').input, 100);
  assert.equal(s2.size, 1);
  assert.equal(s2.get('mock|dev-alpha|claude-sonnet-5-5').input, 300);
  assert.notEqual(s1, s2);
});

test('la clave distingue sesión, agente y modelo', () => {
  let s = createUsageState();
  s = applyUsage(s, rec());
  s = applyUsage(s, rec({ sessionId: 'otra' }));
  s = applyUsage(s, rec({ agentId: 'dev-beta' }));
  s = applyUsage(s, rec({ model: 'claude-haiku-5-5' }));
  assert.equal(s.size, 4);
});

test('registro inválido se ignora y devuelve el mismo estado', () => {
  const s = createUsageState();
  assert.equal(applyUsage(s, rec({ input: -1 })), s);
  assert.equal(applyUsage(s, rec({ department: 'hr' })), s);
});

test('applyUsageSnapshot reemplaza el estado y descarta inválidos', () => {
  const prev = applyUsage(createUsageState(), rec({ agentId: 'viejo' }));
  const next = applyUsageSnapshot(prev, [rec(), rec({ agentId: 'qa-1', model: 'x', input: 1.5 })]);
  assert.equal(next.size, 1);
  assert.equal(next.has('mock|viejo|claude-sonnet-5-5'), false);
  assert.equal(prev.size, 1, 'el original no se muta');
});

test('aggregate: totales, tokens = suma de los 4 campos y coste', () => {
  const s = applyUsage(createUsageState(), rec());
  const result = aggregate(s, estimateCost);
  assert.deepEqual(
    { input: result.total.input, output: result.total.output, cacheRead: result.total.cacheRead, cacheWrite: result.total.cacheWrite, tokens: result.total.tokens },
    { input: 1000, output: 500, cacheRead: 20000, cacheWrite: 2000, tokens: 23500 },
  );
  const expected = estimateCost({ input: 1000, output: 500, cacheRead: 20000, cacheWrite: 2000 }, 'claude-sonnet-5-5');
  assert.equal(result.total.cost, expected);
  assert.equal(result.total.costPartial, false);
});

test('aggregate: agrupa por departamento y agente, ordenado por tokens descendente', () => {
  let s = createUsageState();
  s = applyUsage(s, rec({ agentId: 'qa-1', department: 'qa', model: 'claude-haiku-5-5', input: 100, output: 0, cacheRead: 0, cacheWrite: 0 }));
  s = applyUsage(s, rec({ agentId: 'dev-alpha', input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 }));
  s = applyUsage(s, rec({ agentId: 'dev-beta', department: 'engineering', model: 'claude-haiku-5-5', input: 500, output: 0, cacheRead: 0, cacheWrite: 0 }));
  const result = aggregate(s, estimateCost);

  assert.deepEqual(result.byDepartment.map((d) => d.department), ['engineering', 'qa']);
  assert.equal(result.byDepartment[0].tokens, 1500);
  assert.deepEqual(result.byAgent.map((a) => a.agentId), ['dev-alpha', 'dev-beta', 'qa-1']);
  assert.equal(result.byAgent[0].department, 'engineering');
  assert.deepEqual(result.byAgent[0].models, ['claude-sonnet-5-5']);
});

test('aggregate: un agente con varios modelos y sesiones suma todo y lista los modelos', () => {
  let s = createUsageState();
  s = applyUsage(s, rec({ input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 }));
  s = applyUsage(s, rec({ sessionId: 'otra', input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 }));
  s = applyUsage(s, rec({ model: 'claude-haiku-5-5', input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 }));
  const [agent] = aggregate(s, estimateCost).byAgent;
  assert.equal(agent.tokens, 3000);
  assert.deepEqual(agent.models, ['claude-haiku-5-5', 'claude-sonnet-5-5']);
});

test('coste: modelo sin precio => costPartial si hay otros con precio', () => {
  let s = createUsageState();
  s = applyUsage(s, rec({ input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }));
  s = applyUsage(s, rec({ agentId: 'dev-beta', model: 'modelo-raro', input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }));
  const result = aggregate(s, estimateCost);
  assert.equal(result.total.cost, 2, 'solo cuenta el modelo conocido (sonnet 5.5 input = 2 $/M)');
  assert.equal(result.total.costPartial, true);
  const unknown = result.byAgent.find((a) => a.agentId === 'dev-beta');
  assert.equal(unknown.cost, null);
  assert.equal(unknown.costPartial, false, 'un agente sin ningún precio tiene coste null, no parcial');
  const known = result.byAgent.find((a) => a.agentId === 'dev-alpha');
  assert.equal(known.costPartial, false);
});

test('coste: sin ningún modelo con precio => null', () => {
  const s = applyUsage(createUsageState(), rec({ model: 'desconocido' }));
  const result = aggregate(s, estimateCost);
  assert.equal(result.total.cost, null);
  assert.equal(result.total.costPartial, false);
  assert.equal(result.byDepartment[0].cost, null);
});

test('estado vacío: totales a cero y listas vacías', () => {
  const result = aggregate(createUsageState(), estimateCost);
  assert.equal(result.total.tokens, 0);
  assert.equal(result.total.cost, null);
  assert.deepEqual(result.byDepartment, []);
  assert.deepEqual(result.byAgent, []);
});
