import { memo } from 'react';
import { useNow } from './useNow.js';
import { elapsedFraction, formatElapsed } from '../state/history.js';

/**
 * Tiempo en el estado actual + barra (tope de 5 min). Tiene su propio tick de 1 s,
 * así que solo se re-renderiza este fragmento y no la lista de agentes.
 */
function StateTimer({ since, status }) {
  const now = useNow(1000);
  const elapsed = Math.max(0, now - since);
  const pct = Math.round(elapsedFraction(elapsed) * 100);
  return (
    <span className="state-timer">
      <span className="state-time">en {status}: {formatElapsed(elapsed)}</span>
      <span className="timer-bar" aria-hidden="true">
        <span className={`timer-fill status-${status}`} style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

export default memo(StateTimer);
