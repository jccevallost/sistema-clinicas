import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { transaction, pool, type Actor } from './db';
import { AppError, requireString } from './errors';
import { services, doctors, dates, times } from '../features/appointments/catalog';
type RecordData = Record<string, unknown>;
function mapped(row: RecordData) {
  return {
    id: row.id,
    patientId: row.patient_id,
    name: row.name,
    doctor: row.doctor,
    service: row.service,
    date: row.date,
    time: row.time,
    status: row.status,
    channel: row.channel,
    version: row.version,
  };
}
const appointmentSelect = `SELECT a.*,p.name,to_char(a.starts_at AT TIME ZONE 'America/Guayaquil','YYYY-MM-DD') AS date,to_char(a.starts_at AT TIME ZONE 'America/Guayaquil','HH24:MI') AS time FROM appointments a JOIN patients p ON p.id=a.patient_id`;
export async function listAppointments(actor: Actor) {
  return transaction(actor, async (client) => {
    const appointments = (
      await client.query(`${appointmentSelect} ORDER BY a.starts_at,a.id`)
    ).rows.map(mapped);
    const events = (
      await client.query(
        `SELECT e.id,e.appointment_id AS appointment,e.action,e.reason AS text,e.before_data,e.after_data,u.name AS actor,e.created_at AS at FROM appointment_events e JOIN users u ON u.id=e.actor_id ORDER BY e.created_at DESC LIMIT 250`,
      )
    ).rows;
    for (const e of events) {
      if (e.action === 'reschedule' && e.before_data?.starts_at) {
        const format = (value: string) =>
          new Date(value).toLocaleString('es-EC', { timeZone: 'America/Guayaquil' });
        e.text += ` Anterior: ${format(e.before_data.starts_at)}. Nuevo: ${format(e.after_data.starts_at)}.`;
      }
      delete e.before_data;
      delete e.after_data;
    }
    const tasks =
      actor.role === 'reception'
        ? (
            await client.query(
              "SELECT id,doctor,to_char(starts_on,'YYYY-MM-DD') starts_on,to_char(ends_on,'YYYY-MM-DD') ends_on,reason,status FROM staff_requests ORDER BY starts_on",
            )
          ).rows
        : [];
    return { appointments, events, tasks };
  });
}
export async function reservations() {
  return (await pool().query('SELECT * FROM public.available_reservations()')).rows;
}
async function event(
  client: PoolClient,
  actor: Actor,
  id: string,
  action: string,
  reason: string,
  before: unknown,
  after: unknown,
) {
  await client.query(
    'INSERT INTO appointment_events(id,appointment_id,actor_id,action,reason,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [randomUUID(), id, actor.id, action, reason, JSON.stringify(before), JSON.stringify(after)],
  );
}
export async function changeAppointment(actor: Actor, input: RecordData, key: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))
    throw new AppError(400, 'La solicitud necesita un identificador válido. Vuelve a intentarlo.');
  const action = requireString(input.action, 'la acción', 1, 20);
  if (!['create', 'reschedule', 'confirm', 'cancel'].includes(action))
    throw new AppError(400, 'Esta operación no está disponible.');
  if (action === 'confirm' && actor.role !== 'reception')
    throw new AppError(403, 'Solo recepción puede confirmar una cita.');
  const reason =
    action === 'create'
      ? 'Solicitud enviada por el paciente.'
      : action === 'confirm'
        ? 'Recepción confirmó la cita.'
        : requireString(input.reason, 'el motivo (entre 3 y 500 caracteres)', 3, 500);
  const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  let result;
  try {
    result = await transaction(actor, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        `${actor.id}:${key}`,
      ]);
      const previous = await client.query(
        'SELECT payload_hash,appointment_id FROM idempotency_keys WHERE actor_id=$1 AND key=$2',
        [actor.id, key],
      );
      if (previous.rowCount) {
        if (previous.rows[0].payload_hash !== hash)
          throw new AppError(409, 'Esta solicitud ya se utilizó con otros datos.');
        return { id: previous.rows[0].appointment_id, replayed: true };
      }
      let before;
      if (action !== 'create') {
        const id = requireString(input.id, 'la cita', 1, 80);
        before = (await client.query('SELECT * FROM appointments WHERE id=$1 FOR UPDATE', [id]))
          .rows[0];
        if (!before) throw new AppError(404, 'No encontramos esta cita en tu agenda.');
        if (before.version !== input.version)
          throw new AppError(409, 'Esta cita cambió. Actualiza la agenda antes de continuar.');
        if (before.status === 'cancelled') throw new AppError(409, 'Esta cita ya fue cancelada.');
        if (action === 'confirm' && before.status !== 'pending')
          throw new AppError(409, 'Esta cita ya está confirmada.');
      }
      let after;
      if (action === 'create' || action === 'reschedule') {
        const service = services.find((s) => s.id === input.service);
        if (
          !service ||
          !doctors.some((d) => d.id === input.doctor && d.services.includes(service.id)) ||
          !dates.includes(String(input.date)) ||
          !times.includes(String(input.time))
        )
          throw new AppError(400, 'Selecciona un servicio, profesional y horario válidos.');
        const start = `${input.date}T${input.time}:00-05:00`;
        if (new Date(start).getTime() <= Date.now())
          throw new AppError(400, 'Elige una fecha futura.');
        if (action === 'create') {
          if (actor.role !== 'patient')
            throw new AppError(403, 'Solicita citas desde tu cuenta de paciente.');
          const patient = (
            await client.query('SELECT id FROM patients WHERE user_id=$1', [actor.id])
          ).rows[0];
          if (!patient)
            throw new AppError(400, 'Completa tu perfil de paciente antes de reservar.');
          after = (
            await client.query(
              `INSERT INTO appointments(patient_id,doctor,service,starts_at,ends_at,duration_minutes,status,channel) VALUES($1,$2,$3,$4,$4::timestamptz+$5*interval '1 minute',$5,'pending','Web') RETURNING *`,
              [patient.id, input.doctor, service.id, start, service.duration],
            )
          ).rows[0];
        } else {
          after = (
            await client.query(
              `UPDATE appointments SET doctor=$2,service=$3,starts_at=$4,ends_at=$4::timestamptz+$5*interval '1 minute',duration_minutes=$5,status='pending',version=version+1,updated_at=now() WHERE id=$1 RETURNING *`,
              [before.id, input.doctor, service.id, start, service.duration],
            )
          ).rows[0];
        }
      } else {
        after = (
          await client.query(
            'UPDATE appointments SET status=$2,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',
            [before.id, action === 'confirm' ? 'confirmed' : 'cancelled'],
          )
        ).rows[0];
      }
      await event(client, actor, after.id, action, reason, before ?? null, after);
      await client.query(
        'INSERT INTO idempotency_keys(actor_id,key,payload_hash,appointment_id) VALUES($1,$2,$3,$4)',
        [actor.id, key, hash, after.id],
      );
      return { id: after.id, replayed: false };
    });
  } catch (error) {
    if ((error as { code?: string }).code === '23P01')
      throw new AppError(
        409,
        'Ese horario acaba de ocuparse. Elige otra hora. Tu cita anterior se conserva si estabas reprogramando.',
      );
    throw error;
  }
  // La auditoría durable es parte de la transacción. El TXT es una copia operativa sin datos clínicos.
  if (!result.replayed) {
    try {
      const folder =
        process.env.APP_LOG_DIR ??
        path.resolve(
          process.cwd(),
          process.cwd().endsWith(path.join('apps', 'web')) ? '../../logs' : 'logs',
        );
      await mkdir(folder, { recursive: true });
      await appendFile(
        path.join(folder, `app-${new Date().toISOString().slice(0, 10)}.log`),
        JSON.stringify({
          at: new Date().toISOString(),
          actor: actor.id,
          action,
          appointment: result.id,
          requestId: key,
        }) + '\n',
      );
    } catch {
      console.error(
        'No se pudo escribir la copia del log; la auditoría sigue guardada en PostgreSQL.',
      );
    }
  }
  return result;
}
