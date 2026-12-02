import { useEffect, useRef, useState } from 'react';

/**
 * Menú de elección estilo RPG: cursor ▶ en la opción activa.
 * Flechas (o ←/→) mueven, Inicio/Fin saltan, Enter o Espacio eligen, Esc cancela.
 * @param {{ options: { value: any, label: string, hint?: string }[], selected?: any,
 *           initialIndex?: number, onChoose: (value: any) => void, onCancel?: () => void,
 *           label: string, inline?: boolean, autoFocus?: boolean, className?: string }} props
 */
export default function ChoiceMenu({
  options,
  selected,
  initialIndex,
  onChoose,
  onCancel,
  label,
  inline = false,
  autoFocus = false,
  className = '',
}) {
  const selectedIndex = options.findIndex((o) => o.value === selected);
  const startIndex = Math.max(0, selectedIndex >= 0 ? selectedIndex : (initialIndex ?? 0));
  const [active, setActive] = useState(startIndex);
  const itemRefs = useRef([]);
  const count = options.length;
  const hasSelection = selected !== undefined;

  useEffect(() => {
    if (autoFocus) itemRefs.current[startIndex]?.focus();
    // Solo al montar: el foco entra en la opción inicial una vez (dependencias: solo autoFocus).
  }, [autoFocus]);

  const focusItem = (index) => {
    setActive(index);
    itemRefs.current[index]?.focus();
  };

  const onKeyDown = (e) => {
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        e.preventDefault();
        focusItem((active + 1) % count);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        e.preventDefault();
        focusItem((active - 1 + count) % count);
        break;
      case 'Home':
        e.preventDefault();
        focusItem(0);
        break;
      case 'End':
        e.preventDefault();
        focusItem(count - 1);
        break;
      case 'Escape':
        if (onCancel) {
          // Evita que Esc llegue al listener global (deseleccionar agente).
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
        break;
      default:
        break;
    }
  };

  return (
    <div
      role="menu"
      aria-label={label}
      className={`choice${inline ? ' is-inline' : ''} ${className}`.trim()}
      onKeyDown={onKeyDown}
    >
      {options.map((option, i) => {
        const isActive = i === active;
        return (
          <button
            key={String(option.value)}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            type="button"
            role={hasSelection ? 'menuitemradio' : 'menuitem'}
            aria-checked={hasSelection ? option.value === selected : undefined}
            tabIndex={isActive ? 0 : -1}
            className={`choice-item${isActive ? ' is-active' : ''}`}
            onFocus={() => setActive(i)}
            onClick={() => onChoose(option.value)}
          >
            <span className="choice-cursor" aria-hidden="true">▶</span>
            <span className="choice-label">{option.label}</span>
            {option.hint && <span className="choice-hint">{option.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}
