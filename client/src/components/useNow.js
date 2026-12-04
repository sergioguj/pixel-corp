import { useEffect, useState } from 'react';

/** Devuelve Date.now() refrescado cada `intervalMs`. El re-render queda dentro del componente que lo usa. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
