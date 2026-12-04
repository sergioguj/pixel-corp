// Etiqueta corta del puesto. Pura: sin DOM.
import { splitAgentId } from '../agentId.js';

const NUMERIC = /^\d+$/;

/**
 * Acorta un agentId a `maxChars` caracteres.
 * - Sin sufijo ("dev-alpha"): trunca el id tal cual.
 * - Con sufijo ("dev-beta#be82"): abrevia el tipo y conserva el sufijo → "bet be82".
 *   El tipo se usa en su parte base ("beta" de "dev-beta"); si es numérico ("1" de "qa-1"),
 *   se pliega el tipo entero ("qa1").
 * Siempre devuelve como mucho `maxChars` caracteres.
 * @param {string} agentId
 * @param {number} maxChars
 * @returns {string}
 */
export function shortLabel(agentId, maxChars = 8) {
  const { type, suffix } = splitAgentId(String(agentId ?? '').trim());
  const full = suffix === null ? type : `${type}#${suffix}`;
  if (full.length <= maxChars) return full;
  if (suffix === null || suffix === '') return full.slice(0, maxChars);

  const room = maxChars - suffix.length - 1; // 1 = separador
  if (room < 1) return suffix.slice(0, maxChars);

  const lastSeg = type.slice(type.lastIndexOf('-') + 1);
  const base = NUMERIC.test(lastSeg) ? type.replace(/-/g, '') : lastSeg;
  if (base === '') return suffix.slice(0, maxChars);

  return `${base.slice(0, room)} ${suffix}`;
}
