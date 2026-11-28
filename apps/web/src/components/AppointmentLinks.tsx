import { useState } from 'react';
import { Button } from '@dental/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { addDays, localDay, type PracticeRecord } from '@dental/shared';
import { api } from '../api';
import { useMe } from '../session';
import { Feedback } from './PracticeUI';
import { dateLabel, timeLabel } from '../practice';
export function AppointmentLink({ id }: { id: string }) {
  const { data: me } = useMe(),
    [copied, setCopied] = useState(false);
  const link = useMutation({
    mutationFn: () => api<{ token: string }>('/booking/link/' + id, { method: 'POST' }),
  });
  const url = link.data
    ? location.origin + '/reservar/' + me?.activeClinic.id + '#c=' + link.data.token
    : '';
  return (
    <section>
      <Button variant="secondary" disabled={link.isPending} onClick={() => link.mutate()}>
        Generar enlace para el paciente
      </Button>
      {url && (
        <div className="note">
          <a href={url} target="_blank" rel="noreferrer">
            Confirmar o cambiar horario
          </a>
          <Button
            variant="secondary"
            onClick={() =>
              void navigator.clipboard
                .writeText(url)
                .then(() => setCopied(true))
                .catch(() => setCopied(false))
            }
          >
            {copied ? 'Copiado' : 'Copiar enlace privado'}
          </Button>
        </div>
      )}
      <Feedback error={link.error} />
    </section>
  );
}
type Choice = { timezone: string; startsAt: string; chairId: string; site: string };
export function SmartTimes({
  appointment,
  onChoose,
}: {
  appointment: PracticeRecord<'APPOINTMENT'>;
  onChoose: (s: Choice) => void;
}) {
  const [open, setOpen] = useState(false),
    [day, setDay] = useState(localDay());
  const choices = useQuery({
    queryKey: ['reschedule-times', appointment.id, day],
    enabled: open,
    queryFn: () => api<Choice[]>('/booking/alternatives/' + appointment.id + '?day=' + day),
  });
  return (
    <section className="note">
      <Button type="button" variant="secondary" onClick={() => setOpen(!open)}>
        Sugerir horarios libres
      </Button>
      {open && (
        <div>
          <label>
            Buscar a partir de{' '}
            <input
              type="date"
              min={localDay()}
              max={addDays(localDay(), 90)}
              value={day}
              onChange={(e) => {
                if (e.target.value) setDay(e.target.value);
              }}
            />
          </label>
          <p className="small">Alternativas del mismo profesional con la duración original.</p>
          <div className="contact-actions">
            {choices.data?.map((s) => (
              <button
                type="button"
                className="slot"
                key={s.startsAt}
                onClick={() => {
                  onChoose(s);
                  setOpen(false);
                }}
              >
                {dateLabel(localDay(new Date(s.startsAt), s.timezone))} ·{' '}
                {timeLabel(s.startsAt, s.timezone)} · {s.site}
              </button>
            ))}
          </div>
          {choices.data?.length === 0 && (
            <p>Sin disponibilidad publicada en los próximos siete días.</p>
          )}
          <Feedback error={choices.error} />
        </div>
      )}
    </section>
  );
}
