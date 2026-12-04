// Sistema de partículas ligero: capacidad fija, almacenamiento en typed arrays y sin
// asignaciones por frame. Las partículas vivas se mantienen compactas (swap-remove).

/**
 * @param {number} capacity máximo de partículas vivas a la vez
 */
export function createParticles(capacity = 200) {
  const px = new Float32Array(capacity);
  const py = new Float32Array(capacity);
  const vx = new Float32Array(capacity);
  const vy = new Float32Array(capacity);
  const gy = new Float32Array(capacity);
  const life = new Float32Array(capacity);
  const total = new Float32Array(capacity);
  const size = new Uint8Array(capacity);
  const palettes = new Array(capacity).fill(null);
  let count = 0;

  return {
    get count() {
      return count;
    },

    /**
     * Añade una partícula. `palette` es un array de colores que se recorre a lo largo de la vida
     * (la primera entrada al nacer, la última al morir). Devuelve false si no hay sitio.
     */
    emit(x, y, velX, velY, gravity, lifeSec, palette, sz = 1) {
      if (count >= capacity) return false;
      const i = count++;
      px[i] = x;
      py[i] = y;
      vx[i] = velX;
      vy[i] = velY;
      gy[i] = gravity;
      life[i] = lifeSec;
      total[i] = lifeSec;
      size[i] = sz;
      palettes[i] = palette;
      return true;
    },

    /** Avanza la simulación `dt` segundos y elimina las partículas muertas. */
    update(dt) {
      for (let i = 0; i < count;) {
        life[i] -= dt;
        if (life[i] <= 0) {
          count--;
          if (i !== count) {
            px[i] = px[count];
            py[i] = py[count];
            vx[i] = vx[count];
            vy[i] = vy[count];
            gy[i] = gy[count];
            life[i] = life[count];
            total[i] = total[count];
            size[i] = size[count];
            palettes[i] = palettes[count];
          }
          continue; // reprocesa el elemento que ha ocupado este hueco
        }
        vy[i] += gy[i] * dt;
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
        i++;
      }
    },

    /** Dibuja cada partícula como un bloque de `size`×`size` píxeles lógicos. */
    draw(ctx) {
      for (let i = 0; i < count; i++) {
        const pal = palettes[i];
        const progress = 1 - life[i] / total[i];
        const idx = Math.min(pal.length - 1, Math.floor(progress * pal.length));
        ctx.fillStyle = pal[idx];
        const s = size[i];
        ctx.fillRect(Math.round(px[i]), Math.round(py[i]), s, s);
      }
    },

    clear() {
      count = 0;
    },
  };
}
