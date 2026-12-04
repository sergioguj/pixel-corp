import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ZOOM_STOPS,
  nextZoom,
  clampPan,
  zoomAt,
  panBy,
  stepToward,
  screenToLogical,
  focusOn,
} from './camera.js';

const VW = 960;
const VH = 720;

test('ZOOM_STOPS son 1, 2, 3 y 4', () => {
  assert.deepEqual(ZOOM_STOPS, [1, 2, 3, 4]);
});

test('nextZoom avanza y retrocede por las paradas', () => {
  assert.equal(nextZoom(1, 1), 2);
  assert.equal(nextZoom(2, 1), 3);
  assert.equal(nextZoom(3, -1), 2);
  assert.equal(nextZoom(2, -1), 1);
});

test('nextZoom parte de z no exacto', () => {
  assert.equal(nextZoom(2.5, 1), 3);
  assert.equal(nextZoom(2.5, -1), 2);
  assert.equal(nextZoom(1.9999999, 1), 3);
  assert.equal(nextZoom(2.0000001, -1), 1);
});

test('nextZoom se acota en los extremos', () => {
  assert.equal(nextZoom(4, 1), 4);
  assert.equal(nextZoom(1, -1), 1);
  assert.equal(nextZoom(9, 1), 4);
  assert.equal(nextZoom(0, -1), 1);
});

test('clampPan a zoom 1 fuerza 0,0', () => {
  assert.deepEqual(clampPan({ zoom: 1, tx: 50, ty: -30 }, VW, VH), { zoom: 1, tx: 0, ty: 0 });
});

test('clampPan limita tx y ty al rango visible', () => {
  assert.deepEqual(clampPan({ zoom: 2, tx: 10, ty: -9999 }, VW, VH), {
    zoom: 2,
    tx: 0,
    ty: -VH,
  });
  assert.deepEqual(clampPan({ zoom: 2, tx: -9999, ty: -100 }, VW, VH), {
    zoom: 2,
    tx: -VW,
    ty: -100,
  });
});

test('zoomAt mantiene fijo el punto bajo el cursor', () => {
  const cam = { zoom: 1, tx: 0, ty: 0 };
  const px = 300;
  const py = 200;
  const next = zoomAt(cam, 2, px, py, VW, VH);
  // Punto lógico (en la .screen) que estaba bajo el cursor antes del zoom.
  const before = (px - cam.tx) / cam.zoom;
  const after = (px - next.tx) / next.zoom;
  assert.equal(next.zoom, 2);
  assert.ok(Math.abs(before - after) < 1e-9);
  assert.ok(Math.abs((py - next.ty) / next.zoom - (py - cam.ty) / cam.zoom) < 1e-9);
  assert.equal(next.tx, px - (px - 0) * 2);
  assert.equal(next.ty, py - (py - 0) * 2);
});

test('zoomAt conserva el punto en un zoom intermedio con paneo previo', () => {
  const cam = { zoom: 2, tx: -120, ty: -80 };
  const px = 400;
  const py = 300;
  const next = zoomAt(cam, 3, px, py, VW, VH);
  const worldX = (px - cam.tx) / cam.zoom;
  assert.ok(Math.abs((px - next.tx) / next.zoom - worldX) < 1e-9);
});

test('zoomAt aplica clamp al resultado', () => {
  const next = zoomAt({ zoom: 1, tx: 0, ty: 0 }, 4, 0, 0, VW, VH);
  assert.equal(next.zoom, 4);
  assert.deepEqual([next.tx, next.ty], [0, 0]);
  const far = zoomAt({ zoom: 4, tx: -100, ty: -100 }, 1, 500, 500, VW, VH);
  assert.deepEqual(far, { zoom: 1, tx: 0, ty: 0 });
});

