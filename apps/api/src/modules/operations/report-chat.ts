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
    /(?:factur\w*|cobr\w*|ingresos|gastos|egresos|gan\w*)(?:\s+(?!(?:en|por|de)\b)[a-z]+){0,4}?\s+(?:en|por|de)\s+(.+?)(?=\s+(?:este|esta|ese|esa|el mes|mes|hoy|ayer|durante|entre|en el|en los|ultimos?|desde|del \d|vs\.?|versus|contra|compar|y (?:que|cual|cuant))\b|[?¿,;]|$)/,
  );
  const topic = explicit || matched?.[1]?.trim() || '';
  const generic =
    /^(?:mi |la )?(clinica|sede|todas? las? categorias|todo|este mes|el mes pasado|los|las|el|la)$/.test(
      topic,
    ) ||
    /\b(?:sucursal|sede|doctor|profesional|odontolog|tratamiento|mes|clinica|paciente)\w*/.test(
      topic,
    );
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
    // "¿Qué doctor factura/cobra más?" (la cartera de presupuestos por emisor ya la cubre quotes).
    bySite: /sucursal|\bsedes?\b/.test(q),
    profit: /gananc|utilidad|resultado|rentab|perdida|rinde/.test(q),
    byTreatment: /(?:que|cual\w*|por) tratamientos?|tratamientos? (?:mas|que mas)/.test(q),
    newPatients: /pacientes? nuev/.test(q),
    trendMonths:
      /evoluci|tendencia|mes a mes|mensual|por mes|crecimiento|ultimos?\s+\d+\s+meses/.test(q)
        ? Math.min(12, Math.max(2, Number(q.match(/ultimos?\s+(\d+)\s+meses/)?.[1] ?? 6)))
        : 0,
    byDoctor:
      /\b(doctor\w*|odontolog\w*|profesional\w*|especialista\w*)\b/.test(q) &&
      /factur|cobr|ingres/.test(q) &&
      !/presupuest|cotizaci/.test(q),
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
  // Solo meses cerrados: si el período termina a mitad de mes, ese mes queda fuera de la serie.
  const last = s.current.to < monthBounds(s.current.to, 0).to ? -1 : 0;
  const months = s.trendMonths
    ? Array.from({ length: s.trendMonths }, (_, i) =>
        monthBounds(s.current.to, last + i + 1 - s.trendMonths),
      )
    : [];
  const needsLedger =
    s.invoice ||
    s.cash ||
    s.expense ||
    s.margin ||
    s.bySite ||
    s.profit ||
    s.byTreatment ||
    s.byDoctor ||
    !!months.length;
  const since = [ranges[0]!.from, months[0]?.from ?? ranges[0]!.from].sort()[0]!;
  const ledger = needsLedger
    ? await tx.clinicOperation.findMany({
        where: {
          kind: { in: ['CASH_IN', 'CASH_OUT', 'INVOICE'] },
          day: { gte: new Date(since), lte: new Date(s.current.to) },
        },
        select: {
          siteId: true,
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
  const inRange = (day: Date, r: Range) => iso(day) >= r.from && iso(day) <= r.to;
  const cashTotals = (r: Range, siteId?: string | null) => {
    let income = 0,
      expense = 0,
      observations = 0;
    for (const row of ledger) {
      if (row.kind === 'INVOICE' || !inRange(row.day, r) || (siteId && row.siteId !== siteId))
        continue;
      observations++;
      if (row.kind === 'CASH_IN') income += row.amountCents;
      else expense += row.amountCents;
    }
    return { income, expense, observations };
  };
  const pct = (part: number, whole: number) => (whole ? Math.round((1000 * part) / whole) / 10 : 0);
  if (s.profit && !s.bySite) {
    const rows = ranges.map((r) => {
      const t = cashTotals(r);
      return { label: periodLabel(r), value: t.income - t.expense, observations: t.observations };
    });
    charts.push({
      title: 'Utilidad de caja',
      unit: 'USD',
      rows,
      detail: 'Ingresos cobrados menos gastos pagados del período.',
    });
    sentences.push(
      'Utilidad de caja. ' + rows.map((r) => r.label + ' · ' + usd(r.value)).join(' / ') + '.',
    );
  }
  if (s.bySite) {
    const sites = await tx.site.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const stats = sites
      .map((site) => ({ ...site, ...cashTotals(s.current, site.id) }))
      .filter((x) => x.observations);
    const byIncome = [...stats].sort((a, b) => b.income - a.income);
    const byMargin = [...stats].sort(
      (a, b) => pct(b.income - b.expense, b.income) - pct(a.income - a.expense, a.income),
    );
    charts.push(
      {
        title: 'Ingresos por sucursal',
        unit: 'USD',
        rows: byIncome.map((x) => ({
          label: x.name,
          value: x.income,
          observations: x.observations,
        })),
        detail: 'Cobros registrados, ' + periodLabel(s.current) + '.',
      },
      {
        title: 'Utilidad por sucursal',
        unit: 'USD',
        rows: [...stats]
          .sort((a, b) => b.income - b.expense - (a.income - a.expense))
          .map((x) => ({
            label: x.name,
            value: x.income - x.expense,
            observations: x.observations,
          })),
        detail: 'Ingresos cobrados menos gastos pagados de cada sucursal.',
      },
      {
        title: 'Margen por sucursal',
        unit: 'PERCENT',
        rows: byMargin.map((x) => ({
          label: x.name,
          value: pct(x.income - x.expense, x.income),
          observations: x.observations,
        })),
        detail: 'Utilidad sobre ingresos. Mide qué sucursal es más rentable, no cuál vende más.',
      },
    );
    sentences.push(
      byIncome[0]
        ? byIncome[0].name +
            ' genera más ingresos (' +
            usd(byIncome[0].income) +
            ') y ' +
            byMargin[0]!.name +
            ' tiene la mejor rentabilidad (' +
            pct(byMargin[0]!.income - byMargin[0]!.expense, byMargin[0]!.income) +
            ' % de margen).'
        : 'Ninguna sucursal tiene movimientos en ' + periodLabel(s.current) + '.',
    );
  }
  if (s.byTreatment) {
    const totals = new Map<string, { value: number; observations: number }>();
    for (const r of ledger) {
      const d = r.data as { treatment?: string };
      if (r.kind !== 'CASH_IN' || !d.treatment || !inRange(r.day, s.current)) continue;
      const t = totals.get(d.treatment) ?? { value: 0, observations: 0 };
      t.value += r.amountCents;
      t.observations++;
      totals.set(d.treatment, t);
    }
    const rows = [...totals]
      .map(([label, t]) => ({ label, ...t }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
    charts.push({
      title: 'Ingresos por tratamiento',
      unit: 'USD',
      rows,
      detail: 'Los 8 tratamientos con más cobros, ' + periodLabel(s.current) + '.',
    });
    sentences.push(
      rows[0]
        ? rows[0].label + ' es el tratamiento que más ingresa (' + usd(rows[0].value) + ').'
        : 'Ningún cobro del período tiene tratamiento registrado.',
    );
  }
  if (months.length) {
    const metric = s.expense
      ? (r: Range) => cashTotals(r).expense
      : s.profit
        ? (r: Range) => cashTotals(r).income - cashTotals(r).expense
        : (r: Range) => cashTotals(r).income;
    const name = s.expense ? 'Gastos' : s.profit ? 'Utilidad' : 'Ingresos';
    const rows = months.map((m) => ({
      label: m.from.slice(0, 7),
      value: metric(m),
      observations: cashTotals(m).observations,
    }));
    const firstFull = rows[0]!.value,
      lastFull = rows.at(-1)!.value;
    charts.push({
      title: name + ' por mes',
      unit: 'USD',
      shape: 'trend',
      rows,
      detail: 'Últimos ' + months.length + ' meses cerrados.',
    });
    sentences.push(
      name +
        ' por mes: de ' +
        usd(firstFull) +
        ' en ' +
        rows[0]!.label +
        ' a ' +
        usd(lastFull) +
        ' en el último mes cerrado' +
        (firstFull
          ? ' (' +
            (lastFull >= firstFull ? '+' : '') +
            pct(lastFull - firstFull, Math.abs(firstFull)) +
            ' %).'
          : '.'),
    );
  }
  if (s.newPatients) {
    const rows = [];
    for (const r of ranges) {
      const value = await tx.patient.count({
        where: {
          deletedAt: null,
          createdAt: { gte: new Date(r.from), lte: new Date(r.to + 'T23:59:59Z') },
        },
      });
      rows.push({ label: periodLabel(r), value, observations: value });
    }
    charts.push({
      title: 'Pacientes nuevos',
      unit: 'COUNT',
      rows,
      detail: 'Fichas creadas en el período.',
    });
    sentences.push(
      'Pacientes nuevos · ' + rows.map((r) => r.label + ' · ' + r.value).join(' / ') + '.',
    );
  }
  if (s.byDoctor) {
    // Las facturas externas no guardan profesional: el ranking sale de los cobros asignados.
    const totals = new Map<string, { value: number; observations: number }>();
    for (const r of ledger) {
      const d = r.data as { doctorId?: string; treatment?: string };
      const day = iso(r.day);
      if (r.kind !== 'CASH_IN' || !d.doctorId || day < s.current.from || day > s.current.to)
        continue;
      if (!matches([r.label, d.treatment].filter(Boolean).join(' '))) continue;
      const t = totals.get(d.doctorId) ?? { value: 0, observations: 0 };
      t.value += r.amountCents;
      t.observations++;
      totals.set(d.doctorId, t);
    }
    const people = await tx.clinicMembership.findMany({
      where: { id: { in: [...totals.keys()] } },
      select: { id: true, user: { select: { fullName: true } } },
    });
    const rows = people
      .map((p) => ({ label: p.user.fullName, ...totals.get(p.id)! }))
      .sort((a, b) => b.value - a.value);
    const title = 'Cobrado por profesional' + (s.treatment ? ' · ' + s.treatment : '');
    charts.push({
      title,
      unit: 'USD',
      rows,
      detail:
        'Cobros con profesional asignado, ' +
        periodLabel(s.current) +
        '. Las facturas externas no registran profesional.',
    });
    sentences.push(
      rows[0]
        ? title + ' · ' + rows[0].label + ' lidera con ' + usd(rows[0].value) + '.'
        : title + ' · ningún cobro del período tiene profesional asignado.',
    );
  }
  if (s.quotes) {
    // El emisor del documento se conserva incluso si dejó de trabajar en la clínica.
    const doctors = await tx.$queryRaw<{ name: string; count: number }[]>`
      SELECT COALESCE(u.full_name,'Sin profesional asignado') AS name, COUNT(*)::int AS count FROM quotes r
      LEFT JOIN clinic_memberships m ON m.clinic_id=r.clinic_id AND m.user_id=r.created_by AND m.role IN ('OWNER','DENTIST','SPECIALIST')
      LEFT JOIN users u ON u.id=m.user_id
      WHERE r.deleted_at IS NULL AND ((${s.closed} AND r.status='ACCEPTED') OR (NOT ${s.closed} AND r.status IN ('DRAFT','SENT','OPENED')))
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
      >`SELECT COUNT(*)::int AS booked,(COUNT(*) FILTER(WHERE a.status='NO_SHOW'))::int AS missed FROM appointments a JOIN sites s ON s.id=a.site_id AND s.clinic_id=a.clinic_id WHERE a.deleted_at IS NULL AND a.status<>'CANCELLED' AND (a.starts_at AT TIME ZONE s.timezone)::date BETWEEN ${r.from}::date AND ${r.to}::date`;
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
      'Puedo consultar facturación, cobros, gastos, utilidad, margen, sucursales, tratamientos, profesionales, citas, pacientes nuevos y presupuestos, y su evolución mes a mes. Indica el indicador y el período.',
    );
  return {
    question: body.question,
    answer: sentences.join('\n'),
    charts,
    source: 'indicadores',
    period: periodLabel(s.current),
  };
}
