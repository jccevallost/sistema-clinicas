/** Half-open time ranges in milliseconds since epoch. Consecutive appointments can share an endpoint. */
export function overlaps(
  a: { start: number; end: number },
  b: { start: number; end: number },
): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Clinical accounts book appointments under their own membership. */
export function selfScheduling(role: string, scope?: string) {
  return role === 'DENTIST' || role === 'SPECIALIST' || scope === 'OWN' || scope === 'ASSIGNED';
}
