import { useState } from 'react';
import { addDays } from '@dental/shared';
import { Icon } from './Icon';

const monthName = new Intl.DateTimeFormat('es-EC', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fullDay = new Intl.DateTimeFormat('es-EC', { dateStyle: 'full', timeZone: 'UTC' });
const days = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const date = (day: string) => new Date(day + 'T12:00:00Z');

export function CalendarPicker({
  value,
  min,
  max,
  onChange,
}: {
  value: string;
  min?: string;
  max?: string;
  onChange: (day: string) => void;
}) {
  const [page, setPage] = useState(value.slice(0, 7));
  const first = page + '-01';
  const offset = (date(first).getUTCDay() + 6) % 7;
  const month = (step: number) => {
    const next = date(first);
    next.setUTCMonth(next.getUTCMonth() + step);
    return next.toISOString().slice(0, 7);
  };
  const length = Number(addDays(month(1) + '-01', -1).slice(-2));
  return (
    <section className="date-calendar" aria-label="Calendario de fechas">
      <div className="date-month">
        <button
          type="button"
          className="icon-button"
          aria-label="Mes anterior"
          disabled={!!min && page <= min.slice(0, 7)}
          onClick={() => setPage(month(-1))}
        >
          <Icon name="chevron" style={{ transform: 'rotate(180deg)' }} />
        </button>
        <strong aria-live="polite">{monthName.format(date(first))}</strong>
        <button
          type="button"
          className="icon-button"
          aria-label="Mes siguiente"
          disabled={!!max && page >= max.slice(0, 7)}
          onClick={() => setPage(month(1))}
        >
          <Icon name="chevron" />
        </button>
      </div>
      <div className="date-days">
        {days.map((name) => (
          <span key={name}>{name}</span>
        ))}
        {Array.from({ length: offset }, (_, index) => (
          <span key={'blank' + index} />
        ))}
        {Array.from({ length }, (_, index) => {
          const day = addDays(first, index);
          return (
            <button
              key={day}
              type="button"
              disabled={(!!min && day < min) || (!!max && day > max)}
              aria-pressed={day === value}
              aria-label={fullDay.format(date(day))}
              onClick={() => onChange(day)}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
    </section>
  );
}
