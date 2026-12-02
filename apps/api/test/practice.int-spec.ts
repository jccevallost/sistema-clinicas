import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import request from 'supertest';
import { addDays, localDay } from '@dental/shared';
import { hashPassword } from '../src/modules/identity/auth.service';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.OWNER_2FA_REQUIRED = 'false';
const tag = randomUUID().slice(0, 8);
const clinic = randomUUID();
const other = randomUUID();
const password = 'Prueba-clinica-2026';
let owner: Client;
let app: INestApplication;
let http: ReturnType<typeof request>;
let patientId: string;
let otherPatient: string;
let chairId: string;
let doctor: string;
let specialist: string;
const tokens: Record<string, string> = {};
const auth = (role = 'OWNER') => ({ Authorization: `Bearer ${tokens[role]}` });
const tomorrow = addDays(localDay(), 1);
const appointment = (day = tomorrow, time = '09:00') => ({
  patientId,
  memberId: doctor,
  data: {
    startsAt: `${day}T${time}:00-05:00`,
    minutes: 30,
    chairId,
    reason: 'Control preventivo',
    status: 'PENDING',
    recallDays: 30,
    notes: '',
  },
});
const create = (kind: string, body: object, role = 'OWNER') =>
  http.post(`/api/v1/practice/records/${kind}`).set(auth(role)).send(body);
const update = (kind: string, row: { id: string }, body: object) =>
  http.patch(`/api/v1/practice/records/${kind}/${row.id}`).set(auth()).send(body);
