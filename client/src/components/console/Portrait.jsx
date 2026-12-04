import { useEffect, useRef, useState } from 'react';
import { CHARACTER, handle, spriteCanvas } from '../../canvas/sprites.js';
import { DEPARTMENT_THEME } from '../../canvas/palette.js';
import { prefersReducedMotion } from './motion.js';

// Retratos 16×16 con el sprite del personaje: CLAUDE lleva la camisa de PM; el usuario, una genérica.
const PM_SHIRT = DEPARTMENT_THEME.pm.shirt;
const USER_OVERRIDES = { b: '#566c86', h: '#8b5a2b' };
const FRAMES = {
  claude: {
    idle: handle('console-claude-idle', CHARACTER.sit, { b: PM_SHIRT }),
    talkA: handle('console-claude-talk-a', CHARACTER.typeA, { b: PM_SHIRT }),
    talkB: handle('console-claude-talk-b', CHARACTER.typeB, { b: PM_SHIRT }),
  },
  user: {
    idle: handle('console-user-idle', CHARACTER.sit, USER_OVERRIDES),
    talkA: handle('console-user-talk-a', CHARACTER.typeA, USER_OVERRIDES),
    talkB: handle('console-user-talk-b', CHARACTER.typeB, USER_OVERRIDES),
  },
};

const SIZE = 16;
const TALK_MS = 170;

/** Retrato pixel: alterna frames mientras habla (`talking`). */
export default function Portrait({ variant = 'claude', talking = false }) {
  const ref = useRef(null);
  const [flip, setFlip] = useState(false);

  useEffect(() => {
    if (!talking || prefersReducedMotion()) return undefined;
    const id = setInterval(() => setFlip((f) => !f), TALK_MS);
    return () => clearInterval(id);
  }, [talking]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const frames = FRAMES[variant] ?? FRAMES.claude;
    const key = talking ? (flip ? 'talkA' : 'talkB') : 'idle';
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(spriteCanvas(frames[key]), 0, 0);
  }, [variant, talking, flip]);

  return (
    <canvas
      ref={ref}
      className={`dialog-portrait${talking ? ' is-talking' : ''}`}
      width={SIZE}
      height={SIZE}
      aria-hidden="true"
    />
  );
}
