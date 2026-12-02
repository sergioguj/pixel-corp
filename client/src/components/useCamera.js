import { useEffect, useMemo, useRef, useState } from 'react';
import { WIDTH, HEIGHT } from '../canvas/office.js';
import {
  nextZoom,
  zoomAt,
  panBy,
  clampPan,
  stepToward,
  screenToLogical,
  focusOn,
} from '../canvas/camera.js';

const DRAG_THRESHOLD = 4; // px antes de considerar un arrastre como paneo
const ROOT = { zoom: 1, tx: 0, ty: 0 };

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/**
 * Zoom y paneo de la oficina. Solo es presentación: transforma el canvas por CSS
 * (transform-origin 0 0) y no toca el renderer. El zoom de React se actualiza solo al
 * fijar un objetivo; el resto vive en refs. Las funciones solo leen refs, así que son
 * seguras aunque los manejadores queden con un render anterior.
 */
export function useCamera({ screenRef, canvasRef, scale }) {
  const [zoom, setZoom] = useState(ROOT.zoom);
  const camRef = useRef({ ...ROOT });
  const targetRef = useRef({ ...ROOT });
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const rafRef = useRef(0);
  const lastRef = useRef(0);
  const dragRef = useRef(null); // { id, x, y, panning }
  const draggedRef = useRef(false); // hubo paneo en el gesto actual (lo consume el click)

  const viewSize = () => ({ w: WIDTH * scaleRef.current, h: HEIGHT * scaleRef.current });

  // Escribe el transform y el cursor de paneo en el DOM (sin re-render de React).
  function apply() {
    const c = camRef.current;
    const canvas = canvasRef.current;
    if (canvas) {
      // Redondeo: el lienzo pixel art se ve nítido con desplazamientos enteros.
      canvas.style.transform = `translate(${Math.round(c.tx)}px, ${Math.round(c.ty)}px) scale(${c.zoom})`;
    }
    const screen = screenRef.current;
    if (screen) {
      screen.dataset.pan = dragRef.current?.panning ? 'grabbing' : (c.zoom > 1 ? 'grab' : '');
    }
  }

  function tick(now) {
    const last = lastRef.current;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
    lastRef.current = now;
    const { cam, done } = stepToward(camRef.current, targetRef.current, dt);
    camRef.current = cam;
    apply();
    if (done) {
      rafRef.current = 0;
      lastRef.current = 0;
      return;
    }
    rafRef.current = requestAnimationFrame(tick);
  }

  // Fija el objetivo: se anima salvo que el usuario prefiera movimiento reducido.
  function setTarget(next) {
    targetRef.current = next;
    setZoom(next.zoom);
    if (prefersReducedMotion()) {
      camRef.current = next;
      apply();
      return;
    }
    if (!rafRef.current) rafRef.current = requestAnimationFrame(tick);
  }

  // Zoom por paradas; por defecto anclado al centro de la vista.
  function zoomBy(dir, px, py) {
    const { w, h } = viewSize();
    const t = targetRef.current;
    const nz = nextZoom(t.zoom, dir);
    if (nz === t.zoom) return;
    setTarget(zoomAt(t, nz, px ?? w / 2, py ?? h / 2, w, h));
  }

  function reset() {
    setTarget({ ...ROOT });
  }

  function focus(lx, ly, z) {
    const { w, h } = viewSize();
    setTarget(focusOn(targetRef.current, z, lx, ly, scaleRef.current, w, h));
  }

  function toLogical(clientX, clientY) {
    const rect = screenRef.current.getBoundingClientRect();
    return screenToLogical(clientX - rect.left, clientY - rect.top, camRef.current, scaleRef.current);
  }

  function consumeDrag() {
    const v = draggedRef.current;
    draggedRef.current = false;
    return v;
  }

  function onWheel(e) {
    e.preventDefault();
    if (!e.deltaY) return;
    const rect = screenRef.current.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1 : -1, e.clientX - rect.left, e.clientY - rect.top);
  }

  function onPointerDown(e) {
    if (e.button !== 0 || e.target.closest?.('button')) return;
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, panning: false };
    draggedRef.current = false;
  }

  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.panning) {
      if (camRef.current.zoom <= 1) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_THRESHOLD) return;
      // Arranca el paneo desde el punto actual para no dar un salto.
      d.panning = true;
      d.x = e.clientX;
      d.y = e.clientY;
      draggedRef.current = true;
      targetRef.current = camRef.current;
      screenRef.current.setPointerCapture?.(e.pointerId);
      apply();
      return;
    }
    const { w, h } = viewSize();
    const next = panBy(camRef.current, e.clientX - d.x, e.clientY - d.y, w, h);
    d.x = e.clientX;
    d.y = e.clientY;
    camRef.current = next;
    targetRef.current = next;
    apply();
  }

  function endDrag(e) {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    const screen = screenRef.current;
    if (d.panning && screen?.hasPointerCapture?.(e.pointerId)) {
      screen.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    apply();
  }

  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key === '+' || e.key === '=') zoomBy(1);
    else if (e.key === '-') zoomBy(-1);
    else if (e.key === '0') reset();
  }

  // Re-clampa cámara y objetivo si cambia la escala (el lienzo cambia de tamaño).
  useEffect(() => {
    const { w, h } = viewSize();
    camRef.current = clampPan(camRef.current, w, h);
    targetRef.current = clampPan(targetRef.current, w, h);
    apply();
  }, [scale]);

  // Listeners nativos (wheel necesita passive:false) y limpieza al desmontar.
  useEffect(() => {
    const screen = screenRef.current;
    if (!screen) return undefined;
    screen.addEventListener('wheel', onWheel, { passive: false });
    screen.addEventListener('pointerdown', onPointerDown);
    screen.addEventListener('pointermove', onPointerMove);
    screen.addEventListener('pointerup', endDrag);
    screen.addEventListener('pointercancel', endDrag);
    window.addEventListener('keydown', onKey);
    apply();
    return () => {
      screen.removeEventListener('wheel', onWheel);
      screen.removeEventListener('pointerdown', onPointerDown);
      screen.removeEventListener('pointermove', onPointerMove);
      screen.removeEventListener('pointerup', endDrag);
      screen.removeEventListener('pointercancel', endDrag);
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      lastRef.current = 0;
      dragRef.current = null;
    };
  }, []);

  return useMemo(() => ({
    zoom,
    zoomIn: () => zoomBy(1),
    zoomOut: () => zoomBy(-1),
    reset,
    focus,
    toLogical,
    consumeDrag,
  }), [zoom]);
}
