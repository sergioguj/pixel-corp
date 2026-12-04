import { memo, useEffect } from 'react';

export const TOAST_MS = 5000;

/** Notificaciones retro (abajo a la derecha). Cada una se cierra sola o a mano. */
function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function Toast({ toast, onDismiss }) {
  useEffect(() => {
    const id = setTimeout(() => onDismiss(toast.id), TOAST_MS);
    return () => clearTimeout(id);
  }, [toast.id, onDismiss]);

  const isError = toast.kind === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`toast toast-${toast.kind}`}
    >
      <span className="toast-icon" aria-hidden="true">{isError ? '✕' : '★'}</span>
      <div className="toast-body">
        <strong>{toast.title}</strong>
        <span>{toast.text}</span>
      </div>
      <button
        type="button"
        className="toast-close"
        aria-label="Cerrar notificación"
        onClick={() => onDismiss(toast.id)}
      >
        ×
      </button>
      <span
        className="toast-life"
        aria-hidden="true"
        style={{ animationDuration: `${TOAST_MS}ms` }}
      />
    </div>
  );
}

export default memo(Toasts);
