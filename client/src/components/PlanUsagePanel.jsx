import { memo } from 'react';
import PanelWindow from './PanelWindow.jsx';
import { useNow } from './useNow.js';
import { describeWindow, formatDuration } from '../state/planStore.js';
import { relativeTime } from '../state/summary.js';

const ROWS = [
  { key: 'fiveHour', label: 'Sesión (5 h)' },
  { key: 'sevenDay', label: 'Semanal' },
];

const hourText = (ms) => new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });

/** Uso del plan (ventanas de 5 h y semanal), como en /usage de Claude Code. Su tick de 1 s avanza las cuentas atrás. */
function PlanUsagePanel({ plan }) {
  const now = useNow(1000);

  return (
    <PanelWindow title="Plan" label="Uso del plan" className="plan-usage">
      {plan ? (
        <>
          <ul className="plan-rows">
            {ROWS.map(({ key, label }) => (
              <PlanRow key={key} label={label} win={plan[key]} now={now} />
            ))}
          </ul>
          <p className="plan-foot">Actualizado {relativeTime(plan.timestamp, now)}</p>
        </>
      ) : (
        <p className="plan-empty">
          Sin datos del plan todavía. Llegan desde la statusline de Claude Code (Pro/Max/Ultra) tras la primera respuesta.
        </p>
      )}
    </PanelWindow>
  );
}

function PlanRow({ label, win, now }) {
  if (!win) {
    return (
      <li className="plan-row is-missing">
        <div className="plan-row-head">
          <span className="plan-label">{label}</span>
          <span className="plan-pct">—</span>
        </div>
      </li>
    );
  }

  const d = describeWindow(win, now);
  const valueText = d.expired ? 'Reiniciado, esperando datos' : `${Math.round(win.usedPercentage)} %`;
  const resetText = d.expired
    ? 'Reiniciado, esperando datos'
    : `Se reinicia en ${formatDuration(d.resetsInMs)} · ${hourText(d.resetsAtMs)}`;

  return (
    <li className={`plan-row plan-${d.level}${d.expired ? ' is-expired' : ''}`}>
      <div className="plan-row-head">
        <span className="plan-label">{label}</span>
        <span className="plan-pct">{d.expired ? '—' : valueText}</span>
      </div>
      <div
        className="plan-bar"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={d.percent ?? 0}
        aria-valuetext={valueText}
      >
        <span className="plan-fill" style={{ width: `${d.percent ?? 0}%` }} />
      </div>
      <p className="plan-reset">{resetText}</p>
    </li>
  );
}

export default memo(PlanUsagePanel);
