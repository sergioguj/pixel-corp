// Geometría de la oficina en píxeles lógicos (320×240). Módulo puro: sin DOM.

// Puesto: desplazamientos respecto a la posición del personaje (seatPosition).
export const STATION = {
  CHAR_W: 16,
  CHAR_H: 16,
  HEAD_ROWS: 9, // filas de la cabeza en el sprite del personaje
  HEAD_DX: 8,
  HEAD_DY: 2,
  DESK_DX: -2,
  DESK_DY: 11,
  DESK_W: 32,
  DESK_H: 7,
  MONITOR_DX: 17,
  MONITOR_DY: 1,
  MONITOR_W: 12,
  MONITOR_H: 10,
  ICON_DX: 4,
  ICON_DY: -9,
  NAME_DY: 19,
  SHADOW_DY: 18, // fila de sombra bajo el escritorio
  // Fuera del puesto (sala o caminando): el nombre va sobre la cabeza.
  FREE_NAME_DY: -7,
};

// Tamaño de los objetos de decoración de pared (la posición va en ZONE_ANCHORS[dept].decor).
export const DECOR_SIZE = {
  board: { w: 30, h: 20 },
  bugboard: { w: 30, h: 20 },
  shelf: { w: 16, h: 24 },
  rack: { w: 14, h: 24 },
};

// Anclajes de pared, decoración y planta, relativos a la esquina de cada zona de trabajo.
// Solo PM e Ingeniería tienen ventana; el reloj solo está en PM. Todo debe caber en su zona.
export const ZONE_ANCHORS = {
  pm: {
    window: { x: 22, y: 2, w: 26, h: 8 },
    clock: { x: 56, y: 1, w: 9, h: 9 },
    alarm: { x: 72, y: 3, w: 4, h: 4 },
    decor: { kind: 'board', x: 60, y: 14 },
    garland: true,
    plant: { x: 70, y: 62 },
  },
  engineering: {
    window: { x: 60, y: 2, w: 26, h: 8 },
    alarm: { x: 120, y: 3, w: 4, h: 4 },
    decor: { kind: 'rack', x: 206, y: 14 },
    plant: { x: 180, y: 40 },
    garland: true,
  },
  qa: {
    alarm: { x: 120, y: 3, w: 4, h: 4 },
    decor: { kind: 'bugboard', x: 124, y: 14 },
    plant: { x: 124, y: 56 },
  },
  docs: {
    alarm: { x: 120, y: 3, w: 4, h: 4 },
    decor: { kind: 'shelf', x: 128, y: 14 },
    plant: { x: 120, y: 56 },
  },
};

// Regalos de Navidad respecto a la planta/árbol de la zona (dx, dy desde la esquina del árbol).
export const GIFT_OFFSET = {
  big: { dx: 9, dy: 6 },
  small: { dx: -7, dy: 7 },
};

// Decoración navideña.
export const XMAS = {
  garlandStep: 5, // px entre bombillas de la guirnalda (en la fila 0 de la pared)
};
