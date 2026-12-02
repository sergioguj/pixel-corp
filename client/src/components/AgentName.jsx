import { memo, useContext } from 'react';
import { nameOf } from '../agentNames.js';
import { NamesContext } from './NamesContext.js';

/** Nombre humano ("Bruno") como texto principal y el agentId ("dev-beta#be82") en tono tenue. */
function AgentName({ agentId, className = 'agent-id' }) {
  const agents = useContext(NamesContext);
  const name = nameOf(agents, agentId);
  const human = name.charAt(0) + name.slice(1).toLowerCase();
  return (
    <span className={className} title={agentId}>
      <span className="id-base">{human}</span>
      <span className="id-suffix">{agentId}</span>
    </span>
  );
}

export default memo(AgentName);
