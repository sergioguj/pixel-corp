import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickAgent } from './picking.js';
import { seatPosition } from './office.js';
import { STATION as S } from './anchors.js';

const agents = (list) => new Map(list.map(([id, department, status = 'working']) => [id, { department, status, task: 't', since: 0 }]));

test('pickAgent devuelve null sin agentes o con coordenadas no finitas', () => {
  assert.equal(pickAgent(new Map(), 10, 10), null);
  assert.equal(pickAgent(agents([['dev-a', 'engineering']]), NaN, 10), null);
});

test('pickAgent acierta sobre el personaje del puesto', () => {
  const m = agents([['dev-alpha-1111', 'engineering']]);
  const p = seatPosition('engineering', 0);
  assert.equal(pickAgent(m, p.x + 4, p.y + 4), 'dev-alpha-1111');
});

test('pickAgent acierta sobre el escritorio y el monitor', () => {
  const m = agents([['qa-1-2222', 'qa']]);
  const p = seatPosition('qa', 0);
  assert.equal(pickAgent(m, p.x + S.DESK_DX + 1, p.y + S.DESK_DY + 3), 'qa-1-2222');
  assert.equal(pickAgent(m, p.x + S.MONITOR_DX + 2, p.y + S.MONITOR_DY + 2), 'qa-1-2222');
});

test('pickAgent devuelve null fuera del puesto', () => {
  const m = agents([['docs-1', 'docs']]);
  const p = seatPosition('docs', 0);
  assert.equal(pickAgent(m, p.x - 20, p.y - 20), null);
  assert.equal(pickAgent(m, 0, 0), null);
});

test('pickAgent distingue puestos vecinos de la misma zona', () => {
  const m = agents([['a-1', 'pm'], ['b-2', 'pm']]);
  const first = seatPosition('pm', 0);
  const second = seatPosition('pm', 1);
  assert.equal(pickAgent(m, first.x + 4, first.y + 4), 'a-1');
  assert.equal(pickAgent(m, second.x + 4, second.y + 4), 'b-2');
});

test('pickAgent no elige agentes que no tienen puesto (overflow)', () => {
  const list = [['pm-1', 'pm'], ['pm-2', 'pm'], ['pm-3', 'pm'], ['pm-4', 'pm'], ['pm-5', 'pm']];
  const m = agents(list);
  // El quinto agente no tiene puesto: su posición no puede ser un acierto.
  const extra = seatPosition('pm', 0);
  const hit = pickAgent(m, extra.x + 4, extra.y + 4);
  assert.equal(hit, 'pm-1');
});

test('pickAgent acierta sobre la etiqueta de nombre bajo el escritorio', () => {
  const m = agents([['dev-beta#be82', 'engineering', 'idle']]);
  const p = seatPosition('engineering', 0);
  assert.equal(pickAgent(m, p.x + S.DESK_DX + 1, p.y + S.NAME_DY + 2), 'dev-beta#be82');
});

test('pickAgent acierta sobre el bocadillo solo si el agente está working/reviewing', () => {
  const p = seatPosition('qa', 0);
  const headX = p.x + S.HEAD_DX;
  const bubbleY = p.y + S.HEAD_DY - 6; // zona por encima de la cabeza, donde va el bocadillo
  assert.equal(pickAgent(agents([['qa-a#1111', 'qa', 'working']]), headX, bubbleY), 'qa-a#1111');
  assert.equal(pickAgent(agents([['qa-a#1111', 'qa', 'idle']]), headX, bubbleY), null);
});

test('pickAgent incluye el salto de done (3 px sobre el personaje)', () => {
  const m = agents([['docs-1', 'docs', 'done']]);
  const p = seatPosition('docs', 0);
  assert.equal(pickAgent(m, p.x + 4, p.y - 2), 'docs-1');
});

test('pickAgent acepta escala para el tamaño del bocadillo', () => {
  const m = agents([['pm-main', 'pm', 'working']]);
  const p = seatPosition('pm', 0);
  const x = p.x + S.HEAD_DX;
  const y = p.y + S.HEAD_DY - 8;
  assert.equal(pickAgent(m, x, y, 3), 'pm-main');
});
