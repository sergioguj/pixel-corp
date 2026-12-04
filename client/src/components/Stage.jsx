import { memo } from 'react';

/**
 * Escenario: marco de monitor CRT alrededor del canvas. El overlay de scanlines y viñeta
 * es opcional y no captura puntero, así que el canvas sigue nítido y clicable.
 */
function Stage({ stageRef, canvasRef, width, height, crt, onClick, onMouseMove, onMouseLeave }) {
  return (
    <section className="stage" ref={stageRef}>
      <div className="bezel">
        <div className="screen">
          <canvas
            ref={canvasRef}
            className="office"
            role="img"
            aria-label="Oficina virtual. Haz clic en un agente para ver su detalle."
            style={{ width, height }}
            onClick={onClick}
            onMouseMove={onMouseMove}
            onMouseLeave={onMouseLeave}
          />
          {crt && <div className="crt-overlay" aria-hidden="true" />}
        </div>
      </div>
    </section>
  );
}

export default memo(Stage);
