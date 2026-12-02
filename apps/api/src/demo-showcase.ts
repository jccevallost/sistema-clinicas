/**
 * Historia ficticia de 90 días para presentar la clínica demo: citas con su cobro, gastos, comprobantes,
 * presupuestos, campañas, conversaciones, reactivación, nómina y vacaciones. Todo sale de la misma agenda,
 * así los gráficos de caja, marketing y nómina cuadran entre sí. Corre una sola vez por base (clave DEMO).
 */
import { createHash, randomUUID } from 'node:crypto';
import { addDays, localDay, payrollTotals, siteInstant } from '@dental/shared';
import type { Prisma, PrismaClient } from './generated/prisma/client';

type T = { name: string; price: number; cost: number; minutes: number; weight: number };
const t = (name: string, price: number, cost: number, minutes: number, weight: number): T => ({
  name,
  price,
  cost,
  minutes,
  weight,
});
/** Tratamientos por perfil; precios en USD, costo directo estimado. */
const MENU: Record<string, T[]> = {
  general: [
    t('Profilaxis', 45, 8, 30, 6),
    t('Restauración de resina', 65, 14, 45, 5),
    t('Valoración', 25, 0, 30, 3),
    t('Extracción simple', 60, 12, 30, 2),
    t('Blanqueamiento', 180, 45, 60, 1),
  ],
  rehab: [
    t('Endodoncia', 220, 50, 60, 3),
    t('Corona de zirconio', 380, 140, 60, 2),
    t('Restauración de resina', 65, 14, 45, 3),
    t('Incrustación', 260, 90, 60, 1),
    t('Profilaxis', 45, 8, 30, 2),
  ],
  ortho: [
    t('Control de ortodoncia', 60, 10, 30, 8),
    t('Instalación de brackets', 850, 300, 60, 0.5),
    t('Retenedores', 120, 35, 30, 1),
  ],
  implant: [
    t('Implante dental', 950, 380, 60, 1),
    t('Injerto óseo', 320, 110, 60, 1),
    t('Extracción quirúrgica', 140, 30, 45, 3),
    t('Valoración de implantes', 30, 0, 30, 4),
  ],
};
/** Sillón fijo por profesional y día de la semana: nadie atiende en dos lugares a la vez. */
const PLAN: [string, string, number, number[], keyof typeof MENU][] = [
  ['Gabriela Andrade', 'La Carolina', 0, [1, 2, 3, 4, 5], 'general'],
  ['Martín Cevallos', 'La Carolina', 1, [1, 2, 3, 4, 5, 6], 'general'],
  ['Andrés Salazar', 'La Carolina', 2, [1, 3, 5], 'ortho'],
  ['Esteban Ortiz', 'La Carolina', 2, [2, 4, 6], 'general'],
  ['Paula Jaramillo', 'Cumbayá', 0, [1, 2, 3, 4, 5], 'rehab'],
  ['Carolina Mena', 'Cumbayá', 1, [1, 3, 5], 'implant'],
  ['Andrés Salazar', 'Guayaquil', 0, [2, 4, 6], 'ortho'],
  ['Carolina Mena', 'Guayaquil', 1, [2, 4, 6], 'implant'],
];
const FIRST =
  'Valentina Mateo Camila Sebastián Daniela Nicolás Isabella Santiago Gabriela Alejandro Mariana Joaquín Fernanda Tomás Paula Emilio Andrea Diego Carla Samuel Renata Felipe Antonella Bruno Martina Julián Victoria Matías Ximena Gael Elena Ignacio Rafaela Leonardo Sara Adrián Josefina Esteban Lucía Hugo'.split(
    ' ',
  );
const LAST =
  'Andrade Bravo Cárdenas Delgado Espinoza Flores Guerrero Herrera Jiménez León Mora Naranjo Ortega Pazmiño Quintero Rosales Salazar Torres Unda Vásquez Yépez Zambrano Aguirre Benítez Calderón Durán Endara Fierro Granda Hidalgo Iturralde Játiva Lasso Montalvo Noboa Ordóñez Proaño Ruiz Silva Tamayo'.split(
    ' ',
  );
