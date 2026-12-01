import { memo, useEffect, useRef } from 'react';
import StatusBadge from './StatusBadge.jsx';
import StateTimer from './StateTimer.jsx';
import AgentName from './AgentName.jsx';
import { initials } from '../state/history.js';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Tarjeta de agente. Solo se re-renderiza si cambia su propio objeto o su selección. */
function AgentCard({ agentId, agent, selected, onSelect }) {
  const ref = useRef(null);

  // Al seleccionar (desde el canvas o la lista) la tarjeta entra en la vista del panel.
  useEffect(() => {
    if (!selected) return;
    ref.current?.scrollIntoView({
      block: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [selected]);

  return (
    <li ref={ref} className={`agent dept-${agent.department}${selected ? ' is-selected' : ''}`}>
      <button
        type="button"
        className="agent-btn"
        aria-pressed={selected}
        onClick={() => onSelect(agentId)}
      >
        <span className={`avatar dept-${agent.department}`} aria-hidden="true">
          {initials(agentId)}
        </span>
        <span className="agent-main">
          <span className="agent-head">
            <AgentName agentId={agentId} />
            <StatusBadge status={agent.status} />
          </span>
          <span className="agent-task" title={agent.task}>{agent.task || '—'}</span>
          <StateTimer since={agent.since} status={agent.status} />
        </span>
      </button>
    </li>
  );
}

export default memo(AgentCard);
