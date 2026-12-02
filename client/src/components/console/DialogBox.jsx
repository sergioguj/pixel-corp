import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import Portrait from './Portrait.jsx';
import { paginate } from '../../state/consoleStore.js';
import {
  AUTO_ADVANCE_MS,
  CHAR_MS,
  HOLD_SPEED,
  TICK_MS,
  prefersReducedMotion,
} from './motion.js';

/** Ancho aproximado de un carácter de la fuente de 14 px, con margen para no desbordar. */
const CHAR_PX = 9;
/** Resolución de la barra de cuenta atrás: segmentos pixel. */
const BAR_STEPS = 20;

/**
 * Cuadro de diálogo de un beat. `text` puede crecer mientras CLAUDE escribe (`final` a false):
 * la máquina de escribir sigue al texto y la página no se da por completa hasta el say final o hasta
 * que la página está llena. Clic o la ref `advance()` (Enter, Espacio, →) completan la página al instante
 * si se está escribiendo, o pasan de página; en la última página de un beat final pasan al siguiente beat
 * (`onNextBeat`). Con la página completa y algo detrás, avanza sola a los AUTO_ADVANCE_MS, salvo que el
 * ratón esté encima o `paused` (petición de permiso). `instant` muestra el texto entero sin escribirlo.
 * `tag` es un rótulo pequeño junto al orador (p. ej. el encabezado de una pregunta).
 * `onDone` se llama cuando la última página está completa (para mostrar opciones después).
 */
export default function DialogBox({
  ref,
  text,
  speaker,
  tag = null,
  role = 'claude',
  final = true,
  thinking = false,
  instant = false,
  hasNext = false,
  rows = 2,
  paused = false,
  speedRef,
  onDone,
  onNextBeat,
}) {
  const textRef = useRef(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const [cols, setCols] = useState(40);
  const [view, setView] = useState({ page: 0, shown: 0 });
  const [hover, setHover] = useState(false);
  const [auto, setAuto] = useState({ token: '0', ms: 0 });

  useEffect(() => {
    const el = textRef.current;
    if (!el) return undefined;
    const measure = () => setCols(Math.max(12, Math.floor(el.clientWidth / CHAR_PX)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pages = useMemo(() => paginate(text, cols, rows), [text, cols, rows]);
  const page = Math.min(view.page, pages.length - 1);
  const pageText = pages[page];
  const lastPage = page >= pages.length - 1;
  const reduced = prefersReducedMotion();
  const shown = Math.min(view.shown, pageText.length);
  const typing = !instant && !reduced && shown < pageText.length;
  // Completa: no se escribe más y el texto no va a crecer (say final) o la página ya está llena.
  const complete = !typing && (instant || final || pageText.split('\n').length >= rows);
  const lastDone = complete && lastPage;
  const waiting = complete && (!lastPage || hasNext);
  const running = waiting && !paused && !hover;
  const token = String(page);
  const autoMs = auto.token === token ? auto.ms : 0;

  const advance = () => {
    if (typing) {
      setView({ page, shown: pageText.length });
      return;
    }
    if (!lastPage) {
      setView({ page: page + 1, shown: 0 });
      return;
    }
    // Un beat en streaming no se cierra aquí: su texto todavía puede crecer.
    if (final && hasNext) onNextBeat?.();
  };

  useImperativeHandle(ref, () => ({ advance }));

  // Máquina de escribir: un carácter por tick. Enter/Espacio pulsados (speedRef) aceleran.
  useEffect(() => {
    if (!typing) return undefined;
    const delay = CHAR_MS / (speedRef?.current ? HOLD_SPEED : 1);
    const id = setTimeout(
      () => setView((v) => ({ ...v, shown: Math.min(v.shown + 1, pageText.length) })),
      delay,
    );
    return () => clearTimeout(id);
  }, [typing, shown, pageText.length, speedRef]);

  // Se avisa al completarse la última página y también cuando llega el manejador con la página ya completa
  // (p. ej. una pestaña en solo lectura que pasa a activa: onDone es undefined mientras tanto).
  const canReportDone = typeof onDone === 'function';
  useEffect(() => {
    if (lastDone && canReportDone) onDoneRef.current?.();
  }, [lastDone, canReportDone]);

  // Cuenta atrás del auto-avance: se acumula solo mientras corre (pausa = el tiempo se congela).
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => {
      setAuto((a) => {
        const base = a.token === token ? a.ms : 0;
        return { token, ms: Math.min(AUTO_ADVANCE_MS, base + TICK_MS) };
      });
    }, TICK_MS);
    return () => clearInterval(id);
  }, [running, token]);

  useEffect(() => {
    if (waiting && autoMs >= AUTO_ADVANCE_MS) advance();
    // advance usa el estado de este render; solo se dispara al cumplirse el tiempo.
  }, [waiting, autoMs]);

  const visible = thinking ? '' : typing ? pageText.slice(0, shown) : pageText;
  const barSteps = Math.floor((autoMs / AUTO_ADVANCE_MS) * BAR_STEPS) / BAR_STEPS;

  return (
    <div
      className={`dialog is-${role}`}
      role="group"
      aria-label={`Diálogo de ${speaker}`}
      tabIndex={0}
      onClick={advance}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <Portrait variant={role === 'user' ? 'user' : 'claude'} talking={typing} />
      <div className="dialog-body">
        <p className="dialog-speaker" aria-hidden="true">{speaker}{tag && <span className="dialog-tag"> · {tag}</span>}</p>
        <p
          ref={textRef}
          className="dialog-text"
          aria-hidden="true"
          style={{ minHeight: `${rows * 1.5}em` }}
        >
          {thinking ? <span className="dialog-thinking">…</span> : visible}
          {typing && <span className="dialog-caret">▌</span>}
        </p>
        {/* Lector de pantalla: la página se anuncia cuando está completa, no letra a letra. */}
        <p className="sr-only" aria-live="polite">{complete ? `${speaker}${tag ? `, ${tag}` : ''}: ${pageText}` : ''}</p>
        {waiting && (
          <div className="dialog-more" aria-hidden="true">
            <span className="dialog-more-row">
              <span className="dialog-hint">⏎ continuar</span>
              <span>▼</span>
            </span>
            {!reduced && (
              <span className="dialog-timer">
                <span className="dialog-timer-fill" style={{ width: `${barSteps * 100}%` }} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
