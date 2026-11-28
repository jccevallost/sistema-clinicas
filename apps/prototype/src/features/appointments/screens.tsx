import Link from 'next/link';
import { Icon } from '@/components/ui';
import { clinicAddress, clinicName } from './catalog';
export { MyAppointments } from './patient';
export { Reception } from './reception';

export function Home() {
  return (
    <div className="page-width home-page">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <span className="dot" /> CUIDAMOS DE TI, CUIDAMOS TU SONRISA
          </span>
          <h1>
            Tu próxima sonrisa,
            <br />
            <span>sin complicaciones.</span>
          </h1>
          <p>
            Encuentra a tu profesional, elige tu horario y solicita una cita en unos pocos pasos.
            Más sencillo para ti, más tiempo para cuidarte.
          </p>
          <div className="inline-actions">
            <Link className="button primary" href="/agendar">
              Agendar mi cita <Icon name="arrow" />
            </Link>
            <Link className="button secondary" href="/mis-citas">
              Ver mis citas
            </Link>
          </div>
          <div className="hero-benefits">
            <span>
              <Icon name="check" size={17} /> Sin llamadas
            </span>
            <span>
              <Icon name="check" size={17} /> Horarios claros
            </span>
            <span>
              <Icon name="check" size={17} /> A tu ritmo
            </span>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="art-orbit one" />
          <span className="art-orbit two" />
          <div className="tooth-art">
            <Icon name="tooth" size={150} />
          </div>
          <div className="floating-card top">
            <span className="mini-icon">
              <Icon name="calendar" />
            </span>
            <span>
              Tu tiempo importa<strong>Elige cuándo visitarnos</strong>
            </span>
            <span className="check-circle">
              <Icon name="check" size={15} />
            </span>
          </div>
          <div className="floating-card bottom">
            <div className="avatar-stack">
              <span>VT</span>
              <span>AM</span>
              <span>CR</span>
            </div>
            <span>
              Un equipo para ti<strong>Atención cercana y personal</strong>
            </span>
          </div>
          <span className="art-caption">Pequeños cuidados. Grandes sonrisas.</span>
        </div>
      </section>
      <section className="how-section">
        <div className="section-title">
          <span className="eyebrow">ASÍ DE SENCILLO</span>
          <h2>Tu cita, en tres pasos.</h2>
          <p>Todo lo que necesitas, en un mismo lugar.</p>
        </div>
        <div className="how-grid">
          {[
            [
              '01',
              'Elige tu atención',
              'Selecciona el servicio y el profesional que prefieras.',
              'tooth',
            ],
            [
              '02',
              'Encuentra tu horario',
              'Consulta los espacios disponibles y elige el mejor para ti.',
              'calendar',
            ],
            [
              '03',
              'Recibe la confirmación',
              'Envía tu solicitud y revisa la respuesta de recepción.',
              'check',
            ],
          ].map(([number, title, text, icon]) => (
            <article className="how-card" key={number}>
              <div>
                <span className="section-icon">
                  <Icon name={icon} />
                </span>
                <span className="how-number">{number}</span>
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="welcome-strip">
        <div>
          <span className="eyebrow">{clinicName.toUpperCase()}</span>
          <h2>Te esperamos.</h2>
          <p>{clinicAddress}</p>
        </div>
        <Link className="button secondary" href="/agendar">
          Encuentra tu horario <Icon name="arrow" />
        </Link>
      </section>
    </div>
  );
}
