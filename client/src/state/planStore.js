// Estado puro del plan (ventanas de uso de la suscripción). Sin React ni efectos: todo se calcula aquí.

export const PLAN_WINDOWS = ['fiveHour', 'sevenDay'];
const RANK = { ok: 0, warn: 1, over: 2 };

/** Nivel de una ventana según su porcentaje bruto: ok < 80, warn 80–99, over ≥ 100. */
function levelOf(usedPercentage) {
  if (usedPercentage >= 100) return 'over';
  if (usedPercentage >= 80) return 'warn';
  return 'ok';
}

/**
 * Aplica un plan entrante: ignora los que llegan con un timestamp anterior al actual.
 * Devuelve `prev` (misma referencia) cuando no hay cambio.
 */
export function applyPlan(prev, plan) {
  if (!prev) return plan;
  if (plan.timestamp < prev.timestamp) return prev;
  return plan;
}

/**
 * Descripción de una ventana para la UI. Devuelve null si la ventana no existe.
 * Si ya reinició (resetsAt <= ahora) el porcentaje es desconocido: percent = null.
 * @returns {{ percent: number|null, level: 'ok'|'warn'|'over', expired: boolean,
 *            resetsInMs: number, resetsAtMs: number } | null}
 */
export function describeWindow(win, nowMs) {
  if (!win) return null;
  const resetsAtMs = win.resetsAt * 1000;
  const expired = resetsAtMs <= nowMs;
  if (expired) {
    return { percent: null, level: 'ok', expired: true, resetsInMs: 0, resetsAtMs };
  }
  return {
    percent: Math.min(100, Math.max(0, win.usedPercentage)),
    level: levelOf(win.usedPercentage),
    expired: false,
    resetsInMs: resetsAtMs - nowMs,
    resetsAtMs,
  };
}

/**
 * Avisos al subir de nivel. Dentro del mismo periodo (mismo resetsAt) solo cuenta una subida;
 * si el periodo cambió (o no había plan), cuenta cualquier nivel warn/over. Nunca repite un aviso.
 * @returns {{ window: 'fiveHour'|'sevenDay', level: 'warn'|'over' }[]}
 */
export function crossings(prevPlan, nextPlan) {
  const out = [];
  if (!nextPlan) return out;
  for (const key of PLAN_WINDOWS) {
    const next = nextPlan[key];
    if (!next) continue;
    const nextLevel = levelOf(next.usedPercentage);
    if (nextLevel === 'ok') continue;
    const prev = prevPlan?.[key] ?? null;
    const samePeriod = prev !== null && prev.resetsAt === next.resetsAt;
    const prevLevel = samePeriod ? levelOf(prev.usedPercentage) : 'ok';
    if (RANK[nextLevel] > RANK[prevLevel]) out.push({ window: key, level: nextLevel });
  }
  return out;
}

/**
 * Duración legible en español: "2 h 13 min", "45 min", "3 d 4 h".
 * Por debajo de un minuto (o negativa) dice "menos de 1 min".
 */
export function formatDuration(ms) {
  const totalMin = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMin < 1) return 'menos de 1 min';
  if (totalMin < 60) return `${totalMin} min`;
  const totalH = Math.floor(totalMin / 60);
  if (totalH < 24) {
    const min = totalMin % 60;
    return min > 0 ? `${totalH} h ${min} min` : `${totalH} h`;
  }
  const days = Math.floor(totalH / 24);
  const h = totalH % 24;
  return h > 0 ? `${days} d ${h} h` : `${days} d`;
}
