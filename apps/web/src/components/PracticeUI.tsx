import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type PracticeData, type PracticeRecord, type RecordKind } from '@dental/shared';
import { api, HttpError } from '../api';
import { can, useMe } from '../session';
import { Icon } from './Icon';
export const money = (cents: number) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(cents / 100);
export const errorText = (e: unknown) =>
  e instanceof HttpError
    ? [e.message, ...Object.values(e.body.fields ?? {})].join(' · ')
    : e instanceof Error
      ? e.message
      : typeof e === 'string'
        ? e
        : 'No se pudo guardar.';
export type Resources = {
  doctors: {
    id: string;
    specialty: string | null;
    color: string | null;
    user: { fullName: string };
  }[];
  chairs: { id: string; name: string; site: { id: string; name: string; timezone: string } }[];
};
export function useResources(enabled = true) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ['resources'],
    queryFn: () => api<Resources>('/practice/resources'),
    enabled: enabled && can(me, 'schedule:read'),
  });
}
export function useRecords<K extends RecordKind>(kind: K, patientId?: string, enabled = true) {
  return useQuery({
    queryKey: ['practice', kind, patientId ?? 'all'],
    queryFn: () =>
      api<PracticeRecord<K>[]>(
        `/practice/records/${kind}${patientId ? `?patientId=${patientId}` : ''}`,
      ),
    enabled,
    refetchInterval: 60000,
  });
}
export function useSave<K extends RecordKind>(kind: K) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      recallId?: string;
      id?: string;
      patientId?: string | null;
      memberId?: string | null;
      version?: number;
      data: PracticeData[K];
    }) => {
      const { id, ...rest } = body;
      return api<PracticeRecord<K>>(`/practice/records/${kind}${id ? `/${id}` : ''}`, {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(rest),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['practice'] });
      void qc.invalidateQueries({ queryKey: ['patients'] });
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey: ['practice'] });
    },
  });
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
  }, []);
  // La salida dura --duration-quick (más corta que la entrada) y luego se desmonta.
  const close = () => {
    if (closing) return;
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--duration-quick'),
        ) || 150;
    setClosing(true);
    window.setTimeout(onClose, ms);
  };
  return (
    <dialog
      ref={ref}
      role="dialog"
      aria-modal="true"
      className={`modal ${wide ? 'wide' : ''} ${closing ? 'is-closing' : ''}`}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          close();
      }}
    >
      <div className="modal-head">
        <div>
          <h2 id={id}>{title}</h2>
        </div>
        <button type="button" className="icon-button" aria-label="Cerrar" onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Empty({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name="layers" size={28} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}
export function Feedback({ error, success }: { error?: unknown; success?: string }) {
  return error ? (
    <p className="alert" role="alert">
      {errorText(error)}
    </p>
  ) : success ? (
    <p className="ok-box" role="status">
      {success}
    </p>
  ) : null;
}
export const STATUS: Record<string, string> = {
  PENDING: 'Por confirmar',
  CONFIRMED: 'Confirmada',
  CHECKED_IN: 'En clínica',
  IN_CHAIR: 'En sillón',
  COMPLETED: 'Completada',
  CANCELLED: 'Cancelada',
  NO_SHOW: 'No asistió',
  REQUESTED: 'Solicitada',
  ACCEPTED: 'Aceptado',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
  DRAFT: 'Borrador',
  SENT: 'Presentado',
  OPENED: 'Abierto',
  EXPIRED: 'Vencido',
  SCHEDULED: 'Agendado',
  DISMISSED: 'Descartado',
};
export function Status({ value }: { value: string }) {
  return (
    <span
      className={`badge ${['COMPLETED', 'ACCEPTED', 'APPROVED', 'CONFIRMED', 'SCHEDULED'].includes(value) ? 'ok' : ['CANCELLED', 'REJECTED', 'NO_SHOW'].includes(value) ? 'bad' : 'accent'}`}
    >
      {STATUS[value] ?? value}
    </span>
  );
}
