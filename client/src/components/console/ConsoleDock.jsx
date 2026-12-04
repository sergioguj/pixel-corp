import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CONSOLE_MODES,
  MODE_INFO,
  PLAN_CHOICES,
  answerOther,
  chooseOption,
  confirmPicked,
  currentDialog,
  currentQuestion,
  nextMode,
  questionMenu,
} from '../../state/consoleStore.js';
import DialogBox from './DialogBox.jsx';
import ChoiceMenu from './ChoiceMenu.jsx';
import PromptInput from './PromptInput.jsx';
import ConsoleLog from './ConsoleLog.jsx';
import ToolTicker from './ToolTicker.jsx';
import MemoryGauge from './MemoryGauge.jsx';

/** Teclas que pasan página o beat del diálogo cuando el foco no está en un campo ni en un control. */
const ADVANCE_KEYS = new Set(['Enter', ' ', 'ArrowRight']);
/** Teclas de "mantener pulsado" que aceleran la escritura. */
const isHoldKey = (key) => key === 'Enter' || key === ' ';
const TEXT_FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const CONTROLS = 'button, a, input, select, textarea, [role="menu"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]';

/** Campo de texto editable (las teclas de escritura son suyas, incluido Shift+Enter). */
function isTextTarget(target) {
  return target instanceof Element && (TEXT_FIELDS.has(target.tagName) || target.isContentEditable);
}

/** Foco en un campo de texto, un control o un menú: ahí las teclas son suyas. */
function isControlTarget(target) {
  if (!(target instanceof Element)) return false;
  if (isTextTarget(target)) return true;
  return target.closest(CONTROLS) !== null;
}

const MODE_OPTIONS = CONSOLE_MODES.map((value) => ({
  value,
  label: MODE_INFO[value].label,
  hint: MODE_INFO[value].hint,
}));

// Por defecto el cursor cae en NO: un Enter accidental no concede permisos ni cancela.
const YES_NO = [
  { value: true, label: 'SÍ' },
  { value: false, label: 'NO' },
];

const ASK_STATUS = {
  permission: 'esperando permiso',
  question: 'esperando tu respuesta',
  plan: 'revisando el plan',
};

function statusOf(state) {
  if (!state.connected) return { text: 'sin conexión · reintentando', tone: 'offline' };
  if (state.enabled === false) return { text: 'desactivada', tone: 'offline' };
  if (state.enabled === null) return { text: 'conectando…', tone: 'offline' };
  if (state.role === 'readonly') return { text: 'solo lectura', tone: 'readonly' };
  if (state.pendingAsk) return { text: ASK_STATUS[state.pendingAsk.kind] ?? 'esperando', tone: 'ask' };
  if (state.offer && !state.busy) return { text: 'memoria casi llena', tone: 'ask' };
  if (state.busy) return { text: state.compacting ? 'compactando…' : 'pensando…', tone: 'busy' };
  return { text: 'lista', tone: 'ready' };
}

