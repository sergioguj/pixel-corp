'use strict';
/** Piezas comunes a los hooks de Pixel Corp (telemetry.js y usage.js). */

const AGENT_DEPARTMENTS = {
  'dev-alpha': 'engineering',
  'dev-beta': 'engineering',
  'qa-1': 'qa',
  'review-1': 'qa',
  'docs-1': 'docs',
};

/** agentId por instancia: `${agent_type}#${últimos 4 alfanuméricos de agent_id}`; sin agent_id, agent_type. */
function instanceId(agentType, rawId) {
  const short = String(rawId ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(-4);
  return short ? `${agentType}#${short}` : agentType;
}

module.exports = { AGENT_DEPARTMENTS, instanceId };
