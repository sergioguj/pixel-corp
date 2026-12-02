#!/usr/bin/env node
'use strict';
/**
 * Hook de telemetría de Pixel Corp.
 * Lee el JSON del hook de Claude Code por stdin, lo traduce al contrato de
 * eventos de CLAUDE.md y lo envía a POST /event. Sin dependencias.
 * Nunca bloquea: timeout corto, errores silenciados, siempre exit 0 y sin salida.
 */
const http = require('node:http');

const ENDPOINT = process.env.PIXEL_CORP_TELEMETRY_URL || 'http://127.0.0.1:3001/event';
const TIMEOUT_MS = 500;
const MAX_TASK = 120;

const PM_ID = 'pm-main';
const AGENT_DEPARTMENTS = {
  'dev-alpha': 'engineering',
  'dev-beta': 'engineering',
  'qa-1': 'qa',
  'docs-1': 'docs',
};

function truncate(text, max = MAX_TASK) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function describeTool(name, input = {}) {
  const detail =
    input.file_path || input.command || input.pattern || input.path || input.description || '';
  return truncate(detail ? `${name}: ${detail}` : name);
}

/** agentId por instancia: `${agent_type}#${últimos 4 alfanuméricos de agent_id}`; sin agent_id, agent_type. */
function instanceId(agentType, rawId) {
  const short = String(rawId ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(-4);
  return short ? `${agentType}#${short}` : agentType;
}

/** Traduce el payload del hook al contrato. Devuelve null si no hay que emitir nada. */
function buildEvent(input, now = Date.now()) {
  if (!input || typeof input !== 'object') return null;
  const hook = input.hook_event_name;
  const agentType = input.agent_type;
  const department = AGENT_DEPARTMENTS[agentType];
  const subagent = (status, task) => ({
    agentId: instanceId(agentType, input.agent_id),
    department,
    status: status === 'working' && department === 'qa' ? 'reviewing' : status,
    task,
    timestamp: now,
  });

  switch (hook) {
    case 'UserPromptSubmit':
      return { agentId: PM_ID, department: 'pm', status: 'working', task: truncate(input.prompt) || 'Planificando', timestamp: now };
    case 'Stop':
      return { agentId: PM_ID, department: 'pm', status: 'idle', task: 'Esperando instrucciones', timestamp: now };
    case 'SubagentStart':
      return department ? subagent('working', 'Iniciando tarea') : null;
    case 'PreToolUse':
      // Solo dentro de un subagente conocido (Claude Code añade agent_type en ese caso).
      return department ? subagent('working', describeTool(input.tool_name, input.tool_input)) : null;
    case 'SubagentStop':
      return department ? subagent('done', 'Tarea completada') : null;
    default:
      return null;
  }
}

function post(event) {
  return new Promise((resolve) => {
    try {
      const body = JSON.stringify(event);
      const req = http.request(
        ENDPOINT,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
          timeout: TIMEOUT_MS,
        },
        (res) => {
          res.resume();
          res.on('end', resolve);
        },
      );
      req.on('timeout', () => req.destroy());
      req.on('error', resolve);
      req.end(body);
    } catch {
      resolve();
    }
  });
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    const guard = setTimeout(() => resolve(data), TIMEOUT_MS);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => {
      clearTimeout(guard);
      resolve(data);
    });
    process.stdin.on('error', () => {
      clearTimeout(guard);
      resolve(data);
    });
  });
}

async function main() {
  try {
    const raw = await readStdin();
    const event = buildEvent(JSON.parse(raw));
    if (event) await post(event);
  } catch {
    // Silencio: la telemetría nunca debe afectar a Claude Code.
  }
  process.exit(0);
}

if (require.main === module) main();

module.exports = { buildEvent, AGENT_DEPARTMENTS };