async function verifiedPhone(base: string, phone: string) {
  const capture = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    const { challengeId } = (
      await http
        .post(base + '/phone')
        .set('X-Forwarded-For', '10.8.1.' + Number(phone.slice(-2)))
        .send({ phone })
        .expect(201)
    ).body;
    const code = capture.mock.calls.find((call) => call[1] === challengeId)?.[2];
    const result = await http
      .post(base + '/phone/verify')
      .send({ challengeId, code })
      .expect(201);
    return { phone, verification: result.body.verification };
  } finally {
    capture.mockRestore();
  }
}
beforeAll(async () => {
  owner = new Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
  await owner.connect();
  for (const [id, slug] of [
    [clinic, `practice-${tag}`],
    [other, `other-${tag}`],
  ]) {
    await owner.query('INSERT INTO clinics(id,slug,name,updated_at) VALUES($1,$2,$2,now())', [
      id,
      slug,
    ]);
    for (const module of ['BASE', 'TRACE', 'FINANCE'])
      await owner.query(
        'INSERT INTO clinic_modules(clinic_id,module_code,updated_at) VALUES($1,$2,now())',
        [id, module],
      );
  }
  for (const role of ['OWNER', 'RECEPTION', 'SPECIALIST']) {
    const user = (
      await owner.query(
        'INSERT INTO users(email,full_name,password_hash,updated_at) VALUES($1,$2,$3,now()) RETURNING id',
        [`${role.toLowerCase()}-${tag}@practice.test`, role, await hashPassword(password)],
      )
    ).rows[0].id;
    const member = (
      await owner.query(
        'INSERT INTO clinic_memberships(clinic_id,user_id,role,updated_at) VALUES($1,$2,$3,now()) RETURNING id',
        [clinic, user, role],
      )
    ).rows[0].id;
    if (role === 'OWNER') doctor = member;
    if (role === 'SPECIALIST') specialist = member;
  }
  const site = (
    await owner.query(
      "INSERT INTO sites(clinic_id,name,updated_at) VALUES($1,'Sede',now()) RETURNING id",
      [clinic],
    )
  ).rows[0].id;
  chairId = (
    await owner.query(
      "INSERT INTO chairs(clinic_id,site_id,name,updated_at) VALUES($1,$2,'Sillón',now()) RETURNING id",
      [clinic, site],
    )
  ).rows[0].id;
  for (const c of [clinic, other]) {
    const p = (
      await owner.query(
        "INSERT INTO patients(clinic_id,id_type,id_number,first_name,last_name,tags,updated_at) VALUES($1,'PASAPORTE',$2,'Paciente','Prueba','{}',now()) RETURNING id",
        [c, randomUUID().slice(0, 12)],
      )
    ).rows[0].id;
    if (c === clinic) patientId = p;
    else otherPatient = p;
  }
  const { createApp } = await import('../src/bootstrap');
  app = await createApp({ logger: false });
  await app.init();
  http = request(app.getHttpServer());
  for (const role of ['OWNER', 'RECEPTION', 'SPECIALIST']) {
    const res = await http
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', `10.9.0.${Math.floor(Math.random() * 200) + 1}`)
      .send({ email: `${role.toLowerCase()}-${tag}@practice.test`, password });
    expect(res.status).toBe(200);
    tokens[role] = res.body.accessToken;
  }
});
afterAll(async () => {
  await app?.close();
  if (owner) {
    for (const table of [
      'integration_settings',
      'engagement_entries',
      'clinical_artifacts',
      'appointments',
      'quotes',
      'leaves',
      'practice_record_revisions',
      'practice_records',
      'idempotency_keys',
      'clinical_alerts',
      'data_consents',
      'patients',
      'chairs',
      'sites',
      'refresh_tokens',
      'clinic_memberships',
      'clinic_modules',
    ])
      await owner.query(`DELETE FROM ${table} WHERE clinic_id = ANY($1::uuid[])`, [
        [clinic, other],
      ]);
    await owner.query('DELETE FROM users WHERE email LIKE $1', [`%-${tag}@practice.test`]);
    await owner.query('DELETE FROM clinics WHERE id=ANY($1::uuid[])', [[clinic, other]]);
    await owner.end();
  }
});
it('aísla los registros, rechaza datos clínicos para recepción y asigna pacientes al especialista', async () => {
  await create(
    'DENTAL',
    { patientId, data: { tooth: 16, surface: 'O', condition: 'CARIES', state: 'PLANNED' } },
    'RECEPTION',
  ).expect(403);
  await create('DENTAL', {
    patientId: otherPatient,
    data: { tooth: 16, surface: 'O', condition: 'CARIES', state: 'PLANNED' },
  }).expect(404);
  await create('DENTAL', {
    patientId,
    data: { tooth: 99, surface: 'O', condition: 'CARIES', state: 'PLANNED' },
  }).expect(400);
  expect((await http.get('/api/v1/patients').set(auth('SPECIALIST'))).body).toHaveLength(0);
  const referral = await create('REFERRAL', {
    patientId,
    memberId: specialist,
    data: {
      specialty: 'Endodoncia',
      reason: 'Valoración pieza 16',
      priority: 'NORMAL',
      dueDate: tomorrow,
      status: 'REQUESTED',
      response: '',
    },
  }).expect(201);
  expect(
    (await http.get('/api/v1/patients').set(auth('SPECIALIST'))).body.map(
      (r: { id: string }) => r.id,
    ),
  ).toContain(patientId);
  await http
    .get('/api/v1/patients/' + otherPatient)
    .set(auth('SPECIALIST'))
    .expect(404);
  const mark = await create(
    'DENTAL',
    { patientId, data: { tooth: 16, surface: 'O', condition: 'CARIES', state: 'PLANNED' } },
    'SPECIALIST',
  ).expect(201);
  expect(
    (await http.get('/api/v1/practice/records/DENTAL').set(auth('SPECIALIST'))).body.map(
      (r: { id: string }) => r.id,
    ),
  ).toContain(mark.body.id);
  await update('REFERRAL', referral.body, {
    ...referral.body,
    data: { ...referral.body.data, status: 'COMPLETED', response: 'x' },
  }).expect(409);
  const accepted = await update('REFERRAL', referral.body, {
    ...referral.body,
    data: { ...referral.body.data, status: 'ACCEPTED' },
  }).expect(200);
  await update('REFERRAL', accepted.body, {
    ...accepted.body,
    data: { ...accepted.body.data, status: 'COMPLETED', response: '' },
  }).expect(400);
  await update('REFERRAL', accepted.body, {
    ...accepted.body,
    data: { ...accepted.body.data, status: 'COMPLETED', response: 'Valoración completada' },
  }).expect(200);
});
it('impide cruces concurrentes y detecta versiones obsoletas', async () => {
  const results = await Promise.all([
    create('APPOINTMENT', appointment()),
    create('APPOINTMENT', appointment()),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  const row = results.find((r) => r.status === 201)!.body;
  await update('APPOINTMENT', row, { ...row, data: { ...row.data, status: 'CONFIRMED' } }).expect(
    200,
  );
  await update('APPOINTMENT', row, { ...row, data: { ...row.data, status: 'ARRIVED' } }).expect(
    409,
  );
  await create('APPOINTMENT', { ...appointment(tomorrow, '09:15') }).expect(409);
  await create('APPOINTMENT', { ...appointment(tomorrow, '09:30') }).expect(201);
});
it('crea el control una sola vez al completar y lo reabre si se cancela la nueva cita', async () => {
  const yesterday = addDays(localDay(), -1);
  let row = (await create('APPOINTMENT', appointment(yesterday, '11:00')).expect(201)).body;
  row = (
    await update('APPOINTMENT', row, { ...row, data: { ...row.data, status: 'ARRIVED' } }).expect(
      200,
    )
  ).body;
  await update('APPOINTMENT', row, { ...row, data: { ...row.data, status: 'COMPLETED' } }).expect(
    409,
  );
  row = (
    await update('APPOINTMENT', row, { ...row, data: { ...row.data, status: 'IN_CHAIR' } }).expect(
      200,
    )
  ).body;
  row = (
    await update('APPOINTMENT', row, { ...row, data: { ...row.data, status: 'COMPLETED' } }).expect(
      200,
    )
  ).body;
  await update('APPOINTMENT', row, { ...row }).expect(409);
  let recalls = (await http.get('/api/v1/practice/records/RECALL').set(auth())).body;
  expect(
    recalls.filter((r: { data: { sourceId: string } }) => r.data.sourceId === row.id),
  ).toHaveLength(1);
  const recall = recalls.find((r: { data: { sourceId: string } }) => r.data.sourceId === row.id);
  expect(recall.data.dueDate).toBe(addDays(yesterday, 30));
  const a = (await create('APPOINTMENT', appointment(addDays(tomorrow, 1), '11:00')).expect(201))
    .body;
  await update('RECALL', recall, {
    ...recall,
    data: { ...recall.data, status: 'SCHEDULED', appointmentId: a.id },
  }).expect(200);
  await update('APPOINTMENT', a, { ...a, data: { ...a.data, status: 'CANCELLED' } }).expect(200);
  recalls = (await http.get('/api/v1/practice/records/RECALL').set(auth())).body;
  expect(recalls.find((r: { id: string }) => r.id === recall.id).data.status).toBe('PENDING');
});
it('valida contratos, saldo de vacaciones y bloqueo de agenda', async () => {
  await create('STAFF', {
    memberId: doctor,
    data: {
      registry: 'DEMO',
      contract: 'EMPLOYEE',
      baseCents: 100000,
      commissionPct: 10,
      deductionPct: 0,
      vacationDays: 5,
      startedOn: localDay(),
    },
  }).expect(201);
  const start = addDays(tomorrow, 5);
  const leave = (
    await create('LEAVE', {
      memberId: doctor,
      data: { startsOn: start, endsOn: addDays(start, 2), status: 'REQUESTED', notes: '' },
    }).expect(201)
  ).body;
  await update('LEAVE', leave, { ...leave, data: { ...leave.data, status: 'APPROVED' } }).expect(
    200,
  );
  await create('APPOINTMENT', appointment(start, '10:00')).expect(409);
  const long = (
    await create('LEAVE', {
      memberId: doctor,
      data: {
        startsOn: addDays(start, 5),
        endsOn: addDays(start, 10),
        status: 'REQUESTED',
        notes: '',
      },
    }).expect(201)
  ).body;
  await update('LEAVE', long, { ...long, data: { ...long.data, status: 'APPROVED' } }).expect(409);
});
it('calcula nómina, impide duplicados por período y conserva roles aprobados', async () => {
  const data = {
    period: localDay().slice(0, 7),
    baseCents: 100000,
    productionCents: 50000,
    commissionPct: 10,
    commissionCents: 5000,
    bonusCents: 2000,
    deductionCents: 1000,
    netCents: 106000,
    status: 'DRAFT',
    notes: 'Revisado',
  };
  await create('PAYROLL', { memberId: doctor, data: { ...data, netCents: 1 } }).expect(400);
  const row = (await create('PAYROLL', { memberId: doctor, data }).expect(201)).body;
  await create('PAYROLL', { memberId: doctor, data }).expect(409);
  const approved = (
    await update('PAYROLL', row, { ...row, data: { ...row.data, status: 'APPROVED' } }).expect(200)
  ).body;
  await update('PAYROLL', approved, { ...approved }).expect(409);
  await http.post(`/api/v1/practice/export/PAYROLL/${row.id}`).set(auth()).expect(201);
  await http.get('/api/v1/practice/records/PAYROLL').set(auth('RECEPTION')).expect(403);
});
it('protege presupuestos presentados y exporta con auditoría', async () => {
  const row = (
    await create('QUOTE', {
      patientId,
      data: {
        title: 'Plan',
        validUntil: tomorrow,
        status: 'DRAFT',
        lines: [{ description: 'Resina', quantity: 2, unitCents: 6500 }],
        notes: '',
      },
    }).expect(201)
  ).body;
  const presented = (
    await update('QUOTE', row, { ...row, data: { ...row.data, status: 'PRESENTED' } }).expect(200)
  ).body;
  await update('QUOTE', presented, {
    ...presented,
    data: {
      ...presented.data,
      lines: [{ description: 'Alterado', quantity: 1, unitCents: 1 }],
      status: 'ACCEPTED',
    },
  }).expect(409);
  await update('QUOTE', presented, {
    ...presented,
    data: { ...presented.data, status: 'ACCEPTED' },
  }).expect(200);
  const doc = await http.post(`/api/v1/practice/export/QUOTE/${row.id}`).set(auth()).expect(201);
  expect(doc.body.recipient).toBe('Paciente Prueba');
  const verify = await http.get('/api/v1/audit/verify').set(auth()).expect(200);
  expect(verify.body.intact).toBe(true);
  const raw = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await raw.connect();
  try {
    expect((await raw.query('SELECT id FROM practice_records')).rows).toHaveLength(0);
  } finally {
    await raw.end();
  }
});

it('mantiene IA explícitamente desactivada y agenda controles de forma atómica', async () => {
  const status = await http.get('/api/v1/practice/assistant/status').set(auth()).expect(200);
  expect(status.body.ready).toBe(false);
  await http.post('/api/v1/practice/assistant/summary').set(auth()).expect(503);
  const recall = (
    await create('RECALL', {
      patientId,
      data: { reason: 'Control atómico', dueDate: addDays(tomorrow, 20), status: 'PENDING' },
    }).expect(201)
  ).body;
  const request = { ...appointment(addDays(tomorrow, 20), '12:00'), recallId: recall.id };
  const a = (await create('APPOINTMENT', request).expect(201)).body;
  await create('APPOINTMENT', {
    ...request,
    data: { ...request.data, startsAt: `${addDays(tomorrow, 20)}T14:00:00-05:00` },
  }).expect(409);
  const rows = (await http.get('/api/v1/practice/records/RECALL').set(auth())).body;
  expect(rows.find((r: { id: string }) => r.id === recall.id).data.appointmentId).toBe(a.id);
});

it('conserva originales, aísla archivos clínicos y adjunta hallazgos al presupuesto autorizado', async () => {
  const base = `/api/v1/patients/${patientId}/artifacts`;
  const facial = {
    title: 'Estética inicial',
    findings: [{ zone: 'SMILE', note: 'Hallazgo del profesional' }],
    plan: 'Conversar sobre alternativas',
  };
  await http
    .post(base + '/assessments')
    .set(auth('RECEPTION'))
    .send(facial)
    .expect(403);
  await http
    .post(`/api/v1/patients/${otherPatient}/artifacts/assessments`)
    .set(auth())
    .send(facial)
    .expect(404);
  const assessment = (
    await http
      .post(base + '/assessments')
      .set(auth())
      .send(facial)
      .expect(201)
  ).body;
  const original = Buffer.from('%PDF-1.4\ncontenido de prueba\n%%EOF');
  const file = (
    await http
      .post(base + '/files')
      .set(auth())
      .field('kind', 'SIGNED_PDF')
      .field('title', 'Autorización')
      .field('signer', 'Paciente Prueba')
      .field('signedOn', localDay())
      .attach('file', original, { filename: 'autorizacion.pdf', contentType: 'application/pdf' })
      .expect(201)
  ).body;
  expect(file.sha256).toMatch(/^[a-f0-9]{64}$/);
  const pdf = await http
    .get(base + '/' + file.id + '/content')
    .set(auth())
    .expect(200);
  expect(pdf.body).toEqual(original);
  await http
    .get(base + '/' + file.id + '/content')
    .set(auth('RECEPTION'))
    .expect(403);
  await http
    .get(`/api/v1/patients/${otherPatient}/artifacts/${file.id}/content`)
    .set(auth())
    .expect(404);
  await http
    .post(base + '/files')
    .set(auth())
    .field('kind', 'PHOTO')
    .field('title', 'Radiografía')
    .field('stage', 'XRAY')
    .attach('file', original, { filename: 'imagen.jpg', contentType: 'image/jpeg' })
    .expect(400);
  const photo = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAGAAAAAwCAIAAABhdOiYAAAAZElEQVR4nO3QsQkAIADAMP8/R3DwOz/Q0Q6BHlAy9pq6NL4fxAMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAPTpwzUI7+8337gAAAABJRU5ErkJggg==',
    'base64',
  );
  const image = (
    await http
      .post(base + '/files')
      .set(auth())
      .field('kind', 'PHOTO')
      .field('title', 'Antes')
      .field('stage', 'BEFORE')
      .attach('file', photo, { filename: 'foto.png', contentType: 'image/png' })
      .expect(201)
  ).body;
  const review = { note: 'Imagen revisada', version: 1 };
  await http
    .patch(base + '/' + image.id + '/review')
    .set(auth())
    .send(review)
    .expect(200);
  await http
    .patch(base + '/' + image.id + '/review')
    .set(auth())
    .send(review)
    .expect(409);
  const archive = await http.get(base).set(auth()).expect(200);
  expect(archive.body.items).toHaveLength(3);
  expect(archive.body.items[0]).not.toHaveProperty('content');
  const quote = {
    patientId,
    data: {
      title: 'Tratamiento',
      validUntil: tomorrow,
      status: 'DRAFT',
      lines: [{ description: 'Evaluación', quantity: 1, unitCents: 2200 }],
      notes: '',
      facialAssessmentId: assessment.id,
    },
  };
  await create('QUOTE', { ...quote, data: { ...quote.data, facialAssessmentId: image.id } }).expect(
    400,
  );
  await create('QUOTE', quote, 'RECEPTION').expect(403);
  const saved = (await create('QUOTE', quote).expect(201)).body;
  expect(
    (
      await http
        .post('/api/v1/practice/export/QUOTE/' + saved.id)
        .set(auth())
        .expect(201)
    ).body.assessment.details,
  ).toEqual(facial);
  expect(
    (
      await http
        .post('/api/v1/practice/export/QUOTE/' + saved.id)
        .set(auth('RECEPTION'))
        .expect(201)
    ).body.assessment,
  ).toBeNull();
});

it('publica disponibilidad, reserva sin sesión y confirma o mueve solo la cita del enlace', async () => {
  const date = addDays(tomorrow, 50);
  const template = {
    enabled: true,
    days: [0, 1, 2, 3, 4, 5, 6],
    start: '09:00',
    end: '13:00',
    minutes: '30',
    chairId,
  };
  await http
    .put('/api/v1/booking/hours/' + doctor)
    .set(auth('SPECIALIST'))
    .send(template)
    .expect(403);
  await http
    .put('/api/v1/booking/hours/' + doctor)
    .set(auth())
    .send(template)
    .expect(200);
  const base = '/api/v1/booking/public/' + clinic;
  const options = await http.get(base + '?day=' + date).expect(200);
  expect(options.body.slots.length).toBeGreaterThan(3);
  expect(JSON.stringify(options.body)).not.toContain('patientId');
  const choice = options.body.slots[0];
  const body = {
    requestId: randomUUID(),
    memberId: doctor,
    startsAt: choice.startsAt,
    reason: 'Control',
    consent: true,
    patient: {
      firstName: 'Prueba',
      lastName: 'Reserva',
      idType: 'PASAPORTE',
      idNumber: 'TEST-' + tag,
      phone: '0991234567',
    },
  };
  const proof = await verifiedPhone(base, body.patient.phone);
  Object.assign(body, proof);
  const first = await http
    .post(base + '/reserve')
    .send(body)
    .expect(201);
  expect(
    (
      await http
        .post(base + '/reserve')
        .send(body)
        .expect(201)
    ).body.token,
  ).toBe(first.body.token);
  await http
    .post(base + '/reserve')
    .send({ ...body, requestId: randomUUID() })
    .expect(403);
  const token = first.body.token;
  const document = () =>
    http
      .post(base + '/document')
      .field('token', token)
      .field('title', 'Documento firmado')
      .field('signedOn', localDay())
      .field('signer', 'Paciente de prueba')
      .attach('file', Buffer.from('%PDF-1.4\nPDF de prueba\n%%EOF'), {
        filename: 'firma.pdf',
        contentType: 'application/pdf',
      });
  await document().expect(201);
  await document().expect(201);
  expect(
    (
      await owner.query(
        "SELECT COUNT(*)::int AS n FROM clinical_artifacts WHERE clinic_id=$1 AND details->>'source'='patient-portal'",
        [clinic],
      )
    ).rows[0].n,
  ).toBe(1);
  await http
    .post('/api/v1/booking/public/' + other + '/manage')
    .send({ action: 'view', token })
    .expect(403);
  await http
    .post(base + '/manage')
    .send({ action: 'confirm', token, version: 1 })
    .expect(201);
  await http
    .post(base + '/manage')
    .send({ action: 'move', token, version: 1, startsAt: options.body.slots[3].startsAt })
    .expect(409);
  expect(
    (
      await http
        .post(base + '/manage')
        .send({ action: 'move', token, version: 2, startsAt: options.body.slots[3].startsAt })
        .expect(201)
    ).body.status,
  ).toBe('CONFIRMED');
  expect(
    (await http.get(base + '?day=' + date)).body.slots.some(
      (s: { startsAt: string }) => s.startsAt === choice.startsAt,
    ),
  ).toBe(true);
});
it('recuerda preferencias, deduplica eventos y conserva la derivación urgente y el aislamiento de recepción', async () => {
  const msg = {
    channel: 'Instagram',
    contactId: 'prueba-1',
    name: 'Ficticio',
    text: 'Quiero un turno por la tarde',
    eventId: 'm-1',
  };
  const base = '/api/v1/contact';
  await http
    .post(base + '/manychat')
    .send(msg)
    .expect(403);
  await http
    .get(base + '/workspace')
    .set(auth('SPECIALIST'))
    .expect(403);
  const a = (
    await http
      .post(base + '/simulate')
      .set(auth())
      .send(msg)
      .expect(201)
  ).body;
  expect(
    (
      await http
        .post(base + '/simulate')
        .set(auth())
        .send(msg)
        .expect(201)
    ).body,
  ).toEqual(a);
  const b = (
    await http
      .post(base + '/simulate')
      .set(auth())
      .send({ ...msg, text: 'urgencia', eventId: 'm-2' })
      .expect(201)
  ).body;
  expect(b.urgent).toBe(true);
  const list = await http
    .get(base + '/workspace')
    .set(auth())
    .expect(200);
  const t = list.body.threads.find((v: { id: string }) => v.id === a.threadId);
  expect(t.data.period).toBe('afternoon');
  expect(t.data.messages.length).toBe(2);
  expect(t.data.human).toBe(true);
});

it('atribuye una reserva y un presupuesto aceptado a su campaña; reimportar gasto corrige el total', async () => {
  const date = addDays(tomorrow, 51),
    base = '/api/v1/booking/public/' + clinic;
  await http
    .put('/api/v1/booking/hours/' + doctor)
    .set(auth())
    .send({
      enabled: true,
      days: [0, 1, 2, 3, 4, 5, 6],
      start: '09:00',
      end: '16:00',
      minutes: '30',
      chairId,
    })
    .expect(200);
  const opt = (await http.get(base + '?day=' + date).expect(200)).body.slots[0];
  const idNumber = 'MARK-' + tag;
  const adTags = {
    utm_source: 'google',
    utm_id: '123',
    utm_campaign: 'Implantes',
    utm_medium: 'cpc',
    gclid: 'test-click',
  };
  await http
    .post(base + '/reserve')
    .send({
      ...(await verifiedPhone(base, '0991234567')),
      requestId: randomUUID(),
      adTags,
      measure: true,
      startsAt: opt.startsAt,
      memberId: doctor,
      reason: 'Control',
      consent: true,
      patient: {
        idType: 'PASAPORTE',
        firstName: 'Eva',
        lastName: 'Ejemplo',
        idNumber,
        phone: '0991234567',
      },
    })
    .expect(201);
  const p = (
    await owner.query('SELECT id FROM patients WHERE clinic_id=$1 AND id_number=$2', [
      clinic,
      idNumber,
    ])
  ).rows[0].id;
  const q = (
    await create('QUOTE', {
      patientId: p,
      data: {
        title: 'Implantes',
        status: 'DRAFT',
        validUntil: date,
        lines: [{ description: 'Plan', quantity: 1, unitCents: 320000 }],
      },
    }).expect(201)
  ).body;
  const presented = (
    await update('QUOTE', q, { ...q, data: { ...q.data, status: 'PRESENTED' } }).expect(200)
  ).body;
  await update('QUOTE', presented, {
    ...presented,
    data: { ...presented.data, status: 'ACCEPTED' },
  }).expect(200);
  const spend = {
    platform: 'Google',
    campaignId: '123',
    name: 'Implantes',
    currency: 'USD',
    day: localDay(),
    cents: 30000,
  };
  await http.post('/api/v1/marketing/spend').set(auth()).send([spend]).expect(201);
  await http
    .post('/api/v1/marketing/spend')
    .set(auth())
    .send([{ ...spend, cents: 20000 }])
    .expect(201);
  const route = '/api/v1/marketing/report?from=' + localDay() + '&to=' + localDay();
  await http.get(route).set(auth('SPECIALIST')).expect(403);
  const r = (await http.get(route).set(auth()).expect(200)).body;
  expect(r.rows.find((i: { campaignId: string }) => i.campaignId === '123')).toMatchObject({
    bookings: 1,
    chats: 0,
    spend: 20000,
    closed: 320000,
    accepted: 1,
    collected: 0,
    invoiced: 0,
    expenseDays: 1,
  });
  await http.post('/api/v1/marketing/import-spend').send([spend]).expect(403);
});

it('conserva la campaña desde el salto a WhatsApp hasta la reserva y cuenta un chat por contacto', async () => {
  const { ConfigService } = await import('@nestjs/config'),
    config = app.get(ConfigService);
  const settings = {
    CHANNEL_CLINIC_ID: clinic,
    MANYCHAT_BRIDGE_SECRET: 'test-only-bridge-secret-'.repeat(2),
    PATIENT_BOOKING_ORIGIN: 'https://agenda.example.test',
    CLINIC_WHATSAPP_TO: '593991234567',
  };
  const previous = Object.fromEntries(Object.keys(settings).map((k) => [k, config.get(k)]));
  for (const [k, v] of Object.entries(settings)) config.set(k, v);
  try {
    const base = '/api/v1/booking/public/' + clinic;
    await http
      .put('/api/v1/booking/hours/' + doctor)
      .set(auth())
      .send({
        enabled: true,
        days: [0, 1, 2, 3, 4, 5, 6],
        start: '09:00',
        end: '17:30',
        minutes: '30',
        chairId,
      })
      .expect(200);
    const u = (
      await http
        .post(base + '/chat')
        .send({
          measure: true,
          tags: {
            utm_id: 'WA-001',
            utm_source: 'meta',
            utm_campaign: 'Implantes WhatsApp',
            ctwa_clid: 'test-wa-click',
          },
        })
        .expect(201)
    ).body.url;
    const msg = {
      name: 'Ejemplo',
      contactId: 'wa-chat-1',
      channel: 'WhatsApp',
      text: new URL(u).searchParams.get('text'),
      eventId: 'wa-id-1',
    };
    const post = () =>
      http
        .post('/api/v1/contact/manychat')
        .set({ Authorization: 'Bearer ' + settings.MANYCHAT_BRIDGE_SECRET })
        .send(msg);
    const reply = (await post().expect(201)).body;
    expect((await post().expect(201)).body.threadId).toBe(reply.threadId);
    const bookingUrl = new URL(reply.link);
    const reference = bookingUrl.searchParams.get('ref');
    expect(reference).toBeTruthy();
    const date = addDays(tomorrow, 53);
    const [slot] = (await http.get(base + '?day=' + date)).body.slots;
    await http
      .post(base + '/reserve')
      .send({
        memberId: slot.memberId,
        startsAt: slot.startsAt,
        ...(await verifiedPhone(base, '0981234567')),
        touch: reference,
        requestId: randomUUID(),
        measure: true,
        reason: 'Control',
        consent: true,
        patient: {
          idType: 'PASAPORTE',
          idNumber: 'WA-' + tag,
          firstName: 'WA',
          lastName: 'Prueba',
          phone: '0981234567',
        },
      })
      .expect(201);
    const summary = (
      await http
        .get('/api/v1/marketing/report?from=' + localDay() + '&to=' + localDay())
        .set(auth())
        .expect(200)
    ).body;
    expect(
      summary.rows.find((r: { campaignId: string }) => r.campaignId === 'WA-001'),
    ).toMatchObject({ chats: 1, bookings: 1, spend: 0, expenseDays: 0 });
    const contact = (await http.get('/api/v1/contact/workspace').set(auth())).body.threads.find(
      (v: { id: string }) => v.id === reply.threadId,
    );
    const person = (
      await owner.query('SELECT id FROM patients WHERE clinic_id=$1 AND id_number=$2', [
        clinic,
        'WA-' + tag,
      ])
    ).rows[0].id;
    await http
      .post('/api/v1/patients/' + person + '/verify-identity')
      .set(auth())
      .send({ idType: 'PASAPORTE', idNumber: 'WA-' + tag, confirmed: true })
      .expect(201);
    await http
      .put('/api/v1/contact/thread/' + reply.threadId)
      .set(auth())
      .send({
        patientId: person,
        verified: true,
        human: false,
        revision: contact.updatedAt,
        memo: 'Identidad verificada para la prueba',
      })
      .expect(200);
    const send = (eventId: string, text: string) =>
      http
        .post('/api/v1/contact/manychat')
        .set({ Authorization: 'Bearer ' + settings.MANYCHAT_BRIDGE_SECRET })
        .send({ ...msg, eventId, text });
    expect((await send('wa-proposal', 'Buscar cita').expect(201)).body.reply).toContain('RESERVAR');
    const confirmed = (await send('wa-confirm', 'RESERVAR').expect(201)).body;
    expect(confirmed.reply).toContain('quedó confirmada');
    expect((await send('wa-confirm', 'RESERVAR').expect(201)).body).toEqual(confirmed);
    expect(
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM appointments WHERE clinic_id=$1 AND patient_id=$2 AND status='CONFIRMED'",
          [clinic, person],
        )
      ).rows[0].n,
    ).toBe(1);
  } finally {
    for (const [k, v] of Object.entries(previous)) config.set(k, v);
  }
});

