// Cámara de la oficina (zoom y paneo). Puro, sin DOM: solo presentación.
// cam = { zoom, tx, ty }: transform CSS del canvas con origen 0 0, en píxeles relativos a la .screen.

export const ZOOM_STOPS = [1, 2, 3, 4];

const ZOOM_MIN = ZOOM_STOPS[0];
const ZOOM_MAX = ZOOM_STOPS[ZOOM_STOPS.length - 1];
const EPS = 1e-6;
const RATE = 14; // velocidad de la interpolación exponencial (1/s)
const SNAP_ZOOM = 0.001;
const SNAP_PX = 0.5;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)) + 0; // "+ 0" evita -0
const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const clampZoom = (z) => clamp(finite(z, ZOOM_MIN), ZOOM_MIN, ZOOM_MAX);
const clampAxis = (t, view, zoom) => clamp(finite(t), view - view * zoom, 0);

/** Siguiente parada de zoom en la dirección dada (+1 acerca, -1 aleja). Tolera zooms no exactos. */
export function nextZoom(z, dir) {
  const cur = clampZoom(z);
  if (dir > 0) return ZOOM_STOPS.find((s) => s > cur + EPS) ?? ZOOM_MAX;
  return [...ZOOM_STOPS].reverse().find((s) => s < cur - EPS) ?? ZOOM_MIN;
}

/** Mantiene la vista dentro del marco: a zoom 1 no hay paneo posible. */
export function clampPan(cam, viewW, viewH) {
  const zoom = clampZoom(cam.zoom);
  return {
    zoom,
    tx: clampAxis(cam.tx, viewW, zoom),
    ty: clampAxis(cam.ty, viewH, zoom),
  };
}

/** Cambia el zoom manteniendo fijo el punto (px, py) de la .screen. */
export function zoomAt(cam, newZoom, px, py, viewW, viewH) {
  const z0 = clampZoom(cam.zoom);
  const z1 = clampZoom(newZoom);
  const tx = px - ((px - cam.tx) * z1) / z0;
  const ty = py - ((py - cam.ty) * z1) / z0;
  return clampPan({ zoom: z1, tx, ty }, viewW, viewH);
}

/** Desplaza la vista en píxeles de pantalla. */
export function panBy(cam, dx, dy, viewW, viewH) {
  return clampPan({ zoom: cam.zoom, tx: cam.tx + dx, ty: cam.ty + dy }, viewW, viewH);
}

/**
 * Avanza la cámara hacia el objetivo (dt en segundos). Devuelve { cam, done };
 * cuando la distancia es despreciable devuelve exactamente el objetivo.
 */
export function stepToward(cur, target, dt) {
  const dz = target.zoom - cur.zoom;
  const dx = target.tx - cur.tx;
  const dy = target.ty - cur.ty;
  if (Math.abs(dz) < SNAP_ZOOM && Math.abs(dx) < SNAP_PX && Math.abs(dy) < SNAP_PX) {
    return { cam: { zoom: target.zoom, tx: target.tx, ty: target.ty }, done: true };
  }
  const k = 1 - Math.exp(-Math.max(0, finite(dt)) * RATE);
  return {
    cam: { zoom: cur.zoom + dz * k, tx: cur.tx + dx * k, ty: cur.ty + dy * k },
    done: false,
  };
}

/** Punto de la .screen → coordenadas lógicas (WIDTH×HEIGHT) del lienzo. */
export function screenToLogical(px, py, cam, scale) {
  return {
    x: (px - cam.tx) / (cam.zoom * scale),
    y: (py - cam.ty) / (cam.zoom * scale),
  };
}

/** Centra el punto lógico (lx, ly) en la vista con el zoom indicado (con clamp). */
export function focusOn(cam, newZoom, lx, ly, scale, viewW, viewH) {
  const zoom = clampZoom(newZoom);
  if (!Number.isFinite(lx) || !Number.isFinite(ly)) {
    return clampPan({ zoom, tx: cam.tx, ty: cam.ty }, viewW, viewH);
  }
  return clampPan(
    { zoom, tx: viewW / 2 - lx * scale * zoom, ty: viewH / 2 - ly * scale * zoom },
    viewW,
    viewH,
  );
}
