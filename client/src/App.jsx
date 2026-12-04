import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createState, applyEvent, applyEvents, applySnapshot, pruneStale } from './state/agentsStore.js';
import { connectWs } from './sources/wsSource.js';
import { simulateDay } from './sources/mockSource.js';
import { connectConsole } from './sources/consoleSource.js';
import { createConsoleMock } from './sources/consoleMock.js';
import { enqueueMode, cancelLastMode, consumeModeEcho, resolveHello } from './state/modeQueue.js';
import { startRenderer } from './canvas/renderer.js';
import { pickAgent } from './canvas/picking.js';
import { WIDTH, HEIGHT } from './canvas/office.js';
import { validateEvent, validateUsage, validatePlan } from './contract.js';
import { countStatuses } from './state/summary.js';
import { isSprintDone } from './state/history.js';
import { applyPlan, crossings } from './state/planStore.js';
import {
  initialConsoleState,
  reduceConsole,
  speechOf,
  answerSummary,
  planAnswerLabel,
  isConsoleMode,
} from './state/consoleStore.js';
import {
  createUsageState,
  applyUsage,
  applyUsageSnapshot,
  aggregate,
} from './state/usageStore.js';
import { estimateCost } from './state/pricing.js';
import {
  readCrtPref,
  writeCrtPref,
  readConsoleMode,
  writeConsoleMode,
  readConsoleOpen,
  writeConsoleOpen,
  readPanelTab,
  writePanelTab,
} from './state/prefs.js';
import Header from './components/Header.jsx';
import ConsoleDock from './components/console/ConsoleDock.jsx';
import DayProgress from './components/DayProgress.jsx';
import Stage from './components/Stage.jsx';
import { useCamera } from './components/useCamera.js';
import SummaryPanel from './components/SummaryPanel.jsx';
import AgentList from './components/AgentList.jsx';
import AgentDetail from './components/AgentDetail.jsx';
import ActivityLog from './components/ActivityLog.jsx';
import Toasts from './components/Toasts.jsx';
import PanelTabs from './components/PanelTabs.jsx';
import TokensPanel from './components/TokensPanel.jsx';
import PlanUsagePanel from './components/PlanUsagePanel.jsx';
import { NamesContext } from './components/NamesContext.js';

const MAX_LOG = 200;
const MAX_TOASTS = 4;
const PRUNE_EVERY_MS = 30_000;
const PLAN_LABEL = { fiveHour: 'Sesión de 5 h', sevenDay: 'Semanal' };