it('envía una sola plantilla consentida con enlace privado y mantiene separada la aceptación del proveedor', async () => {
  const { ConfigService } = await import('@nestjs/config'),
    { OutreachService } = await import('../src/modules/engagement/outreach.service');
  const config = app.get(ConfigService),
    outreach = app.get(OutreachService);
  const settings = {
    CHANNEL_CLINIC_ID: clinic,
    WHATSAPP_PROVIDER: 'cloud',
    REACTIVATION_AUTOSEND: 'true',
    META_PHONE_ID: '123',
    META_ACCESS_TOKEN: 'demo-mock',
    META_REACTIVATION_TEMPLATE: 'retomar',
    META_TEMPLATE_LANGUAGE: 'es',
    META_GRAPH_VERSION: 'v27.0',
    PATIENT_BOOKING_ORIGIN: 'https://agenda.example.test',
  };
  const previous = Object.fromEntries(Object.keys(settings).map((k) => [k, config.get(k)]));
  for (const [k, v] of Object.entries(settings)) config.set(k, v);
  const fake = vi.fn(async () => Response.json({ messages: [{ id: 'meta-test-only' }] }));
  vi.stubGlobal('fetch', fake);
  try {
    await owner.query(
      "UPDATE clinics SET settings=jsonb_build_object('messagingWindow',jsonb_build_object('start','00:00','end','24:00')) WHERE id=$1",
      [clinic],
    );
    await owner.query(
      "INSERT INTO patients(clinic_id,id_type,id_number,first_name,last_name,last_visit_at,phone_e164,whatsapp_opt_in,marketing_opt_in,tags,updated_at) VALUES($1,'PASAPORTE',$2,'Pregunta','Consentida',now()-interval '300 days','+593991234567',true,true,'{}',now())",
      [clinic, 'OUT-' + tag],
    );
    await outreach.tick(clinic);
    await outreach.tick(clinic);
    expect(fake).toHaveBeenCalledTimes(1);
    const r = (
      await http.get('/api/v1/contact/workspace').set(auth()).expect(200)
    ).body.patients.find((x: { name: string }) => x.name === 'Pregunta Consentida');
    expect(r.delivery).toBe('ACCEPTED');
    await http
      .put('/api/v1/contact/tracking/' + r.patientId)
      .set(auth())
      .send({ status: 'OPT_OUT', reason: 'Prefiere no recibir mensajes', note: '' })
      .expect(200);
    expect(
      (await owner.query('SELECT marketing_opt_in FROM patients WHERE id=$1', [r.patientId]))
        .rows[0].marketing_opt_in,
    ).toBe(false);
  } finally {
    vi.unstubAllGlobals();
    for (const [k, v] of Object.entries(previous)) config.set(k, v);
  }
});

