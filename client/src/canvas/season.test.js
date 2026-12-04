import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getSeason, resolveSeason, currentSeason } from './season.js';

// Fechas a mediodía local para no depender de la zona horaria.
const at = (y, m, d) => new Date(y, m, d, 12, 0, 0);

test('getSeason: navideña solo en diciembre (mes local)', () => {
  assert.equal(getSeason(at(2026, 10, 30)), null);
  assert.equal(getSeason(at(2026, 11, 1)), 'christmas');
  assert.equal(getSeason(at(2026, 11, 31)), 'christmas');
  assert.equal(getSeason(at(2027, 0, 1)), null);
  assert.equal(getSeason(at(2026, 6, 15)), null);
});

test('resolveSeason: sin parámetro sigue la fecha', () => {
  assert.equal(resolveSeason(at(2026, 10, 30), ''), null);
  assert.equal(resolveSeason(at(2026, 11, 1), ''), 'christmas');
  assert.equal(resolveSeason(at(2027, 0, 1), '?foo=1'), null);
});

test('resolveSeason: ?season=christmas fuerza la navideña fuera de diciembre', () => {
  assert.equal(resolveSeason(at(2026, 6, 15), '?season=christmas'), 'christmas');
  assert.equal(resolveSeason(at(2026, 10, 30), '?season=christmas'), 'christmas');
});

test('resolveSeason: ?season=none desactiva la navideña en diciembre', () => {
  assert.equal(resolveSeason(at(2026, 11, 25), '?season=none'), null);
  assert.equal(resolveSeason(at(2026, 11, 25), 'season=none&x=1'), null);
});

test('resolveSeason: valores desconocidos caen a la fecha', () => {
  assert.equal(resolveSeason(at(2026, 11, 25), '?season=halloween'), 'christmas');
  assert.equal(resolveSeason(at(2026, 6, 25), '?season=halloween'), null);
});

test('currentSeason: sin location (Node) usa la fecha y no lanza', () => {
  assert.equal(globalThis.location, undefined);
  assert.equal(currentSeason(at(2026, 11, 5)), 'christmas');
  assert.equal(currentSeason(at(2026, 5, 5)), null);
});

test('currentSeason: lee location.search cuando existe', () => {
  globalThis.location = { search: '?season=christmas' };
  try {
    assert.equal(currentSeason(at(2026, 5, 5)), 'christmas');
    globalThis.location = { search: '?season=none' };
    assert.equal(currentSeason(at(2026, 11, 5)), null);
  } finally {
    delete globalThis.location;
  }
});
