import { createHash } from 'node:crypto';
import { addDays, daysInclusive, localDay } from '@dental/shared';
import type { PrismaClient } from '../../generated/prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { writeRecord } from '../practice/application/write-record';

/** Insumos de demo: [código, nombre]. Los usos con lote descuentan de la misma sede. */
const MATERIALS = {
  'RES-A2': 'Resina compuesta A2 (jeringa 4 g)',
  'ADH-U': 'Adhesivo universal 5 ml',
  'ANES-LID': 'Lidocaína 2% con epinefrina (cartucho)',
  'IMP-4010': 'Implante cónico 4.0 × 10 mm',
  'INJ-BIO': 'Injerto óseo xenogénico 0.5 g',
  'SUT-40': 'Sutura reabsorbible 4-0',
  'ENDO-25': 'Limas rotatorias 25/.04 (blíster)',
  'GUT-25': 'Conos de gutapercha 25/.04',
  'GUA-M': 'Guantes de nitrilo talla M (caja)',
} as const;
type Code = keyof typeof MATERIALS;
/** [sede, código, unidades iniciales, proveedor]. */
const STOCK: [string, Code, number, string][] = [
  ['La Carolina', 'RES-A2', 10, 'Dental Andina'],
  ['La Carolina', 'ADH-U', 4, 'Dental Andina'],
  ['La Carolina', 'ANES-LID', 50, 'Farmadent'],
  ['La Carolina', 'ENDO-25', 6, 'Endo Supply'],
  ['La Carolina', 'GUA-M', 20, 'Bioseguridad EC'],
  ['Cumbayá', 'IMP-4010', 3, 'Implant Pro'],
  ['Cumbayá', 'INJ-BIO', 2, 'Implant Pro'],
  ['Cumbayá', 'SUT-40', 12, 'Farmadent'],
  ['Cumbayá', 'ANES-LID', 30, 'Farmadent'],
  ['Guayaquil', 'ANES-LID', 25, 'Farmadent'],
  ['Guayaquil', 'GUT-25', 8, 'Endo Supply'],
  ['Guayaquil', 'SUT-40', 1, 'Farmadent'],
  ['Guayaquil', 'GUA-M', 10, 'Bioseguridad EC'],
];
/** Usos clínicos: [paciente, sede, procedimiento, pieza, código, lote, ciclo, caduca en días, días atrás]. */
const USES: [string, string, string, number, Code, string, string, number, number][] = [
  [
    'Ana',
    'La Carolina',
    'Endodoncia · instrumentación',
    16,
    'ENDO-25',
    'EL2507-31',
    'EST-LC-0412',
    540,
    6,
  ],
  [
    'Ana',
    'La Carolina',
    'Anestesia infiltrativa',
    16,
    'ANES-LID',
    'LD2601-08',
    'N/A · desechable',
    300,
    6,
  ],
  [
    'Jorge',
    'Cumbayá',
    'Colocación de implante',
    36,
    'IMP-4010',
    'IP2411-552',
    'EST-CU-0218',
    900,
    12,
  ],
  ['Jorge', 'Cumbayá', 'Injerto óseo alveolar', 36, 'INJ-BIO', 'XB2502-77', 'EST-CU-0218', 420, 12],
  [
    'Jorge',
    'Cumbayá',
    'Sutura post-quirúrgica',
    36,
    'SUT-40',
    'SR2509-14',
    'N/A · estéril de fábrica',
    700,
    12,
  ],
  ['Lucía', 'Guayaquil', 'Extracción simple', 48, 'ANES-LID', 'LD2601-08', 'EST-GY-0107', 300, 3],
  [
    'Lucía',
    'Guayaquil',
    'Sutura post-extracción',
    48,
    'SUT-40',
    'SR2509-14',
    'EST-GY-0107',
    700,
    3,
  ],
  // Lote vencido a propósito: la tabla lo marca para revisar el retiro.
  [
    'Diego',
    'La Carolina',
    'Restauración de resina',
    46,
    'RES-A2',
    'RA2311-09',
    'EST-LC-0398',
    -10,
    20,
  ],
  [
    'Sofía',
    'Guayaquil',
    'Endodoncia · obturación',
    21,
    'GUT-25',
    'GP2506-40',
    'EST-GY-0102',
    480,
    1,
  ],
];

