import { writeRecord } from './modules/practice/application/write-record';
/**
 * Seed de demostración. Idempotente. Corre con el rol dueño (provisión de clínicas).
 * Crea la clínica demo, su equipo con contraseñas aleatorias (en .local/, fuera de Git) y 5 pacientes
 * ficticios con cédulas válidas generadas y ejemplos de operación clínica si aún no existen.
 */
import { randomBytes } from 'node:crypto';
import { seedDemoFunnel } from './modules/engagement/seed-funnel';
import { seedContact } from './modules/engagement/seed-contact';
import { seedOperations } from './modules/operations/demo-seed';
import { seedShowcase } from './demo-showcase';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { siteInstant, addDays, localDay, type RecordKind } from '@dental/shared';
import { AuditService } from './common/audit/audit.service';
import { MODULE_CODES, type Role } from '@dental/domain';
import { PrismaClient } from './generated/prisma/client';
import { hashPassword } from './modules/identity/auth.service';

const url = process.env.DATABASE_OWNER_URL;
if (!url) throw new Error('Falta DATABASE_OWNER_URL (pnpm run configure).');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

/** Cédula ficticia válida: provincia 17 (Pichincha), tercer dígito 0–5, verificador módulo 10. */
function fakeCedula(n: number): string {
  const body = `17${String(n % 6)}${String(100000 + n).slice(-6)}`;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let p = Number(body[i]) * (i % 2 === 0 ? 2 : 1);
    if (p > 9) p -= 9;
    sum += p;
  }
  return body + ((10 - (sum % 10)) % 10);
}

async function clinic(
  slug: string,
  name: string,
  sites: Array<{ name: string; address: string; chairs: number }>,
) {
  const c = await db.clinic.upsert({
    where: { slug },
    create: {
      slug,
      name,
      brandColors: { primary: '#0b5fa5', accent: '#11a683' },
      deploymentMode: 'DEDICATED',
      settings: { sessionIdleMinutes: 30, messagingWindow: { start: '08:00', end: '19:00' } },
    },
    update: { deploymentMode: 'DEDICATED' },
  });
  for (const m of MODULE_CODES) {
    await db.clinicModule.upsert({
      where: { clinicId_moduleCode: { clinicId: c.id, moduleCode: m } },
      create: { clinicId: c.id, moduleCode: m, enabled: true },
      update: {},
    });
  }
  for (const s of sites) {
    const site =
      (await db.site.findFirst({ where: { clinicId: c.id, name: s.name } })) ??
      (await db.site.create({ data: { clinicId: c.id, name: s.name, address: s.address } }));
    const existing = await db.chair.count({ where: { clinicId: c.id, siteId: site.id } });
    for (let i = existing; i < s.chairs; i++)
      await db.chair.create({ data: { clinicId: c.id, siteId: site.id, name: `Sillón ${i + 1}` } });
  }
  return c;
}

