import { memo, useMemo } from 'react';
import { summarize } from '../state/summary.js';
import PanelWindow from './PanelWindow.jsx';
import { useNow } from './useNow.js';

/** Ventana de resumen. Su tick de 1 s está aquí para que "hace X s" avance sin tocar App. */
function SummaryPanel({ agents, log }) {
  const now = useNow(1000);
  const summary = useMemo(() => summarize(agents, log, now), [agents, log, now]);

  return (
    <PanelWindow title="Resumen" label="Resumen" className="summary">
      <p className="summary-headline">{summary.headline}</p>
      <p className="summary-story">{summary.story}</p>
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
        <section className="summary-recent">
          <h3 className="summary-recent-title">Lo último</h3>
          <ul className="summary-highlights">
            {summary.highlights.map((h, i) => (
              <li key={`${i}-${h}`}>{h}</li>
            ))}
          </ul>
        </section>
      )}
    </PanelWindow>
  );
}

export default memo(SummaryPanel);
