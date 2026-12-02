import { useEffect, useMemo, useRef, useState } from 'react';
import Portrait from './Portrait.jsx';
import { paginate } from '../../state/consoleStore.js';
import { prefersReducedMotion } from './motion.js';

/** Milisegundos por carácter de la máquina de escribir. */
export const CHAR_MS = 22;
/** Ancho aproximado de un carácter de la fuente de 14 px, con margen para no desbordar. */
const CHAR_PX = 9;

/**
 * Cuadro de diálogo: doble borde, retrato, máquina de escribir y paginación.
 * Clic, Enter o Espacio saltan el texto o pasan de página. El ▼ indica que hay más página.
 * `onDone` se llama cuando la última página está completa (para mostrar opciones después).
 */
export default function DialogBox({ text, speaker, role = 'claude', rows = 2, onDone }) {
  const textRef = useRef(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const [cols, setCols] = useState(40);
  const [view, setView] = useState({ text, page: 0, shown: 0 });
  // Si el texto cambia sin remontar, la vista vuelve a empezar desde cero.
  const cur = view.text === text ? view : { text, page: 0, shown: 0 };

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
  const page = Math.min(cur.page, pages.length - 1);
  const pageText = pages[page];
  const reduced = prefersReducedMotion();
  const typing = !reduced && cur.shown < pageText.length;
  const last = page >= pages.length - 1;
  const done = !typing && last;

  useEffect(() => {
    if (!typing) return undefined;
    const id = setTimeout(
      () => setView((v) => (v.text === text ? { ...v, shown: v.shown + 1 } : v)),
      CHAR_MS,
    );
    return () => clearTimeout(id);
  }, [typing, cur.shown, text]);

  useEffect(() => {
    if (done) doneRef.current?.();
  }, [done]);

  const advance = () => {
    if (typing) {
      setView({ text, page, shown: pageText.length });
      return;
    }
    if (!last) setView({ text, page: page + 1, shown: 0 });
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      advance();
    }
  };

  const visible = typing ? pageText.slice(0, cur.shown) : pageText;

  return (
    <div
      className={`dialog is-${role}`}
      role="group"
      aria-label={`Diálogo de ${speaker}`}
      tabIndex={0}
      onClick={advance}
      onKeyDown={onKeyDown}
    >
      <Portrait variant={role === 'user' ? 'user' : 'claude'} talking={typing} />
      <div className="dialog-body">
        <p className="dialog-speaker" aria-hidden="true">{speaker}</p>
        <p
          ref={textRef}
          className="dialog-text"
          aria-hidden="true"
          style={{ minHeight: `${rows * 1.5}em` }}
        >
          {visible}
          {typing && <span className="dialog-caret">▌</span>}
        </p>
        {/* Lector de pantalla: la página completa se anuncia de una vez, no letra a letra. */}
        <p className="sr-only" aria-live="polite">{speaker}: {pageText}</p>
        {!typing && !last && <span className="dialog-more" aria-hidden="true">▼</span>}
      </div>
    </div>
  );
}
