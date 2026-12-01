import { useEffect, useMemo, useState } from 'react';
import { summarize } from '../state/summary.js';

const TICK_MS = 1000;

/** Ventana de resumen. Refresca cada segundo para que "hace X s" avance. */
export default function SummaryPanel({ agents, log }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  const summary = useMemo(() => summarize(agents, log, now), [agents, log, now]);

  return (
    <section className="summary" aria-label="Resumen">
      <header className="summary-title">Resumen</header>
      <p className="summary-headline">{summary.headline}</p>
      {summary.departments.length > 0 && (
        <ul className="summary-depts">
          {summary.departments.map((d) => (
            <li key={d.dept} className={`summary-dept dept-${d.dept}`}>
              <span className="summary-label">{d.label}:</span> {d.text}
            </li>
          ))}
        </ul>
      )}
      {summary.highlights.length > 0 && (
        <ul className="summary-highlights">
          {summary.highlights.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
