import { assignSeatsMemo, seatPosition } from './office.js';
import { STATION as S } from './anchors.js';
import { BUBBLE, bubbleText, layoutBubble } from './bubble.js';
import { FONT_H, textWidth } from './sprites.js';
import { agentNames } from '../agentNames.js';

const HOP_PX = 3; // salto de "done" hacia arriba
const BOB_PX = 1; // bob del bocadillo hacia arriba
const PICK_MARGIN = 2; // margen extra alrededor del personaje fuera del puesto
const BUBBLE_STATUSES = new Set(['working', 'reviewing']);

/** Caja clicable de un bocadillo ya calculado (con el margen del bob y la colita). */
function rectBox(rect) {
  return {
    x: rect.x,
    y: rect.y - BOB_PX,
    w: rect.w,
    h: rect.h + BOB_PX + BUBBLE.TAIL_ROWS + 1,
  };
}

/** Caja del bocadillo de un puesto (solo si el agente está working/reviewing). */
function bubbleBox(agent, origin, scale) {
  if (!BUBBLE_STATUSES.has(agent.status)) return null;
  return rectBox(layoutBubble({
    text: bubbleText(agent.task, agent.status, BUBBLE.MAX_TEXT_W, scale),
    headX: origin.x + S.HEAD_DX,
    headY: origin.y + S.HEAD_DY,
    scale,
  }));
}

/** Cajas de un puesto ocupado (sin bocadillo, que tiene su propia pasada): personaje, escritorio, monitor, nombre. */
function deskBoxes(origin, name) {
  return [
    // Personaje, con margen superior para el salto de done.
    { x: origin.x, y: origin.y - HOP_PX, w: S.CHAR_W, h: S.CHAR_H + HOP_PX },
    { x: origin.x + S.DESK_DX, y: origin.y + S.DESK_DY, w: S.DESK_W, h: S.DESK_H },
    { x: origin.x + S.MONITOR_DX, y: origin.y + S.MONITOR_DY, w: S.MONITOR_W, h: S.MONITOR_H },
    // Etiqueta de nombre bajo el escritorio.
    { x: origin.x + S.DESK_DX, y: origin.y + S.NAME_DY, w: textWidth(name), h: FONT_H },
  ];
}

/** Cajas de un personaje fuera de su puesto (sala o caminando): sprite con margen + nombre sobre la cabeza. */
function freeBoxes(pos, name) {
  return [
    { x: pos.x - PICK_MARGIN, y: pos.y - PICK_MARGIN, w: S.CHAR_W + 2 * PICK_MARGIN, h: S.CHAR_H + 2 * PICK_MARGIN },
    {
      x: pos.x + ((S.CHAR_W - textWidth(name)) >> 1),
      y: pos.y + S.FREE_NAME_DY,
      w: textWidth(name),
      h: FONT_H,
    },
  ];
}

function inBox(b, x, y) {
  return x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
}

function inBoxes(boxes, x, y) {
  for (const b of boxes) {
    if (inBox(b, x, y)) return true;
  }
  return false;
}

/**
 * Devuelve el agentId que está bajo el punto `x, y` (coordenadas lógicas 320×240).
 * Recorre los elementos en orden INVERSO al de dibujo del renderer, así gana el que se ve encima:
 *  0. Bocadillo de speech (CLAUDE), publicado en positions[id].speech: se pinta el último y sustituye al de tarea.
 *  1. Bocadillos de los agentes en puesto working/reviewing (se pintan al final).
 *  2. Caminantes y agentes en sala, por y descendente (el renderer los pinta por y ascendente).
 *  3. Puestos ocupados: personaje, escritorio, monitor y nombre (se pintan primero).
 *
 * `scale` es la escala entera vigente (afecta al tamaño del bocadillo, por defecto 1).
 * `positions` (opcional, el Map que rellena el renderer) indica dónde está cada agente:
 * - sin positions, o con place 'desk' → el agente está en su puesto;
 * - con place 'lounge' o 'walking' → está fuera del puesto: caja del personaje y nombre en su posición real.
 * Módulo puro: no toca el DOM.
 * @param {Map<string, object>} agents
 * @param {number} x
 * @param {number} y
 * @param {number} [scale=1]
 * @param {Map<string, {x:number, y:number, place:string}> | null} [positions=null]
 * @returns {string | null}
 */
export function pickAgent(agents, x, y, scale = 1, positions = null) {
  if (!agents || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const names = agentNames(agents);
  const { seated } = assignSeatsMemo(agents);
  const atDesk = (agentId) => !positions || !positions.has(agentId) || positions.get(agentId).place === 'desk';
  const hasSpeech = (agentId) => !!positions?.get(agentId)?.speech;

  // 0. Bocadillo de speech (última pasada de dibujo), esté el agente donde esté.
  if (positions) {
    for (const [agentId, pos] of positions) {
      if (pos.speech && agents.has(agentId) && inBox(rectBox(pos.speech), x, y)) return agentId;
    }
  }

  // 1. Bocadillos (última pasada de dibujo); el de tarea no se pinta si el agente tiene speech.
  for (let i = seated.length - 1; i >= 0; i--) {
    const { agentId, agent, index } = seated[i];
    if (!atDesk(agentId) || hasSpeech(agentId)) continue;
    const box = bubbleBox(agent, seatPosition(agent.department, index), scale);
    if (box && inBoxes([box], x, y)) return agentId;
  }

  // 2. Caminantes y sala: y descendente. Con positions, el orden de dibujo es y ascendente.
  if (positions) {
    const free = [];
    for (const [agentId, pos] of positions) {
      if (pos.place !== 'desk' && agents.has(agentId)) free.push([agentId, pos]);
    }
    free.sort((a, b) => a[1].y - b[1].y);
    for (let i = free.length - 1; i >= 0; i--) {
      const [agentId, pos] = free[i];
      if (inBoxes(freeBoxes(pos, names.get(agentId)), x, y)) return agentId;
    }
  }

  // 3. Puestos ocupados (primera pasada de dibujo).
  for (let i = seated.length - 1; i >= 0; i--) {
    const { agentId, agent, index } = seated[i];
    if (!atDesk(agentId)) continue;
    const origin = seatPosition(agent.department, index);
    if (inBoxes(deskBoxes(origin, names.get(agentId)), x, y)) return agentId;
  }
  return null;
}
