// Geometría de la oficina en píxeles lógicos (320×180). Módulo puro: sin DOM.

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
};

// Anclajes de pared y decoración, relativos a la esquina de cada zona.
export const ZONE_ANCHORS = {
  window: { x: 60, y: 2, w: 26, h: 8 },
  clock: { x: 96, y: 1, w: 9, h: 9 },
  alarm: { x: 120, y: 3, w: 4, h: 4 },
};

// Decoración de la esquina superior derecha de cada zona (libre de puestos y de la planta).
export const DECOR = {
  board: { x: 124, y: 14, w: 30, h: 20 },
  bugboard: { x: 124, y: 14, w: 30, h: 20 },
  shelf: { x: 128, y: 14, w: 16, h: 24 },
  rack: { x: 128, y: 14, w: 14, h: 24 },
};

// Decoración navideña (relativa a la zona). Los regalos quedan al pie del árbol de PLANT_OFFSET.
export const XMAS = {
  giftBig: { x: 149, y: 46 },
  giftSmall: { x: 133, y: 47 },
  garlandStep: 5, // px entre bombillas de la guirnalda (en la fila 0 de la pared)
};
