import { memo, useMemo } from 'react';
import PanelWindow from './PanelWindow.jsx';
import StatusBadge, { STATUS_META } from './StatusBadge.jsx';
import StateTimer from './StateTimer.jsx';
import AgentName from './AgentName.jsx';
import { DEPT_LABEL } from '../state/summary.js';
import { recentTasks, formatClock } from '../state/history.js';

/** Detalle del agente seleccionado: departamento, estado, tiempo en estado y últimas tareas del log. */
function AgentDetail({ agentId, agent, log, onClose }) {
  const history = useMemo(() => recentTasks(log, agentId, 5), [log, agentId]);

  return (
    <PanelWindow
      title={<>Detalle · <AgentName agentId={agentId} className="win-name" /></>}
      label={`Detalle de ${agentId}`}
      className="detail"
      actions={(
        <button type="button" className="win-btn" onClick={onClose} aria-label="Cerrar detalle">
          ×
        </button>
      )}
    >
      <dl className="detail-dl">
        <dt>Depto.</dt>
        <dd className={`dept-text dept-${agent.department}`}>{DEPT_LABEL[agent.department]}</dd>
        <dt>Estado</dt>
        <dd><StatusBadge status={agent.status} /></dd>
        <dt>Tarea</dt>
        <dd>{agent.task || '—'}</dd>
        <dt>En estado</dt>
        <dd><StateTimer since={agent.since} status={agent.status} /></dd>
      </dl>

      <h3 className="detail-h">Últimas 5 tareas</h3>
      {history.length === 0 ? (
        <p className="empty">Sin tareas en el log reciente.</p>
      ) : (
        <ol className="history">
          {history.map((h) => (
            <li key={h.id} className={`status-${h.status}`}>
              <span className="log-time">{formatClock(h.timestamp)}</span>
              <span className="status-text" aria-label={STATUS_META[h.status].label}>
                {STATUS_META[h.status].icon}
              </span>
              <span className="history-task">{h.task}</span>
            </li>
          ))}
        </ol>
      )}
    </PanelWindow>
  );
}

export default memo(AgentDetail);
