'use strict';
/**
 * Cálculo de uso de tokens a partir de transcripts JSONL de Claude Code.
 * Sin dependencias: solo node:fs y shared.js.
 */
const fs = require('node:fs');
const { AGENT_DEPARTMENTS, instanceId } = require('./shared');

const PM_ID = 'pm-main';
const MAX_TRANSCRIPT_BYTES = 50 * 1024 * 1024;

const num = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/**
 * Suma tokens por modelo. Tolera líneas corruptas; solo cuenta type==='assistant' con
 * message.usage. Dedupe por message.id (gana la última entrada); ignora '' y '<synthetic>'.
 * @returns {Record<string, {input:number, output:number, cacheRead:number, cacheWrite:number}>}
 */
function sumTranscript(text, { skipSidechain = false } = {}) {
  const byId = new Map();
  let anon = 0;
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || entry.type !== 'assistant') continue;
    if (skipSidechain && entry.isSidechain) continue;
    const msg = entry.message;
    const usage = msg && msg.usage;
    if (!usage || typeof usage !== 'object') continue;
    const key = msg.id ? `id:${msg.id}` : `anon:${anon++}`;
    byId.delete(key);
    byId.set(key, { model: msg.model, usage });
  }

  const totals = {};
  for (const { model, usage } of byId.values()) {
    if (typeof model !== 'string' || model === '' || model === '<synthetic>') continue;
    const t = (totals[model] ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    t.input += num(usage.input_tokens);
    t.output += num(usage.output_tokens);
    t.cacheRead += num(usage.cache_read_input_tokens);
    t.cacheWrite += num(usage.cache_creation_input_tokens);
  }
  return totals;
}

/** Lee el transcript; '' si falta, falla o supera maxBytes. */
function readTranscript(path, maxBytes = MAX_TRANSCRIPT_BYTES) {
  try {
    if (fs.statSync(path).size > maxBytes) return '';
    return fs.readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

/** Traduce el payload del hook a registros de uso (uno por modelo). [] si no aplica. */
function buildUsageRecords(input, now = Date.now()) {
  if (!input || typeof input !== 'object' || !input.session_id) return [];
  let agentId;
  let department;
  let path;
  let skipSidechain = false;
  if (input.hook_event_name === 'SubagentStop') {
    department = AGENT_DEPARTMENTS[input.agent_type];
    path = input.agent_transcript_path;
    agentId = instanceId(input.agent_type, input.agent_id);
  } else if (input.hook_event_name === 'Stop') {
    department = 'pm';
    path = input.transcript_path;
    agentId = PM_ID;
    skipSidechain = true;
  }
  if (!department || typeof path !== 'string' || !path) return [];

  const totals = sumTranscript(readTranscript(path), { skipSidechain });
  return Object.entries(totals).map(([model, t]) => ({
    agentId,
    department,
    sessionId: String(input.session_id),
    model,
    ...t,
    timestamp: now,
  }));
}

module.exports = { sumTranscript, readTranscript, buildUsageRecords };
