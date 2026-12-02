import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOUNGE_SPOTS, LOUNGE_FURNITURE, FURNITURE_SIZE, LANE_Y, createLoungeAllocator, buildPath, pathLength,
  createWalker, stepWalker, reverseWalker, solidRects, inDoor, routeSeatToSpot,
} from './lounge.js';
import { ZONES, LOUNGE, CORRIDOR, DOOR_W, DOORS, WALL_H, seatsFor, WIDTH, HEIGHT } from './office.js';
import { ZONE_ANCHORS, STATION } from './anchors.js';

const DEPTS = ['pm', 'engineering', 'qa', 'docs'];

/** Puntos a lo largo de la polilínea, cada 1 px. */
function samples(points) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let k = 0; k <= n; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
  }
  return out;
}

const inside = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

// Muebles, puestos y decoración: todo lo sólido excepto bandas de pared y tabiques.
const furniture = () => solidRects().filter((r) => !((r.h === WALL_H && r.w >= 96) || r.w === 2 || r.h === 2));

test('cada puesto llega a cada punto de la sala sin cruzar muebles ni tabiques (salvo puertas)', () => {
  const solids = solidRects();
  for (const dept of DEPTS) {
    for (const seat of seatsFor(dept)) {
      for (const spot of LOUNGE_SPOTS) {
        const pts = buildPath({ dept, x: seat.x, y: seat.y }, spot);
        assert.deepEqual(pts[0], { x: seat.x, y: seat.y });
        assert.deepEqual(pts[pts.length - 1], { x: spot.x, y: spot.y });
        for (const p of samples(pts)) {
          for (const r of solids) {
            const ownDesk = r.x === seat.x + STATION.DESK_DX && r.y === seat.y + STATION.DESK_DY;
            if (!ownDesk && inside(r, p.x, p.y)) {
              assert.ok(inDoor(p.x, p.y), `${dept} (${seat.x},${seat.y})→(${spot.x},${spot.y}) cruza ${JSON.stringify(r)} en (${p.x},${p.y})`);
            }
          }
        }
      }
    }
  }
});

test('las rutas solo atraviesan tabiques por las puertas de su zona', () => {
  // PM y Docs/Ingeniería salen por sus pasillos; cada tramo vertical cae en el x del pasillo.
  for (const dept of DEPTS) {
    const seat = seatsFor(dept)[0];
    const pts = buildPath({ dept, x: seat.x, y: seat.y }, LOUNGE_SPOTS[0]);
    const cx = CORRIDOR[dept];
    for (const p of pts.slice(1, -2)) {
      if (p.x !== seat.x && p.y !== seat.y) assert.equal(p.x, cx);
    }
  }
});

test('la ruta inversa es la misma polilínea invertida', () => {
  const seat = { dept: 'docs', x: 244, y: 146 };
  const spot = LOUNGE_SPOTS[7];
  const forward = buildPath(seat, spot);
  const backward = buildPath(spot, seat);
  assert.deepEqual(backward, [...forward].reverse());
});

test('routeSeatToSpot usa el pasillo de la columna del departamento', () => {
  const pts = routeSeatToSpot('engineering', { x: 106, y: 22 }, LOUNGE_SPOTS[2]);
  assert.ok(pts.some((p) => p.x === CORRIDOR.engineering && p.y === 89), 'pasa por la puerta Ing→Docs');
  assert.ok(pts.some((p) => p.x === CORRIDOR.engineering && p.y === 179), 'pasa por la puerta Docs→sala');
});

test('los pasillos verticales no tienen muebles ni puestos encima', () => {
  const solids = furniture();
  for (const dept of DEPTS) {
    const zone = ZONES[dept];
    const corridor = { x: CORRIDOR[dept], y: zone.y + WALL_H, w: DOOR_W, h: zone.h - WALL_H };
    for (const r of solids) {
      const overlap = r.x < corridor.x + corridor.w && r.x + r.w > corridor.x
        && r.y < corridor.y + corridor.h && r.y + r.h > corridor.y;
      assert.ok(!overlap, `${dept}: ${JSON.stringify(r)} bloquea el pasillo`);
    }
  }
  // Carril de la sala: nada por encima de y=208 (salvo la franja de pared).
  for (const r of furniture()) {
    if (r.y >= LOUNGE.y) assert.ok(r.y >= LANE_Y + 16, `mueble demasiado alto en la sala: ${JSON.stringify(r)}`);
  }
});