it('recuerda la cita consentida por horario, respeta bajas y ofrece confirmación por enlace', async () => {
  const { ConfigService } = await import('@nestjs/config'),
    { OutreachService } = await import('../src/modules/engagement/outreach.service');
  const config = app.get(ConfigService),
    outreach = app.get(OutreachService);
  const settings = {
    CHANNEL_CLINIC_ID: clinic,
    WHATSAPP_PROVIDER: 'cloud',
    REACTIVATION_AUTOSEND: 'false',
    APPOINTMENT_REMINDERS_AUTOSEND: 'true',
    META_PHONE_ID: '123',
    META_ACCESS_TOKEN: 'demo-mock',
    META_APPOINTMENT_TEMPLATE: 'recordar_cita',
    PATIENT_BOOKING_ORIGIN: 'https://agenda.example.test',
  };
  const previous = Object.fromEntries(Object.keys(settings).map((k) => [k, config.get(k)]));
  for (const [k, v] of Object.entries(settings)) config.set(k, v);
  const fake = vi.fn(async (_url: string, _options: RequestInit) =>
    Response.json({ messages: [{ id: 'mock-reminder' }] }),
  );
  vi.stubGlobal('fetch', fake);
  try {
    await owner.query(
      "UPDATE clinics SET settings=jsonb_build_object('messagingWindow',jsonb_build_object('start','00:00','end','24:00')) WHERE id=$1",
      [clinic],
    );
    await owner.query('UPDATE patients SET whatsapp_opt_in=false WHERE clinic_id=$1', [clinic]);
    const person = (
      await owner.query(
        "INSERT INTO patients(clinic_id,id_type,id_number,first_name,last_name,phone_e164,whatsapp_opt_in,marketing_opt_in,tags,updated_at) VALUES($1,'PASAPORTE',$2,'Ana','Recuerdo','+593991234561',false,false,'{}',now()) RETURNING id",
        [clinic, 'REM-' + tag],
      )
    ).rows[0].id;
    const free = await owner.query<{ starts: Date }>(
      `
      SELECT starts FROM generate_series(now()+interval '1 hour',now()+interval '22 hours',interval '1 hour') starts
      WHERE NOT EXISTS(SELECT FROM appointments WHERE clinic_id=$1 AND (member_id=$2 OR chair_id=$3)
        AND deleted_at IS NULL AND status NOT IN ('CANCELLED','NO_SHOW')
        AND tstzrange(starts_at,ends_at,'[)') && tstzrange(starts,starts+interval '30 minutes','[)'))
      ORDER BY starts LIMIT 2`,
      [clinic, doctor, chairId],
    );
    expect(free.rows).toHaveLength(2);
    const initial = free.rows[0]!.starts.toISOString(),
      rescheduled = free.rows[1]!.starts.toISOString();
    const appointment = (
      await owner.query(
        `
      INSERT INTO appointments(clinic_id,patient_id,member_id,chair_id,site_id,reason,starts_at,ends_at,minutes,status,updated_at)
      SELECT $1,$2,$3,c.id,c.site_id,'Control',$5::timestamptz,$5::timestamptz+interval '30 minutes',30,'SCHEDULED',now()
      FROM chairs c WHERE c.id=$4 RETURNING id`,
        [clinic, person, doctor, chairId, initial],
      )
    ).rows[0].id;
    await outreach.tick(clinic);
    expect(fake).not.toHaveBeenCalled();
    await owner.query('UPDATE patients SET whatsapp_opt_in=true WHERE id=$1', [person]);
    await outreach.tick(clinic);
    await outreach.tick(clinic);
    expect(fake).toHaveBeenCalledTimes(1);
    const template = JSON.parse(String(fake.mock.calls[0]![1].body)).template;
    expect(template.name).toBe('recordar_cita');
    const link = new URL(template.components[0].parameters[2].text);
    const token = new URLSearchParams(link.hash.slice(1)).get('c');
    await http
      .post('/api/v1/booking/public/' + clinic + '/manage')
      .send({ action: 'view', token })
      .expect(201)
      .expect((r) => expect(r.body.startsAt).toBe(initial));
    await owner.query(
      "UPDATE appointments SET starts_at=$1,ends_at=$1::timestamptz+make_interval(mins=>minutes),status='CANCELLED' WHERE id=$2",
      [rescheduled, appointment],
    );
    await outreach.tick(clinic);
    expect(fake).toHaveBeenCalledTimes(1);
    await owner.query("UPDATE appointments SET status='CONFIRMED' WHERE id=$1", [appointment]);
    await outreach.tick(clinic);
    await outreach.tick(clinic);
    expect(fake).toHaveBeenCalledTimes(2);
    const reminders = (await http.get('/api/v1/contact/workspace').set(auth()).expect(200)).body
      .reminders;
    expect(
      reminders.filter(
        (r: { appointmentId: string; state: string }) =>
          r.appointmentId === appointment && r.state === 'ACCEPTED',
      ),
    ).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
    for (const [k, v] of Object.entries(previous)) config.set(k, v);
  }
});

