export const services = [
  {
    id: 'valoracion',
    name: 'Valoración dental',
    duration: 30,
    description: 'Un primer paso para conocer tu sonrisa.',
  },
  {
    id: 'limpieza',
    name: 'Limpieza dental',
    duration: 60,
    description: 'Prevención y cuidado para tus dientes.',
  },
  {
    id: 'ortodoncia',
    name: 'Consulta de ortodoncia',
    duration: 45,
    description: 'Evaluación de alineación y mordida.',
  },
];
export const doctors = [
  {
    id: 'valeria',
    name: 'Dra. Valeria Torres',
    specialty: 'Odontología general',
    initials: 'VT',
    services: ['valoracion', 'limpieza'],
  },
  {
    id: 'andres',
    name: 'Dr. Andrés Molina',
    specialty: 'Odontología general',
    initials: 'AM',
    services: ['valoracion', 'limpieza'],
  },
  {
    id: 'camila',
    name: 'Dra. Camila Ríos',
    specialty: 'Ortodoncia',
    initials: 'CR',
    services: ['ortodoncia'],
  },
];
export const dates = ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30'];
export const times = ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00'];
export const patientId = 'patient-lucia';
export type Status = 'pending' | 'confirmed' | 'cancelled';
export type Appointment = {
  id: string;
  patientId: string;
  name: string;
  service: string;
  doctor: string;
  date: string;
  time: string;
  status: Status;
  channel: 'Web' | 'Teléfono';
  version: number;
};
export type Event = {
  id: string;
  appointment: string;
  text: string;
  actor: string;
  at: string;
  action: string;
};
export type User = { id: string; name: string; role: 'patient' | 'reception' };
export type Reservation = Pick<Appointment, 'doctor' | 'service' | 'date' | 'time'>;
export type StaffRequest = {
  id: string;
  doctor: string;
  starts_on: string;
  ends_on: string;
  reason: string;
  status: 'pending' | 'reviewed';
};
// Sin marca: nombre y dirección vienen de la configuración de cada instalación (apps/prototype/.env.local).
export const clinicName = process.env.NEXT_PUBLIC_CLINIC_NAME || 'Clínica dental';
export const clinicAddress = process.env.NEXT_PUBLIC_CLINIC_ADDRESS || 'Sede principal';
export const labels: Record<Status, string> = {
  pending: 'Pendiente de confirmación',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
};

export function dateLabel(date: string, short = false) {
  return new Intl.DateTimeFormat('es-EC', {
    weekday: short ? 'short' : 'long',
    day: 'numeric',
    month: short ? undefined : 'long',
    timeZone: 'America/Guayaquil',
  }).format(new Date(`${date}T12:00:00-05:00`));
}
export function doctorName(id: string) {
  return doctors.find((d) => d.id === id)?.name ?? 'Profesional';
}
export function serviceName(id: string) {
  return services.find((s) => s.id === id)?.name ?? 'Servicio';
}
export function overlaps(
  a: Pick<Appointment, 'time' | 'service'>,
  b: Pick<Appointment, 'time' | 'service'>,
) {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const duration = (id: string) => services.find((s) => s.id === id)?.duration ?? 30;
  return (
    minutes(a.time) < minutes(b.time) + duration(b.service) &&
    minutes(b.time) < minutes(a.time) + duration(a.service)
  );
}