export default function App() {
  const [agents, setAgents] = useState(createState);
  const [usage, setUsage] = useState(createUsageState);
  const [panelTab, setPanelTab] = useState(readPanelTab);
  const [log, setLog] = useState([]);
  const [online, setOnline] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [scale, setScale] = useState(3);
  const [selectedId, setSelectedId] = useState(null);
  const [crt, setCrt] = useState(readCrtPref);
  const [toasts, setToasts] = useState([]);
  const [plan, setPlan] = useState(null);
  // Último plan aceptado: los avisos comparan contra él sin reconstruir manejadores.
  const planRef = useRef(null);
  // Avisos ya mostrados (`ventana|resetsAt|nivel`): una bajada y nueva subida en el mismo periodo no repite.
  const notifiedRef = useRef(new Set());
  // Plan real guardado al empezar una simulación; se restaura al terminarla.
  const realPlanRef = useRef(null);
  const [consoleState, dispatchConsole] = useReducer(
    reduceConsole,
    undefined,
    () => ({ ...initialConsoleState(), mode: readConsoleMode() }),
  );
  const [consoleOpen, setConsoleOpen] = useState(readConsoleOpen);
  const consoleRef = useRef(null);
  // Cambios de modo pedidos por esta pestaña y aún sin eco (cola FIFO). Cuando el eco vacía la cola, se persiste.
  const pendingModesRef = useRef([]);
  // Estado visible para los manejadores (sin reconstruirlos): decide si una acción local tiene sentido.
  const consoleStateRef = useRef(consoleState);
  consoleStateRef.current = consoleState;
  // getSpeech para startRenderer
  const speechRef = useRef({ text: null, turnEndAt: null });
  useEffect(() => {
    speechRef.current = speechOf(consoleState);
  }, [consoleState]);

  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  // Un agente desaparecido no debe dejar selección fantasma.
  const selected = selectedId !== null && agents.has(selectedId) ? selectedId : null;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const canvasRef = useRef(null);
  const screenRef = useRef(null);
  const stageRef = useRef(null);
  const camera = useCamera({ screenRef, canvasRef, scale });
  const cancelSimRef = useRef(null);
  const simulatingRef = useRef(false);
  simulatingRef.current = simulating;
  const logSeq = useRef(0);
  const toastSeq = useRef(0);
  const hoverFrame = useRef(0);
  const hoverPoint = useRef(null);
  // Posiciones de los agentes en el lienzo (agentId → { x, y, place }), rellenadas por el renderer cada frame.
  const positionsRef = useRef(new Map());

  const counts = useMemo(() => countStatuses(agents), [agents]);
  const agentEntries = useMemo(() => [...agents.entries()], [agents]);
  const selectedAgent = selected ? agents.get(selected) : null;

  const pushToast = useCallback((kind, title, text) => {
    setToasts((prev) => [
      ...prev,
      { id: toastSeq.current++, kind, title, text },
    ].slice(-MAX_TOASTS));
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Valida y aplica un plan. Con `notify`, los cruces de 80 % / 100 % avisan con un toast.
  const acceptPlan = useCallback((raw, notify) => {
    const result = validatePlan(raw);
    if (!result.ok) return;
    const prev = planRef.current;
    const next = applyPlan(prev, result.plan);
    if (next === prev) return;
    planRef.current = next;
    setPlan(next);
    if (!notify) return;
    for (const c of crossings(prev, next)) {
      const key = `${c.window}|${next[c.window]?.resetsAt}|${c.level}`;
      if (notifiedRef.current.has(key)) continue;
      notifiedRef.current.add(key);
      const label = PLAN_LABEL[c.window];
      if (c.level === 'over') pushToast('plan', 'Límite alcanzado', label);
      else pushToast('plan', 'Plan al 80 %', label);
    }
  }, [pushToast]);

  const ingest = useCallback((event, source) => {
    const result = validateEvent(event);
    if (!result.ok) return;
    const ev = result.event;
    setAgents((prev) => applyEvent(prev, ev));
    setLog((prev) => [
      { id: logSeq.current++, source, ...ev },
      ...prev,
    ].slice(0, MAX_LOG));
    if (ev.status === 'error') {
      pushToast('error', `Error en ${ev.agentId}`, ev.task || 'Sin descripción');
    }
  }, [pushToast]);

  const ingestUsage = useCallback((record) => {
    const result = validateUsage(record);
    if (!result.ok) return;
    setUsage((prev) => applyUsage(prev, result.record));
  }, []);

  // WebSocket hacia el puente de telemetría.
  useEffect(
    () =>
      connectWs({
        onEvent: (ev) => ingest(ev, 'ws'),
        // El snapshot del servidor es la verdad; con una simulación local en curso se fusiona.
        onSnapshot: (list, usageList, snapPlan) => {
          setAgents((prev) => (
            simulatingRef.current ? applyEvents(prev, list) : applySnapshot(prev, list)
          ));
          setUsage((prev) => (
            simulatingRef.current
              ? usageList.reduce((acc, rec) => applyUsage(acc, rec), prev)
              : applyUsageSnapshot(prev, usageList)
          ));
          // Un plan que llega en el snapshot no avisa: solo los cambios en vivo notifican.
          if (snapPlan) acceptPlan(snapPlan, false);
        },
        onUsage: ingestUsage,
        onPlan: (p) => acceptPlan(p, true),
        onStatus: setOnline,
      }),
    [ingest, ingestUsage, acceptPlan],
  );

  // Bucle de render del canvas (lee selección para resaltar al agente).
  useEffect(
    () => startRenderer(
      canvasRef.current,
      () => agentsRef.current,
      () => scaleRef.current,
      () => selectedRef.current,
      { positions: positionsRef.current, getSpeech: () => speechRef.current },
    ),
    [],
  );

  // Escalado entero que cabe en el área disponible, descontando el marco CRT (--bezel-chrome).
  useEffect(() => {
    const stage = stageRef.current;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const chrome = parseFloat(getComputedStyle(stage).getPropertyValue('--bezel-chrome')) || 0;
      setScale(Math.max(1, Math.floor(Math.min((width - chrome) / WIDTH, (height - chrome) / HEIGHT))));
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // Esc deselecciona.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Poda periódica de agentes obsoletos (ids por instancia). Updater funcional: sin carreras con eventos.
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      setAgents((prev) => pruneStale(prev, now));
    }, PRUNE_EVERY_MS);
    return () => clearInterval(id);
  }, []);

  // Si el agente seleccionado ya no existe (poda o snapshot), se deselecciona.
  useEffect(() => {
    if (selectedId !== null && !agents.has(selectedId)) setSelectedId(null);
  }, [agents, selectedId]);

  // Cancela el frame pendiente de hover al desmontar.
  useEffect(() => () => cancelAnimationFrame(hoverFrame.current), []);

  // "¡Sprint cerrado!" solo en la transición a todos-done.
  const sprintDone = useMemo(() => isSprintDone(agents), [agents]);
  const prevSprintDone = useRef(false);
  useEffect(() => {
    if (sprintDone && !prevSprintDone.current) {
      pushToast('sprint', '¡Sprint cerrado!', `${counts.total} agentes han terminado.`);
    }
    prevSprintDone.current = sprintDone;
  }, [sprintDone, counts.total, pushToast]);

  // Persistir el overlay CRT.
  useEffect(() => writeCrtPref(crt), [crt]);

  // Persistir la pestaña del panel lateral.
  useEffect(() => writePanelTab(panelTab), [panelTab]);

  // Consumo de tokens agregado; solo se recalcula cuando cambia el estado de uso.
  const usageSummary = useMemo(() => aggregate(usage, estimateCost), [usage]);

  useEffect(() => () => cancelSimRef.current?.(), []);

  // Al acabar la simulación vuelve el plan real (o ninguno): el del mock es inventado.
  const restoreRealPlan = useCallback(() => {
    planRef.current = realPlanRef.current;
    setPlan(realPlanRef.current);
  }, []);

  const toggleSimulation = useCallback(() => {
    if (simulating) {
      cancelSimRef.current?.();
      cancelSimRef.current = null;
      setSimulating(false);
      restoreRealPlan();
      return;
    }
    realPlanRef.current = planRef.current;
    planRef.current = null;
    setSimulating(true);
    cancelSimRef.current = simulateDay({
      speed: 1,
      onEvent: (ev) => ingest(ev, 'mock'),
      onUsage: ingestUsage,
      onPlan: (p) => acceptPlan(p, true),
      onEnd: () => {
        cancelSimRef.current = null;
        setSimulating(false);
        restoreRealPlan();
      },
    });
  }, [simulating, ingest, ingestUsage, acceptPlan, restoreRealPlan]);

  const toggleCrt = useCallback(() => setCrt((v) => !v), []);
  const selectAgent = useCallback((id) => setSelectedId(id), []);
  const clearSelection = useCallback(() => setSelectedId(null), []);

  // Consola: con simulación el origen es el mock; en vivo, el WebSocket /console. Al cambiar, se empieza de cero.
  useEffect(() => {
    dispatchConsole({ type: '@reset', mode: readConsoleMode() });
    const handlers = {
      onMessage: (msg) => {
        // El eco `mode` es la fuente de verdad (también llega tras un fallo, con el modo real).
        // Solo persiste cuando vacía la cola de cambios pedidos por esta pestaña.
        let syncPref = true;
        if (msg.type === 'mode') {
          const r = consumeModeEcho(pendingModesRef.current, msg.mode);
          pendingModesRef.current = r.queue;
          if (r.persist !== null) writeConsoleMode(r.persist);
        } else if (msg.type === 'hello') {
          // Un cambio pendiente cuando se cortó la conexión: el modo del hello manda y no se reenvía la preferencia.
          const r = resolveHello(pendingModesRef.current, msg.mode);
          pendingModesRef.current = r.queue;
          if (r.persist !== null) writeConsoleMode(r.persist);
          syncPref = r.syncPref;
        }
        dispatchConsole(msg);
        // La preferencia de modo guardada manda sobre el modo con el que arranca el servidor.
        // Un cliente en solo lectura no cambia el modo del servidor.
        if (msg.type === 'hello' && syncPref && msg.enabled === true && msg.role !== 'readonly'
          && msg.mode !== readConsoleMode()) {
          consoleRef.current?.send({ type: 'mode', mode: readConsoleMode() });
        }
      },
      onStatus: (connected) => dispatchConsole({ type: '@status', connected }),
    };
    const source = simulating
      ? createConsoleMock({ ...handlers, mode: readConsoleMode() })
      : connectConsole(handlers);
    consoleRef.current = source;
    return () => {
      source.close();
      if (consoleRef.current === source) consoleRef.current = null;
    };
  }, [simulating]);

  useEffect(() => writeConsoleOpen(consoleOpen), [consoleOpen]);

  const toggleConsoleOpen = useCallback(() => setConsoleOpen((v) => !v), []);

  // Prompt optimista: se añade antes de enviar y se retira si el envío falla.
  const sendPrompt = useCallback((text) => {
    const current = consoleStateRef.current;
    if (current.role === 'readonly' || current.busy || !current.connected || current.enabled !== true) return false;
    dispatchConsole({ type: '@prompt', text });
    if (!consoleRef.current?.send({ type: 'prompt', text })) {
      dispatchConsole({ type: '@promptFailed' });
      return false;
    }
    return true;
  }, []);

  const interruptConsole = useCallback(() => {
    if (consoleStateRef.current.role === 'readonly') return;
    consoleRef.current?.send({ type: 'interrupt' });
  }, []);

  const setConsoleMode = useCallback((mode) => {
    if (consoleStateRef.current.role === 'readonly' || !isConsoleMode(mode)) return;
    // Encolado antes de enviar: un eco síncrono (mock) debe encontrarlo ya en la cola.
    pendingModesRef.current = enqueueMode(pendingModesRef.current, mode);
    dispatchConsole({ type: '@mode', mode });
    if (!consoleRef.current?.send({ type: 'mode', mode })) {
      pendingModesRef.current = cancelLastMode(pendingModesRef.current);
      dispatchConsole({ type: '@modeFailed' });
    }
  }, []);

  const answerPermission = useCallback((id, allow) => {
    if (consoleStateRef.current.role === 'readonly') return;
    consoleRef.current?.send({ type: 'permission', id, allow });
    dispatchConsole({ type: '@answer', id, allow });
  }, []);

  // Peticiones de pregunta y plan: el progreso local va al store; la respuesta final se envía una vez.
  const updateAsk = useCallback((ask) => dispatchConsole({ type: '@askUpdate', ask }), []);

  const answerQuestion = useCallback((id, answers) => {
    if (consoleStateRef.current.role === 'readonly') return;
    consoleRef.current?.send({ type: 'answer', id, answers });
    dispatchConsole({ type: '@askDone', id, answer: answerSummary(answers) });
  }, []);

  // Cancelar una pregunta se envía como denegación del permiso (allow:false).
  const cancelQuestion = useCallback((id) => {
    if (consoleStateRef.current.role === 'readonly') return;
    consoleRef.current?.send({ type: 'permission', id, allow: false });
    dispatchConsole({ type: '@askDone', id, answer: 'cancelada' });
  }, []);

  const decidePlan = useCallback((id, approve, mode, feedback) => {
    if (consoleStateRef.current.role === 'readonly') return;
    const msg = { type: 'planDecision', id, approve };
    if (approve && mode) msg.mode = mode;
    if (!approve && feedback) msg.feedback = feedback;
    const modeChosen = approve && isConsoleMode(mode);
    if (modeChosen) {
      // El modo elegido al aprobar queda pendiente hasta el eco del servidor (que es quien lo persiste).
      pendingModesRef.current = enqueueMode(pendingModesRef.current, mode);
      dispatchConsole({ type: '@mode', mode });
    }
    const sent = consoleRef.current?.send(msg) === true;
    if (modeChosen && !sent) {
      pendingModesRef.current = cancelLastMode(pendingModesRef.current);
      dispatchConsole({ type: '@modeFailed' });
    }
    dispatchConsole({ type: '@askDone', id, answer: planAnswerLabel(approve, mode, feedback) });
  }, []);

  const dismissOffer = useCallback(() => dispatchConsole({ type: '@offerDone' }), []);

  const compactConsole = useCallback(() => {
    const current = consoleStateRef.current;
    if (current.role === 'readonly' || current.busy || !current.connected || current.enabled !== true) return;
    if (consoleRef.current?.send({ type: 'compact' })) dispatchConsole({ type: '@compactSent' });
  }, []);

  const nextBeat = useCallback(() => dispatchConsole({ type: '@advanceBeat' }), []);
  const skipBeats = useCallback(() => dispatchConsole({ type: '@skipToLast' }), []);

  const resetConsole = useCallback(() => {
    if (consoleStateRef.current.role === 'readonly') return;
    consoleRef.current?.send({ type: 'reset' });
    dispatchConsole({ type: '@clear' });
  }, []);

  // Clic: tras un paneo (arrastre) el click no cuenta como selección.
  const handleCanvasClick = useCallback((e) => {
    if (camera.consumeDrag()) return;
    const { x, y } = camera.toLogical(e.clientX, e.clientY);
    setSelectedId(pickAgent(agentsRef.current, x, y, scaleRef.current, positionsRef.current));
  }, [camera]);

  // Doble clic sobre un agente: acerca a 3× centrado en su posición.
  const handleCanvasDoubleClick = useCallback((e) => {
    const { x, y } = camera.toLogical(e.clientX, e.clientY);
    const id = pickAgent(agentsRef.current, x, y, scaleRef.current, positionsRef.current);
    if (!id) return;
    const p = positionsRef.current.get(id);
    if (p) camera.focus(p.x, p.y, 3);
  }, [camera]);

  // Hover: pickAgent a lo sumo una vez por frame; el cursor se cambia sin re-render de React.
  // Cursor vacío (inline) = el CSS decide (grab/default según el zoom).
  const handleCanvasMove = useCallback((e) => {
    hoverPoint.current = { x: e.clientX, y: e.clientY };
    if (hoverFrame.current) return;
    hoverFrame.current = requestAnimationFrame(() => {
      hoverFrame.current = 0;
      const canvas = canvasRef.current;
      const pt = hoverPoint.current;
      if (!canvas || !pt) return;
      const { x, y } = camera.toLogical(pt.x, pt.y);
      const hit = pickAgent(agentsRef.current, x, y, scaleRef.current, positionsRef.current);
      canvas.style.cursor = hit ? 'pointer' : '';
    });
  }, [camera]);

  const handleCanvasLeave = useCallback(() => {
    cancelAnimationFrame(hoverFrame.current);
    hoverFrame.current = 0;
    if (canvasRef.current) canvasRef.current.style.cursor = '';
  }, []);

  return (
    <NamesContext.Provider value={agents}>
      <div className="app">
        <Header
          counts={counts}
          online={online}
          simulating={simulating}
          crt={crt}
          onToggleSimulation={toggleSimulation}
          onToggleCrt={toggleCrt}
        />
        <DayProgress done={counts.done} total={counts.total} />

        <main className="layout">
          <Stage
            stageRef={stageRef}
            canvasRef={canvasRef}
            screenRef={screenRef}
            width={WIDTH * scale}
            height={HEIGHT * scale}
            crt={crt}
            zoom={camera.zoom}
            onZoomIn={camera.zoomIn}
            onZoomOut={camera.zoomOut}
            onZoomReset={camera.reset}
            onClick={handleCanvasClick}
            onDoubleClick={handleCanvasDoubleClick}
            onMouseMove={handleCanvasMove}
            onMouseLeave={handleCanvasLeave}
          />

          <aside className="panel">
            <PanelTabs
              value={panelTab}
              onChange={setPanelTab}
              tabs={[
                {
                  id: 'office',
                  label: 'Oficina',
                  content: (
                    <>
                      <SummaryPanel agents={agents} log={log} />
                      <AgentList entries={agentEntries} selectedId={selected} onSelect={selectAgent} />
                      {selectedAgent && (
                        <AgentDetail
                          agentId={selected}
                          agent={selectedAgent}
                          log={log}
                          onClose={clearSelection}
                        />
                      )}
                      <ActivityLog log={log} />
                    </>
                  ),
                },
                {
                  id: 'tokens',
                  label: 'Tokens',
                  content: <TokensPanel summary={usageSummary} />,
                },
                { id: 'plan', label: 'Uso', content: <PlanUsagePanel plan={plan} /> },
              ]}
            />
          </aside>
        </main>

        <ConsoleDock
          state={consoleState}
          open={consoleOpen}
          onToggleOpen={toggleConsoleOpen}
          onSend={sendPrompt}
          onInterrupt={interruptConsole}
          onMode={setConsoleMode}
          onPermission={answerPermission}
          onReset={resetConsole}
          onCompact={compactConsole}
          onDismissOffer={dismissOffer}
          onUpdateAsk={updateAsk}
          onAnswerQuestion={answerQuestion}
          onCancelQuestion={cancelQuestion}
          onPlanDecision={decidePlan}
          onNextBeat={nextBeat}
          onSkipBeats={skipBeats}
        />

        <Toasts toasts={toasts} onDismiss={dismissToast} />
      </div>
    </NamesContext.Provider>
  );
}
