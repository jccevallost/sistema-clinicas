'use client';
import { useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui';
import {
  type Appointment,
  dates,
  times,
  dateLabel,
  serviceName,
  doctorName,
  useAppointments,
} from './store';
export function OperationDialog({
  appointment,
  mode,
  onClose,
  returnFocus,
}: {
  appointment: Appointment;
  mode: 'cancel' | 'move';
  onClose: () => void;
  returnFocus: HTMLElement | null;
}) {
  const { update, move } = useAppointments();
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(appointment.date);
  const [time, setTime] = useState(appointment.time);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result =
        mode === 'cancel'
          ? await update(appointment, 'cancelled', reason)
          : await move(appointment, date, time, reason);
      if (result.ok) onClose();
      else setError(result.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={mode === 'cancel' ? '¿Quieres cancelar esta cita?' : 'Cambiar el horario de la cita'}
      onClose={() => {
        if (!busy) onClose();
      }}
      returnFocus={returnFocus}
    >
      <p>
        <strong>{appointment.name}</strong> · {serviceName(appointment.service)}
        <br />
        {doctorName(appointment.doctor)}
        <br />
        {dateLabel(appointment.date)} · {appointment.time}
      </p>
      <form onSubmit={submit}>
        {error && (
          <div role="alert" className="error-note">
            {error}
          </div>
        )}
        {mode === 'move' && (
          <div className="dialog-fields">
            <label>
              Nueva fecha
              <select value={date} onChange={(e) => setDate(e.target.value)}>
                {dates.map((d) => (
                  <option value={d} key={d}>
                    {dateLabel(d)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nueva hora
              <select value={time} onChange={(e) => setTime(e.target.value)}>
                {times.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        <label className="reason-field">
          {mode === 'cancel' ? 'Motivo de cancelación' : 'Motivo del cambio'}
          <textarea
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            minLength={3}
            maxLength={500}
            rows={3}
            placeholder={
              mode === 'cancel'
                ? 'El paciente solicita cancelar por…'
                : 'El paciente solicita mover al lunes por…'
            }
            aria-describedby="reason-help"
          />
        </label>
        <p id="reason-help" className="field-help">
          El motivo quedará registrado con fecha y responsable. Evita incluir información clínica
          sensible.
        </p>
        <p>
          {mode === 'cancel'
            ? 'Al cancelar, el horario quedará disponible.'
            : 'La cita anterior se conserva hasta que se guarde el nuevo horario. Recepción deberá confirmar la nueva fecha.'}
        </p>
        <div className="form-actions">
          <button type="button" disabled={busy} className="button secondary" onClick={onClose}>
            Conservar cita
          </button>
          <button disabled={busy} className={`button ${mode === 'cancel' ? 'danger' : 'primary'}`}>
            {busy
              ? 'Guardando…'
              : mode === 'cancel'
                ? 'Sí, cancelar cita'
                : 'Guardar nuevo horario'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
