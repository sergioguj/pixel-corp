import { useEffect, useRef } from 'react';

const WHO = { claude: 'CLAUDE', user: 'TÚ', system: 'SISTEMA' };

function answerLabel(answer) {
  if (answer === null) return 'pendiente';
  return answer ? '→ permitido' : '→ denegado';
}

function MessageLine({ message: m }) {
  if (m.kind === 'tool') return <span className="msg-tool">▸ {m.text}</span>;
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
      <span className="msg-text">{m.text}</span>
    </>
  );
}

/** Historial completo de la conversación (solo con la consola ampliada). Sigue al último mensaje. */
export default function ConsoleLog({ messages }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <ol className="console-log" ref={ref} aria-label="Historial de la conversación">
      {messages.length === 0 && <li className="console-log-empty">Sin mensajes todavía.</li>}
      {messages.map((m) => (
        <li key={m.id} className={`log-msg kind-${m.kind}`}>
          <MessageLine message={m} />
        </li>
      ))}
    </ol>
  );
}
