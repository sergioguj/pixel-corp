import { memo, useMemo } from 'react';
import { progressSegments } from '../state/history.js';

/** Barra de jornada: segmentos pixel encendidos según agentes completados / total. */
function DayProgress({ done, total }) {
  const { count, filled } = useMemo(() => progressSegments(done, total), [done, total]);
  const label = total === 0 ? 'Sin agentes' : `${done}/${total} completadas`;

  return (
    <div
      className="day"
      role="progressbar"
      aria-label="Progreso de la jornada"
      aria-valuemin={0}
      aria-valuemax={Math.max(total, 1)}
      aria-valuenow={Math.min(done, total)}
      aria-valuetext={label}
    >
      <span className="day-label">Jornada</span>
      <div className="day-segments" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className={`seg${i < filled ? ' on' : ''}`} />
        ))}
      </div>
      <span className="day-count">{label}</span>
    </div>
  );
}

export default memo(DayProgress);
