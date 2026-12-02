import { useId, useRef, type InputHTMLAttributes } from 'react';
import { Icon } from './Icon';

/**
 * Campo de texto con lista de sugerencias: la flecha indica que hay opciones y las abre,
 * pero se puede escribir un valor que no esté en la lista.
 */
export function ComboInput({
  options,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { options: readonly string[] }) {
  const ref = useRef<HTMLInputElement>(null);
  const list = useId();
  return (
    <span className="combo">
      <input ref={ref} list={list} autoComplete="off" {...props} />
      <button
        type="button"
        className="combo-toggle"
        tabIndex={-1}
        aria-label="Ver opciones"
        onClick={() => {
          const input = ref.current;
          if (!input) return;
          input.focus();
          try {
            input.showPicker();
          } catch {
            // Navegadores sin showPicker para listas: el foco ya muestra las sugerencias al escribir.
          }
        }}
      >
        <Icon name="chevron" size={16} />
      </button>
      <datalist id={list}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </span>
  );
}
