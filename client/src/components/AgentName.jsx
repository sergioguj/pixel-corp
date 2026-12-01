import { memo } from 'react';
import { splitAgentId } from '../agentId.js';

/** Id de agente: el tipo ("dev-beta") y el sufijo de instancia ("#be82") en tono tenue. */
function AgentName({ agentId, className = 'agent-id' }) {
  const { type, suffix } = splitAgentId(agentId);
  return (
    <span className={className} title={agentId}>
      <span className="id-base">{type}</span>
      {suffix !== null && <span className="id-suffix">#{suffix}</span>}
    </span>
  );
}

export default memo(AgentName);
