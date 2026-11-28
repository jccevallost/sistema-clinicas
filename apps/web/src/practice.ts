import { TIME_ZONE } from '@dental/shared';
export { localDay, addDays, type PracticeData, type PracticeRecord } from '@dental/shared';
export const dateLabel = (day: string) =>
  new Intl.DateTimeFormat('es-EC', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`));
export const timeLabel = (iso: string, timezone: string = TIME_ZONE) =>
  new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: timezone,
  }).format(new Date(iso));