test('panBy desplaza y aplica clamp', () => {
  const cam = { zoom: 2, tx: -100, ty: -100 };
  assert.deepEqual(panBy(cam, 20, -30, VW, VH), { zoom: 2, tx: -80, ty: -130 });
  assert.deepEqual(panBy(cam, 5000, 5000, VW, VH), { zoom: 2, tx: 0, ty: 0 });
  assert.deepEqual(panBy({ zoom: 1, tx: 0, ty: 0 }, 40, 40, VW, VH), { zoom: 1, tx: 0, ty: 0 });
});

test('stepToward se acerca al objetivo sin pasarse', () => {
  const target = { zoom: 3, tx: -200, ty: -100 };
  const { cam, done } = stepToward({ zoom: 1, tx: 0, ty: 0 }, target, 1 / 60);
  assert.equal(done, false);
  assert.ok(cam.zoom > 1 && cam.zoom < 3);
  assert.ok(cam.tx < 0 && cam.tx > -200);
  assert.ok(cam.ty < 0 && cam.ty > -100);
});

test('stepToward converge y termina exactamente en el objetivo', () => {
  const target = { zoom: 2, tx: -150, ty: -40 };
  let cam = { zoom: 1, tx: 0, ty: 0 };
  let done = false;
  for (let i = 0; i < 600 && !done; i++) {
    ({ cam, done } = stepToward(cam, target, 1 / 60));
  }
  assert.equal(done, true);
  assert.deepEqual(cam, target);
});

test('stepToward con dt cero no avanza', () => {
  const cur = { zoom: 1, tx: 0, ty: 0 };
  const { cam, done } = stepToward(cur, { zoom: 2, tx: -10, ty: 0 }, 0);
  assert.equal(done, false);
  assert.deepEqual(cam, cur);
});

test('screenToLogical invierte el transform (zoom y paneo)', () => {
  const scale = 3;
  const cam = { zoom: 2, tx: -60, ty: -30 };
  // Punto lógico (10, 20) se dibuja en px = tx + x*scale*zoom.
  const px = cam.tx + 10 * scale * cam.zoom;
  const py = cam.ty + 20 * scale * cam.zoom;
  const p = screenToLogical(px, py, cam, scale);
  assert.ok(Math.abs(p.x - 10) < 1e-9);
  assert.ok(Math.abs(p.y - 20) < 1e-9);
});

test('screenToLogical a zoom 1 sin paneo divide por la escala', () => {
  assert.deepEqual(screenToLogical(90, 150, { zoom: 1, tx: 0, ty: 0 }, 3), { x: 30, y: 50 });
});

test('focusOn centra el punto lógico en la vista', () => {
  const scale = 3;
  const cam = focusOn({ zoom: 1, tx: 0, ty: 0 }, 3, 160, 120, scale, VW, VH);
  assert.equal(cam.zoom, 3);
  // El centro lógico (160,120) cae en el centro de la vista.
  const cx = cam.tx + 160 * scale * cam.zoom;
  const cy = cam.ty + 120 * scale * cam.zoom;
  assert.ok(Math.abs(cx - VW / 2) < 1e-9);
  assert.ok(Math.abs(cy - VH / 2) < 1e-9);
});

test('focusOn aplica clamp cerca de los bordes', () => {
  const cam = focusOn({ zoom: 1, tx: 0, ty: 0 }, 3, 0, 0, 3, VW, VH);
  assert.deepEqual(cam, { zoom: 3, tx: 0, ty: 0 });
  const corner = focusOn({ zoom: 1, tx: 0, ty: 0 }, 2, 320, 240, 3, VW, VH);
  assert.ok(corner.tx >= VW - VW * 2 && corner.tx <= 0);
  assert.ok(corner.ty >= VH - VH * 2 && corner.ty <= 0);
});

test('focusOn con coordenadas no finitas solo ajusta el zoom', () => {
  assert.deepEqual(
    focusOn({ zoom: 2, tx: -100, ty: -50 }, 4, NaN, 10, 3, VW, VH),
    clampPan({ zoom: 4, tx: -100, ty: -50 }, VW, VH),
  );
});
