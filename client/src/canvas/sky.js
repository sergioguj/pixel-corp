// Lógica temporal del cielo y del reloj. Funciones puras (sin DOM) para poder testearlas.

// Bandas de la ventana por modo: color superior (3 filas) e inferior (3 filas), claves de PALETTE.
export const SKY_BANDS = {
  day: { top: 'c', bottom: 'l' },
  dusk: { top: 'L', bottom: 'o' },
  night: { top: 'k', bottom: 'm' },
};

/** Hora decimal local (0–24) a partir de un Date. */
export function localHour(date) {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

/** 'day' de 7:00 a 17:30, 'dusk' al atardecer y amanecer, 'night' el resto. */
export function skyMode(hour) {
  if (hour >= 7 && hour < 17.5) return 'day';
  if ((hour >= 17.5 && hour < 20) || (hour >= 5 && hour < 7)) return 'dusk';
  return 'night';
}

/** Intensidad de la noche en [0, 1]: plena de 21:00 a 5:00, con rampas al anochecer y amanecer. */
export function nightFactor(hour) {
  if (hour >= 21 || hour < 5) return 1;
  if (hour >= 19 && hour < 21) return (hour - 19) / 2;
  if (hour >= 5 && hour < 7) return (7 - hour) / 2;
  return 0;
}

/** Posición del sol en la ventana, de 0 (6:00) a 1 (20:00). */
export function sunFraction(hour) {
  return Math.min(1, Math.max(0, (hour - 6) / 14));
}

/** Ángulos de las manecillas en radianos, medidos desde las 12 en sentido horario. */
export function clockAngles(hours, minutes) {
  return {
    hour: (((hours % 12) + minutes / 60) / 12) * Math.PI * 2,
    minute: (minutes / 60) * Math.PI * 2,
  };
}

/** Estado del cielo para un instante concreto. */
export function makeSky(date) {
  const hour = localHour(date);
  return {
    hour,
    mode: skyMode(hour),
    night: nightFactor(hour),
    hours: date.getHours(),
    minutes: date.getMinutes(),
  };
}
