import { createContext } from 'react';

/**
 * Contexto con el Map de agentes actual. Los componentes resuelven su nombre humano con
 * nameOf(agents, agentId) (agentNames.js), que es memoizado por identidad del Map.
 * Valor por defecto: Map vacío (los ids se muestran con el fallback de nameOf).
 */
export const NamesContext = createContext(new Map());
