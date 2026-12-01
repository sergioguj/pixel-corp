/** Ventana estilo pixel del panel: barra de título, acciones opcionales y cuerpo. */
export default function PanelWindow({ title, label, className = '', actions = null, children }) {
  return (
    <section className={`win ${className}`.trim()} aria-label={label ?? title}>
      <header className="win-title">
        <span className="win-title-text">{title}</span>
        {actions}
      </header>
      <div className="win-body">{children}</div>
    </section>
  );
}