const CAMPAIGNS = [
  {
    platform: 'Meta',
    campaignId: 'IMP-Q4',
    name: 'Implantes · Quito',
    daily: [3500, 5500],
    kind: 'implant',
  },
  {
    platform: 'Google',
    campaignId: 'ORTO-Q4',
    name: 'Ortodoncia invisible',
    daily: [2500, 4000],
    kind: 'ortho',
  },
  {
    platform: 'TikTok',
    campaignId: 'BLANQ-25',
    name: 'Blanqueamiento express',
    daily: [1800, 3000],
    kind: 'general',
  },
  {
    platform: 'Meta',
    campaignId: 'PROF-2X1',
    name: 'Limpieza 2x1',
    daily: [1200, 2000],
    kind: 'general',
  },
] as const;
const THREADS: [string, string, boolean, string, string][] = [
  [
    'WhatsApp',
    'Hola, ¿cuánto cuesta un implante?',
    false,
    'El implante dental desde USD 950. ¿Le agendo una valoración sin costo?',
    'Sí, el jueves en la tarde',
  ],
  [
    'Instagram',
    'Vi el anuncio de blanqueamiento, ¿tienen promoción?',
    false,
    'Tenemos blanqueamiento express en USD 180 este mes. ¿Desea reservar?',
    '¿Duele? Tengo sensibilidad',
  ],
  [
    'WhatsApp',
    'Se me rompió una muela y me duele mucho',
    true,
    'Lo conecto con recepción para atenderle hoy mismo.',
    'Por favor, es urgente',
  ],
  [
    'Messenger',
    '¿Atienden sábados en Guayaquil?',
    false,
    'Sí, los sábados de 08:30 a 13:00 en Kennedy Norte.',
    'Perfecto, quiero ortodoncia',
  ],
  [
    'WhatsApp',
    'Quiero confirmar mi cita de mañana',
    false,
    'Su cita está confirmada a las 10:00 en La Carolina.',
    'Gracias',
  ],
  [
    'WhatsApp',
    'Necesito reprogramar mi control de ortodoncia',
    false,
    'Tengo disponible martes 09:30 o jueves 15:00.',
    'El jueves',
  ],
  [
    'Instagram',
    '¿Aceptan seguro Salud S.A.?',
    false,
    'Sí, trabajamos con Salud S.A. y BMI por reembolso.',
    'Ok, ¿qué necesito llevar?',
  ],
  [
    'WhatsApp',
    'Me sangran las encías al cepillarme',
    true,
    'Le recomendamos una valoración pronto. Una persona del equipo le escribe ahora.',
    'Gracias, espero',
  ],
  [
    'WhatsApp',
    '¿Puedo pagar con Deuna?',
    false,
    'Sí, aceptamos Deuna, tarjeta y transferencia.',
    'Genial',
  ],
  [
    'Messenger',
    'Precio de brackets para mi hija de 12 años',
    false,
    'La instalación de brackets es USD 850 y los controles USD 60.',
    '¿Tienen financiamiento?',
  ],
  [
    'WhatsApp',
    'Hola, quiero agendar una limpieza',
    false,
    'Con gusto. ¿Prefiere mañana o tarde?',
    'Mañana',
  ],
  [
    'Instagram',
    '¿Cuánto dura una endodoncia?',
    false,
    'Entre 60 y 90 minutos, normalmente en una sesión.',
    'Ok, quiero cita',
  ],
];

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const pickWeighted = (list: T[], r: number) => {
  let n = r * list.reduce((a, x) => a + x.weight, 0);
  return list.find((x) => (n -= x.weight) < 0) ?? list[0]!;
};
function cedula(n: number) {
  const body = `17${String(n % 6)}${String(100000 + n).slice(-6)}`;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let p = Number(body[i]) * (i % 2 === 0 ? 2 : 1);
    if (p > 9) p -= 9;
    sum += p;
  }
  return body + ((10 - (sum % 10)) % 10);
}
const weekday = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay();
const hhmm = (min: number) =>
  String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');

