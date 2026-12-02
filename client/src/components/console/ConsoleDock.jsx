import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CONSOLE_MODES,
  MODE_INFO,
  currentDialog,
  nextMode,
} from '../../state/consoleStore.js';
import DialogBox from './DialogBox.jsx';
import ChoiceMenu from './ChoiceMenu.jsx';
import PromptInput from './PromptInput.jsx';
import ConsoleLog from './ConsoleLog.jsx';

const MODE_OPTIONS = CONSOLE_MODES.map((value) => ({
  value,
  label: MODE_INFO[value].label,
  hint: MODE_INFO[value].hint,
}));

// Por defecto el cursor cae en NO: un Enter accidental no concede permisos.
const PERMISSION_OPTIONS = [
  { value: true, label: 'SÍ' },
  { value: false, label: 'NO' },
];

function statusOf(state) {
  if (!state.connected) return { text: 'sin conexión · reintentando', tone: 'offline' };
  if (state.enabled === false) return { text: 'desactivada', tone: 'offline' };
  if (state.enabled === null) return { text: 'conectando…', tone: 'offline' };
  if (state.role === 'readonly') return { text: 'solo lectura', tone: 'readonly' };
  if (state.pendingAsk) return { text: 'esperando permiso', tone: 'ask' };
  if (state.busy) return { text: 'pensando…', tone: 'busy' };
  return { text: 'lista', tone: 'ready' };
}

/**
 * Consola de prompts: dock a todo el ancho bajo la oficina. Plegada muestra la última frase de CLAUDE;
 * ampliada, además, el historial. La tecla ` alterna el dock cuando el foco no está en un campo de texto.
 */
export default function ConsoleDock({
  state,
  open,
  onToggleOpen,
  onSend,
  onInterrupt,
  onMode,
  onPermission,
  onReset,
}) {
  const [modeOpen, setModeOpen] = useState(false);
  const [askReadyId, setAskReadyId] = useState(null);
  const modeButtonRef = useRef(null);
  const sectionRef = useRef(null);

  const readonly = state.role === 'readonly';
  // En solo lectura todo lo que actúa sobre la sesión queda bloqueado (la otra pestaña tiene el control).
  const canSend = state.connected && state.enabled === true && !readonly;
  const info = MODE_INFO[state.mode] ?? MODE_INFO.manual;
  const status = statusOf(state);
  const dialog = currentDialog(state);
  const ask = state.pendingAsk;
  const askReady = ask !== null && askReadyId === ask.id;

  const closeMode = useCallback(() => {
    setModeOpen(false);
    modeButtonRef.current?.focus();
  }, []);

  const chooseMode = useCallback((mode) => {
    closeMode();
    onMode(mode);
  }, [closeMode, onMode]);

  // Los toasts (fijos abajo a la derecha) se colocan por encima del dock para no tapar Enviar.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const ro = new ResizeObserver(([entry]) => {
      root.style.setProperty('--dock-h', `${Math.ceil(entry.borderBoxSize?.[0]?.blockSize ?? el.offsetHeight)}px`);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--dock-h');
    };
  }, []);

  // Atajo: la tecla ` alterna el dock si el foco no está en un campo de texto.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '`' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target;
      if (target instanceof HTMLElement
        && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      e.preventDefault();
      onToggleOpen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToggleOpen]);

  return (
    <section ref={sectionRef} className={`console${open ? ' is-open' : ''}`} aria-label="Consola de CLAUDE">
      <div className="console-bar">
        <span className="console-title">Consola</span>
        <span className={`console-status is-${status.tone}`} role="status">{status.text}</span>
        <div className="console-tools">
          <div className="mode-wrap">
            <button
              ref={modeButtonRef}
              type="button"
              className="mode-btn"
              data-mode={state.mode}
              aria-haspopup="menu"
              aria-expanded={modeOpen}
              aria-label={`Modo de permisos: ${info.label}. ${info.hint}`}
              title={info.hint}
              disabled={!canSend}
              onClick={() => setModeOpen((v) => !v)}
            >
              <span className="mode-dot" aria-hidden="true" />
              Modo {info.label} ▾
            </button>
            {modeOpen && (
              <ChoiceMenu
                className="mode-menu"
                label="Modo de permisos"
                options={MODE_OPTIONS}
                selected={state.mode}
                onChoose={chooseMode}
                onCancel={closeMode}
                autoFocus
              />
            )}
          </div>
          <button
            type="button"
            className="btn console-btn"
            onClick={onReset}
            disabled={!canSend || state.messages.length === 0}
          >
            Nueva
          </button>
          <button
            type="button"
            className="btn console-btn"
            aria-expanded={open}
            aria-controls="console-body"
            onClick={onToggleOpen}
          >
            {open ? '▼ Plegar' : '▲ Ampliar'}
          </button>
        </div>
      </div>

      <div id="console-body" className="console-body">
        {open && <ConsoleLog messages={state.messages} />}

        <DialogBox
          key={dialog.key}
          text={dialog.text}
          speaker={dialog.speaker}
          role={dialog.role}
          rows={open ? 3 : 2}
          onDone={ask ? () => setAskReadyId(ask.id) : undefined}
        />

        {ask && readonly && <p className="console-waiting" role="status">Esperando a la otra pestaña…</p>}

        {ask && !readonly && askReady && (
          <ChoiceMenu
            className="choice-permission"
            label={`Permitir ${ask.tool}`}
            inline
            options={PERMISSION_OPTIONS}
            initialIndex={1}
            onChoose={(allow) => onPermission(ask.id, allow)}
            onCancel={() => onPermission(ask.id, false)}
            autoFocus
          />
        )}

        <PromptInput
          canSend={canSend}
          busy={state.busy}
          canInterrupt={canSend && state.busy}
          readonly={readonly}
          modeLabel={info.label}
          onSend={onSend}
          onInterrupt={onInterrupt}
          onCycleMode={canSend ? () => onMode(nextMode(state.mode)) : undefined}
        />
      </div>
    </section>
  );
}
