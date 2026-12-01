import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruneStale, applyEvent, applySnapshot } from './agentsStore.js';

const NOW = 10_000_000;
const TTL = 10 * 60_000;
const GHOST = 30 * 60_000;
// `age` = tiempo desde el último evento (lastSeen).
const agent = (department, status, age, since = NOW - age) => ({
  department, status, task: '', ts: NOW, since, lastSeen: NOW - age,
});

test('elimina done/idle antiguos (por lastSeen) fuera de pm', () => {
  const state = new Map([
    ['dev-beta#be82', agent('engineering', 'done', TTL + 1)],
    ['qa-1#9f3c', agent('qa', 'idle', TTL + 5000)],
  ]);
  const next = pruneStale(state, NOW, TTL, GHOST);
  assert.equal(next.size, 0);
  assert.equal(state.size, 2, 'el original no se muta');
});

test('lastSeen reciente salva a un done antiguo por since', () => {
  const state = new Map([
    ['qa-1#9f3c', agent('qa', 'done', 0, NOW - 3 * TTL)],
  ]);
  assert.equal(pruneStale(state, NOW, TTL, GHOST).size, 1);
});

test('nunca elimina pm, ni working/reviewing/error dentro del TTL fantasma', () => {
  const state = new Map([
    ['pm-main', agent('pm', 'done', GHOST * 10)],
    ['a', agent('engineering', 'working', TTL * 2)],
    ['b', agent('qa', 'reviewing', TTL * 2)],
    ['c', agent('docs', 'error', TTL * 2)],
  ]);
  assert.equal(pruneStale(state, NOW, TTL, GHOST), state);
});

test('poda fantasmas en cualquier estado no-pm pasados 30 min sin eventos', () => {
  const state = new Map([
    ['ghost#0001', agent('engineering', 'working', GHOST + 1)],
    ['alive#0002', agent('engineering', 'working', GHOST - 1)],
    ['pm-main', agent('pm', 'working', GHOST * 5)],
  ]);
  const next = pruneStale(state, NOW, TTL, GHOST);
  assert.deepEqual([...next.keys()], ['alive#0002', 'pm-main']);
});

test('conserva agentes recientes; el límite exacto no se poda', () => {
  const state = new Map([
    ['recent', agent('qa', 'done', TTL - 1)],
    ['limit', agent('qa', 'done', TTL)],
    ['old', agent('qa', 'done', TTL + 1)],
  ]);
  const next = pruneStale(state, NOW, TTL, GHOST);
  assert.deepEqual([...next.keys()], ['recent', 'limit']);
});

test('sin cambios devuelve la misma referencia', () => {
  const state = new Map([['x', agent('qa', 'done', 0)]]);
  assert.equal(pruneStale(state, NOW), state);
  assert.equal(pruneStale(new Map(), NOW).size, 0);
});

test('TTL por defecto: 10 min para done/idle, 30 min para el resto', () => {
  const idle = new Map([['x', agent('qa', 'idle', 11 * 60_000)]]);
  assert.equal(pruneStale(idle, NOW).size, 0);
  const working = new Map([['y', agent('qa', 'working', 11 * 60_000)]]);
  assert.equal(pruneStale(working, NOW).size, 1);
});

test('applyEvent actualiza lastSeen en cada evento y since solo al cambiar de estado', () => {
  let state = applyEvent(new Map(), { agentId: 'a#1234', department: 'qa', status: 'working', task: 't', timestamp: 1 }, 1000);
  assert.equal(state.get('a#1234').since, 1000);
  assert.equal(state.get('a#1234').lastSeen, 1000);
  state = applyEvent(state, { agentId: 'a#1234', department: 'qa', status: 'working', task: 't2', timestamp: 2 }, 5000);
  assert.equal(state.get('a#1234').since, 1000, 'mismo estado: since se conserva');
  assert.equal(state.get('a#1234').lastSeen, 5000);
  state = applyEvent(state, { agentId: 'a#1234', department: 'qa', status: 'done', task: 't2', timestamp: 3 }, 9000);
  assert.equal(state.get('a#1234').since, 9000);
});

test('applySnapshot reemplaza el estado: quita los que no vienen y conserva since', () => {
  const prev = applyEvent(new Map(), { agentId: 'old#0001', department: 'qa', status: 'idle', task: '', timestamp: 1 }, 100);
  const prevWithKept = applyEvent(prev, { agentId: 'dev#0002', department: 'engineering', status: 'working', task: 'x', timestamp: 1 }, 200);
  const next = applySnapshot(prevWithKept, [
    { agentId: 'dev#0002', department: 'engineering', status: 'working', task: 'x', timestamp: 5 },
    { agentId: 'qa-1', department: 'qa', status: 'done', task: 'y', timestamp: 6 },
    { agentId: 'roto', department: 'nope', status: 'done', task: '', timestamp: 7 },
  ], 900);
  assert.deepEqual([...next.keys()], ['dev#0002', 'qa-1']);
  assert.equal(next.get('dev#0002').since, 200, 'mismo estado: since se conserva');
  assert.equal(next.get('dev#0002').lastSeen, 900);
  assert.equal(next.get('qa-1').since, 900);
});

test('applySnapshot con lista vacía deja el estado vacío', () => {
  const prev = applyEvent(new Map(), { agentId: 'a', department: 'qa', status: 'idle', task: '', timestamp: 1 }, 1);
  assert.equal(applySnapshot(prev, [], 2).size, 0);
});
