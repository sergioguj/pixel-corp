import { useEffect, useRef, useState } from 'react';
import { TURN_DONE_MS, prefersReducedMotion } from './motion.js';

// Spinner de 3×3 px: un píxel recorre las cuatro esquinas (4 frames).
const SPINNER_FRAMES = [[0, 0], [2, 0], [2, 2], [0, 2]];
const SPIN_MS = 150;

/** Spinner pixel en canvas (4 frames). Sin animación si el usuario pide movimiento reducido. */
function PixelSpinner() {
  const ref = useRef(null);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    const id = setInterval(() => setFrame((f) => (f + 1) % SPINNER_FRAMES.length), SPIN_MS);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = getComputedStyle(canvas).color || '#73eff7';
    const [x, y] = SPINNER_FRAMES[frame];
    ctx.fillRect(x, y, 1, 1);
  }, [frame]);

  return <canvas ref={ref} className="ticker-spinner" width={3} height={3} aria-hidden="true" />;
}

/**
 * Línea de estado sobre el campo de prompt: la herramienta en curso narrada ("▸ Leyendo App.jsx…"),
 * "Pensando…" mientras no hay herramienta, y "✔ Turno completado" un rato tras el turnEnd correcto.
 * No ocupa páginas del diálogo.
 */
export default function ToolTicker({ tool, busy, turnEndAt }) {
  const [doneAt, setDoneAt] = useState(null);

  useEffect(() => {
    if (!turnEndAt) return undefined;
    setDoneAt(turnEndAt);
    const id = setTimeout(() => setDoneAt(null), TURN_DONE_MS);
    return () => clearTimeout(id);
  }, [turnEndAt]);

  let content = null;
  if (tool) content = <><PixelSpinner /><span>{tool.phrase}</span></>;
  else if (busy) content = <><PixelSpinner /><span>Pensando…</span></>;
  else if (doneAt) content = <span className="ticker-done">✔ Turno completado</span>;

  return (
    <p className={`console-ticker${content ? ' is-on' : ''}`} role="status" aria-live="off">
      {content}
    </p>
  );
}
