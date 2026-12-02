import { DEPARTMENTS } from './contract.js';

const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'];

/**
 * Valida un registro de uso (valores acumulados por sessionId+agentId+model).
 * Si falta `timestamp`, se rellena con Date.now(). Normaliza a los campos exactos.
 * @returns {{ ok: true, record: object } | { ok: false, errors: string[] }}
 */
export function validateUsage(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['el cuerpo debe ser un objeto JSON'] };
  }
  const errors = [];
  const timestamp = input.timestamp ?? Date.now();

  for (const f of ['agentId', 'sessionId', 'model']) {
    if (typeof input[f] !== 'string' || input[f].trim() === '') errors.push(`${f} debe ser un string no vacío`);
  }
  if (!DEPARTMENTS.includes(input.department)) {
    errors.push(`department debe ser uno de: ${DEPARTMENTS.join(', ')}`);
  }
  for (const f of TOKEN_FIELDS) {
    if (!Number.isInteger(input[f]) || input[f] < 0) errors.push(`${f} debe ser un entero >= 0`);
  }
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
    errors.push('timestamp debe ser un número finito');
  }

  if (errors.length > 0) return { ok: false, errors };
  const { agentId, department, sessionId, model, input: inTok, output, cacheRead, cacheWrite } = input;
  return {
    ok: true,
    record: { agentId, department, sessionId, model, input: inTok, output, cacheRead, cacheWrite, timestamp },
  };
}
