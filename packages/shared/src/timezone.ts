import { TIME_ZONE } from './constants.js';
const formats = new Map<string, Intl.DateTimeFormat>();
function clock(zone: string) {
  let value = formats.get(zone);
  if (!value) {
    value = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formats.set(zone, value);
  }
  return value;
}
export function isTimeZone(zone: string) {
  try {
    clock(zone);
    return true;
  } catch {
    return false;
  }
}
export function localDay(date = new Date(), zone: string = TIME_ZONE) {
  return clock(zone).format(date).slice(0, 10);
}
// Find the UTC instant for a wall clock time. At a repeated hour use the first occurrence.
// Round-trip verification rejects local times skipped by daylight saving transitions.
export function siteInstant(day: string, time: string, zone: string = TIME_ZONE) {
  const wall = day + 'T' + time.slice(0, 5) + ':00';
  const nominal = Date.parse(wall + 'Z');
  const offsets = new Set<number>();
  for (const delta of [-86400000, 0, 86400000]) {
    const probe = nominal + delta;
    const shown = clock(zone).format(new Date(probe)).replace(' ', 'T');
    offsets.add(Date.parse(shown + 'Z') - probe);
  }
  const candidates = [...offsets].map((offset) => nominal - offset).sort((a, b) => a - b);
  for (const instant of candidates)
    if (clock(zone).format(new Date(instant)).replace(' ', 'T') === wall)
      return new Date(instant).toISOString();
  throw new RangeError('Esta hora local no existe en la zona de la sucursal.');
}
