// Temporada visual de la oficina. Funciones puras (sin DOM) salvo currentSeason, que lee
// location.search de forma segura (no lanza en Node ni en los tests).

/** 'christmas' durante todo diciembre (mes local), null el resto del año. */
export function getSeason(date) {
  return date.getMonth() === 11 ? 'christmas' : null;
}

/**
 * Temporada efectiva. `?season=christmas` fuerza la navideña y `?season=none` la desactiva
 * (para probar fuera de diciembre). Cualquier otro valor usa la fecha.
 */
export function resolveSeason(date, search = '') {
  const forced = new URLSearchParams(search).get('season');
  if (forced === 'christmas') return 'christmas';
  if (forced === 'none') return null;
  return getSeason(date);
}

/** Temporada para una fecha, leyendo el parámetro `season` de la URL actual si existe. */
export function currentSeason(date) {
  const search = globalThis.location?.search ?? '';
  return resolveSeason(date, search);
}
