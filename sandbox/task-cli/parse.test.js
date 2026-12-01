'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { parseTask } = require('./public/parse.js');

// Martes 1 de diciembre de 2026, 09:00 (hora local)
const NOW = new Date(2026, 11, 1, 9, 0);
const p = (s) => parseTask(s, NOW);

test('sin tokens: título intacto y valores por defecto', () => {
  assert.deepStrictEqual(p('Comprar pan'), { title: 'Comprar pan', dueAt: null, tags: [], priority: 'normal' });
});

test('etiquetas: minúsculas, acentos, guiones, únicas', () => {
  const r = p('Revisar #Trabajo #casa_2 #más-info #trabajo informe');
  assert.deepStrictEqual(r.tags, ['trabajo', 'casa_2', 'más-info']);
  assert.strictEqual(r.title, 'Revisar informe');
});

test('prioridad', () => {
  assert.strictEqual(p('a !alta').priority, 'high');
  assert.strictEqual(p('a !!').priority, 'high');
  assert.strictEqual(p('a !BAJA').priority, 'low');
  assert.strictEqual(p('a').priority, 'normal');
  assert.strictEqual(p('a !baja !alta').priority, 'high');
  assert.strictEqual(p('a !altavoz').title, 'a !altavoz');
});

test('hoy, mañana, pasado mañana (con y sin tilde, mayúsculas)', () => {
  assert.strictEqual(p('x hoy').dueAt, '2026-12-01');
  assert.strictEqual(p('x MAÑANA').dueAt, '2026-12-02');
  assert.strictEqual(p('x manana').dueAt, '2026-12-02');
  const r = p('x pasado mañana');
  assert.strictEqual(r.dueAt, '2026-12-03');
  assert.strictEqual(r.title, 'x');
});

test('días de la semana: próxima ocurrencia, nunca hoy', () => {
  assert.strictEqual(p('x martes').dueAt, '2026-12-08'); // hoy es martes
  assert.strictEqual(p('x miércoles').dueAt, '2026-12-02');
  assert.strictEqual(p('x el lunes').dueAt, '2026-12-07');
  assert.strictEqual(p('x sabado').dueAt, '2026-12-05');
  assert.strictEqual(p('x domingo').dueAt, '2026-12-06');
  assert.strictEqual(p('pagar el viernes').title, 'pagar');
});

test('en N días / semanas', () => {
  assert.strictEqual(p('x en 3 días').dueAt, '2026-12-04');
  assert.strictEqual(p('x en 1 dia').dueAt, '2026-12-02');
  assert.strictEqual(p('x en 2 semanas').dueAt, '2026-12-15');
  assert.strictEqual(p('x en 2 semanas').title, 'x');
  assert.strictEqual(p('x en 40 días').dueAt, '2027-01-10');
});

test('dd/mm y dd/mm/yyyy', () => {
  assert.strictEqual(p('x 25/12').dueAt, '2026-12-25');
  assert.strictEqual(p('x 01/12').dueAt, '2026-12-01'); // hoy no ha pasado
  assert.strictEqual(p('x 30/11').dueAt, '2027-11-30'); // ya pasó: año siguiente
  assert.strictEqual(p('x 5/3').dueAt, '2027-03-05');
  assert.strictEqual(p('x 05/03/2030').dueAt, '2030-03-05');
  assert.strictEqual(p('x 05/03/2020').dueAt, '2020-03-05'); // año explícito se respeta
  assert.strictEqual(p('x 29/02').dueAt, '2028-02-29');
});

test('fechas inválidas no se consumen', () => {
  const r = p('x 31/02');
  assert.strictEqual(r.dueAt, null);
  assert.strictEqual(r.title, 'x 31/02');
  assert.strictEqual(p('x 32/01').dueAt, null);
  assert.strictEqual(p('x 10/13').dueAt, null);
});

test('hora: HH:mm y "a las H"', () => {
  assert.strictEqual(p('x mañana 10:00').dueAt, '2026-12-02T10:00');
  assert.strictEqual(p('x mañana a las 8').dueAt, '2026-12-02T08:00');
  assert.strictEqual(p('x mañana a las 8:30').dueAt, '2026-12-02T08:30');
  assert.strictEqual(p('x a las 9:05 el lunes').dueAt, '2026-12-07T09:05');
  assert.strictEqual(p('x 23:59').dueAt, '2026-12-01T23:59');
  assert.strictEqual(p('x mañana 10:00').title, 'x');
});

test('hora sin fecha se refiere a hoy', () => {
  const r = p('Reunión a las 15');
  assert.strictEqual(r.dueAt, '2026-12-01T15:00');
  assert.strictEqual(r.title, 'Reunión');
});

test('horas inválidas no se consumen', () => {
  assert.strictEqual(p('x a las 25').dueAt, null);
  assert.strictEqual(p('x 24:00').dueAt, null);
  assert.strictEqual(p('x 10:75').dueAt, null);
});

test('no se come palabras que contienen tokens', () => {
  for (const s of ['hoyo en el jardín', 'mañanero', 'lunesito', 'enhoy', 'pasado mañanas', 'banana #']) {
    const r = p(s);
    assert.strictEqual(r.dueAt, null, s);
  }
  assert.strictEqual(p('hoyo en el jardín').title, 'hoyo en el jardín');
  assert.strictEqual(p('a#b').tags.length, 0);
});

test('caso completo y limpieza de espacios', () => {
  const r = p('  Llamar   a Ana   mañana  10:00  #Trabajo  !alta ');
  assert.deepStrictEqual(r, {
    title: 'Llamar a Ana', dueAt: '2026-12-02T10:00', tags: ['trabajo'], priority: 'high',
  });
});

test('título vacío tras parsear y entradas no string', () => {
  assert.strictEqual(p('#a !alta mañana').title, '');
  assert.strictEqual(parseTask(undefined, NOW).title, '');
});

test('now por defecto', () => {
  assert.match(parseTask('x hoy').dueAt, /^\d{4}-\d{2}-\d{2}$/);
});

test('fin de año: mañana cruza al año siguiente', () => {
  assert.strictEqual(parseTask('x mañana', new Date(2026, 11, 31, 23, 0)).dueAt, '2027-01-01');
});

test('texto en NFD (n + tilde combinable) se reconoce', () => {
  const r = p('x mañana'.replace('mañana', 'mañana'.normalize('NFD')));
  assert.strictEqual(r.dueAt, '2026-12-02');
  assert.strictEqual(r.title, 'x');
  assert.deepStrictEqual(p('#más'.normalize('NFD')).tags, ['más']);
});
