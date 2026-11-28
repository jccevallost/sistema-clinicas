import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { VENDOR } from '@dental/shared';

export function Button({
  variant = 'primary',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' }) {
  return (
    <button
      {...props}
      className={`btn ${variant === 'secondary' ? 'secondary' : ''} ${props.className ?? ''}`}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

/**
 * Marca del proveedor. Regla (prompt §14, D-041): usar SOLO en la pantalla de inicio de sesión
 * y en "Acerca de". El resto de la interfaz lleva la marca de la clínica.
 */
export function VendorMark() {
  return (
    <p className="vendor">
      {VENDOR.product} ·{' '}
      <a href={VENDOR.url} target="_blank" rel="noreferrer">
        {VENDOR.name}
      </a>
    </p>
  );
}
