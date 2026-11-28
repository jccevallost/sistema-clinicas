'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Icon } from '@/components/ui';
import { SignIn } from './sign-in';
import { clinicAddress } from './catalog';
import {
  dates,
  dateLabel,
  doctors,
  doctorName,
  services,
  serviceName,
  times,
  overlaps,
  patientId,
  useAppointments,
} from './store';

export function Booking() {
  const { ready, error } = useAppointments();
  if (!ready)
    return (
      <p className="page-width loading-state" role="status">
        Cargando disponibilidad…
      </p>
    );
  if (error)
    return (
      <div className="page-width error-note" role="alert">
        {error}
      </div>
    );
  return (
    <Suspense fallback={<p className="page-width">Preparando tu agenda…</p>}>
      <BookingFlow />
    </Suspense>
  );
}
function BookingFlow() {
  const { appointments, reserved, patient, request } = useAppointments();
  const params = useSearchParams();
  const replaceId = params.get('reprogramar') ?? undefined;
  const original = appointments.find(
    (a) => a.id === replaceId && a.patientId === patientId && a.status !== 'cancelled',
  );
  const [step, setStep] = useState(1);
  const [service, setService] = useState(original?.service ?? services[0].id);
  const [doctor, setDoctor] = useState(original?.doctor ?? doctors[0].id);
  const [date, setDate] = useState(original?.date ?? dates[1]);
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  const [complete, setComplete] = useState('');
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const submitting = useRef(false);
  const version = useRef(original?.version);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus();
  }, [step, complete, error]);
  const selectedService = services.find((s) => s.id === service)!;
  const eligible = doctors.filter((d) => d.services.includes(service));
  const occupied = (hour: string) =>
    reserved
      .filter(
        (a) =>
          !(
            original &&
            a.doctor === original.doctor &&
            a.date === original.date &&
            a.time === original.time
          ),
      )
      .some((a) => a.doctor === doctor && a.date === date && overlaps(a, { time: hour, service }));
  function next() {
    if (step === 2 && (!time || occupied(time))) {
      setError('Elige una hora disponible para continuar.');
      return;
    }
    setError('');
    setStep(step + 1);
  }
  async function submit() {
    if (submitting.current) return;
    if (!patient) {
      setError('Inicia sesión para enviar la solicitud.');
      return;
    }
    if (replaceId && reason.trim().length < 3) {
      setError('Indica el motivo del cambio de horario.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const result = await request({
        service,
        doctor,
        date,
        time,
        replaceId,
        version: version.current,
        reason: replaceId ? reason : undefined,
      });
      if (result.ok) setComplete(result.id);
      else {
        setError(result.message);
      }
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }
  if (replaceId && !original && !complete)
    return (
      <section className="page-width empty">
        <h1>Esta cita no se puede reprogramar.</h1>
        <p>Revisa si fue cancelada o si el enlace es correcto.</p>
        <Link className="button primary" href="/mis-citas">
          Volver a Mis citas
        </Link>
      </section>
    );
  if (complete)
    return (
      <section className="success-page page-width">
        <div className="success-icon">
          <Icon name="check" size={32} />
        </div>
        <span className="eyebrow">Solicitud {complete}</span>
        <h1 ref={heading} tabIndex={-1}>
          {replaceId ? 'Tu cambio está solicitado.' : '¡Ya recibimos tu solicitud!'}
        </h1>
        <p>Recepción debe confirmar tu cita. Podrás consultar el estado en Mis citas.</p>
        <div className="confirmation-card">
          <span className="badge pending">
            <span className="dot" />
            Pendiente de confirmación
          </span>
          <h2>{serviceName(service)}</h2>
          <p>{doctorName(doctor)}</p>
          <strong>
            {dateLabel(date)} · {time}
          </strong>
          <p>
            {selectedService.duration} minutos · {clinicAddress}
          </p>
          <div className="info-note">
            El horario quedó reservado. Puedes consultar la confirmación de recepción en Mis citas.
          </div>
        </div>
        <div className="inline-actions">
          <Link className="button primary" href="/mis-citas">
            Ver mis citas <Icon name="arrow" />
          </Link>
        </div>
      </section>
    );
  return (
    <div className="page-width booking-page">
      <Link className="back-link" href="/mis-citas">
        ← Volver a mis citas
      </Link>
      <div className="page-heading">
        <span className="eyebrow">TU SALUD, A TU RITMO</span>
        <h1>{replaceId ? 'Cambiemos tu horario.' : 'Un espacio para tu sonrisa.'}</h1>
        <p>
          {replaceId
            ? 'La cita actual se conserva hasta guardar el nuevo horario.'
            : 'Elige cómo y cuándo te gustaría visitarnos. Nosotros nos encargamos del resto.'}
        </p>
      </div>
      <ol className="steps" aria-label="Progreso de la solicitud">
        {['Servicio y profesional', 'Fecha y hora', 'Revisar y solicitar'].map((label, i) => (
          <li
            key={label}
            className={i + 1 === step ? 'current' : i + 1 < step ? 'done' : ''}
            aria-current={i + 1 === step ? 'step' : undefined}
          >
            <span className="step-number">
              {i + 1 < step ? <Icon name="check" size={17} /> : i + 1}
            </span>
            <span>
              <small>PASO {i + 1}</small>
              {label}
            </span>
          </li>
        ))}
      </ol>
      <div className="booking-layout">
        <section className="panel booking-form">
          <div className="section-heading">
            <span className="section-icon">
              <Icon name={step === 1 ? 'tooth' : step === 2 ? 'calendar' : 'check'} />
            </span>
            <div>
              <span className="muted small-text">Paso {step} de 3</span>
              <h2 ref={heading} tabIndex={-1}>
                {step === 1
                  ? '¿Qué necesitas hoy?'
                  : step === 2
                    ? 'Encuentra tu mejor momento'
                    : 'Todo listo para solicitar'}
              </h2>
            </div>
          </div>
          {error && (
            <div className="error-note" role="alert">
              {error}
            </div>
          )}
          {step === 1 && (
            <>
              <fieldset>
                <legend>Selecciona un servicio</legend>
                <div className="service-options">
                  {services.map((s) => (
                    <label
                      className={`choice-card ${service === s.id ? 'selected' : ''}`}
                      key={s.id}
                    >
                      <input
                        type="radio"
                        name="service"
                        value={s.id}
                        checked={service === s.id}
                        onChange={() => {
                          setService(s.id);
                          setDoctor(doctors.find((d) => d.services.includes(s.id))!.id);
                          setTime('');
                        }}
                      />
                      <span>
                        <strong>{s.name}</strong>
                        <small>{s.description}</small>
                      </span>
                      <span className="duration">{s.duration} min</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>Elige tu profesional</legend>
                <p className="field-help">Profesionales disponibles para este servicio.</p>
                <div className="doctor-options">
                  {eligible.map((d) => (
                    <label
                      key={d.id}
                      className={`doctor-choice ${doctor === d.id ? 'selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="doctor"
                        checked={doctor === d.id}
                        onChange={() => {
                          setDoctor(d.id);
                          setTime('');
                        }}
                      />
                      <span className="avatar">{d.initials}</span>
                      <span>
                        <strong>{d.name}</strong>
                        <small>{d.specialty}</small>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          {step === 2 && (
            <>
              <fieldset>
                <legend>Octubre de 2026</legend>
                <div className="date-options">
                  {dates.map((d) => (
                    <label key={d} className={`date-choice ${date === d ? 'selected' : ''}`}>
                      <input
                        type="radio"
                        name="date"
                        checked={date === d}
                        onChange={() => {
                          setDate(d);
                          setTime('');
                          setError('');
                        }}
                      />
                      <span>{dateLabel(d, true).split(' ')[0]}</span>
                      <strong>{Number(d.slice(-2))}</strong>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset aria-describedby="time-help">
                <legend>Horarios para {dateLabel(date)}</legend>
                <p id="time-help" className="field-help">
                  Hora de Ecuador (UTC−5). Los horarios ocupados no se pueden seleccionar.
                </p>
                <div className="time-options">
                  {times.map((t) => (
                    <label
                      key={t}
                      className={`time-choice ${time === t ? 'selected' : ''} ${occupied(t) ? 'unavailable' : ''}`}
                    >
                      <input
                        type="radio"
                        name="time"
                        checked={time === t}
                        disabled={occupied(t)}
                        onChange={() => {
                          setTime(t);
                          setError('');
                        }}
                      />
                      <strong>{t}</strong>
                      <small>{occupied(t) ? 'Ocupado' : 'Disponible'}</small>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="info-note">
                <Icon name="clock" /> El horario se reservará al enviar la solicitud, sujeto a
                disponibilidad.
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <div className="review-person">
                <span className="avatar">
                  <Icon name="user" />
                </span>
                <div>
                  <strong>{patient?.name ?? 'Tu cuenta'}</strong>
                  <p>Datos de la persona que asistirá a la cita</p>
                </div>
              </div>
              {!patient && <SignIn inline />}
              <p>
                Estás solicitando una cita de <strong>{selectedService.name.toLowerCase()}</strong>{' '}
                con <strong>{doctorName(doctor)}</strong>.
              </p>
              <dl className="review-details">
                <div>
                  <dt>Fecha</dt>
                  <dd>{dateLabel(date)}</dd>
                </div>
                <div>
                  <dt>Hora y duración</dt>
                  <dd>
                    {time} · {selectedService.duration} minutos
                  </dd>
                </div>
                <div>
                  <dt>Sede</dt>
                  <dd>{clinicAddress}</dd>
                </div>
              </dl>
              <div className="info-note">
                <Icon name="shield" />
                <span>
                  {replaceId
                    ? 'Al guardar, tu cita volverá a pendiente y recepción deberá confirmar el nuevo horario.'
                    : 'Al enviar se reserva el horario. Recepción revisará la solicitud y confirmará la atención.'}
                </span>
              </div>
              {replaceId && (
                <label className="reason-field">
                  Motivo del cambio
                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    minLength={3}
                    maxLength={500}
                    required
                    rows={3}
                  />
                </label>
              )}
              <p className="field-help">
                Puedes cancelar o cambiar tu cita desde Mis citas. Elegir una hora o volver atrás no
                crea una reserva.
              </p>
            </>
          )}
          <div className="form-actions">
            <button
              className="button secondary"
              disabled={step === 1}
              onClick={() => {
                setError('');
                setStep(step - 1);
              }}
            >
              Volver
            </button>
            {step < 3 ? (
              <button className="button primary" onClick={next}>
                Continuar <Icon name="arrow" />
              </button>
            ) : (
              <button className="button primary" disabled={busy || !patient} onClick={submit}>
                {busy ? 'Guardando…' : replaceId ? 'Solicitar cambio' : 'Solicitar cita'}
                <Icon name="check" />
              </button>
            )}
          </div>
        </section>
        <aside className="booking-aside" aria-label="Resumen de tu solicitud">
          <div className="panel summary">
            <span className="eyebrow">TU PRÓXIMA VISITA</span>
            <h2>Resumen de tu cita</h2>
            <div className="summary-service">
              <span className="section-icon">
                <Icon name="tooth" />
              </span>
              <div>
                <strong>{selectedService.name}</strong>
                <small>{selectedService.duration} minutos de atención</small>
              </div>
            </div>
            <dl>
              <div>
                <dt>Profesional</dt>
                <dd>{doctorName(doctor)}</dd>
              </div>
              <div>
                <dt>Fecha</dt>
                <dd>{step > 1 ? dateLabel(date) : 'Por seleccionar'}</dd>
              </div>
              <div>
                <dt>Hora</dt>
                <dd>{time ? `${time} · Ecuador` : 'Por seleccionar'}</dd>
              </div>
              <div>
                <dt>Sede</dt>
                <dd>{clinicAddress}</dd>
              </div>
            </dl>
          </div>
          <div className="help-card">
            <Icon name="user" />
            <h3>Estamos para ayudarte</h3>
            <p>Visítanos en {clinicAddress}.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
