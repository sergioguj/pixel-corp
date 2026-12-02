// Copia intencionada de server/src/contract.js (SPEC: los hitos son independientes).
export const DEPARTMENTS = ['pm', 'engineering', 'qa', 'docs'];
export const STATUSES = ['idle', 'working', 'reviewing', 'done', 'error'];

/**
 * Valida un evento contra el contrato de CLAUDE.md.
 * Si falta `timestamp`, se rellena con Date.now() en el evento normalizado.
 * @returns {{ ok: true, event: object } | { ok: false, errors: string[] }}
 */
export function validateEvent(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['el cuerpo debe ser un objeto JSON'] };
  }

  const errors = [];
  const { agentId, department, status, task } = input;
  const timestamp = input.timestamp ?? Date.now();

  if (typeof agentId !== 'string' || agentId.trim() === '') {
    errors.push('agentId debe ser un string no vacío');
  }
  if (!DEPARTMENTS.includes(department)) {
    errors.push(`department debe ser uno de: ${DEPARTMENTS.join(', ')}`);
  }
  if (!STATUSES.includes(status)) {
    errors.push(`status debe ser uno de: ${STATUSES.join(', ')}`);
  }
  if (typeof task !== 'string') {
    errors.push('task debe ser un string');
  }
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
    errors.push('timestamp debe ser un número finito');
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, event: { agentId, department, status, task, timestamp } };
}

const USAGE_TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'];

/**
 * Valida un registro de uso de tokens (acumulado por sessionId|agentId|model).
 * Si falta `timestamp`, se rellena con Date.now() en el registro normalizado.
 * @returns {{ ok: true, record: object } | { ok: false, errors: string[] }}
 */
export function validateUsage(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['el cuerpo debe ser un objeto JSON'] };
  }

  const errors = [];
  const { agentId, department, sessionId, model } = input;
  const timestamp = input.timestamp ?? Date.now();

  if (typeof agentId !== 'string' || agentId.trim() === '') {
    errors.push('agentId debe ser un string no vacío');
  }
  if (!DEPARTMENTS.includes(department)) {
    errors.push(`department debe ser uno de: ${DEPARTMENTS.join(', ')}`);
  }
  if (typeof sessionId !== 'string' || sessionId.trim() === '') {
    errors.push('sessionId debe ser un string no vacío');
  }
  if (typeof model !== 'string' || model.trim() === '') {
    errors.push('model debe ser un string no vacío');
  }
  for (const field of USAGE_TOKEN_FIELDS) {
    const value = input[field];
    if (!Number.isInteger(value) || value < 0) {
      errors.push(`${field} debe ser un entero >= 0`);
    }
  }
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
    errors.push('timestamp debe ser un número finito');
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    record: {
      agentId,
      department,
      sessionId,
      model,
      input: input.input,
      output: input.output,
      cacheRead: input.cacheRead,
      cacheWrite: input.cacheWrite,
      timestamp,
    },
  };
}

/**
 * Copia intencionada de la regla del servidor para el plan (ventanas 5 h y semanal de la suscripción).
 * Cada ventana: { usedPercentage >= 0 (puede pasar de 100), resetsAt: epoch en segundos > 0 }.
 * El plan: { fiveHour, sevenDay, timestamp } con al menos una ventana no null. Sin claves extra.
 * Ventana ausente = null; sin timestamp se usa Date.now() (igual que el servidor).
 * @returns {{ ok: true, plan: object } | { ok: false, errors: string[] }}
 */
export function validatePlan(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['el plan debe ser un objeto JSON'] };
  }

  const errors = [];
  const { fiveHour = null, sevenDay = null } = input;
  const timestamp = input.timestamp ?? Date.now();
  const windows = {};

  for (const [name, win] of [['fiveHour', fiveHour], ['sevenDay', sevenDay]]) {
    if (win === null) {
      windows[name] = null;
      continue;
    }
    if (typeof win !== 'object' || Array.isArray(win)) {
      errors.push(`${name} debe ser un objeto o null`);
      continue;
    }
    const { usedPercentage, resetsAt } = win;
    if (typeof usedPercentage !== 'number' || !Number.isFinite(usedPercentage) || usedPercentage < 0) {
      errors.push(`${name}.usedPercentage debe ser un número finito >= 0`);
    }
    if (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt) || resetsAt <= 0) {
      errors.push(`${name}.resetsAt debe ser un número finito > 0 (segundos)`);
    }
    windows[name] = { usedPercentage, resetsAt };
  }

  if (errors.length === 0 && windows.fiveHour === null && windows.sevenDay === null) {
    errors.push('al menos una ventana (fiveHour o sevenDay) debe ser no null');
  }
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
    errors.push('timestamp debe ser un número finito (ms)');
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, plan: { fiveHour: windows.fiveHour, sevenDay: windows.sevenDay, timestamp } };
}
