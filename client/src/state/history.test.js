import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  initials, formatElapsed, elapsedFraction, recentTasks, filterLog,
  markContinuations, isSprintDone, progressSegments,
} from './history.js';

const entry = (id, agentId, status, task, department = 'engineering') => ({
  id, agentId, status, task, department, timestamp: id,
});

test('initials: separa por guiones y cae a 2 caracteres', () => {
  assert.equal(initials('dev-alpha'), 'DA');
  assert.equal(initials('qa-1'), 'Q1');
  assert.equal(initials('pm'), 'PM');
  assert.equal(initials('agent'), 'AG');
  assert.equal(initials(''), '?');
});

test('formatElapsed: segundos, minutos y horas', () => {
  assert.equal(formatElapsed(-5000), '0 s');
  assert.equal(formatElapsed(12_900), '12 s');
  assert.equal(formatElapsed(185_000), '3 min 05 s');
  assert.equal(formatElapsed(3_720_000), '1 h 02 min');
});

test('elapsedFraction se limita a 0..1', () => {
  assert.equal(elapsedFraction(0), 0);
  assert.equal(elapsedFraction(150_000), 0.5);
  assert.equal(elapsedFraction(10 * 60_000), 1);
  assert.equal(elapsedFraction(-1), 0);
});

test('recentTasks: filtra por agente, colapsa repeticiones y limita', () => {
  const log = [
    entry(9, 'dev-alpha', 'done', 'Refactor'),
    entry(8, 'dev-alpha', 'working', 'Refactor'),
    entry(7, 'qa-1', 'working', 'Tests'),
    entry(6, 'dev-alpha', 'working', '   '),
    entry(5, 'dev-alpha', 'working', 'Feature B'),
    entry(4, 'dev-alpha', 'error', 'Feature A'),
    entry(3, 'dev-alpha', 'working', 'Feature A'),
    entry(2, 'dev-alpha', 'working', 'Feature 0'),
    entry(1, 'dev-alpha', 'working', 'Feature -1'),
  ];
  const tasks = recentTasks(log, 'dev-alpha');
  assert.deepEqual(tasks.map((t) => t.task), ['Refactor', 'Feature B', 'Feature A', 'Feature 0', 'Feature -1']);
  assert.equal(tasks[0].status, 'done');
  assert.equal(recentTasks(log, 'dev-alpha', 2).length, 2);
  assert.deepEqual(recentTasks(log, 'nadie'), []);
});

test('filterLog: Set vacío no filtra; con departamentos filtra', () => {
  const log = [
    entry(2, 'a', 'idle', 'x', 'pm'),
    entry(1, 'b', 'idle', 'y', 'qa'),
  ];
  assert.equal(filterLog(log, new Set()), log);
  assert.deepEqual(filterLog(log, new Set(['qa'])).map((e) => e.agentId), ['b']);
  assert.deepEqual(filterLog(log, new Set(['pm', 'qa'])).length, 2);
});

test('markContinuations marca eventos consecutivos del mismo agente', () => {
  const log = [
    entry(3, 'a', 'idle', ''),
    entry(2, 'a', 'idle', ''),
    entry(1, 'b', 'idle', ''),
  ];
  assert.deepEqual(markContinuations(log).map((e) => e.cont), [false, true, false]);
  assert.deepEqual(markContinuations([]), []);
});

test('isSprintDone: requiere agentes no-pm y todos en done; pm se ignora', () => {
  const agent = (department, status) => ({ department, status, task: '', ts: 0, since: 0 });
  assert.equal(isSprintDone(new Map()), false);
  // Solo pm (en working o idle) no cuenta como sprint.
  assert.equal(isSprintDone(new Map([['pm-main', agent('pm', 'working')]])), false);
  assert.equal(isSprintDone(new Map([['pm-main', agent('pm', 'idle')]])), false);
  // pm nunca emite done: no debe bloquear el cierre.
  assert.equal(isSprintDone(new Map([
    ['pm-main', agent('pm', 'working')],
    ['dev-beta#be82', agent('engineering', 'done')],
    ['qa-1#9f3c', agent('qa', 'done')],
  ])), true);
  assert.equal(isSprintDone(new Map([
    ['pm-main', agent('pm', 'idle')],
    ['dev-beta#be82', agent('engineering', 'done')],
    ['qa-1#9f3c', agent('qa', 'working')],
  ])), false);
});

test('progressSegments: proporcional y acotado', () => {
  assert.deepEqual(progressSegments(0, 0), { count: 0, filled: 0 });
  assert.deepEqual(progressSegments(1, 3), { count: 3, filled: 1 });
  assert.deepEqual(progressSegments(3, 3), { count: 3, filled: 3 });
  assert.deepEqual(progressSegments(50, 40), { count: 20, filled: 20 });
  assert.deepEqual(progressSegments(10, 40), { count: 20, filled: 5 });
});
