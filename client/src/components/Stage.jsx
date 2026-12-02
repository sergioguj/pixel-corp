import { memo } from 'react';
import { ZOOM_STOPS } from '../canvas/camera.js';

const ZOOM_MIN = ZOOM_STOPS[0];
const ZOOM_MAX = ZOOM_STOPS[ZOOM_STOPS.length - 1];

/**
 * Escenario: marco de monitor CRT alrededor del canvas. El canvas recibe el zoom por CSS
 * (lo gestiona useCamera); los controles y el overlay CRT van fuera del transform.
 * El overlay de scanlines y viñeta no captura puntero, así que el canvas sigue nítido y clicable.
 */
function Stage({
  stageRef, canvasRef, screenRef, width, height, crt, zoom,
  onZoomIn, onZoomOut, onZoomReset, onClick, onDoubleClick, onMouseMove, onMouseLeave,
}) {
  return (
    <section className="stage" ref={stageRef}>
      <div className="bezel">
        <div className="screen" ref={screenRef}>
          <canvas
            ref={canvasRef}
            className="office"
            role="img"
            aria-label="Oficina virtual. Haz clic en un agente para ver su detalle. Rueda para acercar y arrastra para mover la vista; doble clic en un agente para enfocarlo."
            style={{ width, height }}
            onClick={onClick}
            onDoubleClick={onDoubleClick}
            onMouseMove={onMouseMove}
            onMouseLeave={onMouseLeave}
          />
          {crt && <div className="crt-overlay" aria-hidden="true" />}
          <div className="zoom-controls">
            <button
              type="button"
              className="zoom-btn"
              onClick={onZoomOut}
              disabled={zoom <= ZOOM_MIN}
              aria-label="Alejar"
            >
              −
            </button>
            <span className="zoom-level">{zoom}×</span>
            <button
              type="button"
              className="zoom-btn"
              onClick={onZoomIn}
              disabled={zoom >= ZOOM_MAX}
              aria-label="Acercar"
            >
              +
            </button>
            <button
              type="button"
              className="zoom-btn"
              onClick={onZoomReset}
              aria-label="Vista completa"
            >
              ⌂
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export default memo(Stage);
