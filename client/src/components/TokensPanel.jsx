import { memo } from 'react';
import PanelWindow from './PanelWindow.jsx';
import AgentName from './AgentName.jsx';
import { DEPARTMENT_THEME } from '../canvas/palette.js';
import { formatTokens, formatCost } from '../state/usageFormat.js';

/** Ventana de consumo: KPIs, barras por departamento y lista por agente. `summary` es el resultado de aggregate(). */
function TokensPanel({ summary }) {
  const { total, byDepartment, byAgent } = summary;
  const maxDeptTokens = byDepartment.reduce((max, d) => Math.max(max, d.tokens), 0);
  const costText = (cost, partial) => `${formatCost(cost)}${partial ? ' *' : ''}`;

  return (
    <PanelWindow title="Tokens" label="Consumo de tokens" className="tokens-win">
      {byAgent.length === 0 ? (
        <p className="empty">Sin datos de consumo todavía</p>
      ) : (
        <>
          <dl className="tokens-kpis">
            <div className="tokens-kpi">
              <dt>Total</dt>
              <dd>{formatTokens(total.tokens)}</dd>
            </div>
            <div className="tokens-kpi">
              <dt>Coste est.</dt>
              <dd>{costText(total.cost, total.costPartial)}</dd>
            </div>
          </dl>
          <dl className="tokens-split">
            <div><dt>Entrada</dt><dd>{formatTokens(total.input)}</dd></div>
            <div><dt>Salida</dt><dd>{formatTokens(total.output)}</dd></div>
            <div><dt>Caché</dt><dd>{formatTokens(total.cacheRead + total.cacheWrite)}</dd></div>
          </dl>

          <section className="tokens-section">
            <h3 className="tokens-title">Por departamento</h3>
            <ul className="tokens-depts">
              {byDepartment.map((d) => (
                <li key={d.department} className={`tokens-dept dept-${d.department}`}>
                  <div className="tokens-row">
                    <span className="tokens-name">{DEPARTMENT_THEME[d.department]?.label ?? d.department}</span>
                    <span className="tokens-figure">
                      {formatTokens(d.tokens)} · {costText(d.cost, d.costPartial)}
                    </span>
                  </div>
                  <div className="tokens-bar" aria-hidden="true">
                    <span style={{ width: `${maxDeptTokens ? (d.tokens / maxDeptTokens) * 100 : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="tokens-section">
            <h3 className="tokens-title">Por agente</h3>
            <ul className="tokens-agents">
              {byAgent.map((a) => (
                <li key={a.agentId} className={`tokens-agent dept-${a.department}`}>
                  <div className="tokens-row">
                    <AgentName agentId={a.agentId} />
                    <span className="tokens-figure">{formatTokens(a.tokens)}</span>
                  </div>
                  <div className="tokens-meta">
                    <span>{costText(a.cost, a.costPartial)}</span>
                    <span title={a.models.join(', ')}>{a.models.join(', ')}</span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <p className="tokens-note">
        Coste estimado según precios de la API; no refleja planes de suscripción.
        {total.costPartial && ' * Algún modelo no tiene precio: el coste es parcial.'}
      </p>
    </PanelWindow>
  );
}

export default memo(TokensPanel);
