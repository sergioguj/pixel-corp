import { memo } from 'react';
import PixelLogo from './PixelLogo.jsx';
import AnimatedCount from './AnimatedCount.jsx';
import Clock from './Clock.jsx';

function Header({ counts, online, simulating, crt, onToggleSimulation, onToggleCrt }) {
  return (
    <header className="topbar">
      <div className="brand">
        <PixelLogo />
        <h1>PIXEL CORP</h1>
      </div>

      <dl className="kpis" aria-label="Indicadores">
        <div className="kpi kpi-active">
          <dt>Activos</dt>
          <dd><AnimatedCount value={counts.working + counts.reviewing} /></dd>
        </div>
        <div className="kpi kpi-done">
          <dt>Completadas</dt>
          <dd><AnimatedCount value={counts.done} /></dd>
        </div>
        <div className="kpi kpi-error">
          <dt>Errores</dt>
          <dd><AnimatedCount value={counts.error} /></dd>
        </div>
      </dl>

      <div className="topbar-tools">
        <Clock />
        <span className={`ws ${online ? 'online' : 'offline'}`}>
          <span className="ws-dot" aria-hidden="true" /> WS {online ? 'online' : 'offline'}
        </span>
        <button
          type="button"
          className="btn toggle"
          aria-pressed={crt}
          onClick={onToggleCrt}
        >
          CRT {crt ? 'on' : 'off'}
        </button>
        <button type="button" className="btn" onClick={onToggleSimulation}>
          {simulating ? 'Detener simulación' : 'Simular jornada'}
        </button>
      </div>
    </header>
  );
}

export default memo(Header);
