import { memo } from 'react';

/** Icono de texto (sin emoji) y si el estado está "vivo" (anima el indicador). */
export const STATUS_META = {
  idle: { label: 'idle', icon: '□', live: false },
  working: { label: 'working', icon: '▶', live: true },
  reviewing: { label: 'reviewing', icon: '◆', live: true },
  done: { label: 'done', icon: '■', live: false },
  error: { label: 'error', icon: '✕', live: false },
};

function StatusBadge({ status }) {
  const meta = STATUS_META[status] ?? STATUS_META.idle;
  return (
    <span className={`badge status-${status}`}>
      {meta.live && <i className="live" aria-hidden="true" />}
      <span aria-hidden="true">{meta.icon}</span>
      {meta.label}
    </span>
  );
}

export default memo(StatusBadge);
