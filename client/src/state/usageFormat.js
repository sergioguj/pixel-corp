// Formato de cifras de consumo para la UI. Módulo puro.

const fmt1 = (x) => x.toLocaleString('es-ES', { maximumFractionDigits: 1 });

/** Tokens en formato compacto: 999, 12,3k, 1,2M. */
export function formatTokens(n) {
  if (n >= 999_950) return `${fmt1(n / 1_000_000)}M`;
  if (n >= 1_000) return `${fmt1(n / 1_000)}k`;
  return String(n);
}

/** Coste en USD: "$0.42"; "—" si es desconocido; "<$0.01" para restos muy pequeños. */
export function formatCost(usd) {
  if (usd === null || usd === undefined) return '—';
  if (usd > 0 && usd < 0.01) return '<$0.01';
  return `$${usd.toFixed(2)}`;
}
