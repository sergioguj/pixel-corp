import { assignSeatsMemo, seatPosition } from './office.js';
import { STATION as S } from './anchors.js';
import { BUBBLE, bubbleText, layoutBubble } from './bubble.js';
import { FONT_H, textWidth } from './sprites.js';
import { shortLabel } from './label.js';

const NAME_CHARS = 8;
const HOP_PX = 3; // salto de "done" hacia arriba
const BOB_PX = 1; // bob del bocadillo hacia arriba
const BUBBLE_STATUSES = new Set(['working', 'reviewing']);

/** Cajas (coordenadas absolutas) que forman la zona pickable de un puesto. */
function seatBoxes(agentId, agent, origin, scale) {
  const boxes = [
    // Personaje, con margen superior para el salto de done.
    { x: origin.x, y: origin.y - HOP_PX, w: S.CHAR_W, h: S.CHAR_H + HOP_PX },
    { x: origin.x + S.DESK_DX, y: origin.y + S.DESK_DY, w: S.DESK_W, h: S.DESK_H },
    { x: origin.x + S.MONITOR_DX, y: origin.y + S.MONITOR_DY, w: S.MONITOR_W, h: S.MONITOR_H },
    // Etiqueta de nombre bajo el escritorio.
    {
      x: origin.x + S.DESK_DX,
      y: origin.y + S.NAME_DY,
      w: textWidth(shortLabel(agentId, NAME_CHARS)),
      h: FONT_H,
    },
  ];
  if (BUBBLE_STATUSES.has(agent.status)) {
    const rect = layoutBubble({
      text: bubbleText(agent.task, agent.status, BUBBLE.MAX_TEXT_W, scale),
      headX: origin.x + S.HEAD_DX,
      headY: origin.y + S.HEAD_DY,
      scale,
    });
    boxes.push({
      x: rect.x,
      y: rect.y - BOB_PX,
      w: rect.w,
      h: rect.h + BOB_PX + BUBBLE.TAIL_ROWS + 1,
    });
  }
  return boxes;
}

/**
 * Devuelve el agentId cuyo personaje, puesto (escritorio + monitor), etiqueta de nombre o
 * bocadillo (si está working/reviewing) contiene el punto. `x`, `y` van en coordenadas lógicas
 * 320×180; `scale` es la escala entera vigente (afecta al tamaño del bocadillo, por defecto 1).
 * Si hay solapamiento gana el último dibujado. Módulo puro: no toca el DOM.
 * @param {Map<string, object>} agents
 * @param {number} x
 * @param {number} y
 * @param {number} [scale=1]
 * @returns {string | null}
 */
export function pickAgent(agents, x, y, scale = 1) {
  if (!agents || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const { seated } = assignSeatsMemo(agents);
  for (let i = seated.length - 1; i >= 0; i--) {
    const { agentId, agent, index } = seated[i];
    const origin = seatPosition(agent.department, index);
    for (const b of seatBoxes(agentId, agent, origin, scale)) {
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return agentId;
    }
  }
  return null;
}
