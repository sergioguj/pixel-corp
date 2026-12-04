// Formato de agentId del hook: "<tipo>#<sufijo>" (p. ej. "dev-beta#be82").
// Los ids sin '#' son ids simples ("pm-main", "dev-alpha"). Módulo puro.

/**
 * Parte un agentId por el ÚLTIMO '#'. Sin '#', suffix es null y type es el id completo.
 * @param {string} id
 * @returns {{ type: string, suffix: string | null }}
 */
export function splitAgentId(id) {
  const str = String(id ?? '');
  const idx = str.lastIndexOf('#');
  if (idx < 0) return { type: str, suffix: null };
  return { type: str.slice(0, idx), suffix: str.slice(idx + 1) };
}
