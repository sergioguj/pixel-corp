// Paleta fija (16 colores). Cada clave es el carácter usado en las matrices de sprites.
export const PALETTE = {
  k: '#1a1c2c', // contorno
  w: '#f4f4f4', // blanco
  l: '#94b0c2', // gris claro
  L: '#566c86', // gris medio
  m: '#333c57', // gris oscuro / pantalla apagada
  s: '#ffcd9e', // piel
  h: '#5d275d', // pelo
  b: '#3b5dc9', // camisa (se sustituye por el color del departamento)
  g: '#38b764', // verde
  G: '#257179', // verde oscuro
  r: '#e43b44', // rojo
  y: '#ffcd75', // amarillo
  o: '#ef7d57', // naranja
  c: '#73eff7', // cian (pantalla encendida)
  d: '#b86f50', // madera
  D: '#743f39', // madera oscura
};

/** Tema visual de cada departamento: suelo (2 tonos), rótulo, camisa. */
export const DEPARTMENT_THEME = {
  pm: { label: 'PM', floorA: '#4b3a5e', floorB: '#57446b', wall: '#2c2240', shirt: '#b13e53' },
  engineering: { label: 'INGENIERIA', floorA: '#2b4a6b', floorB: '#325578', wall: '#1b2d45', shirt: '#3b5dc9' },
  qa: { label: 'QA', floorA: '#2f5a45', floorB: '#36664f', wall: '#1c3a2c', shirt: '#38b764' },
  docs: { label: 'DOCS', floorA: '#6b5a33', floorB: '#78663b', wall: '#45391e', shirt: '#ef7d57' },
};

export const HAIR_COLORS = [PALETTE.h, PALETTE.D, PALETTE.k, PALETTE.y];

/** Tema de la sala de descanso: suelo en damero cálido, pared y rótulo. */
export const LOUNGE_THEME = { label: 'DESCANSO', floorA: '#5e4b3c', floorB: '#67543f', wall: '#3b2c26', shirt: '#38b764' };
