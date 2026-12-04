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
  const m = agents([['a-1', 'engineering'], ['b-2', 'engineering']]);
  const first = seatPosition('engineering', 0);
  const second = seatPosition('engineering', 1);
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

test('pickAgent acierta sobre el personaje de un agente en la sala (positions)', () => {
  const m = agents([['dev-beta#a1b2', 'engineering', 'idle']]);
  const positions = new Map([['dev-beta#a1b2', { x: 200, y: 208, place: 'lounge' }]]);
  assert.equal(pickAgent(m, 208, 216, 1, positions), 'dev-beta#a1b2');
  // Con margen de 2 px alrededor del sprite de 16×16.
  assert.equal(pickAgent(m, 199, 207, 1, positions), 'dev-beta#a1b2');
  assert.equal(pickAgent(m, 180, 180, 1, positions), null);
});

test('pickAgent acierta sobre el nombre encima de un caminante', () => {
  const m = agents([['qa-1#k9', 'qa', 'working']]);
  const positions = new Map([['qa-1#k9', { x: 60, y: 150, place: 'walking' }]]);
  // Nombre "QUINO" (5 letras → 19 px) centrado sobre la cabeza, 7 px por encima del sprite.
  const nameX = 60 + ((16 - 19) >> 1) + 3;
  assert.equal(pickAgent(m, nameX, 150 - 7 + 2, 1, positions), 'qa-1#k9');
});

test('pickAgent con place lounge ignora las cajas de su puesto', () => {
  const m = agents([['docs-1', 'docs', 'idle']]);
  const seat = seatPosition('docs', 0);
  const positions = new Map([['docs-1', { x: 230, y: 208, place: 'lounge' }]]);
  assert.equal(pickAgent(m, seat.x + 4, seat.y + 4, 1, positions), null);
  assert.equal(pickAgent(m, 232, 212, 1, positions), 'docs-1');
});

test('pickAgent con place desk usa las cajas del puesto', () => {
  const m = agents([['docs-1', 'docs', 'idle']]);
  const seat = seatPosition('docs', 0);
  const positions = new Map([['docs-1', { x: seat.x, y: seat.y, place: 'desk' }]]);
  assert.equal(pickAgent(m, seat.x + 4, seat.y + 4, 1, positions), 'docs-1');
});

test('pickAgent prioriza al caminante que se dibuja por encima de un puesto vecino', () => {
  const m = agents([['eng-1#a', 'engineering', 'working'], ['eng-2#b', 'engineering', 'working']]);
  const first = seatPosition('engineering', 0);
  const positions = new Map([
    ['eng-1#a', { x: first.x, y: first.y, place: 'desk' }],
    ['eng-2#b', { x: first.x + 2, y: first.y + 2, place: 'walking' }],
  ]);
  assert.equal(pickAgent(m, first.x + 6, first.y + 6, 1, positions), 'eng-2#b');
});

test('orden de pick inverso al de dibujo: un bocadillo gana a un caminante que lo tapa', () => {
  const m = agents([['eng-1#q', 'engineering', 'working'], ['eng-2#w', 'engineering', 'idle']]);
  const seat = seatPosition('engineering', 0);
  const bubbleX = seat.x + S.HEAD_DX;
  const bubbleY = seat.y + S.HEAD_DY - 6; // mismo punto que el test del bocadillo
  // Caminante con su caja cubriendo ese punto.
  const positions = new Map([
    ['eng-1#q', { x: seat.x, y: seat.y, place: 'desk' }],
    ['eng-2#w', { x: bubbleX - 4, y: bubbleY - 4, place: 'walking' }],
  ]);
  assert.equal(pickAgent(m, bubbleX, bubbleY, 1, positions), 'eng-1#q');
});

test('orden de pick inverso al de dibujo: entre caminantes gana el de y mayor', () => {
  const m = agents([['qa-1#a', 'qa', 'idle'], ['docs-1#b', 'docs', 'idle']]);
  const positions = new Map([
    ['qa-1#a', { x: 100, y: 150, place: 'walking' }],
    ['docs-1#b', { x: 100, y: 156, place: 'walking' }], // dibujado después (y mayor)
  ]);
  // Punto dentro de las dos cajas: el de y mayor es el que se ve encima.
  assert.equal(pickAgent(m, 105, 158, 1, positions), 'docs-1#b');
  assert.equal(pickAgent(m, 105, 150, 1, new Map([['qa-1#a', positions.get('qa-1#a')]])), 'qa-1#a');
});

test('orden de pick inverso al de dibujo: un caminante gana al puesto que tapa', () => {
  const m = agents([['eng-1#q', 'engineering', 'idle'], ['eng-2#w', 'engineering', 'working']]);
  const first = seatPosition('engineering', 0);
  // El caminante de eng-2 (con puesto propio) queda justo encima del personaje de eng-1.
  const positions = new Map([
    ['eng-1#q', { x: first.x, y: first.y, place: 'desk' }],
    ['eng-2#w', { x: first.x, y: first.y, place: 'walking' }],
  ]);
  assert.equal(pickAgent(m, first.x + 4, first.y + 4, 1, positions), 'eng-2#w');
});

test('pickAgent acierta sobre el bocadillo de speech de un agente en la sala (positions.speech)', () => {
  const m = agents([['pm-main#a1b2', 'pm', 'idle']]);
  const rect = { x: 40, y: 20, w: 30, h: 9, tailX: 50, text: 'Hola' };
  const positions = new Map([['pm-main#a1b2', { x: 200, y: 208, place: 'lounge', speech: rect }]]);
  assert.equal(pickAgent(m, 45, 25, 1, positions), 'pm-main#a1b2');
  assert.equal(pickAgent(m, 45, 60, 1, positions), null);
});

test('pickAgent no elige el bocadillo de tarea de un agente que tiene speech', () => {
  const p = seatPosition('pm', 0);
  const m = agents([['pm-main', 'pm', 'working']]);
  const headX = p.x + S.HEAD_DX;
  const bubbleY = p.y + S.HEAD_DY - 6; // zona del bocadillo de tarea
  assert.equal(pickAgent(m, headX, bubbleY), 'pm-main');
  // Con speech en otra parte, el bocadillo de tarea no se pinta y no debe ser clicable.
  const speech = { x: 0, y: 0, w: 10, h: 10, tailX: 2, text: 'x' };
  const positions = new Map([['pm-main', { x: p.x, y: p.y, place: 'desk', speech }]]);
  assert.equal(pickAgent(m, headX, bubbleY, 1, positions), null);
});
