import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNameRegistry, agentNames, nameOf } from './agentNames.js';

const map = (...ids) => new Map(ids.map((id) => [id, {}]));

test('cada tipo recibe siempre el primer nombre de su roster', () => {
  const r = createNameRegistry();
  const n = r.sync(map('pm-main', 'dev-alpha#aa11', 'dev-beta#be82', 'qa-1#c3', 'docs-1#d4'));
  assert.deepEqual([...n.values()], ['CLAUDE', 'ALBA', 'BRUNO', 'QUINO', 'DIANA']);
  // La instancia termina y llega otra del mismo tipo: vuelve a llamarse igual.
  assert.equal(r.sync(map('dev-beta#ffff')).get('dev-beta#ffff'), 'BRUNO');
  // El revisor de código también tiene nombre fijo.
  assert.equal(createNameRegistry().sync(map('review-1#r7')).get('review-1#r7'), 'ROSA');
});

test('instancias concurrentes del mismo tipo tienen nombres distintos', () => {
  const n = createNameRegistry().sync(map('dev-beta#1', 'dev-beta#2', 'dev-beta#3', 'dev-beta#4'));
  assert.deepEqual([...n.values()], ['BRUNO', 'BERTA', 'BLAS', 'BRUNO2']);
});

test('al desaparecer una instancia los demás conservan su nombre y el hueco se reutiliza', () => {
  const r = createNameRegistry();
  r.sync(map('dev-beta#1', 'dev-beta#2'));
  const after = r.sync(map('dev-beta#2'));
  assert.equal(after.get('dev-beta#2'), 'BERTA');
  const next = r.sync(map('dev-beta#2', 'dev-beta#3'));
  assert.equal(next.get('dev-beta#3'), 'BRUNO');
  assert.equal(next.get('dev-beta#2'), 'BERTA');
});

test('tipo desconocido usa la etiqueta corta en mayúsculas', () => {
  const name = createNameRegistry().sync(map('otro-agente#ab12')).get('otro-agente#ab12');
  assert.ok(name.length <= 8);
  assert.equal(name, name.toUpperCase());
});

test('nameOf con un Map que no contiene al agente no altera el registro compartido', () => {
  const live = map('qa-1#a', 'qa-1#b');
  assert.equal(agentNames(live).get('qa-1#b'), 'QUELA');
  assert.equal(nameOf(new Map(), 'qa-1#zz'), 'QUINO'); // fallback aislado
  const next = new Map(live).set('qa-1#c', {});
  const names = agentNames(next);
  assert.equal(names.get('qa-1#a'), 'QUINO');
  assert.equal(names.get('qa-1#b'), 'QUELA');
  assert.equal(names.get('qa-1#c'), 'KIKO');
});

test('agentNames memoiza por identidad del Map y nameOf tiene fallback', () => {
  const m = map('dev-alpha');
  assert.equal(agentNames(m), agentNames(m));
  assert.equal(nameOf(m, 'dev-alpha'), 'ALBA');
  assert.equal(nameOf(m, 'docs-1#zz'), 'DIANA');
});
