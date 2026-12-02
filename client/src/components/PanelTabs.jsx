import { useId, useRef } from 'react';

/**
 * Pestañas del panel lateral (patrón WAI-ARIA). Todos los paneles siguen montados: el inactivo
 * va con `hidden`, así no se pierde su estado (selecciones, scroll de la lista de agentes).
 * Teclado: ←/→ cambian de pestaña (con vuelta), Home/End van a la primera y a la última.
 * @param {{ tabs: { id: string, label: string, content: import('react').ReactNode }[],
 *           value: string, onChange: (id: string) => void, label?: string }} props
 */
export default function PanelTabs({ tabs, value, onChange, label = 'Vista del panel' }) {
  const baseId = useId();
  const buttons = useRef([]);

  const onKeyDown = (e, index) => {
    let next;
    switch (e.key) {
      case 'ArrowRight': next = (index + 1) % tabs.length; break;
      case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }
    e.preventDefault();
    onChange(tabs[next].id);
    buttons.current[next]?.focus();
  };

  return (
    <div className="panel-tabs">
      <div role="tablist" aria-label={label} className="panel-tablist">
        {tabs.map((tab, i) => {
          const selected = tab.id === value;
          return (
            <button
              key={tab.id}
              ref={(el) => { buttons.current[i] = el; }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className="panel-tab"
              onClick={() => onChange(tab.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${baseId}-panel-${tab.id}`}
          aria-labelledby={`${baseId}-tab-${tab.id}`}
          hidden={tab.id !== value}
          tabIndex={0}
          className="panel-tabpanel"
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
