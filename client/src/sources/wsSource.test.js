import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectWs } from './wsSource.js';

// WebSocket falso: el test empuja mensajes con socket.emit(obj).
class FakeSocket {
  static last = null;
  constructor(url) {
    this.url = url;
    FakeSocket.last = this;
    this.closed = false;
  }
  emit(data) {
    this.onmessage({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }
  close() { this.closed = true; }
}

function withFakeSocket(fn) {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = FakeSocket;
  try {
    return fn();
  } finally {
    globalThis.WebSocket = original;
  }
}

const PLAN = {
  fiveHour: { usedPercentage: 30, resetsAt: 1_800_000_000 },
  sevenDay: null,
  timestamp: 1,
};

test('el mensaje plan va a onPlan y no a onEvent', () => withFakeSocket(() => {
  const calls = { event: [], plan: [] };
  const close = connectWs({
    onEvent: (ev) => calls.event.push(ev),
    onSnapshot: () => {},
    onPlan: (p) => calls.plan.push(p),
    onStatus: () => {},
  });
  FakeSocket.last.emit({ type: 'plan', plan: PLAN });
  assert.deepEqual(calls.plan, [PLAN]);
  assert.deepEqual(calls.event, []);
  close();
}));

test('el snapshot pasa agentes, uso y plan; sin uso llega [] y sin plan llega null', () => withFakeSocket(() => {
  const snaps = [];
  const close = connectWs({
    onEvent() {},
    onSnapshot: (agents, usage, plan) => snaps.push([agents, usage, plan]),
    onStatus() {},
  });
  FakeSocket.last.emit({ type: 'snapshot', agents: [], usage: [], plan: PLAN });
  FakeSocket.last.emit({ type: 'snapshot', agents: [] });
  assert.deepEqual(snaps, [[[], [], PLAN], [[], [], null]]);
  close();
}));

test('un plan sin onPlan no rompe y los eventos siguen igual', () => withFakeSocket(() => {
  const events = [];
  const close = connectWs({ onEvent: (ev) => events.push(ev), onSnapshot() {}, onStatus() {} });
  FakeSocket.last.emit({ type: 'plan', plan: PLAN });
  FakeSocket.last.emit({ agentId: 'a', department: 'qa', status: 'idle', task: '', timestamp: 1 });
  assert.equal(events.length, 1);
  close();
}));