/** Los UUID estables permiten volver a ejecutar el seed sin duplicar ingresos o movimientos. */
function demoKey(clinicId: string, label: string) {
  const hash = createHash('sha256')
    .update(clinicId + '|ops-demo|' + label)
    .digest('hex');
  return (
    hash.slice(0, 8) +
    '-' +
    hash.slice(8, 12) +
    '-4' +
    hash.slice(13, 16) +
    '-a' +
    hash.slice(17, 20) +
    '-' +
    hash.slice(20, 32)
  );
}
/** [tratamiento, profesional, precio, costo directo] para el historial de un año del tablero. */
const CATALOG = [
  ['Endodoncia molar', 'Paula Jaramillo', 28000, 6500],
  ['Resina compuesta', 'Martín Cevallos', 6500, 1200],
  ['Implante dental', 'Carolina Mena', 95000, 38000],
  ['Ortodoncia · control mensual', 'Andrés Salazar', 6000, 800],
  ['Endodoncia unirradicular', 'Martín Cevallos', 18000, 4000],
  ['Profilaxis y fluorización', 'Paula Jaramillo', 4500, 600],
  ['Corona de zirconio', 'Gabriela Andrade', 42000, 16000],
  ['Ortodoncia · instalación de brackets', 'Andrés Salazar', 45000, 12000],
  ['Blanqueamiento', 'Gabriela Andrade', 22000, 5000],
] as const;
const METHODS = ['CARD', 'TRANSFER', 'CASH'] as const;