/**
 * Consola de prompts: dock a todo el ancho bajo la oficina. Plegada muestra la última frase de CLAUDE;
 * ampliada, además, el historial. La tecla ` alterna el dock cuando el foco no está en un campo de texto.
 * Peticiones: permiso (SÍ/NO), pregunta (opciones, multiselección, "Otro…"), plan (intro, lectura y menú)
 * y la propuesta de compactar cuando la memoria pasa del umbral.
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
  onCompact,
  onDismissOffer,
  onUpdateAsk,
  onAnswerQuestion,
  onCancelQuestion,
  onPlanDecision,
  onNextBeat,
  onSkipBeats,
}) {
  const [modeOpen, setModeOpen] = useState(false);
  // Clave del diálogo cuyo texto ya está completo: solo entonces aparece su menú.
  const [readyKey, setReadyKey] = useState(null);
  const modeButtonRef = useRef(null);
  const sectionRef = useRef(null);
  const dialogRef = useRef(null);
  // true mientras Enter o Espacio están pulsados: el diálogo escribe más deprisa.
  const holdRef = useRef(false);
  // Esc global: se actualiza en cada render para leer la petición actual.
  const escapeRef = useRef(null);

  const readonly = state.role === 'readonly';
  // En solo lectura todo lo que actúa sobre la sesión queda bloqueado (la otra pestaña tiene el control).
  const canSend = state.connected && state.enabled === true && !readonly;
  const info = MODE_INFO[state.mode] ?? MODE_INFO.manual;
  const status = statusOf(state);
  const dialog = currentDialog(state);
  const ask = state.pendingAsk;
  const interactive = readonly ? null : dialog.interactive;
  const ready = interactive !== null && readyKey === dialog.key;
  const question = ask?.kind === 'question' ? currentQuestion(ask) : null;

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

  // Esc: en una pregunta abre la confirmación de cancelar; en la confirmación vuelve atrás; si no, salta al último.
  escapeRef.current = () => {
    if (ask?.kind === 'question' && !readonly) {
      if (ask.confirmCancel) {
        onUpdateAsk({ ...ask, confirmCancel: false });
        return;
      }
      if (!ask.other) {
        onUpdateAsk({ ...ask, confirmCancel: true });
        return;
      }
    }
    onSkipBeats?.();
  };

  // Teclado de la consola: ` alterna el dock; Enter/Espacio/→ pasan página o beat; Esc según la petición;
  // Enter/Espacio pulsados (mantener) aceleran la escritura.
  useEffect(() => {
    const onDown = (e) => {
      if (isHoldKey(e.key)) holdRef.current = true;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target;
      if (e.key === '`') {
        if (target instanceof HTMLElement && (target.isContentEditable || TEXT_FIELDS.has(target.tagName))) return;
        e.preventDefault();
        onToggleOpen();
        return;
      }
      if (e.key === 'Escape') {
        if (target instanceof Element && target.closest('[role="menu"]')) return;
        escapeRef.current?.();
        return;
      }
      // Enter/Espacio mantenidos sobre un botón o un menú no deben repetir su clic nativo.
      if (e.repeat && isHoldKey(e.key) && isControlTarget(target) && !isTextTarget(target)) {
        e.preventDefault();
        return;
      }
      if (!ADVANCE_KEYS.has(e.key) || isControlTarget(target)) return;
      e.preventDefault();
      if (!e.repeat) dialogRef.current?.advance();
    };
    const onUp = (e) => {
      if (isHoldKey(e.key)) holdRef.current = false;
    };
    const onBlur = () => {
      holdRef.current = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onToggleOpen]);

  const advanceDialog = useCallback(() => dialogRef.current?.advance(), []);

  // Progreso de una pregunta: si se completan todas, se envía la respuesta única; si no, se guarda el progreso.
  const applyStep = (result) => {
    if (result.answers) onAnswerQuestion(ask.id, result.answers);
    else onUpdateAsk(result.ask);
  };

  let menu = null;
  let textMode = null;
  if (ask && ready) {
    if (ask.kind === 'permission' && interactive === 'permission') {
      menu = (
        <ChoiceMenu
          className="choice-permission"
          label={`Permitir ${ask.tool}`}
          inline
          options={YES_NO}
          initialIndex={1}
          onChoose={(allow) => onPermission(ask.id, allow)}
          onCancel={() => onPermission(ask.id, false)}
          autoFocus
        />
      );
    } else if (interactive === 'question' && question && ask.other) {
      textMode = {
        placeholder: 'Escribe tu respuesta y pulsa Enter',
        hint: 'Enter envía tu respuesta · Esc vuelve a las opciones',
        optional: false,
        onSubmit: (text) => applyStep(answerOther(ask, text)),
        onCancel: () => onUpdateAsk({ ...ask, other: false }),
      };
    } else if (interactive === 'question' && question) {
      menu = (
        <>
          <ChoiceMenu
            key={dialog.key}
            className="choice-question"
            label={`Opciones: ${question.header || 'pregunta'}`}
            options={questionMenu(question)}
            multi={question.multiSelect}
            checked={ask.picked}
            onChoose={(value) => applyStep(chooseOption(ask, value))}
            onToggle={(value) => applyStep(chooseOption(ask, value))}
            onConfirm={() => applyStep(confirmPicked(ask))}
            onCancel={() => onUpdateAsk({ ...ask, confirmCancel: true })}
            autoFocus
          />
          {question.multiSelect && <p className="choice-help">Espacio marca · Enter confirma</p>}
        </>
      );
    } else if (interactive === 'cancel') {
      menu = (
        <ChoiceMenu
          key={dialog.key}
          className="choice-permission"
          label="Cancelar la pregunta"
          inline
          options={YES_NO}
          initialIndex={1}
          onChoose={(yes) => (yes ? onCancelQuestion(ask.id) : onUpdateAsk({ ...ask, confirmCancel: false }))}
          onCancel={() => onUpdateAsk({ ...ask, confirmCancel: false })}
          autoFocus
        />
      );
    } else if (interactive === 'plan' && ask.stage === 'feedback') {
      textMode = {
        placeholder: 'Comentario opcional para el plan…',
        hint: 'Enter envía (vacío = sin comentario) · Esc vuelve a las opciones',
        optional: true,
        onSubmit: (text) => onPlanDecision(ask.id, false, undefined, text || undefined),
        onCancel: () => onUpdateAsk({ ...ask, stage: 'plan' }),
      };
    } else if (interactive === 'plan') {
      menu = (
        <ChoiceMenu
          key={dialog.key}
          className="choice-plan"
          label="Revisión del plan"
          options={PLAN_CHOICES}
          onChoose={(value) => {
            if (value === 'feedback') onUpdateAsk({ ...ask, stage: 'feedback' });
            else onPlanDecision(ask.id, true, value);
          }}
          autoFocus
        />
      );
    }
  } else if (interactive === 'compact' && ready) {
    menu = (
      <ChoiceMenu
        key={dialog.key}
        className="choice-permission"
        label="Compactar la conversación"
        inline
        options={YES_NO}
        initialIndex={1}
        onChoose={(yes) => (yes ? onCompact() : onDismissOffer())}
        onCancel={onDismissOffer}
        autoFocus
      />
    );
  }

  return (
    <section ref={sectionRef} className={`console${open ? ' is-open' : ''}`} aria-label="Consola de CLAUDE">
      <div className="console-bar">
        <span className="console-title">Consola</span>
        <span className={`console-status is-${status.tone}`} role="status">{status.text}</span>
        <MemoryGauge context={state.context} />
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
            onClick={onCompact}
            disabled={!canSend || state.busy}
            title="Resume lo hablado para liberar memoria. Úsalo cuando la memoria esté alta y quieras seguir el hilo."
          >
            Compactar
          </button>
          <button
            type="button"
            className="btn console-btn"
            onClick={onReset}
            disabled={!canSend || state.messages.length === 0}
            title="Empieza una conversación limpia, ideal para una feature nueva"
          >
            Nueva misión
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
          ref={dialogRef}
          text={dialog.text}
          speaker={dialog.speaker}
          tag={dialog.tag}
          role={dialog.role}
          final={dialog.final}
          thinking={dialog.thinking}
          instant={dialog.instant}
          hasNext={dialog.hasNext}
          paused={dialog.interactive !== null}
          speedRef={holdRef}
          rows={open ? 3 : 2}
          onDone={interactive ? () => setReadyKey(dialog.key) : undefined}
          onNextBeat={onNextBeat}
        />

        {ask && readonly && <p className="console-waiting" role="status">Esperando a la otra pestaña…</p>}

        {menu}

        <ToolTicker tool={state.activeTool} busy={state.busy} turnEndAt={state.turnEndAt} />

        <PromptInput
          onAdvance={advanceDialog}
          canSend={canSend}
          busy={state.busy}
          canInterrupt={canSend && state.busy}
          readonly={readonly}
          modeLabel={info.label}
          onSend={onSend}
          onInterrupt={onInterrupt}
          onCycleMode={canSend ? () => onMode(nextMode(state.mode)) : undefined}
          textMode={textMode}
        />
      </div>
    </section>
  );
}