it('limita los códigos por teléfono, conserva los cinco intentos y aplica el vencimiento', async () => {
  const base = '/api/v1/booking/public/' + clinic,
    phone = '0994115577';
  const capture = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    const issue = () => http.post(base + '/phone').send({ phone });
    const { challengeId } = (await issue().expect(201)).body;
    const code = String(capture.mock.calls.find((call) => call[1] === challengeId)?.[2]);
    expect(code).toMatch(/^\d{6}$/);
    const check = (value: string, id = challengeId) =>
      http.post(base + '/phone/verify').send({ challengeId: id, code: value });
    for (let n = 0; n < 5; n++) await check(code === '999999' ? '000000' : '999999').expect(403);
    await check(code).expect(403);
    const receipt = (
      await owner.query('SELECT data FROM engagement_entries WHERE id=$1', [challengeId])
    ).rows[0].data;
    expect(receipt.attempts).toBe(5);
    expect(receipt.hash).toHaveLength(64);
    expect(receipt).not.toHaveProperty('code');
    const otherCode = (await issue().expect(201)).body.challengeId;
    await owner.query(
      "UPDATE engagement_entries SET data=jsonb_set(data,'{expires}','0') WHERE id=$1",
      [otherCode],
    );
    await check(
      String(capture.mock.calls.find((call) => call[1] === otherCode)?.[2]),
      otherCode,
    ).expect(403);
    await issue().expect(201);
    await issue().expect(429);
  } finally {
    capture.mockRestore();
  }
});

