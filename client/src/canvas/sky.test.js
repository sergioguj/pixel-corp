import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localHour, skyMode, nightFactor, sunFraction, clockAngles, makeSky } from './sky.js';

test('skyMode: día, atardecer/amanecer y noche', () => {
  assert.equal(skyMode(12), 'day');
  assert.equal(skyMode(18.5), 'dusk');
  assert.equal(skyMode(6), 'dusk');
  assert.equal(skyMode(23), 'night');
  assert.equal(skyMode(2), 'night');
});

test('nightFactor es 1 de noche, 0 de día y rampa en las transiciones', () => {
  assert.equal(nightFactor(2), 1);
  assert.equal(nightFactor(23), 1);
  assert.equal(nightFactor(12), 0);
  assert.equal(nightFactor(20), 0.5);
  assert.equal(nightFactor(6), 0.5);
  for (let h = 0; h < 24; h += 0.25) {
    const n = nightFactor(h);
    assert.ok(n >= 0 && n <= 1, `h=${h} n=${n}`);
  }
});

test('localHour combina horas, minutos y segundos', () => {
  const d = new Date(2026, 0, 1, 9, 30, 36);
  assert.ok(Math.abs(localHour(d) - 9.51) < 1e-9);
});

test('sunFraction está acotado a [0, 1]', () => {
  assert.equal(sunFraction(0), 0);
  assert.equal(sunFraction(23), 1);
  assert.ok(Math.abs(sunFraction(13) - 0.5) < 1e-9);
});

test('clockAngles: 3:00 apunta a las 3 y el minutero a las 12', () => {
  const a = clockAngles(3, 0);
  assert.ok(Math.abs(a.hour - Math.PI / 2) < 1e-9);
  assert.equal(a.minute, 0);
  const b = clockAngles(15, 30);
  assert.ok(Math.abs(b.hour - (3.5 / 12) * Math.PI * 2) < 1e-9);
  assert.ok(Math.abs(b.minute - Math.PI) < 1e-9);
});

test('makeSky agrupa hora, modo y noche para un Date', () => {
  const s = makeSky(new Date(2026, 0, 1, 23, 15));
  assert.equal(s.mode, 'night');
  assert.equal(s.night, 1);
  assert.equal(s.hours, 23);
  assert.equal(s.minutes, 15);
});