test('los puntos de la sala están dentro de la sala y fuera de muebles', () => {
  assert.equal(LOUNGE_SPOTS.length, 10);
  const kinds = new Set(LOUNGE_SPOTS.map((s) => s.kind));
  for (const k of ['sleep', 'coffee', 'chat', 'read']) assert.ok(kinds.has(k), `falta actividad ${k}`);
  for (const s of LOUNGE_SPOTS) {
    assert.ok(s.x >= 0 && s.x + 16 <= WIDTH, `x fuera de la sala: ${s.x}`);
    assert.ok(s.y >= LANE_Y && s.y + 16 <= HEIGHT, `y fuera de la sala: ${s.y}`);
    for (const f of LOUNGE_FURNITURE) {
      const size = FURNITURE_SIZE[f.kind];
      assert.ok(!inside({ x: f.x, y: f.y, ...size }, s.x, s.y), `punto ${s.x},${s.y} dentro de ${f.kind}`);
    }
  }
});

test('la sala cabe en su franja y los anclajes de zona están dentro de sus zonas', () => {
  for (const dept of DEPTS) {
    const zone = ZONES[dept];
    const A = ZONE_ANCHORS[dept];
    assert.ok(zone.y + zone.h <= LOUNGE.y, `${dept}: zona solapa la sala`);
    if (A.window) assert.ok(A.window.x + A.window.w <= zone.w, `${dept}: ventana fuera de zona`);
    if (A.clock) assert.ok(A.clock.x + A.clock.w <= zone.w, `${dept}: reloj fuera de zona`);
    if (A.alarm) assert.ok(A.alarm.x + A.alarm.w <= zone.w, `${dept}: alarma fuera de zona`);
    assert.ok(A.plant.x + 8 <= zone.w && A.plant.y + 11 <= zone.h, `${dept}: planta fuera de zona`);
  }
  assert.equal(ZONE_ANCHORS.qa.window, undefined);
  assert.equal(ZONE_ANCHORS.docs.window, undefined);
});

test('createWalker avanza a velocidad constante y termina en el último punto', () => {
  const w = createWalker([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 40 }], 60);
  assert.equal(w.total, 70);
  assert.equal(w.dir, 1);
  stepWalker(w, 0.25); // 15 px
  assert.equal(w.x, 15);
  assert.equal(w.y, 0);
  assert.equal(w.done, false);
  stepWalker(w, 0.5); // 45 px: en el tramo vertical
  assert.equal(w.x, 30);
  assert.equal(w.y, 15);
  stepWalker(w, 10);
  assert.equal(w.done, true);
  assert.deepEqual([w.x, w.y], [30, 40]);
  assert.equal(stepWalker(w, 1).done, true);
});

test('createWalker: el sentido de un tramo horizontal izquierdo es -1', () => {
  const w = createWalker([{ x: 50, y: 10 }, { x: 20, y: 10 }]);
  assert.equal(w.dir, -1);
  stepWalker(w, 0.1);
  assert.ok(w.x < 50 && w.x > 20);
});

test('reverseWalker vuelve por el tramo recorrido sin teletransporte', () => {
  const w = createWalker([{ x: 0, y: 0 }, { x: 60, y: 0 }], 60);
  stepWalker(w, 0.5); // x = 30
  const back = reverseWalker(w);
  assert.deepEqual([back.x, back.y], [30, 0]);
  assert.equal(back.dir, -1);
  stepWalker(back, 0.25); // 15 px hacia atrás
  assert.equal(back.x, 15);
  stepWalker(back, 1);
  assert.equal(back.done, true);
  assert.deepEqual([back.x, back.y], [0, 0]);
});

test('invertir un caminante en su punto de partida lo deja terminado en el sitio', () => {
  const pts = buildPath({ dept: 'qa', x: 6, y: 112 }, LOUNGE_SPOTS[1]);
  const w = createWalker(pts, 60);
  const back = reverseWalker(w);
  assert.equal(back.total, 0);
  assert.equal(back.done, true);
  assert.deepEqual([back.x, back.y], [pts[0].x, pts[0].y]);
});

