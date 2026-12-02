import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Field } from '@dental/ui';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { Empty, Feedback } from '../components/PracticeUI';
import type { Patient } from './Patients';

/** Acceso directo al simulador: se elige al paciente y se abre su pestaña de estética. */
export function SmileSimulator() {
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['patients', q],
    queryFn: () => api<Patient[]>(`/patients?q=${encodeURIComponent(q)}`),
  });
  const people = list.data?.slice(0, 12) ?? [];
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Simulador de sonrisa</h1>
          <p className="lead">
            Elige al paciente para trabajar sobre su foto y mostrarle el resultado.
          </p>
        </div>
      </div>
      <section className="card smile-picker">
        <Field label="Buscar paciente">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nombre, apellido o cédula"
            autoFocus
          />
        </Field>
        <Feedback error={list.error} />
        <ul className="plain-list">
          {people.map((p) => (
            <li key={p.id}>
              <Link className="smile-pick" to={`/pacientes/${p.id}?tab=estetica`}>
                <span className="avatar" aria-hidden="true">
                  {(p.firstName[0] ?? '') + (p.lastName[0] ?? '')}
                </span>
                <span>
                  <strong>
                    {p.firstName} {p.lastName}
                  </strong>
                  <small className="muted">
                    {p.idType === 'CEDULA' ? 'Cédula' : p.idType} {p.idNumber}
                  </small>
                </span>
                <Icon name="chevron" size={16} />
              </Link>
            </li>
          ))}
        </ul>
        {!list.isLoading && !people.length && (
          <Empty title="Sin coincidencias" text="Prueba con otro nombre o con la cédula." />
        )}
      </section>
    </div>
  );
}
