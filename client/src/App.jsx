import { useCallback, useEffect, useRef, useState } from 'react';
import { createState, applyEvent, applyEvents } from './state/agentsStore.js';
import { connectWs } from './sources/wsSource.js';
import { simulateDay } from './sources/mockSource.js';
import { startRenderer } from './canvas/renderer.js';
import { WIDTH, HEIGHT } from './canvas/office.js';
import { validateEvent } from './contract.js';
import SummaryPanel from './components/SummaryPanel.jsx';

const MAX_LOG = 200;
const STATUS_LABEL = {
  idle: 'idle', working: 'working', reviewing: 'reviewing', done: 'done', error: 'error',
};

const formatTime = (ts) => new Date(ts).toLocaleTimeString('es-ES', { hour12: false });

export default function App() {
  const [agents, setAgents] = useState(createState);
  const [log, setLog] = useState([]);
  const [online, setOnline] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [scale, setScale] = useState(3);

  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const cancelSimRef = useRef(null);
  const logSeq = useRef(0);

  const ingest = useCallback((event, source) => {
    const result = validateEvent(event);
    if (!result.ok) return;
    setAgents((prev) => applyEvent(prev, result.event));
    setLog((prev) => [
      { id: logSeq.current++, source, ...result.event },
      ...prev,
    ].slice(0, MAX_LOG));
  }, []);

  // WebSocket hacia el puente de telemetría.
  useEffect(
    () =>
      connectWs({
        onEvent: (ev) => ingest(ev, 'ws'),
        onSnapshot: (list) => setAgents((prev) => applyEvents(prev, list)),
        onStatus: setOnline,
      }),
    [ingest],
  );

  // Bucle de render del canvas.
  useEffect(
    () => startRenderer(canvasRef.current, () => agentsRef.current, () => scaleRef.current),
    [],
  );

  // Escalado entero que cabe en el área disponible.
  useEffect(() => {
    const stage = stageRef.current;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setScale(Math.max(1, Math.floor(Math.min(width / WIDTH, height / HEIGHT))));
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  useEffect(() => () => cancelSimRef.current?.(), []);

  const toggleSimulation = () => {
    if (simulating) {
      cancelSimRef.current?.();
      cancelSimRef.current = null;
      setSimulating(false);
      return;
    }
    setSimulating(true);
    cancelSimRef.current = simulateDay({
      speed: 1,
      onEvent: (ev) => ingest(ev, 'mock'),
      onEnd: () => {
        cancelSimRef.current = null;
        setSimulating(false);
      },
    });
  };

  const agentList = [...agents.entries()];

  return (
    <div className="app">
      <header className="topbar">
        <h1>PIXEL CORP</h1>
        <button type="button" className="btn" onClick={toggleSimulation}>
          {simulating ? 'Detener simulación' : 'Simular jornada'}
        </button>
        <span className={`ws ${online ? 'online' : 'offline'}`}>
          <span className="dot" /> WS {online ? 'online' : 'offline'}
        </span>
      </header>

      <main className="layout">
        <section className="stage" ref={stageRef}>
          <canvas
            ref={canvasRef}
            className="office"
            style={{ width: WIDTH * scale, height: HEIGHT * scale }}
          />
        </section>

        <aside className="panel">
          <SummaryPanel agents={agents} log={log} />

          <h2>Agentes ({agentList.length})</h2>
          <ul className="agents">
            {agentList.length === 0 && <li className="empty">Sin agentes todavía</li>}
            {agentList.map(([id, a]) => (
              <li key={id} className={`agent dept-${a.department}`}>
                <span className="agent-id">{id}</span>
                <span className={`badge status-${a.status}`}>{STATUS_LABEL[a.status]}</span>
                <span className="agent-task">{a.task}</span>
              </li>
            ))}
          </ul>

          <h2>Log</h2>
          <ol className="log">
            {log.length === 0 && <li className="empty">Esperando eventos…</li>}
            {log.map((e) => (
              <li key={e.id}>
                <span className="log-time">{formatTime(e.timestamp)}</span>
                <span className={`log-src src-${e.source}`}>{e.source}</span>
                <span className={`dept-text dept-${e.department}`}>{e.agentId}</span>
                <span className={`status-text status-${e.status}`}>{e.status}</span>
                <span className="log-task">{e.task}</span>
              </li>
            ))}
          </ol>
        </aside>
      </main>
    </div>
  );
}