test('la longitud de la ruta coincide con la suma de sus tramos', () => {
  const pts = [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 10 }];
  assert.equal(pathLength(pts), 11);
  assert.equal(createWalker(pts).total, 11);
});

test('allocator: punto libre más bajo, estable y sin duplicados', () => {
  const alloc = createLoungeAllocator(3);
  assert.equal(alloc.acquire('a'), 0);
  assert.equal(alloc.acquire('b'), 1);
  assert.equal(alloc.acquire('a'), 0, 'el mismo agente conserva su punto');
  assert.equal(alloc.acquire('c'), 2);
  assert.equal(alloc.acquire('d'), null, 'sin sitio → null');
  alloc.release('a');
  assert.equal(alloc.acquire('d'), 0, 'se reutiliza el punto libre más bajo');
  assert.equal(alloc.indexOf('d'), 0);
  assert.equal(alloc.indexOf('a'), null);
  assert.equal(alloc.free, 0);
  alloc.release('zzz'); // liberar desconocido no hace nada
  assert.equal(alloc.free, 0);
});

test('allocator: nunca asigna el mismo punto a dos agentes', () => {
  const alloc = createLoungeAllocator(LOUNGE_SPOTS.length);
  const taken = new Set();
  for (let i = 0; i < 25; i++) {
    const idx = alloc.acquire(`dev-${i}#x`);
    if (idx === null) continue;
    assert.ok(!taken.has(idx), `punto ${idx} duplicado`);
    taken.add(idx);
  }
  assert.equal(taken.size, LOUNGE_SPOTS.length);
});

const isWallRect = (r) => (r.h === WALL_H && r.w >= 96) || r.w === 2 || r.h === 2;

test('el sprite de 16×16 no toca escritorios, personajes sentados ni tabiques (salvo puertas), px a px', () => {
  const obstacles = [];
  for (const dept of DEPTS) {
    seatsFor(dept).forEach((s, i) => {
      const owner = `${dept}:${i}`;
      obstacles.push({ owner, x: s.x + STATION.DESK_DX, y: s.y + STATION.DESK_DY, w: STATION.DESK_W, h: STATION.DESK_H });
      obstacles.push({ owner, x: s.x, y: s.y, w: 16, h: 16 });
    });
  }
  LOUNGE_SPOTS.forEach((sp, i) => obstacles.push({ owner: `spot:${i}`, x: sp.x, y: sp.y, w: 16, h: 16 }));
  const walls = [];
  for (const r of solidRects()) {
    // Los escritorios ya están en la lista con su dueño.
    if (r.w === STATION.DESK_W && r.h === STATION.DESK_H) continue;
    if (isWallRect(r)) walls.push(r);
    else obstacles.push({ owner: null, ...r });
  }
  const overlaps = (bx, by, r) => bx < r.x + r.w && bx + 16 > r.x && by < r.y + r.h && by + 16 > r.y;

  let checked = 0;
  for (const dept of DEPTS) {
    seatsFor(dept).forEach((seat, i) => {
      const origin = `${dept}:${i}`;
      for (let j = 0; j < LOUNGE_SPOTS.length; j++) {
        const dest = `spot:${j}`;
        const pts = buildPath({ dept, x: seat.x, y: seat.y }, LOUNGE_SPOTS[j]);
        for (const p of samples(pts)) {
          const bx = Math.round(p.x);
          const by = Math.round(p.y);
          checked++;
          const nearDest = Math.hypot(bx - LOUNGE_SPOTS[j].x, by - LOUNGE_SPOTS[j].y) < 17;
          for (const o of obstacles) {
            if (o.owner === origin || o.owner === dest) continue;
            if (o.owner === null && nearDest) continue; // mueble bajo el propio punto de sala
            assert.ok(!overlaps(bx, by, o), `${origin}→${dest}: caja (${bx},${by}) toca ${o.owner ?? 'mueble'} ${JSON.stringify(o)}`);
          }
          for (const w of walls) {
            if (!overlaps(bx, by, w)) continue;
            assert.ok(DOORS.some((d) => bx === d.x), `${origin}→${dest}: caja (${bx},${by}) cruza tabique ${JSON.stringify(w)}`);
          }
        }
      }
    });
  }
  assert.ok(checked > 10000, `muestras insuficientes: ${checked}`);
});