it('conserva la misma respuesta de reserva ante una identificación nueva o ya registrada con otro celular', async () => {
  const base = '/api/v1/booking/public/' + clinic;
  const first = await owner.query('SELECT id_type,id_number FROM patients WHERE id=$1', [
    patientId,
  ]);
  const date = addDays(tomorrow, 60),
    slots = (await http.get(base + '?day=' + date)).body.slots;
  const reserve = async (index: number, idType: string, idNumber: string, phone: string) => {
    const proof = await verifiedPhone(base, phone);
    return (
      await http
        .post(base + '/reserve')
        .send({
          ...proof,
          requestId: randomUUID(),
          memberId: slots[index].memberId,
          startsAt: slots[index].startsAt,
          reason: 'Control',
          consent: true,
          patient: { idType, idNumber, phone, firstName: 'Intake', lastName: 'Recepción' },
        })
        .expect(201)
    ).body;
  };
  const before = (
    await owner.query('SELECT count(*) FROM appointments WHERE patient_id=$1', [patientId])
  ).rows[0].count;
  const matching = await reserve(0, first.rows[0].id_type, first.rows[0].id_number, '0994115588');
  const fresh = await reserve(4, 'PASAPORTE', 'NEW-' + tag, '0994115566');
  expect(Object.keys(matching)).toEqual(['token']);
  expect(Object.keys(fresh)).toEqual(['token']);
  expect(
    (await owner.query('SELECT count(*) FROM appointments WHERE patient_id=$1', [patientId]))
      .rows[0].count,
  ).toBe(before);
  const pending = (
    await owner.query(
      "SELECT id,id_type,status FROM patients WHERE clinic_id=$1 AND first_name='Intake'",
      [clinic],
    )
  ).rows;
  expect(pending).toHaveLength(2);
  expect(pending.every((row) => row.status === 'PENDING_VERIFICATION')).toBe(true);
  const provisional = pending.find((row) => row.id_type === 'PROVISIONAL');
  const review = '/api/v1/patients/' + provisional.id + '/verify-identity';
  const identity = {
    idType: first.rows[0].id_type,
    idNumber: first.rows[0].id_number,
    confirmed: true,
  };
  await http.post(review).set(auth('RECEPTION')).send(identity).expect(409);
  await http
    .post(review)
    .set(auth('RECEPTION'))
    .send({ ...identity, linkExisting: true })
    .expect(201);
  expect(Object.keys(await reserve(8, identity.idType, identity.idNumber, '0994115588'))).toEqual([
    'token',
  ]);
});

it('minimiza la foto, exige consentimiento clínico vigente y contabiliza una sola generación por variante', async () => {
  const { ConfigService } = await import('@nestjs/config'),
    { SmileCloud } = await import('../src/modules/practice/application/smile-service'),
    { default: sharp } = await import('sharp');
  const config = app.get(ConfigService),
    cloud = app.get(SmileCloud),
    base = '/api/v1/patients/' + patientId + '/artifacts';
  const settings = {
    GEMINI_VERTEX_PROJECT: 'demo-local',
    GEMINI_VERTEX_REGION: 'us',
    AI_IMAGE_DESTINATION_COUNTRY: 'Estados Unidos',
    AI_IMAGE_REGION_NOTE: 'Cuenta de prueba con proveedor simulado',
    AI_IMAGE_CLINICAL_AGREEMENT_REF: 'Prueba local con datos sintéticos',
    SMILE_DAILY_LIMIT: 1,
  };
  const previous = Object.fromEntries(Object.keys(settings).map((k) => [k, config.get(k)]));
  for (const [k, v] of Object.entries(settings)) config.set(k, v);
  const original = await sharp({
    create: { width: 3000, height: 800, channels: 3, background: '#a97068' },
  })
    .jpeg()
    .withMetadata({ orientation: 1 })
    .toBuffer();
  const output = await sharp({
    create: { width: 600, height: 200, channels: 3, background: '#997067' },
  })
    .png()
    .toBuffer();
  const remote = vi
    .spyOn(cloud, 'render')
    .mockImplementation(async (_policy, _bytes, _appearance, confirmConsent) => {
      await confirmConsent();
      return { mediaType: 'image/png', bytes: output };
    });
  try {
    const photo = (
      await http
        .post(base + '/files')
        .set(auth())
        .field('kind', 'PHOTO')
        .field('title', 'Foto sintética')
        .field('stage', 'BEFORE')
        .attach('file', original, { filename: 'test.jpg', contentType: 'image/jpeg' })
        .expect(201)
    ).body;
    expect(photo.scanStatus).toBe('UNSCANNED');
    const saved = (
      await http
        .get(base + '/' + photo.id + '/content')
        .set(auth())
        .expect(200)
    ).body;
    expect((await sharp(saved).metadata()).exif).toBeUndefined();
    const input = {
      consentId: randomUUID(),
      authorized: true,
      appearance: 'TONE',
      crop: { x: 0.15, y: 0.5, width: 0.7, height: 0.3 },
    };
    const request = (body: object, ip = '10.14.1.3') =>
      http
        .post(base + '/' + photo.id + '/smile')
        .set({ ...auth(), 'X-Forwarded-For': ip })
        .send(body);
    await request(input).expect(403);
    expect(remote).not.toHaveBeenCalled();
    await http
      .post(base + '/smile-consent')
      .set(auth('RECEPTION'))
      .send({ granted: true })
      .expect(403);
    const { id } = (
      await http
        .post(base + '/smile-consent')
        .set(auth())
        .send({ granted: true })
        .expect(201)
    ).body;
    const good = { ...input, consentId: id };
    config.set('AI_IMAGE_CLINICAL_AGREEMENT_REF', '');
    await request(good).expect(503);
    expect((await http.get(base).set(auth()).expect(200)).body).toMatchObject({
      smileEnabled: false,
      smileConsent: null,
      canRevokeConsent: true,
    });
    expect(remote).not.toHaveBeenCalled();
    config.set('AI_IMAGE_CLINICAL_AGREEMENT_REF', settings.AI_IMAGE_CLINICAL_AGREEMENT_REF);
    const result = (await request(good).expect(201)).body;
    expect((await request(good).expect(201)).body.id).toBe(result.id);
    expect(remote).toHaveBeenCalledTimes(1);
    const crop = await sharp(remote.mock.calls[0]![1]).metadata();
    expect(crop.width).toBe(1024);
    expect(crop.height).toBeLessThan(240);
    expect(crop.exif).toBeUndefined();
    const image = (
      await http
        .get(base + '/' + result.id + '/content')
        .set(auth())
        .expect(200)
    ).body;
    const marked = await sharp(image).metadata();
    expect(marked.height).toBeGreaterThan(800);
    await request({ ...good, appearance: 'ALIGNMENT' }).expect(429);
    const usage = (await http.get('/api/v1/integrations/smile').set(auth()).expect(200)).body;
    expect(usage.generated).toBeGreaterThan(0);
    expect(usage.estimated).toBeGreaterThan(0);
    await http
      .post(base + '/smile-consent')
      .set(auth())
      .send({ granted: false })
      .expect(201);
    await request(good, '10.14.1.4').expect(403);
    config.set('SMILE_DAILY_LIMIT', 2);
    const consentUrl = base + '/smile-consent';
    const renewed = (await http.post(consentUrl).set(auth()).send({ granted: true }).expect(201))
      .body;
    remote.mockImplementationOnce(async (_policy, _bytes, _appearance, confirmConsent) => {
      await confirmConsent();
      await http.post(consentUrl).set(auth()).send({ granted: false }).expect(201);
      return { mediaType: 'image/png', bytes: output };
    });
    await request({ ...good, consentId: renewed.id, appearance: 'VENEERS' }, '10.14.1.4').expect(
      403,
    );
    const afterRevocation = (await http.get('/api/v1/integrations/smile').set(auth()).expect(200))
      .body;
    expect(afterRevocation.generated).toBe(usage.generated);
  } finally {
    remote.mockRestore();
    for (const [k, v] of Object.entries(previous)) config.set(k, v);
  }
});