export async function seedShowcase(db: PrismaClient, clinicId: string) {
  const key = { clinicId, kind: 'DEMO', key: 'showcase-v1' };
  if (await db.engagementEntry.findUnique({ where: { clinicId_kind_key: key } })) return;
  const rand = rng(2026);
  const today = localDay();
  const [sites, chairs, members, staff, busy] = await Promise.all([
    db.site.findMany({ where: { clinicId, status: 'ACTIVE' } }),
    db.chair.findMany({ where: { clinicId, active: true }, orderBy: { createdAt: 'asc' } }),
    db.clinicMembership.findMany({
      where: { clinicId, active: true },
      include: { user: { select: { fullName: true, id: true } } },
    }),
    db.practiceRecord.findMany({ where: { clinicId, kind: 'STAFF', deletedAt: null } }),
    db.appointment.findMany({
      where: { clinicId, deletedAt: null, status: { notIn: ['CANCELLED', 'NO_SHOW'] } },
      select: { chairId: true, memberId: true, startsAt: true, endsAt: true },
    }),
  ]);
  const site = (name: string) => sites.find((s) => s.name === name);
  const member = (name: string) => members.find((m) => m.user.fullName.includes(name));
  const owner = members.find((m) => m.role === 'OWNER')!;
  const plan = PLAN.flatMap(([who, where, chairIndex, days, menu]) => {
    const m = member(who),
      s = site(where),
      chair = s && chairs.filter((c) => c.siteId === s.id)[chairIndex];
    return m && s && chair ? [{ m, s, chair, days, menu: MENU[menu]! }] : [];
  });
  if (!plan.length) return;
  // Vacaciones: los días aprobados quedan sin citas para ese profesional.
  const leaves = [
    ['Paula Jaramillo', -24, -20, 'APPROVED', 'Vacaciones de mitad de año'],
    ['Andrés Salazar', 25, 29, 'REQUESTED', 'Congreso de ortodoncia en Lima'],
    ['Martín Cevallos', 40, 44, 'APPROVED', 'Vacaciones familiares'],
    ['Esteban Ortiz', 10, 11, 'REJECTED', 'Coincide con la jornada de prevención'],
  ] as const;
  const off = (m: string, day: string) =>
    leaves.some(
      ([who, a, b, status]) =>
        status === 'APPROVED' &&
        member(who)?.id === m &&
        day >= addDays(today, a) &&
        day <= addDays(today, b),
    );

  // Pacientes: 200 activos y 24 sin visita hace más de seis meses (reactivación).
  const people = Array.from({ length: 224 }, (_, i) => {
    const first = FIRST[i % FIRST.length]!,
      last = LAST[(i * 7) % LAST.length]! + ' ' + LAST[(i * 13 + 5) % LAST.length]!;
    return {
      id: randomUUID(),
      clinicId,
      idType: 'CEDULA' as const,
      idNumber: cedula(5000 + i),
      firstName: first,
      lastName: last,
      sex: i % 2 ? 'M' : 'F',
      birthDate: new Date(
        `${1960 + (i % 50)}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
      ),
      phoneE164: '+59398' + String(1000000 + i * 37).slice(-7),
      whatsappOptIn: i % 5 !== 0,
      marketingOptIn: i % 4 !== 0,
      referralSource: ['Recomendación', 'Redes sociales', 'Buscador web', 'Convenio'][i % 4],
      tags: ['demo'],
      createdAt: new Date(siteInstant(addDays(today, -95 + Math.floor((i / 224) * 90)), '09:00')),
      lastVisitAt: null as Date | null,
    };
  });
  const existing = new Set(
    (
      await db.patient.findMany({
        where: { clinicId, idNumber: { in: people.map((p) => p.idNumber) } },
        select: { idNumber: true },
      })
    ).map((p) => p.idNumber),
  );
  const fresh = people.filter((p) => !existing.has(p.idNumber));
  const active = fresh.slice(0, 200),
    dormant = fresh.slice(200);

  const appointments: {
    id: string;
    clinicId: string;
    siteId: string;
    memberId: string;
    patientId: string;
    chairId: string;
    startsAt: Date;
    endsAt: Date;
    minutes: number;
    status: 'COMPLETED' | 'NO_SHOW' | 'CANCELLED' | 'CONFIRMED' | 'SCHEDULED' | 'CHECKED_IN';
    reason: string;
    recallDays: number;
    notes: string;
    createdAt: Date;
    createdBy: string;
  }[] = [];
  const free = (chairId: string, memberId: string, a: Date, b: Date) =>
    !busy.some(
      (x) => (x.chairId === chairId || x.memberId === memberId) && x.startsAt < b && a < x.endsAt,
    );
  const visits: {
    patient: (typeof active)[number];
    treatment: T;
    day: string;
    doctor: string;
    siteId: string;
  }[] = [];
  const add = (
    p: (typeof active)[number],
    entry: (typeof plan)[number],
    day: string,
    start: number,
    treatment: T,
    status: (typeof appointments)[number]['status'],
  ) => {
    const startsAt = new Date(siteInstant(day, hhmm(start), entry.s.timezone));
    const endsAt = new Date(+startsAt + treatment.minutes * 60000);
    if (!free(entry.chair.id, entry.m.id, startsAt, endsAt)) return false;
    busy.push({ chairId: entry.chair.id, memberId: entry.m.id, startsAt, endsAt });
    appointments.push({
      id: randomUUID(),
      clinicId,
      siteId: entry.s.id,
      memberId: entry.m.id,
      patientId: p.id,
      chairId: entry.chair.id,
      startsAt,
      endsAt,
      minutes: treatment.minutes,
      status,
      reason: treatment.name,
      recallDays: treatment.name === 'Profilaxis' ? 180 : 0,
      notes: '',
      createdAt: new Date(+startsAt - (2 + Math.floor(rand() * 10)) * 86400000),
      createdBy: owner.userId,
    });
    if (status === 'COMPLETED') {
      visits.push({ patient: p, treatment, day, doctor: entry.m.id, siteId: entry.s.id });
      if (!p.lastVisitAt || p.lastVisitAt < startsAt) p.lastVisitAt = startsAt;
    }
    return true;
  };
  // Cada sede tiene su grupo de pacientes; ortodoncia repite controles con los mismos.
  const pool = (e: (typeof plan)[number]) => {
    const i = sites.findIndex((s) => s.id === e.s.id);
    return active.filter((_, j) => j % 3 === i % 3);
  };
  const [hh, mm] = new Date()
    .toLocaleTimeString('en-GB', { timeZone: 'America/Guayaquil' })
    .split(':')
    .map(Number);
  const nowMinute = hh! * 60 + mm!;
  for (let offset = -90; offset <= 14; offset++) {
    const day = addDays(today, offset);
    for (const e of plan) {
      if (!e.days.includes(weekday(day)) || off(e.m.id, day)) continue;
      const list = pool(e);
      let minute = 9 * 60;
      const target = offset > 0 ? 3 + Math.floor(rand() * 3) : 5 + Math.floor(rand() * 3);
      for (let n = 0; n < target && minute < 17 * 60; n++) {
        const treatment = pickWeighted(e.menu, rand());
        const p = list[Math.floor(rand() * list.length)]!;
        const roll = rand();
        // Hoy: lo anterior ya se atendió, lo de la hora actual está en clínica, lo demás confirmado.
        const status =
          offset === 0
            ? minute + treatment.minutes < nowMinute
              ? 'COMPLETED'
              : minute <= nowMinute
                ? 'CHECKED_IN'
                : 'CONFIRMED'
            : offset > 0
              ? offset <= 3
                ? 'CONFIRMED'
                : 'SCHEDULED'
              : roll < 0.84
                ? 'COMPLETED'
                : roll < 0.93
                  ? 'NO_SHOW'
                  : 'CANCELLED';
        add(p, e, day, minute, treatment, status);
        minute += treatment.minutes + (rand() < 0.5 ? 0 : 15);
      }
    }
  }
  // Reactivación: última profilaxis hace 7 a 10 meses y nada agendado.
  const general = plan.filter((e) => e.menu === MENU.general);
  dormant.forEach((p, i) => {
    const e = general[i % general.length]!;
    let day = addDays(today, -215 - i * 3);
    while (!e.days.includes(weekday(day))) day = addDays(day, -1);
    add(p, e, day, 10 * 60 + (i % 4) * 30, MENU.general![0]!, 'COMPLETED');
  });

  // Campañas: el primer contacto llega unos días antes de la primera cita del paciente.
  const firstVisit = new Map<string, (typeof appointments)[number]>();
  for (const a of [...appointments].sort((x, y) => +x.startsAt - +y.startsAt))
    if (!firstVisit.has(a.patientId)) firstVisit.set(a.patientId, a);
  // El paciente aparece en el sistema cuando pidió su primera cita.
  for (const p of fresh) {
    const a = firstVisit.get(p.id);
    if (a) p.createdAt = a.createdAt;
  }
  const touches: { patientId: string; at: Date; c: (typeof CAMPAIGNS)[number] }[] = [];
  // Contactos repartidos en todo el período: algunos pacientes llegan por una campaña antes de una cita.
  const touched = new Set<string>();
  for (const a of [...appointments].sort((x, y) => +x.startsAt - +y.startsAt)) {
    if (a.startsAt < new Date(siteInstant(addDays(today, -80), '00:00'))) continue;
    if (touched.has(a.patientId) || rand() > 0.03) continue;
    touched.add(a.patientId);
    const patientId = a.patientId;
    const kind = MENU.ortho!.some((x) => x.name === a.reason)
      ? 'ortho'
      : MENU.implant!.some((x) => x.name === a.reason)
        ? 'implant'
        : 'general';
    const options = CAMPAIGNS.filter((c) => c.kind === kind);
    const c = options[Math.floor(rand() * options.length)]!;
    touches.push({ patientId, at: new Date(+a.createdAt - 3600000 * (2 + rand() * 30)), c });
  }

  // Presupuestos: aceptados antes de los tratamientos grandes; enviados, rechazados y vencidos aparte.
  const quotes: {
    patientId: string;
    siteId: string;
    memberId: string;
    status: string;
    title: string;
    lines: [string, number][];
    at: Date;
  }[] = [];
  for (const v of visits)
    if (v.treatment.price >= 220 && rand() < 0.8)
      quotes.push({
        patientId: v.patient.id,
        siteId: v.siteId,
        memberId: v.doctor,
        status: 'ACCEPTED',
        title: 'Plan · ' + v.treatment.name,
        lines: [[v.treatment.name, v.treatment.price]],
        at: new Date(siteInstant(addDays(v.day, -(3 + Math.floor(rand() * 10))), '11:00')),
      });
  const pending = [
    ['Implante dental', 950],
    ['Corona de zirconio', 380],
    ['Instalación de brackets', 850],
    ['Blanqueamiento', 180],
    ['Endodoncia', 220],
  ] as const;
  for (let i = 0; i < 34; i++) {
    const v = visits[Math.floor(rand() * visits.length)]!;
    const [name, price] = pending[i % pending.length]!;
    const status = i < 16 ? 'SENT' : i < 22 ? 'OPENED' : i < 30 ? 'REJECTED' : 'EXPIRED';
    quotes.push({
      patientId: v.patient.id,
      siteId: v.siteId,
      memberId: v.doctor,
      status,
      title: 'Plan · ' + name,
      lines: [
        [name, price],
        ...(price >= 380 ? ([['Valoración y radiografía', 35]] as [string, number][]) : []),
      ],
      at: new Date(
        siteInstant(
          addDays(today, status === 'REJECTED' ? -35 - i * 2 : -Math.floor(rand() * 25)),
          '12:00',
        ),
      ),
    });
  }

  // Caja: cada cita atendida genera su cobro; gastos fijos y variables por sede.
  const methods = ['CASH', 'CARD', 'TRANSFER', 'CARD', 'TRANSFER'] as const;
  const ops: Prisma.ClinicOperationCreateManyInput[] = [];
  const op = (
    kind: string,
    siteId: string,
    day: string,
    label: string,
    reference: string,
    amountCents: number,
    data: object,
  ) =>
    ops.push({
      clinicId,
      siteId,
      kind,
      day: new Date(day),
      label,
      reference,
      amountCents,
      requestKey: randomUUID(),
      createdBy: owner.userId,
      createdAt: new Date(siteInstant(day, '18:00')),
      data: { ...data, source: 'seed-demo' },
    });
  let invoiceNo = 1200;
  for (const v of visits.filter((x) => x.day >= addDays(today, -90))) {
    const amount = v.treatment.price * 100;
    const patient = v.patient.firstName + ' ' + v.patient.lastName.split(' ')[0];
    op(
      'CASH_IN',
      v.siteId,
      v.day,
      v.treatment.name + ' · ' + patient,
      v.treatment.cost ? 'TREATMENT' : 'CONSULT',
      amount,
      {
        method: methods[Math.floor(rand() * methods.length)],
        doctorId: v.doctor,
        treatment: v.treatment.name,
        directCostCents: String(v.treatment.cost * 100),
        patientId: v.patient.id,
      },
    );
    if (amount >= 6000 && rand() < 0.75)
      op(
        'INVOICE',
        v.siteId,
        v.day,
        v.treatment.name + ' · ' + patient,
        '001-001-' + String(++invoiceNo).padStart(9, '0'),
        amount,
        {
          status: 'ISSUED',
          patientId: v.patient.id,
          lines: [{ treatment: v.treatment.name, amountCents: amount }],
        },
      );
  }
  const months = [
    ...new Set(Array.from({ length: 91 }, (_, i) => addDays(today, -90 + i).slice(0, 7))),
  ];
  const rent: Record<string, number> = {
    'La Carolina': 180000,
    Cumbayá: 140000,
    Guayaquil: 110000,
  };
  for (const s of sites.filter((x) => rent[x.name])) {
    for (const m of months) {
      const day = m + '-05';
      if (day > today || day < addDays(today, -90)) continue;
      op('CASH_OUT', s.id, day, 'Arriendo del local · ' + s.name, 'RENT', rent[s.name]!, {
        method: 'TRANSFER',
      });
      op(
        'CASH_OUT',
        s.id,
        m + '-12',
        'Luz, agua e internet',
        'OTHER',
        14000 + Math.floor(rand() * 9000),
        { method: 'TRANSFER' },
      );
    }
    for (let d = -88; d <= 0; d += 7) {
      op(
        'CASH_OUT',
        s.id,
        addDays(today, d),
        'Insumos y materiales dentales',
        'SUPPLIES',
        18000 + Math.floor(rand() * 34000),
        { method: rand() < 0.5 ? 'TRANSFER' : 'CARD' },
      );
      if ((d / 7) % 2 === 0)
        op(
          'CASH_OUT',
          s.id,
          addDays(today, d + 2),
          'Laboratorio dental · coronas y férulas',
          'LAB',
          25000 + Math.floor(rand() * 45000),
          { method: 'TRANSFER' },
        );
    }
  }
  // La inversión en publicidad sale de caja una vez al mes, por el total de cada plataforma.
  const spend: {
    platform: string;
    campaignId: string;
    name: string;
    day: string;
    cents: number;
  }[] = [];
  for (const c of CAMPAIGNS)
    for (let d = -75; d <= 0; d++)
      spend.push({
        ...c,
        day: addDays(today, d),
        cents: c.daily[0] + Math.floor(rand() * (c.daily[1] - c.daily[0])),
      });
  // Cada sede paga su parte de la publicidad del mes.
  const paying = sites.filter((x) => rent[x.name]);
  for (const m of months) {
    const total = spend.filter((s) => s.day.startsWith(m)).reduce((a, s) => a + s.cents, 0);
    for (const s of total ? paying : [])
      op(
        'CASH_OUT',
        s.id,
        m + '-28' <= today ? m + '-28' : today,
        'Publicidad digital (Meta, Google, TikTok)',
        'OTHER',
        Math.round(total / paying.length),
        { method: 'CARD' },
      );
  }

  // Nómina de los tres últimos meses: producción real de caja de cada profesional.
  const payroll: { memberId: string; siteId: string; data: object; createdAt: Date }[] = [];
  const lastMonths = months.slice(-3);
  for (const s of staff) {
    const profile = s.data as { baseCents: number; commissionPct: number; contract: string };
    for (const period of lastMonths) {
      const production = visits
        .filter((v) => v.doctor === s.memberId && v.day.startsWith(period))
        .reduce((a, v) => a + v.treatment.price * 100, 0);
      const bonus = production > 400000 ? 10000 : 0;
      const deduction =
        profile.contract === 'EMPLOYEE' ? Math.round(profile.baseCents * 0.0945) : 0;
      const totals = payrollTotals(
        profile.baseCents,
        production,
        profile.commissionPct,
        bonus,
        deduction,
      );
      if (!profile.baseCents && !production) continue;
      payroll.push({
        memberId: s.memberId!,
        siteId: plan.find((e) => e.m.id === s.memberId)?.s.id ?? paying[0]!.id, // sede principal según la agenda
        createdAt: new Date(siteInstant(period + '-28' <= today ? period + '-28' : today, '17:00')),
        data: {
          period,
          baseCents: profile.baseCents,
          productionCents: production,
          commissionPct: profile.commissionPct,
          bonusCents: bonus,
          deductionCents: deduction,
          ...totals,
          status: 'APPROVED',
          notes: deduction
            ? 'Aporte personal IESS 9,45 %' + (bonus ? ' · bono por metas' : '')
            : bonus
              ? 'Bono por metas'
              : '',
        },
      });
    }
  }
  for (const p of payroll) {
    const d = p.data as { period: string; netCents: number; status: string };
    if (d.netCents)
      op(
        'CASH_OUT',
        p.siteId,
        [addDays(addDays(d.period + '-28', 8).slice(0, 7) + '-01', -1), today].sort()[0]!, // último día del mes
        'Pago de nómina ' + d.period,
        'STAFF',
        d.netCents,
        { method: 'TRANSFER', memberId: p.memberId },
      );
  }

  await db.$transaction(
    async (tx) => {
      await tx.patient.createMany({ data: fresh });
      await tx.appointment.createMany({ data: appointments });
      await tx.clinicOperation.createMany({ data: ops });
      for (const q of quotes) {
        const row = await tx.quote.create({
          data: {
            clinicId,
            siteId: q.siteId,
            patientId: q.patientId,
            memberId: q.memberId,
            title: q.title,
            status: q.status as 'ACCEPTED',
            validUntil: new Date(addDays(localDay(q.at), 30)),
            createdBy: owner.userId,
            createdAt: q.at,
            updatedAt: new Date(+q.at + 86400000 * (q.status === 'SENT' ? 0 : 2)),
          },
        });
        await tx.quoteLine.createMany({
          data: q.lines.map(([description, price], i) => ({
            clinicId,
            quoteId: row.id,
            position: i + 1,
            description,
            quantity: 1,
            unitPrice: price.toFixed(2),
          })),
        });
      }
      const hash = (s: string) => createHash('sha256').update(s).digest('hex');
      await tx.engagementEntry.createMany({
        data: [
          ...spend.map((s) => ({
            clinicId,
            kind: 'AD_SPEND',
            key: hash(JSON.stringify([s.platform, s.campaignId, s.day])),
            data: {
              platform: s.platform,
              campaignId: s.campaignId,
              name: s.name,
              day: s.day,
              cents: s.cents,
              currency: 'USD',
              source: 'seed-demo',
            },
          })),
          ...touches.map((x, i) => ({
            clinicId,
            kind: 'AD_TOUCH',
            key: 'showcase-touch-' + i,
            createdAt: x.at,
            data: {
              platform: x.c.platform,
              campaignId: x.c.campaignId,
              name: x.c.name,
              thread: 'showcase-thread-' + i,
              patientId: x.patientId,
              medium: 'cpc',
              content: '',
              term: '',
              adId: '',
              clickFingerprint: '',
            },
          })),
          ...plan.map((e) => ({
            clinicId,
            siteId: e.s.id,
            kind: 'HOURS',
            key: e.m.id + ':' + e.s.id,
            data: {
              enabled: true,
              chairId: e.chair.id,
              start: '08:30',
              end: '17:30',
              days: e.days,
              minutes: '30',
            },
          })),
          ...THREADS.map(([channel, input, urgent, reply, last], i) => {
            const p = active[(i * 11) % active.length]!;
            const at = +new Date() - (i * 47 + 5) * 60000;
            return {
              clinicId,
              siteId: sites[i % sites.length]!.id,
              kind: 'THREAD',
              key: hash('showcase-thread:' + i),
              createdAt: new Date(at - 900000),
              data: {
                name: p.firstName + ' ' + p.lastName.split(' ')[0],
                channel,
                human: urgent,
                urgent,
                patientId: i % 3 === 0 ? p.id : undefined,
                memo: urgent ? 'Derivado a recepción por dolor' : '',
                period: i % 2 ? 'afternoon' : 'morning',
                demo: true,
                messages: [
                  {
                    at: new Date(at - 900000).toISOString(),
                    input,
                    reply,
                    eventId: 'showcase-' + i + '-a',
                  },
                  {
                    at: new Date(at).toISOString(),
                    input: last,
                    reply: urgent ? '' : 'Listo, le confirmo en un momento.',
                    eventId: 'showcase-' + i + '-b',
                  },
                ],
              },
            };
          }),
        ],
        skipDuplicates: true,
      });
      for (const [who, a, b, status, notes] of leaves) {
        const m = member(who);
        if (m)
          await tx.leave.create({
            data: {
              clinicId,
              memberId: m.id,
              startsOn: new Date(addDays(today, a)),
              endsOn: new Date(addDays(today, b)),
              status,
              notes,
              createdBy: m.userId,
            },
          });
      }
      await tx.practiceRecord.createMany({
        data: payroll.map((p) => ({
          clinicId,
          kind: 'PAYROLL',
          memberId: p.memberId,
          data: p.data,
          createdAt: p.createdAt,
          createdBy: owner.userId,
        })),
      });
      await tx.engagementEntry.create({
        data: { ...key, data: { patients: fresh.length, appointments: appointments.length } },
      });
    },
    { timeout: 120000 },
  );
  console.log(
    `Historia demo: ${fresh.length} pacientes, ${appointments.length} citas, ${ops.length} movimientos, ${quotes.length} presupuestos, ${touches.length} contactos de campañas.`,
  );
}
