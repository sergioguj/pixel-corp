import { useEffect, useRef, useState } from 'react';

const MAX_HEIGHT_PX = 160;

function placeholderFor({ canSend, readonly, busy }) {
  if (readonly) return 'Solo lectura: la otra pestaña tiene el control';
  if (!canSend) return 'Consola no disponible';
  return busy ? 'Escribe el siguiente prompt…' : 'Escribe a CLAUDE…';
}

/**
 * Campo de prompt autoajustable. Enter envía, Shift+Enter salta de línea, Shift+Tab cambia el modo.
 * Mientras CLAUDE trabaja, el botón ■ Parar interrumpe el turno.
 */
export default function PromptInput({
  canSend,
  busy,
  canInterrupt,
  readonly = false,
  modeLabel,
  onSend,
  onInterrupt,
  onCycleMode,
}) {
  const [text, setText] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [text]);

  // Con turno en curso no se envía: el texto se conserva hasta que CLAUDE termine.
  const canSubmit = canSend && !busy && text.trim().length > 0;

  const submit = () => {
    if (!canSubmit) return;
    if (onSend(text.trim())) setText('');
  };

  const onKeyDown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      onCycleMode?.();
    }
  };

  return (
    <div className="console-input">
      <textarea
        ref={ref}
        className="console-textarea"
        rows={1}
        value={text}
        disabled={!canSend}
        placeholder={placeholderFor({ canSend, readonly, busy })}
        aria-label={`Mensaje para CLAUDE. Modo ${modeLabel}`}
        aria-describedby="console-hint"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="console-actions">
        {busy && (
          <button type="button" className="btn console-send is-stop" onClick={onInterrupt} disabled={!canInterrupt}>
            ■ Parar
          </button>
        )}
        <button type="button" className="btn console-send" onClick={submit} disabled={!canSubmit}>
          Enviar ▶
        </button>
      </div>
      <p id="console-hint" className="console-hint">
        {busy
          ? 'CLAUDE está trabajando: espera a que termine para enviar otro prompt.'
          : 'Enter envía · Shift+Enter nueva línea · Shift+Tab cambia el modo · ` muestra u oculta la consola'}
      </p>
    </div>
  );
}
