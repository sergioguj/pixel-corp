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
 * `textMode` (opcional) convierte el campo en respuesta a una petición: { placeholder, hint, optional,
 * onSubmit(text), onCancel() }. Enter llama a onSubmit (aunque haya turno en curso, CLAUDE espera la respuesta),
 * Esc a onCancel; con `optional` un texto vacío también se envía.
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
  onAdvance,
  textMode = null,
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
  const textReady = textMode !== null && canSend && (textMode.optional || text.trim().length > 0);

  const submit = () => {
    if (textMode) {
      if (!textReady) return;
      const value = text.trim();
      setText('');
      textMode.onSubmit(value);
      return;
    }
    if (!canSubmit) return;
    if (onSend(text.trim())) setText('');
  };

  const onKeyDown = (e) => {
    if (e.isComposing) return;
    if (textMode && e.key === 'Escape') {
      e.preventDefault();
      // Esc vuelve a las opciones: no debe llegar al listener global de la consola.
      e.stopPropagation();
      textMode.onCancel?.();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (textMode) {
        if (!e.repeat) submit();
        return;
      }
      // Con el campo vacío, Enter pasa página o beat del diálogo (sin escribir un salto de línea).
      if (text.trim().length === 0) {
        if (!e.repeat) onAdvance?.();
        return;
      }
      submit();
    } else if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      onCycleMode?.();
    }
  };

  const placeholder = textMode ? textMode.placeholder : placeholderFor({ canSend, readonly, busy });
  const hint = textMode
    ? textMode.hint
    : busy
      ? 'CLAUDE está trabajando: espera a que termine para enviar otro prompt.'
      : 'Enter envía (o pasa el diálogo si está vacío) · Shift+Enter nueva línea · Shift+Tab modo · Esc salta al último mensaje · ` muestra u oculta la consola';

  return (
    <div className="console-input">
      <textarea
        ref={ref}
        className={`console-textarea${textMode ? ' is-answer' : ''}`}
        rows={1}
        value={text}
        disabled={!canSend}
        placeholder={placeholder}
        aria-label={textMode ? `Respuesta a CLAUDE. ${placeholder}` : `Mensaje para CLAUDE. Modo ${modeLabel}`}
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
        <button type="button" className="btn console-send" onClick={submit} disabled={textMode ? !textReady : !canSubmit}>
          Enviar ▶
        </button>
      </div>
      <p id="console-hint" className="console-hint">{hint}</p>
    </div>
  );
}
