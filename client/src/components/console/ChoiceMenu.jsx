import { useEffect, useRef, useState } from 'react';
import { activationGate, blocksKeyUp, blocksKeyboardClick } from './choiceGate.js';

/**
 * Menú de elección estilo RPG: cursor ▶ en la opción activa.
 * Flechas (o ←/→) mueven, Inicio/Fin saltan, Enter o Espacio eligen, Esc cancela.
 * Multiselección (`multi`): Espacio marca/desmarca [x] (`onToggle`), Enter confirma (`onConfirm`);
 * una opción con `other: true` se elige con Enter (`onChoose`), no se marca.
 * @param {{ options: { value: any, label: string, hint?: string, other?: boolean }[], selected?: any,
 *           initialIndex?: number, onChoose: (value: any) => void, onCancel?: () => void,
 *           multi?: boolean, checked?: any[], onToggle?: (value: any) => void, onConfirm?: () => void,
 *           label: string, inline?: boolean, autoFocus?: boolean, className?: string }} props
 */
export default function ChoiceMenu({
  options,
  selected,
  initialIndex,
  onChoose,
  onCancel,
  multi = false,
  checked = [],
  onToggle,
  onConfirm,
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
  // Desarmado hasta una pulsación nueva o un keyup tras montar: una tecla que ya estaba pulsada no elige.
  const armedRef = useRef(false);

  useEffect(() => {
    if (autoFocus) itemRefs.current[startIndex]?.focus();
    // Solo al montar: el foco entra en la opción inicial una vez (dependencias: solo autoFocus).
  }, [autoFocus]);

  // Cualquier keyup tras montar arma el menú (también si el foco no está dentro del menú).
  useEffect(() => {
    const arm = () => {
      armedRef.current = true;
    };
    window.addEventListener('keyup', arm);
    return () => window.removeEventListener('keyup', arm);
  }, []);

  const focusItem = (index) => {
    setActive(index);
    itemRefs.current[index]?.focus();
  };

  const onKeyUp = (e) => {
    // Va antes que el listener de window (burbujeo): el keyup de una tecla antigua no dispara el clic.
    if (blocksKeyUp({ key: e.key, armed: armedRef.current })) e.preventDefault();
  };

  const onKeyDown = (e) => {
    const gate = activationGate({ key: e.key, repeat: e.repeat, armed: armedRef.current });
    if (gate.arm) armedRef.current = true;
    if (!gate.pass) {
      // Repetición de Enter/Espacio: no elige, no marca y no genera clic nativo.
      e.preventDefault();
      return;
    }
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
      case ' ':
        if (!multi) break;
        e.preventDefault();
        if (!options[active].other) onToggle?.(options[active].value);
        break;
      case 'Enter':
        if (!multi) break;
        e.preventDefault();
        if (options[active].other) onChoose(options[active].value);
        else onConfirm?.();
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

  // Con ratón, en multiselección el clic marca. Las pulsaciones de teclado (detail 0) las gestiona onKeyDown.
  const onItemClick = (option, e) => {
    if (blocksKeyboardClick({ detail: e.detail, armed: armedRef.current })) return;
    if (!multi) {
      onChoose(option.value);
      return;
    }
    if (e.detail === 0) return;
    if (option.other) onChoose(option.value);
    else onToggle?.(option.value);
  };

  return (
    <div
      role="menu"
      aria-label={label}
      className={`choice${inline ? ' is-inline' : ''} ${className}`.trim()}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      {options.map((option, i) => {
        const isActive = i === active;
        const isChecked = multi && checked.includes(option.value);
        let role = 'menuitem';
        if (multi) role = 'menuitemcheckbox';
        else if (hasSelection) role = 'menuitemradio';
        const ariaChecked = multi ? isChecked : hasSelection ? option.value === selected : undefined;
        return (
          <button
            key={String(option.value)}
            ref={(el) => {
              itemRefs.current[i] = el;
            }}
            type="button"
            role={role}
            aria-checked={ariaChecked}
            tabIndex={isActive ? 0 : -1}
            className={`choice-item${isActive ? ' is-active' : ''}`}
            onFocus={() => setActive(i)}
            onClick={(e) => onItemClick(option, e)}
          >
            <span className="choice-cursor" aria-hidden="true">▶</span>
            <span className="choice-label">
              {multi && !option.other && (
                <span className={`choice-check${isChecked ? ' is-on' : ''}`} aria-hidden="true">{isChecked ? '[x] ' : '[ ] '}</span>
              )}
              {option.label}
            </span>
            {option.hint && <span className="choice-hint">{option.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}
