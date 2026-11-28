export { localDay, addDays, type PracticeData, type PracticeRecord } from '@dental/shared';
export const dateLabel = (day: string) =>
  new Intl.DateTimeFormat('es-EC', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'America/Guayaquil',
  }).format(new Date(`${day}T12:00:00Z`));
export const timeLabel = (iso: string) =>
  new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Guayaquil',
  }).format(new Date(iso));
