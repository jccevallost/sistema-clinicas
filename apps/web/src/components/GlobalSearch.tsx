import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '@dental/ui';
import { api } from '../api';
import { can, fmtDate, type Me } from '../session';
import { Modal, useRecords, useResources } from './PracticeUI';
import { localDay } from '../practice';
import type { navigation } from './navigation';

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

export function GlobalSearch({
  me,
  items,
  onClose,
}: {
  me: Me;
  items: ReturnType<typeof navigation>[number]['items'];
  onClose: () => void;
}) {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(input.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [input]);
  const patients = useQuery({
    queryKey: ['global-patients', query],
    queryFn: ({ signal }) =>
      api<{ id: string; firstName: string; lastName: string }[]>(
        '/patients?limit=8&q=' + encodeURIComponent(query),
        { signal },
      ),
    enabled: query.length >= 2 && can(me, 'patient:read_demographics'),
  });
  const calendar = useRecords(
    'APPOINTMENT',
    undefined,
    query.length >= 2 && can(me, 'schedule:read'),
  );
  const resources = useResources(can(me, 'schedule:read'));
  const screens = items
    .filter((item) => normalize(item.label).includes(normalize(input.trim())))
    .slice(0, 6);
  const appointments =
    query.length < 2
      ? []
      : (calendar.data ?? [])
          .filter(
            (row) =>
              normalize(row.data.reason + ' ' + fmtDate(row.data.startsAt)).includes(
                normalize(query),
              ) || patients.data?.some((patient) => patient.id === row.patientId),
          )
          .slice(0, 6);
  const people = query.length >= 2 ? (patients.data ?? []) : [];
  const loading =
    input.trim().length >= 2 &&
    (input.trim() !== query || patients.isLoading || calendar.isLoading);
  return (
    <Modal title="Buscar en la clínica" onClose={onClose}>
      <label className="field">
        <span>Paciente, cita o pantalla</span>
        <input
          data-initial-focus
          type="search"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Nombre, motivo de cita o sección"
        />
      </label>
      <div className="global-results">
        {!!screens.length && (
          <section>
            <h3>Pantallas</h3>
            {screens.map((item) => (
              <Link key={item.to} to={item.to} onClick={onClose}>
                {item.label}
              </Link>
            ))}
          </section>
        )}
        {loading && <Skeleton label="Buscando pacientes y citas" rows={2} />}
        {!!people.length && (
          <section>
            <h3>Pacientes</h3>
            {people.map((patient) => (
              <Link key={patient.id} to={'/pacientes/' + patient.id} onClick={onClose}>
                {patient.firstName} {patient.lastName}
              </Link>
            ))}
          </section>
        )}
        {!!appointments.length && (
          <section>
            <h3>Citas</h3>
            {appointments.map((row) => {
              const zone = resources.data?.chairs.find((chair) => chair.id === row.data.chairId)
                ?.site.timezone;
              const day = localDay(new Date(row.data.startsAt), zone);
              return (
                <Link key={row.id} to={'/agenda?day=' + day + '&cita=' + row.id} onClick={onClose}>
                  {row.data.reason}
                  <small>{fmtDate(row.data.startsAt, zone)}</small>
                </Link>
              );
            })}
          </section>
        )}
        {!loading && !people.length && !appointments.length && !screens.length && (
          <p role="status">No encontramos coincidencias.</p>
        )}
        {(patients.error || calendar.error) && (
          <p className="note">La búsqueda en la clínica no está disponible en este momento.</p>
        )}
      </div>
    </Modal>
  );
}
