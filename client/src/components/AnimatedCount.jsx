import { memo } from 'react';

/** Número que hace un pequeño "bump" cada vez que cambia (la key fuerza remount del span). */
function AnimatedCount({ value }) {
  return <span key={value} className="count-bump">{value}</span>;
}

export default memo(AnimatedCount);
