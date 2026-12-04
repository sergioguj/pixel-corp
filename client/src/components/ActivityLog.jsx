import { memo, useMemo, useState } from 'react';
import PanelWindow from './PanelWindow.jsx';
import AgentName from './AgentName.jsx';
import { STATUS_META } from './StatusBadge.jsx';
import { DEPT_LABEL } from '../state/summary.js';
import { filterLog, markContinuations, formatClock } from '../state/history.js';

const DEPTS = ['pm', 'engineering', 'qa', 'docs'];

/**
 * Log de actividad. Filtros por departamento como chips (sin selección = todos),
 * eventos consecutivos del mismo agente agrupados y errores resaltados.
 */
function ActivityLog({ log }) {
  const [depts, setDepts] = useState(() => new Set());

  const visible = useMemo(() => markContinuations(filterLog(log, depts)), [log, depts]);

  const toggleDept = (dept) => {
    setDepts((prev) => {
      const next = new Set(prev);
      if (next.has(dept)) next.delete(dept);
      else next.add(dept);
      return next;
    });
  };

  return (
    <PanelWindow title="Log" className="log-win">
      <div className="chips" role="group" aria-label="Filtrar por departamento">
        <button
          type="button"
          className="chip"
          aria-pressed={depts.size === 0}
          onClick={() => setDepts(new Set())}
        >
          Todos
        </button>
        {DEPTS.map((d) => (
          <button
            key={d}
            type="button"
            className={`chip dept-${d}`}
            aria-pressed={depts.has(d)}
            onClick={() => toggleDept(d)}
          >
            {DEPT_LABEL[d]}
          </button>
        ))}
      </div>

      <ol className="log">
        {log.length === 0 && <li className="empty">Esperando eventos…</li>}
        {log.length > 0 && visible.length === 0 && (
          <li className="empty">Ningún evento para este filtro</li>
        )}
        {visible.map((e) => (
          <li
            key={e.id}
            className={[
              'log-entry',
              `status-${e.status}`,
              e.cont && 'is-cont',
              e.status === 'error' && 'is-error',
            ].filter(Boolean).join(' ')}
          >
            <span className="log-time">{formatClock(e.timestamp)}</span>
            <span className={`log-src src-${e.source}`}>{e.source}</span>
            {e.cont ? (
              <span className="log-who" />
            ) : (
              <AgentName agentId={e.agentId} className={`log-who dept-text dept-${e.department}`} />
            )}
            <span className="status-text">
              <span aria-hidden="true">{STATUS_META[e.status]?.icon}</span> {e.status}
            </span>
            <span className="log-task">{e.task}</span>
          </li>
        ))}
      </ol>
    </PanelWindow>
  );
}

export default memo(ActivityLog);