it('aplica la cuota local antes de guardar contenido adicional', async () => {
  const { ConfigService } = await import('@nestjs/config'),
    config = app.get(ConfigService),
    limit = config.get('PATIENT_FILE_QUOTA_BYTES');
  config.set('PATIENT_FILE_QUOTA_BYTES', 8);
  try {
    const url = '/api/v1/patients/' + patientId + '/artifacts';
    await http
      .post(url + '/files')
      .set(auth())
      .field('kind', 'SIGNED_PDF')
      .field('title', 'Documento de prueba')
      .field('signer', 'Prueba')
      .field('signedOn', localDay())
      .attach('file', Buffer.from('%PDF-1.5\n%%EOF'), {
        filename: 'test.pdf',
        contentType: 'application/pdf',
      })
      .expect(413);
  } finally {
    config.set('PATIENT_FILE_QUOTA_BYTES', limit);
  }
});

it('separa las dos agendas, convierte su hora local y evita dobles reservas de un profesional itinerante', async () => {
  const primary = (await owner.query('SELECT site_id FROM chairs WHERE id=$1', [chairId])).rows[0]
    .site_id;
  const branch = (
    await http
      .post('/api/v1/sites')
      .set(auth())
      .send({ name: 'Isabela', timezone: 'Pacific/Galapagos' })
      .expect(201)
  ).body;
  const secondChair = (
    await owner.query(
      "INSERT INTO chairs(clinic_id,site_id,name,updated_at)VALUES($1,$2,'Islas',now()) RETURNING id",
      [clinic, branch.id],
    )
  ).rows[0].id;
  const scoped = (site: string, role = 'OWNER') => ({ ...auth(role), 'X-Site-Id': site });
  await http.get('/api/v1/practice/resources').set(scoped(branch.id, 'RECEPTION')).expect(403);
  await http.get('/api/v1/practice/resources').set(scoped('all', 'RECEPTION')).expect(403);
  const otherResources = (
    await http.get('/api/v1/practice/resources').set(scoped(branch.id)).expect(200)
  ).body;
  expect(otherResources.chairs.map((c: { id: string }) => c.id)).toEqual([secondChair]);
  const period = {
    days: [0, 1, 2, 3, 4, 5, 6],
    start: '09:00',
    end: '12:00',
    minutes: '30',
    enabled: true,
  };
  for (const [site, chair] of [
    [primary, chairId],
    [branch.id, secondChair],
  ]) {
    await http
      .put('/api/v1/booking/hours/' + doctor)
      .set(scoped(site))
      .send({ ...period, chairId: chair })
      .expect(200);
  }
  const day = addDays(tomorrow, 72);
  const slots = (await http.get('/api/v1/booking/public/' + clinic + '?day=' + day).expect(200))
    .body.slots;
  expect(slots.find((s: { siteId: string }) => s.siteId === primary).startsAt).toBe(
    day + 'T14:00:00.000Z',
  );
  expect(slots.find((s: { siteId: string }) => s.siteId === branch.id).startsAt).toBe(
    day + 'T15:00:00.000Z',
  );
  const booking = appointment(day);
  booking.data.startsAt = day + 'T15:00:00.000Z';
  await http
    .post('/api/v1/practice/records/APPOINTMENT')
    .set(scoped(primary))
    .send(booking)
    .expect(201);
  await http
    .post('/api/v1/practice/records/APPOINTMENT')
    .set(scoped(branch.id))
    .send({ ...booking, data: { ...booking.data, chairId: secondChair } })
    .expect(409);
  const islandAgenda = (
    await http.get('/api/v1/practice/records/APPOINTMENT').set(scoped(branch.id)).expect(200)
  ).body;
  expect(islandAgenda.some((r: { data: { chairId: string } }) => r.data.chairId === chairId)).toBe(
    false,
  );
  const consolidated = (
    await http
      .get('/api/v1/operations/report?from=' + day + '&to=' + day)
      .set(scoped('all'))
      .expect(200)
  ).body;
  expect(consolidated.clinics).toHaveLength(1);
  expect(consolidated.clinics[0].sites.map((s: { id: string }) => s.id)).toEqual(
    expect.arrayContaining([primary, branch.id]),
  );
  await http
    .patch('/api/v1/sites/' + branch.id)
    .set(auth())
    .send({ timezone: 'Zona/Inexistente' })
    .expect(400);
});
it('cifra los parámetros de la clínica, oculta los secretos y rechaza ediciones obsoletas', async () => {
  const path = '/api/v1/integrations';
  await http.get(path).set(auth('RECEPTION')).expect(403);
  const existing = (await http.get(path).set(auth()).expect(200)).body;
  const value = 'synthetic-' + randomUUID();
  const changed = (
    await http
      .put(path)
      .set(auth())
      .send({ version: existing.version, changes: { META_ADS_READ_TOKEN: value } })
      .expect(200)
  ).body;
  expect(
    changed.fields.find((f: { key: string }) => f.key === 'META_ADS_READ_TOKEN'),
  ).toMatchObject({ configured: true, secret: true });
  expect(JSON.stringify(changed)).not.toContain(value);
  const row = (
    await owner.query('SELECT encrypted FROM integration_settings WHERE clinic_id=$1', [clinic])
  ).rows[0];
  expect(row.encrypted.startsWith('v1.')).toBe(true);
  expect(row.encrypted).not.toContain(value);
  await http
    .put(path)
    .set(auth())
    .send({ version: existing.version, changes: { META_ADS_READ_TOKEN: null } })
    .expect(409);
  await http
    .put(path)
    .set(auth())
    .send({ version: changed.version, changes: { META_ADS_READ_TOKEN: null } })
    .expect(200);
});

it('PostgreSQL impide dos reservas concurrentes aun cuando los escritores omiten el servicio de agenda', async () => {
  const clients = [
    new Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL }),
    new Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL }),
  ];
  const site = (await owner.query('SELECT site_id FROM chairs WHERE id=$1', [chairId])).rows[0]
    .site_id;
  const chair = (
    await owner.query(
      "INSERT INTO chairs(clinic_id,site_id,name,updated_at) VALUES($1,$2,'Alternativo',now()) RETURNING id",
      [clinic, site],
    )
  ).rows[0].id;
  const insert = async (client: Client, member: string, seat: string, start: string) =>
    client.query(
      "INSERT INTO appointments(clinic_id,site_id,chair_id,member_id,patient_id,starts_at,ends_at,minutes,status,reason,updated_at) VALUES($1,$2,$3,$4,$5,$6::timestamptz,$6::timestamptz+interval '30 minutes',30,'SCHEDULED','Prueba',now())",
      [clinic, site, seat, member, patientId, start],
    );
  await Promise.all(clients.map((c) => c.connect()));
  try {
    const day = addDays(tomorrow, 83);
    for (const [time, secondMember, secondChair, constraint] of [
      ['10:00', doctor, chair, 'appointment_doctor_free'],
      ['11:00', specialist, chairId, 'appointment_chair_free'],
    ] as const) {
      const start = day + 'T' + time + ':00Z';
      const results = await Promise.allSettled([
        insert(clients[0]!, doctor, chairId, start),
        insert(clients[1]!, secondMember, secondChair, start),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const conflict = results.find((r) => r.status === 'rejected');
      if (conflict?.reason.code === '40P01') {
        // PostgreSQL may abort either simultaneous GiST insertion. Retry the aborted write once after the winner commits.
        const loser = results[0]?.status === 'rejected' ? 0 : 1;
        await expect(
          insert(
            clients[loser]!,
            loser === 0 ? doctor : secondMember,
            loser === 0 ? chairId : secondChair,
            start,
          ),
        ).rejects.toMatchObject({ code: '23P01', constraint });
      } else expect(conflict?.reason).toMatchObject({ code: '23P01', constraint });
    }
    await insert(clients[0]!, doctor, chairId, day + 'T11:30:00Z');
  } finally {
    await Promise.all(clients.map((c) => c.end()));
  }
});

