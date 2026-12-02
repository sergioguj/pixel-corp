import { useEffect, useRef } from 'react';
import { splitCodeBlocks } from '../../state/consoleStore.js';

const WHO = { claude: 'CLAUDE', user: 'TÚ', system: 'SISTEMA' };

function answerLabel(answer) {
  if (answer === null) return 'pendiente';
  if (typeof answer === 'string') return `→ ${answer}`;
  return answer ? '→ permitido' : '→ denegado';
}

/** Texto original con bloques de código en <pre> monoespaciado. */
function RichText({ text, streaming }) {
  return (
    <span className="msg-text">
      {splitCodeBlocks(text).map((part, i) => (part.type === 'code'
        ? <pre key={i} className="msg-code" data-lang={part.lang || undefined}>{part.text}</pre>
        : <span key={i} className="msg-para">{part.text}</span>))}
      {streaming && <span className="dialog-caret">▌</span>}
    </span>
  );
}

function MessageLine({ message: m }) {
  if (m.kind === 'tool') return <span className="msg-tool">▸ {m.text}</span>;
  if (m.kind === 'plan') {
    return (
      <>
        <span className="msg-plan-head">▤ Plan propuesto</span>{' '}
        <RichText text={m.text} streaming={false} />{' '}
        <em className="msg-answer">{answerLabel(m.answer)}</em>
      </>
    );
  }
  if (m.kind === 'ask') {
    return (
      <span className="msg-ask">
        ? {m.text} <em>{answerLabel(m.answer)}</em>
      </span>
    );
  }
  return (
    <>
      <span className={`who who-${m.role}`}>{WHO[m.role] ?? 'SISTEMA'}</span>{' '}
      <RichText text={m.text} streaming={m.streaming === true} />
    </>
  );
}

/** Un beat abierto sin texto todavía no es historial visible. */
const isHidden = (m) => m.kind === 'say' && m.streaming === true && String(m.text ?? '').trim() === '';

/** Historial completo de la conversación (solo con la consola ampliada). Sigue al último mensaje. */
export default function ConsoleLog({ messages }) {
  const ref = useRef(null);
  const visible = messages.filter((m) => !isHidden(m));

  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <ol className="console-log" ref={ref} aria-label="Historial de la conversación">
      {visible.length === 0 && <li className="console-log-empty">Sin mensajes todavía.</li>}
      {visible.map((m) => (
        <li key={m.id} className={`log-msg kind-${m.kind}`}>
          <MessageLine message={m} />
        </li>
      ))}
    </ol>
  );
}