async function main() {
  const quito = await clinic('demo-quito', 'Clínica Dental Demo — Quito', [
    { name: 'La Carolina', address: 'Av. Amazonas y Naciones Unidas, Quito', chairs: 3 },
    { name: 'Cumbayá', address: 'Av. Interoceánica, Cumbayá', chairs: 2 },
    { name: 'Guayaquil', address: 'Kennedy Norte, Guayaquil', chairs: 2 },
  ]);

  const team: Array<{
    email: string;
    name: string;
    role: Role;
    specialty?: string;
    clinics: string[];
  }> = [
    { email: 'duena@demo.test', name: 'Dra. Gabriela Andrade', role: 'OWNER', clinics: [quito.id] },
    {
      email: 'general1@demo.test',
      name: 'Dr. Martín Cevallos',
      role: 'DENTIST',
      specialty: 'Odontología general',
      clinics: [quito.id],
    },
    {
      email: 'general2@demo.test',
      name: 'Dra. Paula Jaramillo',
      role: 'DENTIST',
      specialty: 'Rehabilitación oral',
      clinics: [quito.id],
    },
    {
      email: 'ortodoncia@demo.test',
      name: 'Dr. Andrés Salazar',
      role: 'SPECIALIST',
      specialty: 'Ortodoncia',
      clinics: [quito.id],
    },
    {
      email: 'implantes@demo.test',
      name: 'Dra. Carolina Mena',
      role: 'SPECIALIST',
      specialty: 'Cirugía e implantes',
      clinics: [quito.id],
    },
    {
      email: 'recepcion@demo.test',
      name: 'María José Vega',
      role: 'RECEPTION',
      clinics: [quito.id],
    },
    { email: 'asistente@demo.test', name: 'Luis Tapia', role: 'ASSISTANT', clinics: [quito.id] },
    {
      email: 'contabilidad@demo.test',
      name: 'Verónica Ruiz',
      role: 'ACCOUNTANT',
      clinics: [quito.id],
    },
    {
      email: 'direccion.demo@demo.test',
      name: 'Dirección de la clínica (demo)',
      role: 'OWNER',
      clinics: [quito.id],
    },
    {
      email: 'dueno.valle@demo.test',
      name: 'Dr. Esteban Ortiz',
      role: 'DENTIST',
      clinics: [quito.id],
    },
  ];
  const accessFile = join(__dirname, '..', '..', '..', '.local', 'ACCESOS-PLATAFORMA.md');
  const previous = new Map<string, string>();
  if (existsSync(accessFile)) {
    for (const m of readFileSync(accessFile, 'utf8').matchAll(
      /\| ([^|\s]+@[^|\s]+) \| `([^`]+)` \|/g,
    )) {
      if (!m[2]!.startsWith('(')) previous.set(m[1]!, m[2]!);
    }
  }
  const lines: string[] = [];
  for (const t of team) {
    const existing = await db.user.findUnique({ where: { email: t.email } });
    // Si el usuario ya existía, se conserva la contraseña anotada en el archivo de accesos anterior.
    let password = previous.get(t.email) ?? '(ya existía; contraseña no registrada)';
    const user =
      existing ??
      (await (async () => {
        password = randomBytes(9).toString('base64url');
        return db.user.create({
          data: {
            email: t.email,
            fullName: t.name,
            passwordHash: await hashPassword(password),
            passwordChangedAt: new Date(),
          },
        });
      })());
    for (const clinicId of t.clinics) {
      const membership = await db.clinicMembership.upsert({
        where: { clinicId_userId: { clinicId, userId: user.id } },
        create: { clinicId, userId: user.id, role: t.role, specialty: t.specialty },
        update: {},
      });
      if (t.role === 'SPECIALIST') {
        const sites = await db.site.findMany({ where: { clinicId, status: 'ACTIVE' } });
        await db.memberSite.createMany({
          data: sites.map((s) => ({ clinicId, membershipId: membership.id, siteId: s.id })),
          skipDuplicates: true,
        });
      }
      const legacy = await db.clinic.findUnique({
        where: { slug: 'demo-valle' },
        select: { id: true },
      });
      if (legacy)
        await db.clinicMembership.updateMany({
          where: { clinicId: legacy.id, userId: user.id, active: true },
          data: { active: false },
        });
    }
    lines.push(`| ${t.name} | ${t.role} | ${t.email} | \`${password}\` |`);
  }

  const patients = [
    ['Ana', 'Paredes'],
    ['Jorge', 'Villacís'],
    ['Lucía', 'Benítez'],
    ['Diego', 'Espinosa'],
    ['Sofía', 'Carrión'],
  ] as const;
  for (const [i, [first, last]] of patients.entries()) {
    const idNumber = fakeCedula(i + 1);
    await db.patient.upsert({
      where: { clinicId_idType_idNumber: { clinicId: quito.id, idType: 'CEDULA', idNumber } },
      create: {
        clinicId: quito.id,
        idType: 'CEDULA',
        idNumber,
        firstName: first,
        lastName: last,
        phoneE164: `+59399${String(1000000 + i).slice(-7)}`,
        whatsappOptIn: true,
      },
      update: {},
    });
  }

  // Datos ficticios para recorrer los módulos nuevos. Nunca sobrescribe registros existentes.
  if (!(await db.practiceTimeline.count({ where: { clinicId: quito.id } }))) {
    const people = await db.patient.findMany({
      where: { clinicId: quito.id },
      orderBy: { firstName: 'asc' },
    });
    const doctors = await db.clinicMembership.findMany({
      where: { clinicId: quito.id, active: true, role: { in: ['DENTIST', 'SPECIALIST', 'OWNER'] } },
      include: { assignments: { select: { siteId: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const chairs = await db.chair.findMany({
      where: { clinicId: quito.id },
      orderBy: { createdAt: 'asc' },
    });
    const today = localDay();
    const audit = new AuditService();
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.site_scope',${chairs[0]!.siteId},true)`;
      const put = async (
        kind: RecordKind,
        data: object,
        patientId: string | null = null,
        memberId: string | null = null,
      ) => {
        const row = await writeRecord(tx, { clinicId: quito.id, kind, patientId, memberId, data });
        await audit.record(tx, {
          action: 'CREATE',
          entity: `practice.${kind}`,
          entityId: row.id,
          patientId,
          diff: { source: 'seed-demo', current: data },
          override: { clinicId: quito.id },
        });
        return row;
      };
      for (let i = 0; i < 7; i++) {
        const chair = chairs[i % chairs.length]!;
        const eligible = doctors.filter(
          (doctor) =>
            doctor.role === 'OWNER' || doctor.assignments.some((a) => a.siteId === chair.siteId),
        );
        await put(
          'APPOINTMENT',
          {
            startsAt: siteInstant(
              i === 0 ? addDays(today, -1) : today,
              String(9 + i).padStart(2, '0') + ':00',
            ),
            minutes: i % 2 ? 45 : 30,
            chairId: chair.id,
            reason: [
              'Evaluación integral',
              'Control de ortodoncia',
              'Limpieza y profilaxis',
              'Restauración pieza 16',
              'Revisión de endodoncia',
              'Valoración de implante',
              'Control preventivo',
            ][i],
            status:
              i === 0
                ? 'COMPLETED'
                : i === 1
                  ? 'CHECKED_IN'
                  : i % 3 === 0
                    ? 'SCHEDULED'
                    : 'CONFIRMED',
            recallDays: 180,
            notes: 'Atención ficticia para demostrar el flujo.',
          },
          people[i % people.length]!.id,
          eligible[i % eligible.length]!.id,
        );
      }
      for (const [index, d] of doctors.entries())
        await put(
          'STAFF',
          {
            registry: `DEMO-${100 + index}`,
            contract: index < 3 ? 'EMPLOYEE' : 'SERVICES',
            baseCents: index < 3 ? 120000 : 0,
            commissionPct: index < 3 ? 10 : 40,
            deductionPct: 0,
            vacationDays: 15,
            startedOn: `${today.slice(0, 4)}-01-05`,
          },
          null,
          d.id,
        );
      await put(
        'LEAVE',
        {
          startsOn: addDays(today, 20),
          endsOn: addDays(today, 24),
          status: 'REQUESTED',
          notes: 'Solicitud ficticia pendiente de aprobación.',
        },
        null,
        doctors[1]!.id,
      );
      const pid = people[0]!.id;
      for (const [tooth, surface, condition, state] of [
        [16, 'O', 'CARIES', 'PLANNED'],
        [26, 'O', 'RESTORATION', 'COMPLETED'],
        [36, 'TOTAL', 'CROWN', 'EXISTING'],
        [48, 'TOTAL', 'MISSING', 'EXISTING'],
      ] as const)
        await put(
          'DENTAL',
          { tooth, surface, condition, state, notes: 'Hallazgo ficticio de demostración.' },
          pid,
        );
      await put(
        'ENDO',
        {
          tooth: 16,
          diagnosis: 'Diagnóstico de demostración registrado por el profesional',
          stage: 'INSTRUMENTATION',
          canals: [
            { name: 'MV', length: 20, instrument: '#25 / .04', filled: false },
            { name: 'DV', length: 19, instrument: '#25 / .04', filled: false },
            { name: 'P', length: 22, instrument: '#30 / .04', filled: true },
          ],
          notes: 'Evolución ficticia para presentar el endodograma.',
        },
        pid,
      );
      await put(
        'QUOTE',
        {
          title: 'Plan de rehabilitación y prevención',
          validUntil: addDays(today, 30),
          status: 'DRAFT',
          lines: [
            { description: 'Restauración de resina', tooth: 16, quantity: 1, unitCents: 6500 },
            { description: 'Profilaxis y control preventivo', quantity: 1, unitCents: 4500 },
          ],
          notes: 'Presupuesto de demostración. Valores referenciales ingresados por la clínica.',
        },
        pid,
      );
      await put(
        'RECALL',
        { reason: 'Control preventivo semestral', dueDate: addDays(today, -3), status: 'PENDING' },
        people[1]!.id,
        doctors[0]!.id,
      );
      await put(
        'RECALL',
        {
          reason: 'Revisión posterior a endodoncia',
          dueDate: addDays(today, 2),
          status: 'PENDING',
        },
        pid,
        doctors[1]!.id,
      );
      await put(
        'REFERRAL',
        {
          specialty: 'Endodoncia',
          reason: 'Solicitar valoración de la pieza 16',
          priority: 'NORMAL',
          dueDate: addDays(today, 4),
          status: 'REQUESTED',
          response: '',
        },
        pid,
        doctors[1]!.id,
      );
      await put(
        'TRACE',
        {
          procedure: 'Restauración de resina',
          tooth: 26,
          material: 'Resina compuesta A2',
          lot: 'DEMO-2026-A2',
          sterilizationCycle: 'EST-DEMO-001',
          expiresOn: addDays(today, 365),
          notes: 'Registro ficticio de demostración.',
        },
        pid,
      );
    });
  }

  // Tarifas de terceros por defecto: en 0 hasta configurarlas con los precios vigentes (regla 23.8: nunca en el código).
  for (const [provider, concept] of [
    ['whatsapp', 'utility'],
    ['whatsapp', 'marketing'],
    ['whatsapp', 'service'],
    ['deuna', 'qr_pct'],
    ['sri', 'invoice'],
    ['llm', 'tokens_in'],
    ['llm', 'tokens_out'],
  ] as const) {
    const exists = await db.pricingConfig.findFirst({
      where: { clinicId: null, provider, concept },
    });
    if (!exists)
      await db.pricingConfig.create({
        data: {
          provider,
          concept,
          unitCost: 0,
          unit: concept.endsWith('_pct') ? 'PERCENT' : 'UNIT',
          validFrom: new Date('2026-01-01T00:00:00Z'),
        },
      });
  }

  // Ejemplo aditivo en la ficha ficticia del seed, con su propio presupuesto ilustrado.
  const demoPatient = await db.patient.findFirst({
    where: {
      clinicId: quito.id,
      idNumber: fakeCedula(1),
      firstName: 'Ana',
      lastName: 'Paredes',
      deletedAt: null,
    },
  });
  const demoDoctor = await db.user.findUnique({ where: { email: 'duena@demo.test' } });
  if (demoPatient && demoDoctor)
    await db.$transaction(async (tx) => {
      const site = await tx.site.findFirstOrThrow({
        where: { clinicId: quito.id, name: 'La Carolina' },
      });
      await tx.$executeRaw`SELECT set_config('app.site_scope',${site.id},true)`;
      const title = 'Valoración facial de demostración';
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'seed:facial:' + quito.id},0))`;
      if (
        await tx.clinicalArtifact.findFirst({
          where: { clinicId: quito.id, patientId: demoPatient.id, kind: 'FACIAL', title },
        })
      )
        return;
      const details = {
        title,
        findings: [
          {
            zone: 'SMILE',
            note: 'Registrar la curvatura del borde incisal en la fotografía frontal.',
          },
          { zone: 'LIPS', note: 'Documentar la exposición dental en reposo y al sonreír.' },
        ],
        plan: 'Ejemplo ficticio para explicar la evaluación y comparar imágenes entre controles.',
      };
      const assessment = await tx.clinicalArtifact.create({
        data: {
          clinicId: quito.id,
          patientId: demoPatient.id,
          kind: 'FACIAL',
          title,
          details,
          createdBy: demoDoctor.id,
        },
        select: { id: true },
      });
      const quote = await writeRecord(tx, {
        clinicId: quito.id,
        patientId: demoPatient.id,
        kind: 'QUOTE',
        createdBy: demoDoctor.id,
        data: {
          facialAssessmentId: assessment.id,
          title: 'Evaluación estética ilustrada · demo',
          validUntil: addDays(localDay(), 30),
          status: 'DRAFT',
          lines: [
            {
              description: 'Evaluación estética y registro fotográfico',
              quantity: 1,
              unitCents: 4500,
            },
          ],
          notes: 'Ejemplo ficticio para la presentación del software.',
        },
      });
      const audit = new AuditService();
      for (const [entity, id] of [
        ['clinical_assessment', assessment.id],
        ['practice.QUOTE', quote.id],
      ] as const)
        await audit.record(tx, {
          action: 'CREATE',
          entity,
          entityId: id,
          patientId: demoPatient.id,
          diff: { source: 'seed-demo' },
          override: { clinicId: quito.id },
        });
    });
  await seedContact(db, quito.id);
  await seedDemoFunnel(db, quito.id);
  await seedOperations(db, quito.id);
  await seedShowcase(db, quito.id);

  const dir = join(__dirname, '..', '..', '..', '.local');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'ACCESOS-PLATAFORMA.md'),
    [
      '# Accesos de la clínica demo (solo este equipo, no publicar)',
      '',
      'Panel: http://127.0.0.1:5173 · API: http://127.0.0.1:3100/docs',
      '',
      'La verificación en dos pasos es opcional (Seguridad, en el panel).',
      '',
      '| Nombre | Rol | Correo | Contraseña |',
      '|---|---|---|---|',
      ...lines,
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  console.log(
    `Demo lista: una clínica con ${await db.site.count({ where: { clinicId: quito.id, status: 'ACTIVE' } })} sucursales, ${team.length} usuarios, ${patients.length} pacientes. Accesos en .local/ACCESOS-PLATAFORMA.md`,
  );
}

main().finally(() => db.$disconnect());
