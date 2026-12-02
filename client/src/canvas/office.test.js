import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignSeatsMemo, assignSeats, createSeatRegistry, seatCount } from './office.js';

const agent = (dept, status = 'working') => ({ department: dept, status, task: 't', since: 0, ts: 0 });

test('al salir un compañero, los demás conservan su puesto (no saltan)', () => {
  const reg = createSeatRegistry();
  const m1 = new Map([
    ['dev-beta#1', agent('engineering')],
    ['dev-beta#2', agent('engineering')],
    ['dev-beta#3', agent('engineering')],
  ]);
  const first = reg.sync(m1);
  const idx = Object.fromEntries(first.seated.map((s) => [s.agentId, s.index]));
  assert.deepEqual(idx, { 'dev-beta#1': 0, 'dev-beta#2': 1, 'dev-beta#3': 2 });

  const m2 = new Map(m1);
  m2.delete('dev-beta#1');
  const second = reg.sync(m2);
  const idx2 = Object.fromEntries(second.seated.map((s) => [s.agentId, s.index]));
  assert.deepEqual(idx2, { 'dev-beta#2': 1, 'dev-beta#3': 2 });
});

test('un agente nuevo toma el hueco libre más bajo', () => {
  const reg = createSeatRegistry();
  reg.sync(new Map([['qa-1#a', agent('qa')], ['qa-1#b', agent('qa')], ['qa-1#c', agent('qa')]]));
  const m = new Map([['qa-1#b', agent('qa')], ['qa-1#c', agent('qa')], ['qa-1#d', agent('qa')]]);
  const { seated } = reg.sync(m);
  const d = seated.find((s) => s.agentId === 'qa-1#d');
  assert.equal(d.index, 0, 'hueco libre más bajo (el puesto de qa-1#a)');
});

test('un agente sin puesto (overflow) entra cuando se libera uno', () => {
  const reg = createSeatRegistry();
  const n = seatCount('pm');
  const full = new Map();
  for (let i = 0; i <= n; i++) full.set(`pm-${i}#x`, agent('pm'));
  const before = reg.sync(full);
  assert.equal(before.overflow.pm, 1);
  const next = new Map(full);
  next.delete('pm-0#x');
  const after = reg.sync(next);
  assert.equal(after.overflow.pm, 0);
  assert.equal(after.seated.length, n);
});

test('assignSeatsMemo es estable por identidad del Map y coincide entre llamadores', () => {
  const m = new Map([['docs-1', agent('docs')]]);
  const a = assignSeatsMemo(m);
  assert.equal(assignSeatsMemo(m), a);
  assert.equal(a.seated[0].index, 0);
  assert.equal(assignSeats(m).seated[0].index, 0);
});
