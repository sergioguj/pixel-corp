import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE } from './palette.js';
import { TREE, GIFT_A, GIFT_B, SANTA_HAT } from './sprites.js';
import { snowX, snowY, drawSnow, drawGarland, drawTreeLights } from './christmas.js';
import { ZONES, WIDTH, HEIGHT } from './office.js';
import { ZONE_ANCHORS } from './anchors.js';

// Contexto falso que registra cada rectángulo dibujado (y su color).
function recorder() {
  const rects = [];
  return {
    rects,
    fillStyle: '',
    globalAlpha: 1,
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, color: this.fillStyle }); },
    drawImage() {},
  };
}

const spriteOk = (rows, w, h) => {
  assert.equal(rows.length, h);
  for (const row of rows) {
    assert.equal(row.length, w, `fila de ancho ${row.length} en sprite ${w}×${h}`);
    for (const ch of row) assert.ok(ch === '.' || ch in PALETTE, `clave fuera de la paleta: ${ch}`);
  }
};

test('sprites navideños tienen dimensiones fijas y solo usan la paleta', () => {
  spriteOk(TREE, 8, 11);
  spriteOk(GIFT_A, 5, 5);
  spriteOk(GIFT_B, 4, 4);
  spriteOk(SANTA_HAT, 16, 3);
});

test('snowX y snowY quedan siempre dentro del cristal interior', () => {
  const W = ZONE_ANCHORS.pm.window;
  const iw = W.w - 2;
  const ih = W.h - 2;
  for (let i = 0; i < 40; i++) {
    for (let sec = 0; sec < 120; sec += 0.37) {
      const x = snowX(i, sec);
      const y = snowY(i, sec);
      assert.ok(Number.isInteger(x) && x >= 0 && x < iw, `x=${x}`);
      assert.ok(Number.isInteger(y) && y >= 0 && y < ih, `y=${y}`);
    }
  }
});

test('snowY avanza con el tiempo (la nieve cae)', () => {
  assert.notEqual(snowY(0, 0), snowY(0, 2));
});

test('drawSnow recorta a la ventana de cada zona y evita el montante', () => {
  for (const zone of [ZONES.pm, ZONES.engineering]) {
    const W = ZONE_ANCHORS[zone.dept].window;
    for (const t of [0, 1234, 98765]) {
      const ctx = recorder();
      drawSnow(ctx, zone, t, false);
      assert.ok(ctx.rects.length > 0);
      for (const r of ctx.rects) {
        assert.ok(r.x > zone.x + W.x && r.x < zone.x + W.x + W.w - 1, `x fuera del cristal: ${r.x}`);
        assert.ok(r.y > zone.y + W.y && r.y < zone.y + W.y + W.h - 1, `y fuera del cristal: ${r.y}`);
        assert.notEqual(r.x, zone.x + W.x + 1 + 11, 'el montante no debe quedar tapado');
      }
    }
  }
});

test('drawSnow con reduced-motion es estática (mismo resultado en cualquier instante)', () => {
  const zone = ZONES.qa;
  const a = recorder();
  const b = recorder();
  drawSnow(a, zone, 0, true);
  drawSnow(b, zone, 5555, true);
  assert.deepEqual(a.rects, b.rects);
});

test('luces del árbol y guirnalda: dentro de la zona y sin parpadeo con reduced-motion', () => {
  const zone = ZONES.engineering;
  for (const t of [0, 300, 1700]) {
    const ctx = recorder();
    drawGarland(ctx, zone, t, false);
    drawTreeLights(ctx, zone, t, false);
    for (const r of ctx.rects) {
      assert.ok(r.x >= zone.x && r.x < zone.x + zone.w);
      assert.ok(r.y >= 0 && r.y < HEIGHT && r.x < WIDTH);
    }
  }
  const fixedA = recorder();
  const fixedB = recorder();
  drawGarland(fixedA, zone, 0, true);
  drawGarland(fixedB, zone, 4000, true);
  drawTreeLights(fixedA, zone, 0, true);
  drawTreeLights(fixedB, zone, 4000, true);
  assert.deepEqual(fixedA.rects, fixedB.rects);
  assert.ok(fixedA.rects.length > 0);
});
