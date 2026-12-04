const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Valida una ventana; devuelve la normalizada o null y añade errores. */
function validateWindow(name, w, errors) {
  if (w === null || w === undefined) return null;
  if (typeof w !== 'object' || Array.isArray(w)) {
    errors.push(`${name} debe ser un objeto o null`);
    return null;
  }
  let ok = true;
  if (!isNum(w.usedPercentage) || w.usedPercentage < 0) {
    errors.push(`${name}.usedPercentage debe ser un número finito >= 0`);
    ok = false;
  }
  if (!isNum(w.resetsAt) || w.resetsAt <= 0) {
    errors.push(`${name}.resetsAt debe ser un número finito > 0 (epoch en segundos)`);
    ok = false;
  }
  return ok ? { usedPercentage: w.usedPercentage, resetsAt: w.resetsAt } : null;
}

/**
 * Valida el estado de los límites del plan (POST /plan).
 * Si falta `timestamp` (ms), se rellena con Date.now().
 * @returns {{ ok: true, plan: object } | { ok: false, errors: string[] }}
 */
export function validatePlan(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['el cuerpo debe ser un objeto JSON'] };
  }
  const errors = [];
  const timestamp = input.timestamp ?? Date.now();
  const fiveHour = validateWindow('fiveHour', input.fiveHour, errors);
  const sevenDay = validateWindow('sevenDay', input.sevenDay, errors);
  if (!isNum(timestamp)) errors.push('timestamp debe ser un número finito');
  if (errors.length === 0 && !fiveHour && !sevenDay) {
    errors.push('al menos una ventana (fiveHour o sevenDay) debe ser no null');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, plan: { fiveHour, sevenDay, timestamp } };
}
