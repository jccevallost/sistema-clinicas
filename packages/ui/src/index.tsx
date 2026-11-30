import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { VENDOR } from '@dental/shared';

export function Button({
  variant = 'primary',
  busy = false,
  children,
  className,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  busy?: boolean;
}) {
  return (
    <button
      {...props}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={['btn', variant, className].filter(Boolean).join(' ')}
    >
      {busy && <span className="ui-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}
export function Field({
  label,
  children,
  error,
}: {
  label: string;
  children: ReactNode;
  error?: string;
}) {
  const id = useId();
  const input =
    error &&
    Children.count(children) === 1 &&
    isValidElement(children) &&
    typeof children.type === 'string'
      ? cloneElement(
          children as ReactElement<{ 'aria-invalid'?: boolean; 'aria-describedby'?: string }>,
          { 'aria-invalid': true, 'aria-describedby': id },
        )
      : children;
  return (
    <label className={'field' + (error ? ' field-invalid' : '')}>
      <span>{label}</span>
      {input}
      {error && (
        <small id={id} role="alert">
          {error}
        </small>
      )}
    </label>
  );
}
export function Card({
  title,
  action,
  children,
  footer,
  className,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section className={['card', 'ui-card', className].filter(Boolean).join(' ')}>
      {(title || action) && (
        <header className="ui-card-header">
          {title && <h2>{title}</h2>}
          {action}
        </header>
      )}
      {children}
      {footer && <footer className="ui-card-footer">{footer}</footer>}
    </section>
  );
}
export function Metric({
  label,
  value,
  period,
  variation,
  icon,
}: {
  label: string;
  value: ReactNode;
  period: string;
  variation?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <Card className="stat-card">
      <div>
        <div className="stat-label">{label}</div>
        <div className="stat">{value}</div>
        <small>
          {variation}
          {variation && period ? ' · ' : ''}
          {period}
        </small>
      </div>
      {icon && <span className="stat-icon">{icon}</span>}
    </Card>
  );
}
export function Skeleton({ label = 'Cargando', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div className="ui-skeleton card" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} aria-hidden="true" />
      ))}
    </div>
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
