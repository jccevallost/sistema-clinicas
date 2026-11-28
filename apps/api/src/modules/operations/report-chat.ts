import {
  addDays,
  daysInclusive,
  localDay,
  type AnalyticalChart,
  type AnalyticalAnswer,
} from '@dental/shared';
import { z } from 'zod';
import type { Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';

export const AnalyticalQuestion = z.object({
  question: z.string().trim().min(4).max(350),
  previousQuestion: z.string().trim().max(350).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  treatment: z.string().trim().min(2).max(120).optional(),
  generative: z.boolean().default(false),
});
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
type Range = { from: string; to: string };
const iso = (date: Date) => date.toISOString().slice(0, 10);
function monthBounds(day: string, offset: number): Range {
  const [year, month] = day.split('-').map(Number);
  return {
    from: iso(new Date(Date.UTC(year!, month! - 1 + offset, 1))),
    to: iso(new Date(Date.UTC(year!, month! + offset, 0))),
  };
}
export function questionScope(body: z.infer<typeof AnalyticalQuestion>, today = localDay()) {
  const currentText = normalize(body.question);
  const followup =
    !!body.previousQuestion &&
    /^(?:¿?y\b|¿?solo\b|¿?tambien\b|¿?ahora\b)/.test(currentText) &&
    !/factur|presupuest|cobr|gastos|ingresos|citas|margen/.test(currentText);
  const previousText = followup ? normalize(body.previousQuestion!) : '';
  const topicFollow = followup
    ? currentText.match(/(?:en|para)\s+(.+?)(?:[?¿.!]|$)/)?.[1]?.trim()
    : undefined;
  const periodFollow = followup && /mes |semana|ayer|hoy|ultimos|ano /.test(currentText);
  const q = periodFollow
    ? previousText.replace(
        /(?:este mes|mes pasado|mes anterior|vs\.?|versus|el pasado|la pasada|este ano|semana pasada)/g,
        ' ',
      ) +
      ' ' +
      currentText
    : previousText + ' ' + currentText;

  const compare = /\b(vs|versus|compar\w*|frente a|respecto|contra)\b/.test(q);
  let current: Range;
  let previous: Range;
  const specified = q.match(/(\d{4}-\d{2}-\d{2})\s+(?:al?|hasta|y)\s+(\d{4}-\d{2}-\d{2})/);
  const rolling = q.match(/ultimos?\s+(\d{1,3})\s+dias?/);
  if (specified || body.from || body.to)
    current = { from: specified?.[1] ?? body.from ?? '', to: specified?.[2] ?? body.to ?? '' };
  else if (rolling) current = { from: addDays(today, 1 - Number(rolling[1])), to: today };
  else if (/\b(hoy|ayer)\b/.test(q)) {
    const day = /\bayer\b/.test(q) && !compare ? addDays(today, -1) : today;
    current = { from: day, to: day };
  } else if (/\bano\b/.test(q)) {
    const year =
      Number(today.slice(0, 4)) - (!compare && /ano (?:pasado|anterior)/.test(q) ? 1 : 0);
    current = {
      from: year + '-01-01',
      to: year === Number(today.slice(0, 4)) ? today : year + '-12-31',
    };
  } else if (/semana/.test(q)) {
    const wd = (new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7;
    const start = addDays(today, -wd);
    current =
      !compare && /semana (?:pasada|anterior)/.test(q)
        ? { from: addDays(start, -7), to: addDays(start, -1) }
        : { from: start, to: today };
  } else {
    const last = !compare && /mes (?:pasado|anterior)/.test(q);
    current = monthBounds(today, last ? -1 : 0);
    if (!last) current.to = today;
  }
  const date = z.iso.date();
  if (
    !date.safeParse(current.from).success ||
    !date.safeParse(current.to).success ||
    current.from > current.to ||
    daysInclusive(current.from, current.to) > 366
  )
    throw new AppError(400, 'INVALID_RANGE', 'El período debe comprender entre 1 y 366 días.');
  if (!specified && !body.from && !body.to && !rolling && !/\b(hoy|ayer|semana|ano)\b/.test(q))
    previous = monthBounds(current.from, -1);
  else if (!specified && !body.from && /\bano\b/.test(q))
    previous = {
      from: Number(current.from.slice(0, 4)) - 1 + '-01-01',
      to: Number(current.from.slice(0, 4)) - 1 + '-12-31',
    };
  else if (!specified && !body.from && /semana/.test(q))
    previous = { from: addDays(current.from, -7), to: addDays(current.from, -1) };
  else {
    const size = daysInclusive(current.from, current.to);
    previous = { from: addDays(current.from, -size), to: addDays(current.from, -1) };
  }
  const explicit = normalize(body.treatment ?? topicFollow ?? '');
  const matched = q.match(
    /(?:factur\w*|cobr\w*|ingresos|gastos|egresos)(?:\s+(?:total|solo))?\s+(?:en|por|de)\s+(.+?)(?=\s+(?:este|esta|ese|esa|el mes|mes|hoy|ayer|durante|entre|en el|desde|del \d|vs\.?|versus|contra|compar|y (?:que|cual|cuant))\b|[?¿,;]|$)/,
  );
  const topic = explicit || matched?.[1]?.trim() || '';
  const generic =
    /^(?:mi |la )?(clinica|sede|todas? las? categorias|todo|este mes|el mes pasado)$/.test(topic);
  const treatment = generic ? '' : topic;
  const stem = (s: string) => s.replace(/(?:cion(?:es)?|ologia|s)$/, '');
  return {
    current,
    previous,
    compare,
    treatment,
    stem,
    invoice: /factur|comprobant/.test(q),
    cash: /cobr|ingres|recaud/.test(q),
    expense: /gast|egres/.test(q),
    quotes: /presupuest|cotizaci/.test(q),
    attendance: /\bcitas?\b|inasisten/.test(q),
    margin: /margen|rentabilidad|contribucion/.test(q),
    closed: /aceptad|cerrad[oa]s?\b/.test(q) && !/sin cerrar|pendiente|abiert/.test(q),
  };
}
const usd = (cents: number) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(cents / 100);
const periodLabel = (r: Range) => r.from + ' a ' + r.to;

export async function answerQuestion(
  tx: Tx,
  body: z.infer<typeof AnalyticalQuestion>,
): Promise<AnalyticalAnswer> {
  const s = questionScope(body);
  const charts: AnalyticalChart[] = [];
  const sentences: string[] = [];
  const ranges = s.compare ? [s.previous, s.current] : [s.current];
  const needsLedger = s.invoice || s.cash || s.expense || s.margin;
  const ledger = needsLedger
    ? await tx.clinicOperation.findMany({
        where: {
          kind: { in: ['CASH_IN', 'CASH_OUT', 'INVOICE'] },
          day: { gte: new Date(ranges[0]!.from), lte: new Date(s.current.to) },
        },
        select: {
          day: true,
          kind: true,
          amountCents: true,
          label: true,
          reference: true,
          data: true,
        },
      })
    : [];
  const matches = (name: string) =>
    !s.treatment ||
    s.treatment
      .split(/\s+/)
      .filter((t) => t.length > 2)
      .every((t) => {
        const prefix = s.stem(t).replace(/(?:ante|antes)$/, 'ant');
        return normalize(name).includes(prefix);
      });
  for (const [enabled, kind, title] of [
    [s.invoice, 'INVOICE', 'Facturación emitida'],
    [s.cash, 'CASH_IN', 'Ingresos cobrados'],
    [s.expense, 'CASH_OUT', 'Gastos pagados'],
    [s.margin, 'MARGIN', 'Contribución de tratamientos'],
  ] as const) {
    if (!enabled) continue;
    const rows = ranges.map((range) => {
      let cents = 0;
      let observations = 0;
      for (const r of ledger) {
        const day = iso(r.day);
        if (day < range.from || day > range.to) continue;
        const d = r.data as {
          status?: string;
          lines?: { treatment: string; amountCents: number }[];
          treatment?: string;
          directCostCents?: string;
        };
        if (kind === 'INVOICE') {
          if (r.kind !== kind || d.status !== 'ISSUED') continue;
          const lines = (d.lines ?? []).filter((l) => matches(l.treatment));
          if (lines.length) {
            observations++;
            cents += lines.reduce((n, l) => n + l.amountCents, 0);
          }
        } else if (kind === 'MARGIN') {
          if (
            r.kind === 'CASH_IN' &&
            d.directCostCents !== undefined &&
            matches(d.treatment ?? '')
          ) {
            observations++;
            cents += r.amountCents - Number(d.directCostCents);
          }
        } else if (
          r.kind === kind &&
          matches([r.label, r.reference, d.treatment].filter(Boolean).join(' '))
        ) {
          observations++;
          cents += r.amountCents;
        }
      }
      return { label: periodLabel(range), value: cents, observations };
    });
    const subject = title + (s.treatment ? ' · ' + s.treatment : '');
    charts.push({
      title: subject,
      unit: 'USD',
      rows,
      detail:
        kind === 'INVOICE'
          ? 'Comprobantes externos vigentes y sus líneas de tratamiento.'
          : kind === 'MARGIN'
            ? 'Cobros con costo directo registrado.'
            : 'Movimientos de caja registrados.',
    });
    sentences.push(
      subject +
        '. ' +
        rows
          .map(
            (r) => r.label + ' · ' + (r.observations ? usd(r.value) : 'sin registros coincidentes'),
          )
          .join(' / ') +
        '.',
    );
  }
  if (s.quotes) {
    // El emisor del documento se conserva incluso si dejó de trabajar en la clínica.
    const doctors = await tx.$queryRaw<{ name: string; count: number }[]>`
      SELECT COALESCE(u.full_name,'Sin profesional asignado') AS name, COUNT(*)::int AS count FROM practice_records r
      LEFT JOIN clinic_memberships m ON m.clinic_id=r.clinic_id AND m.user_id=r.created_by AND m.role IN ('OWNER','DENTIST','SPECIALIST')
      LEFT JOIN users u ON u.id=m.user_id
      WHERE r.kind='QUOTE' AND r.deleted_at IS NULL AND ((${s.closed} AND r.data->>'status'='ACCEPTED') OR (NOT ${s.closed} AND r.data->>'status' IN ('DRAFT','PRESENTED')))
      GROUP BY m.id,u.full_name ORDER BY count DESC,name`;
    const title = s.closed
      ? 'Presupuestos aceptados por emisor'
      : 'Presupuestos sin cerrar por emisor';
    charts.push({
      title,
      unit: 'COUNT',
      rows: doctors.map((v) => ({ label: v.name, value: v.count, observations: v.count })),
      detail:
        'Estado actual de toda la cartera. Los registros creados por recepción o sin emisor clínico quedan sin profesional asignado.',
    });
    const named = doctors.filter((v) => v.name !== 'Sin profesional asignado');
    const max = named[0]?.count;
    const leaders = named.filter((v) => v.count === max);
    const unassigned = doctors.find((v) => v.name === 'Sin profesional asignado');
    sentences.push(
      !doctors.length
        ? title + ' · Sin registros.'
        : (leaders.length
            ? leaders.map((d) => d.name).join(', ') +
              ' encabeza' +
              (leaders.length > 1 ? 'n' : '') +
              ' la cartera con ' +
              max +
              ' ' +
              (s.closed
                ? max === 1
                  ? 'aceptado'
                  : 'aceptados'
                : max === 1
                  ? 'abierto'
                  : 'abiertos') +
              ' por profesional.'
            : 'Ningún presupuesto tiene un emisor clínico identificado.') +
            (unassigned ? ' Sin asignar: ' + unassigned.count + '.' : ''),
    );
  }
  if (s.attendance) {
    const rows = [];
    for (const r of ranges) {
      const [a] = await tx.$queryRaw<
        { booked: number; missed: number }[]
      >`SELECT COUNT(*)::int AS booked,(COUNT(*) FILTER(WHERE data->>'status'='NO_SHOW'))::int AS missed FROM practice_records WHERE kind='APPOINTMENT' AND deleted_at IS NULL AND data->>'status'<>'CANCELLED' AND ((data->>'startsAt')::timestamptz AT TIME ZONE coalesce((SELECT timezone FROM sites WHERE id=practice_records.site_id),(SELECT timezone FROM clinics WHERE id=practice_records.clinic_id)))::date BETWEEN ${r.from}::date AND ${r.to}::date`;
      const missed = /inasisten/.test(normalize(body.question));
      rows.push({
        label: periodLabel(r),
        value: missed ? a!.missed : a!.booked,
        observations: a!.booked,
      });
    }
    charts.push({
      title: /inasisten/.test(normalize(body.question)) ? 'Inasistencias' : 'Citas vigentes',
      unit: 'COUNT',
      rows,
      detail: 'Agenda de la clínica activa.',
    });
    sentences.push('Agenda · ' + rows.map((r) => r.label + ' · ' + r.value).join(' / ') + '.');
  }
  if (!charts.length)
    sentences.push(
      'Puedo consultar facturación, cobros, gastos, margen, citas y presupuestos por profesional. Indica el indicador y el período.',
    );
  return {
    question: body.question,
    answer: sentences.join('\n'),
    charts,
    source: 'indicadores',
    period: periodLabel(s.current),
  };
}