it('guarda cada línea con su pieza, orden y precio y la aísla por sucursal bajo RLS', async () => {
  const home = (await owner.query('SELECT site_id FROM chairs WHERE id=$1', [chairId])).rows[0]
    .site_id;
  const branch = (
    await http
      .post('/api/v1/sites')
      .set(auth())
      .send({ name: 'Presupuestos', timezone: 'America/Guayaquil' })
      .expect(201)
  ).body;
  const items = [
    { description: 'Restauración', tooth: 16, quantity: 2, unitCents: 3001 },
    { description: 'Control', quantity: 1, unitCents: 99 },
  ];
  const quote = (
    await http
      .post('/api/v1/practice/records/QUOTE')
      .set({ ...auth(), 'X-Site-Id': branch.id })
      .send({
        patientId,
        data: {
          title: 'Control de precios',
          status: 'DRAFT',
          validUntil: tomorrow,
          notes: '',
          lines: items,
        },
      })
      .expect(201)
  ).body;
  expect(quote.data.lines).toEqual(items);
  expect(
    (await owner.query('SELECT 1 FROM practice_records WHERE id=$1', [quote.id])).rowCount,
  ).toBe(0);
  const reader = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await reader.connect();
  try {
    await reader.query('BEGIN');
    await reader.query(
      "SELECT set_config('app.clinic_id',$1,true),set_config('app.site_scope',$2,true)",
      [clinic, branch.id],
    );
    const lines = () =>
      reader.query(
        'SELECT quantity,unit_price,tooth FROM quote_lines WHERE quote_id=$1 ORDER BY position',
        [quote.id],
      );
    expect((await lines()).rows).toEqual([
      { quantity: 2, unit_price: '30.01', tooth: 16 },
      { quantity: 1, unit_price: '0.99', tooth: null },
    ]);
    await reader.query("SELECT set_config('app.site_scope',$1,true)", [home]);
    expect((await lines()).rows).toHaveLength(0);
    await reader.query(
      "SELECT set_config('app.clinic_id',$1,true),set_config('app.site_scope','all',true)",
      [other],
    );
    expect((await lines()).rows).toHaveLength(0);
  } finally {
    await reader.query('ROLLBACK');
    await reader.end();
  }
});

it('exige sesión y contraseña para entregar una clave de recuperación aislada por membresía', async () => {
  const url = '/api/v1/quick-consult/recovery';
  await http.post(url).send({ password }).expect(401);
  await http
    .post(url)
    .set(auth())
    .send({ password: 'Incorrecta para la recuperación' })
    .expect(403);
  const ownerKey = await http.post(url).set(auth()).send({ password }).expect(201);
  await http
    .post(url)
    .set(auth('RECEPTION'))
    .send({ password })
    .expect(201)
    .expect((response) => {
      expect(response.body.scope).not.toBe(ownerKey.body.scope);
      expect(response.body.key).not.toBe(ownerKey.body.key);
    });
  expect(ownerKey.headers['cache-control']).toBe('no-store');
  expect(ownerKey.body.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const events = await owner.query(
    "SELECT diff FROM audit_logs WHERE clinic_id=$1 AND entity='quick_consult.recovery'",
    [clinic],
  );
  expect(events.rows).toHaveLength(2);
  expect(events.rows.map((event) => event.diff)).toEqual([{ legacy: false }, { legacy: false }]);
});

it('muestra franjas internas aunque el portal no esté publicado y protege la agenda del odontólogo', async () => {
  const chair = (await owner.query('SELECT site_id FROM chairs WHERE id=$1', [chairId])).rows[0]
    .site_id;
  await owner.query(
    "DELETE FROM engagement_entries WHERE clinic_id=$1 AND kind='HOURS' AND key LIKE $2",
    [clinic, doctor + '%'],
  );
  const day = addDays(tomorrow, 10);
  await create('APPOINTMENT', appointment(day, '09:00')).expect(201);
  const url =
    '/api/v1/booking/internal-availability?day=' +
    day +
    '&chairId=' +
    chairId +
    '&memberId=' +
    doctor +
    '&minutes=30';
  await http.get(url).set(auth('SPECIALIST')).expect(403);
  await create('APPOINTMENT', appointment(day, '11:00'), 'SPECIALIST').expect(403);
  const { body: slots } = await http
    .get(url)
    .set({ ...auth(), 'X-Site-Id': chair })
    .expect(200);
  expect(slots.map((slot: { startsAt: string }) => slot.startsAt)).not.toContain(
    day + 'T14:00:00.000Z',
  );
  expect(slots.map((slot: { startsAt: string }) => slot.startsAt)).toContain(
    day + 'T14:30:00.000Z',
  );
});

it('la consulta rápida marca el odontograma y el endodograma, sin duplicar, y deja la historia agrupada', async () => {
  const consult = (operationId: string) =>
    http
      .post('/api/v1/quick-consult/sync')
      .set(auth())
      .send({
        operationId,
        clinicId: clinic,
        memberId: doctor,
        capturedAt: new Date().toISOString(),
        patient: { mode: 'existing', id: patientId },
        note: 'Plan: endodoncia de la 37 y resina mesial en la 24.',
        quote: {
          title: 'Endodoncia + resina',
          validUntil: addDays(localDay(), 30),
          status: 'DRAFT',
          lines: [
            { description: 'Endodoncia molar', tooth: 37, quantity: 1, unitCents: 23000 },
            { description: 'Resina simple', tooth: 24, quantity: 1, unitCents: 4000 },
          ],
        },
        chart: {
          dental: [
            {
              tooth: 24,
              surface: 'M',
              condition: 'CARIES',
              state: 'PLANNED',
              notes: 'Desde consulta rápida.',
            },
          ],
          endo: [
            {
              tooth: 37,
              diagnosis: 'Endodoncia indicada',
              stage: 'DIAGNOSIS',
              canals: [{ name: 'Conducto principal', length: 0, instrument: '', filled: false }],
            },
          ],
        },
      });
  const first = randomUUID();
  const receipt = (await consult(first).expect(201)).body;
  expect(receipt.chartIds).toHaveLength(2);
  // Otra consulta con las mismas marcas pendientes no las duplica.
  expect((await consult(randomUUID()).expect(201)).body.chartIds).toBeUndefined();

  const history = (kind: string, role = 'OWNER') =>
    http.get(`/api/v1/practice/history/${kind}?patientId=${patientId}`).set(auth(role));
  const dental = (await history('DENTAL').expect(200)).body.filter(
    (r: { data: { tooth: number } }) => r.data.tooth === 24,
  );
  expect(dental).toHaveLength(1);
  expect(dental[0]).toMatchObject({ consultId: first, recordedBy: 'OWNER', deleted: false });
  const endo = (await history('ENDO').expect(200)).body;
  expect(endo.map((r: { data: { tooth: number } }) => r.data.tooth)).toContain(37);

  // Al completar el tratamiento queda una revisión nueva y la anterior se conserva.
  const [mark] = (
    await http.get(`/api/v1/practice/records/DENTAL?patientId=${patientId}`).set(auth()).expect(200)
  ).body.filter((r: { data: { tooth: number } }) => r.data.tooth === 24);
  await update('DENTAL', mark, {
    ...mark,
    data: { ...mark.data, condition: 'RESTORATION', state: 'COMPLETED' },
  }).expect(200);
  const after = (await history('DENTAL').expect(200)).body.filter(
    (r: { recordId: string }) => r.recordId === mark.id,
  );
  expect(after.map((r: { data: { state: string } }) => r.data.state)).toEqual([
    'PLANNED',
    'COMPLETED',
  ]);
  expect(after[1].consultId).toBeNull();

  // Recepción no lee la historia clínica, y la fila de revisión no se puede editar.
  await history('DENTAL', 'RECEPTION').expect(403);
  const reader = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await reader.connect();
  try {
    await reader.query("SELECT set_config('app.clinic_id',$1,false)", [clinic]);
    await expect(reader.query('UPDATE practice_record_revisions SET deleted=true')).rejects.toThrow(
      /permission denied/,
    );
  } finally {
    await reader.end();
  }
});
