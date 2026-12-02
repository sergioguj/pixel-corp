// Precios de referencia de la API (nov 2026), estimación; revisar periódicamente.
// USD por millón de tokens. cacheWrite = 1.25 × input (escritura de caché de 5 min), en todos los modelos.

/** Tabla editable. La clave es un prefijo del id del modelo (p. ej. "claude-sonnet-5"). */
export const PRICES = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-sonnet-4': { input: 3, output: 15, cacheRead: 0.3 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-haiku-4': { input: 1, output: 5, cacheRead: 0.1 },
};

const CACHE_WRITE_FACTOR = 1.25;

/**
 * Precio del modelo (USD por millón) o null si no hay ninguna clave que coincida.
 * Coincide por segmentos: `model === key` o `model` empieza por `key + '-'`, así
 * "claude-sonnet-5-20250929" resuelve a "claude-sonnet-5" y "claude-sonnet-5-5" gana a "claude-sonnet-5".
 * Gana la coincidencia más larga.
 */
export function findPrice(model) {
  if (typeof model !== 'string') return null;
  let best = null;
  for (const key of Object.keys(PRICES)) {
    if ((model === key || model.startsWith(`${key}-`)) && (best === null || key.length > best.length)) {
      best = key;
    }
  }
  if (best === null) return null;
  const { input, output, cacheRead } = PRICES[best];
  return { input, output, cacheRead, cacheWrite: input * CACHE_WRITE_FACTOR };
}

/**
 * Coste estimado en USD de un consumo, o null si el modelo es desconocido.
 * @param {{ input: number, output: number, cacheRead: number, cacheWrite: number }} tokens
 * @param {string} model
 */
export function estimateCost({ input, output, cacheRead, cacheWrite }, model) {
  const price = findPrice(model);
  if (price === null) return null;
  const perToken = (tokens, usdPerMillion) => (tokens * usdPerMillion) / 1_000_000;
  return (
    perToken(input, price.input) +
    perToken(output, price.output) +
    perToken(cacheRead, price.cacheRead) +
    perToken(cacheWrite, price.cacheWrite)
  );
}
