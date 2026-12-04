import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE } from './palette.js';
import { CHARACTER, SOFA, TABLE, COUNTER, ARMCHAIR, MACHINE, MUG, BOOK } from './sprites.js';
import { FURNITURE_SIZE } from './lounge.js';

const spriteOk = (rows, w, h, name) => {
  assert.equal(rows.length, h, `${name}: ${rows.length} filas, se esperaban ${h}`);
  rows.forEach((row, i) => {
    assert.equal(row.length, w, `${name}: fila ${i} de ancho ${row.length}, se esperaba ${w}`);
    for (const ch of row) assert.ok(ch === '.' || ch in PALETTE, `${name}: clave fuera de la paleta: ${ch}`);
  });
};

test('frames del personaje son 16×16 y solo usan la paleta', () => {
  for (const [name, rows] of Object.entries(CHARACTER)) spriteOk(rows, 16, 16, `CHARACTER.${name}`);
});

test('muebles de la sala coinciden con FURNITURE_SIZE', () => {
  spriteOk(SOFA, FURNITURE_SIZE.sofa.w, FURNITURE_SIZE.sofa.h, 'SOFA');
  spriteOk(TABLE, FURNITURE_SIZE.table.w, FURNITURE_SIZE.table.h, 'TABLE');
  spriteOk(COUNTER, FURNITURE_SIZE.counter.w, FURNITURE_SIZE.counter.h, 'COUNTER');
  spriteOk(ARMCHAIR, FURNITURE_SIZE.armchair.w, FURNITURE_SIZE.armchair.h, 'ARMCHAIR');
});

test('cafetera, taza y libro tienen tamaño fijo y paleta válida', () => {
  spriteOk(MACHINE, 8, 8, 'MACHINE');
  spriteOk(MUG, 4, 4, 'MUG');
  spriteOk(BOOK, 6, 4, 'BOOK');
});
