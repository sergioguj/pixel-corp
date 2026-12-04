import { memo } from 'react';
import AgentCard from './AgentCard.jsx';
import PanelWindow from './PanelWindow.jsx';

function AgentList({ entries, selectedId, onSelect }) {
  return (
    <PanelWindow title={`Agentes (${entries.length})`} label="Agentes" className="agents-win">
      <ul className="agents">
        {entries.length === 0 && <li className="empty">Sin agentes todavía</li>}
        {entries.map(([id, agent]) => (
          <AgentCard
            key={id}
            agentId={id}
            agent={agent}
            selected={id === selectedId}
            onSelect={onSelect}
          />
        ))}
      </ul>
    </PanelWindow>
  );
}

export default memo(AgentList);
