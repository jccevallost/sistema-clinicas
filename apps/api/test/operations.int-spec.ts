import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { localDay } from '@dental/shared';
import { hashPassword } from '../src/modules/identity/auth.service';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.OWNER_2FA_REQUIRED = 'false';
const ids = [randomUUID(), randomUUID(), randomUUID()];
const suffix = randomUUID().slice(0, 8);
const password = 'prueba-operacion-2026';
const today = localDay();
const base = '/api/v1/operations';
let app: INestApplication;
let http: ReturnType<typeof request>;
let db: Client;
let token = '';
let reception = '';
let site = '';
let otherSite = '';
let doctorId = '';
const userId = randomUUID(),
  receptionId = randomUUID();
const auth = (t = token) => ({ Authorization: 'Bearer ' + t });
const post = (path: string, body: object, t = token) =>
  http
    .post(base + path)
    .set(auth(t))
    .send(body);
beforeAll(async () => {
  db = new Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
  await db.connect();
  for (const [id, role] of [
    [userId, 'owner'],
    [receptionId, 'recepcion'],
  ])
    await db.query(
      'INSERT INTO users(id,email,full_name,password_hash,updated_at) VALUES($1,$2,$3,$4,now())',
      [id, role + '-' + suffix + '@operations.test', role, await hashPassword(password)],
    );
  for (const [i, id] of ids.entries()) {
    await db.query('INSERT INTO clinics(id,name,slug,updated_at) VALUES($1,$2,$2,now())', [
      id,
      'ops-' + i + '-' + suffix,
    ]);
    const loc = await db.query(
      "INSERT INTO sites(clinic_id,name,updated_at) VALUES($1,'Sede',now()) RETURNING id",
      [id],
    );
    if (i === 0) site = loc.rows[0].id;
    if (i === 1) otherSite = loc.rows[0].id;
    for (const module of ['BASE', 'FINANCE', 'TRACE'])
      await db.query(
        'INSERT INTO clinic_modules(clinic_id,module_code,updated_at) VALUES($1,$2,now())',
        [id, module],
      );
    const member = await db.query(
      'INSERT INTO clinic_memberships(clinic_id,user_id,role,updated_at) VALUES($1,$2,$3,now()) RETURNING id',
      [id, userId, i === 2 ? 'RECEPTION' : 'OWNER'],
    );
    if (i === 0) {
      doctorId = member.rows[0].id;
      await db.query(
        "INSERT INTO clinic_memberships(clinic_id,user_id,role,updated_at) VALUES($1,$2,'RECEPTION',now())",
        [id, receptionId],
      );
    }
  }
  const { createApp } = await import('../src/bootstrap');
  app = await createApp({ logger: false });
  await app.init();
  http = request(app.getHttpServer());
  for (const role of ['owner', 'recepcion']) {
    const res = await http
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '10.97.3.' + (role === 'owner' ? '2' : '3'))
      .send({ email: role + '-' + suffix + '@operations.test', password, clinicId: ids[0] })
      .expect(200);
    if (role === 'owner') token = res.body.accessToken;
    else reception = res.body.accessToken;
  }
});
afterAll(async () => {
  await app?.close();
  if (!db) return;
  for (const table of [
    'outbox_events',
    'clinic_operations',
    'appointments',
    'quotes',
    'leaves',
    'practice_records',
    'patients',
    'sites',
    'refresh_tokens',
    'clinic_memberships',
    'clinic_modules',
  ])
    await db.query('DELETE FROM ' + table + ' WHERE clinic_id=ANY($1::uuid[])', [ids]);
  await db.query('DELETE FROM clinics WHERE id=ANY($1::uuid[])', [ids]);
  await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [[userId, receptionId]]);
  await db.end();
});
it('concilia caja, producción y margen de tratamiento y consolida solo las sucursales de la clínica activa', async () => {
  const income = {
    requestKey: randomUUID(),
    siteId: site,
    kind: 'CASH_IN',
    day: today,
    label: 'Restauración',
    reference: 'TREATMENT',
    amountCents: 10105,
    method: 'CARD',
    doctorId,
    treatment: 'Resina',
    directCostCents: 4000,
  };
  await post('/cash', { ...income, siteId: otherSite }).expect(400);
  const [a, b] = await Promise.all([post('/cash', income), post('/cash', income)]);
  expect(a.status).toBe(201);
  expect(b.body.id).toBe(a.body.id);
  await post('/cash', { ...income, amountCents: 15000 }).expect(409);
  await post('/cash', {
    requestKey: randomUUID(),
    siteId: site,
    kind: 'CASH_OUT',
    day: today,
    label: 'Materiales',
    reference: 'SUPPLIES',
    amountCents: 2500,
    method: 'TRANSFER',
  }).expect(201);
  const period = '?from=' + today + '&to=' + today;
  await http
    .get(base + '/report' + period)
    .set(auth(reception))
    .expect(403);
  const report = (
    await http
      .get(base + '/report' + period)
      .set(auth())
      .expect(200)
  ).body;
  expect(report.clinics.map((r: { id: string }) => r.id).sort()).toEqual([ids[0]]);
  const main = report.clinics.find((r: { id: string }) => r.id === ids[0]);
  expect(main).toMatchObject({
    income: 10105,
    expense: 2500,
    movements: 2,
    contribution: [{ income: 10105, cost: 4000, name: 'Resina', count: 1 }],
  });
  expect(main.sites[0].income).toBe(10105);
  expect(
    (
      await http
        .get(base + '/production/' + doctorId + '?period=' + today.slice(0, 7))
        .set(auth())
        .expect(200)
    ).body,
  ).toEqual({ productionCents: 10105, movements: 1 });
  await db.query(
    "UPDATE clinic_modules SET enabled=false WHERE clinic_id=$1 AND module_code='FINANCE'",
    [ids[1]],
  );
  expect(
    (
      await http
        .get(base + '/report' + period)
        .set(auth())
        .expect(200)
    ).body.clinics,
  ).toHaveLength(1);
});
it('impide inventario negativo ante concurrencia, mantiene estados de laboratorio y autoría del chat', async () => {
  const item = {
    requestKey: randomUUID(),
    siteId: site,
    kind: 'STOCK_IN',
    label: 'Resina A2',
    reference: 'res-a2',
    quantity: 3,
    detail: 'Inicial',
  };
  await post('/inventory', item).expect(201);
  const out = await Promise.all(
    [1, 2].map(() =>
      post('/inventory', { ...item, requestKey: randomUUID(), kind: 'STOCK_OUT', quantity: 2 }),
    ),
  );
  expect(out.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(
    (
      await http
        .get(base + '/inventory')
        .set(auth())
        .expect(200)
    ).body.balances[0].units,
  ).toBe(1);
  const lab = (
    await post('/lab', {
      requestKey: randomUUID(),
      siteId: site,
      label: 'Corona',
      reference: 'Lab test',
      workCode: 'LT-01',
      dueOn: today,
    }).expect(201)
  ).body;
  const setLab = (status: string, version: number) =>
    http
      .patch(base + '/lab/' + lab.id)
      .set(auth())
      .send({ status, version });
  await setLab('RECEIVED', 1).expect(409);
  await setLab('IN_PROGRESS', 1).expect(200);
  await setLab('RECEIVED', 1).expect(409);
  await setLab('RECEIVED', 2).expect(200);
  await post('/chat', { requestKey: randomUUID(), text: 'Orden recibida' }, reception).expect(201);
  expect(
    (
      await http
        .get(base + '/chat')
        .set(auth())
        .expect(200)
    ).body[0],
  ).toMatchObject({ label: 'Orden recibida', data: { author: 'recepcion' } });
});
it('importa en una transacción, omite documentos repetidos y conserva el consentimiento desactivado', async () => {
  const person = { idType: 'PASAPORTE', idNumber: 'XZ-123', firstName: 'Ana', lastName: 'Mena' };
  await post('/import-patients', {
    rows: [person, { ...person, idNumber: 'XZ-124', email: 'mal' }],
  }).expect(400);
  expect(
    (await db.query('SELECT id FROM patients WHERE clinic_id=$1', [ids[0]])).rows,
  ).toHaveLength(0);
  expect((await post('/import-patients', { rows: [person, person] }).expect(201)).body).toEqual({
    created: 1,
    skipped: 1,
  });
  expect((await post('/import-patients', { rows: [person] }).expect(201)).body).toEqual({
    created: 0,
    skipped: 1,
  });
  expect(
    (
      await db.query('SELECT whatsapp_opt_in,marketing_opt_in FROM patients WHERE clinic_id=$1', [
        ids[0],
      ])
    ).rows[0],
  ).toEqual({ whatsapp_opt_in: false, marketing_opt_in: false });
});
it('responde la pregunta compuesta con facturación por línea y conteo de presupuestos por emisor', async () => {
  const person = (
    await db.query(
      "INSERT INTO patients(clinic_id,id_type,id_number,first_name,last_name,tags,updated_at) VALUES($1,'PASAPORTE',$2,'Clara','Test','{}',now()) RETURNING id",
      [ids[0], 'RPT-' + suffix],
    )
  ).rows[0].id;
  const monthStart = new Date(today.slice(0, 7) + '-01T12:00:00Z'),
    prev = new Date(monthStart.getTime() - 86400000).toISOString().slice(0, 10);
  for (const [day, amount] of [
    [prev, 130000],
    [today, 320000],
  ] as const) {
    const body = {
      requestKey: randomUUID(),
      number: 'INV-' + suffix + '-' + day,
      day,
      siteId: site,
      patientId: person,
      confirmed: true,
      lines: [
        { treatment: 'Implantes', amountCents: amount },
        { treatment: 'Profilaxis', amountCents: 6000 },
      ],
    };
    await post('/invoices', body).expect(201);
    await post('/invoices', { ...body, requestKey: randomUUID() }).expect(409);
  }
  await http
    .post('/api/v1/practice/records/QUOTE')
    .set(auth())
    .send({
      patientId: person,
      data: {
        title: 'Rehabilitación',
        validUntil: today,
        status: 'DRAFT',
        lines: [{ description: 'Pieza', quantity: 1, unitCents: 6000 }],
      },
    })
    .expect(201);
  const question =
    '¿Cuánto facturé en implantes este mes vs. el pasado y qué doctor tiene más presupuestos sin cerrar?';
  await post('/report-chat', { question }, reception).expect(403);
  const r = (await post('/report-chat', { question }).expect(201)).body;
  expect(r.charts).toHaveLength(2);
  expect(r.charts[0].rows.map((x: { value: number }) => x.value)).toEqual([130000, 320000]);
  expect(r.charts[1].rows[0].value).toBeGreaterThan(0);
});
it('dice qué profesional cobra más a partir de los cobros asignados', async () => {
  const r = (
    await post('/report-chat', { question: '¿Qué doctor cobra más en resina este mes?' }).expect(
      201,
    )
  ).body;
  const chart = r.charts.find((c: { title: string }) =>
    c.title.startsWith('Cobrado por profesional'),
  );
  expect(chart.rows[0]).toMatchObject({ label: 'owner' });
  expect(chart.rows[0].value).toBeGreaterThanOrEqual(10105);
  expect(r.answer).toContain('owner lidera');
});
it('responde la pregunta del dueño: implantes mes a mes, ranking de profesionales y rentabilidad por sucursal', async () => {
  const ask = async (question: string) =>
    (await post('/report-chat', { question }).expect(201)).body as {
      answer: string;
      charts: { title: string; unit: string; rows: { label: string; value: number }[] }[];
    };
  const r = await ask(
    'cuanto facture este mes en implantes vs el mes pasado y que doctores estan facturando mas?',
  );
  expect(r.charts[0].rows.map((x) => x.value)).toEqual([130000, 320000]);
  expect(r.charts.some((c) => c.title.startsWith('Cobrado por profesional'))).toBe(true);
  const s = await ask('¿Qué sucursal es más rentable este mes?');
  const margin = s.charts.find((c) => c.title.startsWith('Margen por sucursal'))!;
  expect(margin.unit).toBe('PERCENT');
  expect(margin.rows[0].value).toBeCloseTo((100 * (10105 - 2500)) / 10105, 1);
  expect(s.answer).toContain('mejor rentabilidad');
});
it('entrega el tablero del dueño por mes, sucursal, profesional y tratamiento', async () => {
  await http
    .get(base + '/dashboard?months=3')
    .set(auth(reception))
    .expect(403);
  const d = (
    await http
      .get(base + '/dashboard?months=3')
      .set(auth())
      .expect(200)
  ).body;
  const month = today.slice(0, 7);
  expect(d.cash).toContainEqual({ month, siteId: site, income: 10105, expense: 2500, count: 1 });
  expect(d.doctorIncome).toContainEqual({ month, siteId: site, doctorId, income: 10105 });
  expect(d.treatments).toContainEqual(
    expect.objectContaining({ month, treatment: 'Resina', income: 10105, cost: 4000, count: 1 }),
  );
  expect(d.sites.map((x: { id: string }) => x.id)).toContain(site);
  expect(d.sites.map((x: { id: string }) => x.id)).not.toContain(otherSite);
});
