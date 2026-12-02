import { memoryLevel, memoryPercent } from '../../state/consoleStore.js';

const SEGMENTS = 10;

/**
 * Barra de memoria estilo EXP: "MEMORIA" + barra pixel segmentada + porcentaje.
 * Verde <50 %, amarillo 50–70 %, rojo >70 %. No se muestra si no se conoce el máximo.
 */
export default function MemoryGauge({ context }) {
  const pct = memoryPercent(context);
  if (pct === null) return null;
  const level = memoryLevel(pct);
  const filled = Math.min(SEGMENTS, Math.floor(pct / (100 / SEGMENTS)));
  const shown = Math.round(pct);
  return (
    <div
      className={`memory is-${level}`}
      role="meter"
      aria-label="Memoria de la conversación"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={shown}
      aria-valuetext={`${shown} % de memoria usada`}
      title="Memoria que ocupa la conversación. Al pasar del 70 % CLAUDE propone compactarla."
    >
      <span className="memory-label" aria-hidden="true">Memoria</span>
      <span className="memory-bar" aria-hidden="true">
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span key={i} className={`memory-seg${i < filled ? ' is-on' : ''}`} />
        ))}
      </span>
      <span className="memory-pct" aria-hidden="true">{shown} %</span>
    </div>
  );
}
