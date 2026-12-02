#!/usr/bin/env node
'use strict';
/**
 * Statusline de Pixel Corp.
 * Lee el JSON de la statusline de Claude Code por stdin, imprime una línea corta
 * y envía los límites del plan (rate_limits) a POST /plan. Sin dependencias.
 * Nunca lanza, nunca escribe en stderr y siempre sale con exit 0.
 */
const { post } = require('./http');

const DEFAULT_URL = 'http://127.0.0.1:3001/plan';
const POST_TIMEOUT_MS = 300;
const STDIN_GUARD_MS = 500;

/** URL de /plan: PIXEL_CORP_PLAN_URL, o la de telemetría con /event -> /plan, o la de por defecto. */
function resolvePlanUrl(env = process.env) {
  if (env.PIXEL_CORP_PLAN_URL) return env.PIXEL_CORP_PLAN_URL;
  if (env.PIXEL_CORP_TELEMETRY_URL) {
    try {
      const url = new URL(env.PIXEL_CORP_TELEMETRY_URL);
      url.pathname = url.pathname.replace(/\/event\/?$/, '/plan');
      return url.href;
    } catch {
      // URL inválida: se usa la de por defecto.
    }
  }
  return DEFAULT_URL;
}

function toWindow(w) {
  if (!w || typeof w !== 'object') return null;
  const { used_percentage: used, resets_at: resets } = w;
  if (typeof used !== 'number' || !Number.isFinite(used) || used < 0) return null;
  if (typeof resets !== 'number' || !Number.isFinite(resets) || resets <= 0) return null;
  return { usedPercentage: used, resetsAt: resets };
}

/** Cuerpo de POST /plan, o null si no hay rate_limits utilizables. */
function buildPlan(input, now = Date.now()) {
  const limits = input && typeof input === 'object' ? input.rate_limits : null;
  if (!limits || typeof limits !== 'object') return null;
  const fiveHour = toWindow(limits.five_hour);
  const sevenDay = toWindow(limits.seven_day);
  if (!fiveHour && !sevenDay) return null;
  return { fiveHour, sevenDay, timestamp: now };
}

/** Línea corta de statusline, p. ej. `Opus · 5h 23% · 7d 41%`. */
function formatLine(input) {
  const model = input && typeof input === 'object' ? input.model?.display_name : null;
  const name = typeof model === 'string' && model.trim() ? model.trim() : '';
  const plan = buildPlan(input, 0);
  const parts = [];
  if (name) parts.push(name);
  if (plan?.fiveHour) parts.push(`5h ${Math.round(plan.fiveHour.usedPercentage)}%`);
  if (plan?.sevenDay) parts.push(`7d ${Math.round(plan.sevenDay.usedPercentage)}%`);
  return parts.length ? parts.join(' · ') : 'Pixel Corp';
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    const guard = setTimeout(() => resolve(data), STDIN_GUARD_MS);
    const done = () => {
      clearTimeout(guard);
      resolve(data);
    };
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', done);
    process.stdin.on('error', done);
  });
}

async function main() {
  let input = null;
  try {
    input = JSON.parse(await readStdin());
  } catch {
    // Entrada inválida: solo línea de fallback.
  }
  // La línea va primero, antes de cualquier red.
  let line = 'Pixel Corp';
  try {
    line = formatLine(input);
  } catch {
    // se mantiene el fallback
  }
  try {
    process.stdout.write(`${line}\n`);
  } catch {
    // stdout cerrado
  }
  try {
    const plan = buildPlan(input);
    if (plan) await post(resolvePlanUrl(), plan, POST_TIMEOUT_MS);
  } catch {
    // La telemetría nunca debe afectar a Claude Code.
  }
  process.exit(0);
}

if (require.main === module) main();

module.exports = { buildPlan, formatLine, resolvePlanUrl };
