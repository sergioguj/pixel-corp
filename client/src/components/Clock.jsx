import { memo } from 'react';
import { useNow } from './useNow.js';

/** Reloj en vivo. Su tick de 1 s no re-renderiza la cabecera. */
function Clock() {
  const now = useNow(1000);
  return (
    <time className="clock" dateTime={new Date(now).toISOString()}>
      {new Date(now).toLocaleTimeString('es-ES', { hour12: false })}
    </time>
  );
}

export default memo(Clock);