export async function seedOperations(db: PrismaClient, clinicId: string) {
  const member = await db.clinicMembership.findFirst({
    where: { clinicId, active: true, role: 'OWNER' },
  });
  const sites = await db.site.findMany({
    where: { clinicId, status: 'ACTIVE' },
    orderBy: { name: 'asc' },
  });
  if (!sites.length || !member) return;
  const today = localDay();
  const first = sites[0]!;
  const second = sites[1] ?? first;
  const audit = new AuditService();
  const rows = [
    {
      kind: 'CASH_IN',
      siteId: first.id,
      offset: -7,
      label: 'Demo · rehabilitación oral',
      reference: 'TREATMENT',
      amountCents: 18500,
      data: {
        method: 'CARD',
        doctorId: member.id,
        treatment: 'Rehabilitación',
        directCostCents: '7200',
      },
    },
    {
      kind: 'CASH_IN',
      siteId: second.id,
      offset: -5,
      label: 'Demo · controles preventivos',
      reference: 'CONSULT',
      amountCents: 9800,
      data: { method: 'CASH', doctorId: member.id },
    },
    {
      kind: 'CASH_OUT',
      siteId: first.id,
      offset: -4,
      label: 'Demo · compra de resinas',
      reference: 'SUPPLIES',
      amountCents: 6200,
      data: { method: 'TRANSFER' },
    },
    {
      kind: 'CASH_IN',
      siteId: first.id,
      offset: -2,
      label: 'Demo · tratamiento restaurador',
      reference: 'TREATMENT',
      amountCents: 24500,
      data: {
        method: 'TRANSFER',
        doctorId: member.id,
        treatment: 'Restauración',
        directCostCents: '5800',
      },
    },
    {
      kind: 'CASH_OUT',
      siteId: second.id,
      offset: -2,
      label: 'Demo · servicio de laboratorio',
      reference: 'LAB',
      amountCents: 3500,
      data: { method: 'TRANSFER' },
    },
    {
      kind: 'CASH_IN',
      siteId: second.id,
      offset: 0,
      label: 'Demo · consulta de valoración',
      reference: 'CONSULT',
      amountCents: 5500,
      data: { method: 'CASH', doctorId: member.id },
    },
    {
      kind: 'STOCK_IN',
      siteId: first.id,
      offset: 0,
      label: 'Resina universal · demo',
      reference: 'RES-A2',
      units: 12,
      data: { detail: 'Inventario inicial de demostración' },
    },
    {
      kind: 'LAB',
      siteId: second.id,
      offset: 0,
      label: 'Corona de demostración',
      reference: 'Laboratorio de ejemplo',
      data: { status: 'IN_PROGRESS', workCode: 'LAB-DEMO-001', dueOn: addDays(today, 4) },
    },
  ];
  const siteId = (name: string) => (sites.find((s) => s.name === name) ?? first).id;
  const patients = await db.patient.findMany({ where: { clinicId, deletedAt: null } });
  const extra = [
    ...STOCK.map(([site, code, units, supplier]) => ({
      key: `in|${site}|${code}`,
      kind: 'STOCK_IN',
      siteId: siteId(site),
      offset: -30,
      label: MATERIALS[code],
      reference: code,
      units,
      data: { detail: 'Compra a ' + supplier },
    })),
    ...USES.map(([first, site, procedure, tooth, code, lot, , , ago]) => ({
      key: `out|${first}|${code}|${lot}`,
      kind: 'STOCK_OUT',
      siteId: siteId(site),
      offset: -ago,
      label: MATERIALS[code],
      reference: code,
      units: -1,
      data: { detail: `Uso en ${first} · ${procedure} · pieza ${tooth} · lote ${lot}` },
    })),
    {
      key: 'cash|implantes',
      kind: 'CASH_OUT',
      siteId: siteId('Cumbayá'),
      offset: -30,
      label: 'Demo · compra de implantes y biomateriales',
      reference: 'SUPPLIES',
      amountCents: 96000,
      data: { method: 'TRANSFER' },
    },
    ...(
      [
        [
          'Corona de zirconio pieza 26 · Ana Paredes',
          'La Carolina',
          'LAB-2026-014',
          'REQUESTED',
          6,
        ],
        ['Guía quirúrgica pieza 36 · Jorge Villacís', 'Cumbayá', 'LAB-2026-009', 'RECEIVED', -14],
        ['Placa de descarga · Lucía Benítez', 'Guayaquil', 'LAB-2026-011', 'IN_PROGRESS', -2],
        [
          'Provisional acrílico pieza 46 · Diego Espinosa',
          'La Carolina',
          'LAB-2026-016',
          'IN_PROGRESS',
          3,
        ],
      ] as const
    ).map(([label, site, workCode, status, due]) => ({
      key: 'lab|' + workCode,
      kind: 'LAB',
      siteId: siteId(site),
      offset: -5,
      label,
      reference: 'Laboratorio Dental Andino',
      data: { status, workCode, dueOn: addDays(today, due) },
    })),
  ];
  const doctors = await db.clinicMembership.findMany({
    where: { clinicId, active: true, role: { in: ['OWNER', 'DENTIST', 'SPECIALIST'] } },
    select: { id: true, user: { select: { fullName: true } } },
  });
  const doctorId = (name: string) =>
    (doctors.find((d) => d.user.fullName.includes(name)) ?? member).id;
  const history: {
    key: string;
    kind: 'INVOICE' | 'CASH_IN' | 'CASH_OUT';
    siteId: string;
    offset: number;
    label: string;
    reference: string;
    amountCents: number;
    data: Record<string, string | { treatment: string; amountCents: number }[]>;
  }[] = [];
  // Un año de historia para el tablero. La agenda demo (demo-showcase) ya cubre los últimos 90 días
  // con su escala; aquí se completan los meses anteriores (creciendo hasta esa escala) y los días
  // posteriores al último cobro registrado, sin superponerse.
  const lastCash = await db.clinicOperation.findFirst({
    where: { clinicId, kind: 'CASH_IN' },
    orderBy: { day: 'desc' },
    select: { day: true },
  });
  const latest = lastCash?.day.toISOString().slice(0, 10) ?? today;
  const covered = (ago: number) => ago <= 90 && addDays(today, -ago) <= latest;
  // [sede, cobros por día a escala completa, tratamientos que concentra]
  const MIX = [
    ['Cumbayá', 3, ['Implante', 'Corona', 'Endodoncia molar', 'Blanqueamiento', 'Profilaxis']],
    [
      'La Carolina',
      5,
      ['Resina', 'Endodoncia uni', 'Profilaxis', 'Endodoncia molar', 'Corona', 'Blanqueamiento'],
    ],
    [
      'Guayaquil',
      5,
      [
        'Ortodoncia · control',
        'Ortodoncia · instalación',
        'Resina',
        'Profilaxis',
        'Endodoncia uni',
      ],
    ],
    ['Los Chillos', 1, ['Profilaxis', 'Resina', 'Blanqueamiento']],
  ] as const;
  // 400 días: el tablero muestra 12 meses cerrados completos más el mes en curso.
  for (let ago = 0; ago <= 400; ago++) {
    const day = addDays(today, -ago);
    if (new Date(day + 'T12:00:00Z').getUTCDay() === 0 || covered(ago)) continue;
    // Hace un año la clínica facturaba ~55 % de lo actual; Los Chillos abrió hace ~45 días.
    const growth = ago <= 90 ? 1 : Math.max(0.5, 0.55 + (0.45 * (364 - ago)) / 274);
    MIX.forEach(([name, base, mix], si) => {
      if (name === 'Los Chillos' && ago > 45) return;
      const site = sites.find((s) => s.name === name);
      if (!site) return;
      const count = Math.max(1, Math.round(base * growth * (0.8 + ((ago * 13 + si * 7) % 5) / 10)));
      for (let k = 0; k < count; k++) {
        const prefix = mix[(ago * 3 + k * 2 + si) % mix.length]!;
        const [treatment, doctor, price, cost] = CATALOG.find(([t]) => t.startsWith(prefix))!;
        const number =
          'FAC-' + String(si + 1).padStart(3, '0') + '-' + day.replaceAll('-', '') + '-' + k;
        history.push(
          {
            key: 'hist|inv|' + number,
            kind: 'INVOICE',
            siteId: site.id,
            offset: -ago,
            label: treatment,
            reference: number,
            amountCents: price,
            data: { status: 'ISSUED', lines: [{ treatment, amountCents: price }] },
          },
          {
            key: 'hist|cash|' + number,
            kind: 'CASH_IN',
            siteId: site.id,
            offset: -ago,
            label: 'Cobro · ' + treatment,
            reference: 'TREATMENT',
            amountCents: price,
            data: {
              method: METHODS[(ago + k) % 3]!,
              doctorId: doctorId(doctor),
              treatment,
              directCostCents: String(cost),
            },
          },
        );
      }
    });
  }
  // Gastos mensuales por sede [arriendo, nómina, insumos, laboratorio] en la escala de la agenda demo.
  const COSTS: Record<string, readonly [number, number, number, number]> = {
    Cumbayá: [140000, 1400000, 260000, 300000],
    'La Carolina': [180000, 1000000, 200000, 120000],
    Guayaquil: [110000, 900000, 80000, 40000],
  };
  // El showcase paga a cada profesional en su sede principal; una sede sin nómina ese mes recibe la de su personal.
  const paid = new Set(
    (
      await db.clinicOperation.findMany({
        where: { clinicId, kind: 'CASH_OUT', reference: 'STAFF' },
        select: { siteId: true, day: true },
      })
    ).map((r) => r.siteId + r.day.toISOString().slice(0, 7)),
  );
  for (let m = 0; m < 14; m++) {
    const month = new Date(today + 'T12:00:00Z');
    month.setUTCDate(1);
    month.setUTCMonth(month.getUTCMonth() - m);
    for (const s of sites) {
      const costs = COSTS[s.name];
      if (!costs) continue;
      (
        [
          [3, 'Arriendo del local · ' + s.name, 'RENT', costs[0]],
          [6, 'Nómina del personal', 'STAFF', costs[1]],
          [14, 'Insumos y materiales dentales', 'SUPPLIES', costs[2]],
          [21, 'Laboratorio dental · coronas y férulas', 'LAB', costs[3]],
        ] as const
      ).forEach(([dayOfMonth, label, reference, amount]) => {
        const day = addDays(month.toISOString().slice(0, 10), dayOfMonth - 1);
        const ago = daysInclusive(day, today) - 1;
        const unpaid = reference === 'STAFF' && !paid.has(s.id + day.slice(0, 7));
        if (ago < 0 || (covered(ago) && !unpaid)) return;
        history.push({
          key: 'hist|out|' + day + '|' + reference + '|' + s.name,
          kind: 'CASH_OUT',
          siteId: s.id,
          offset: -ago,
          label,
          reference,
          // ±6 % por mes para que la serie no sea plana.
          amountCents: Math.round(amount * (0.94 + ((m * 7 + dayOfMonth) % 13) / 100)),
          data: { method: 'TRANSFER' },
        });
      });
    }
  }
  await db.$transaction(
    async (tx) => {
      for (const { offset, data, key, ...row } of [
        ...rows.map((r) => ({ ...r, key: r.label })),
        ...extra,
        ...history,
      ]) {
        const requestKey = demoKey(clinicId, key);
        if (
          await tx.clinicOperation.findUnique({
            where: { clinicId_requestKey: { clinicId, requestKey } },
          })
        )
          continue;
        const result = await tx.clinicOperation.create({
          data: {
            ...row,
            clinicId,
            createdBy: member.userId,
            requestKey,
            day: new Date(addDays(today, offset)),
            data: { ...data, source: 'seed-demo' },
          },
        });
        await audit.record(tx, {
          action: 'CREATE',
          entity: 'operations.' + row.kind,
          entityId: result.id,
          diff: { source: 'seed-demo' },
          override: { clinicId, userId: member.userId, membershipId: member.id, role: member.role },
        });
      }
      for (const [first, site, procedure, tooth, code, lot, cycle, expires, ago] of USES) {
        const patient = patients.find((p) => p.firstName === first);
        if (!patient) continue;
        if (
          await tx.practiceRecord.findFirst({
            where: {
              clinicId,
              kind: 'TRACE',
              patientId: patient.id,
              data: { path: ['lot'], equals: lot },
            },
          })
        )
          continue;
        const data = {
          procedure,
          tooth,
          material: MATERIALS[code],
          lot,
          sterilizationCycle: cycle,
          expiresOn: addDays(today, expires),
          notes: `Atención del ${addDays(today, -ago)} · descontado de ${site} (${code}).`,
        };
        const row = await writeRecord(tx, {
          clinicId,
          kind: 'TRACE',
          patientId: patient.id,
          siteId: siteId(site),
          createdBy: member.userId,
          data,
        });
        await audit.record(tx, {
          action: 'CREATE',
          entity: 'practice.TRACE',
          entityId: row.id,
          patientId: patient.id,
          diff: { source: 'seed-demo', current: data },
          override: { clinicId, userId: member.userId, membershipId: member.id, role: member.role },
        });
      }
    },
    { timeout: 300_000 },
  ); // un año de historia con auditoría por fila
}
