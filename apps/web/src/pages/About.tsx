import { Link } from 'react-router';
import { VendorMark } from '@dental/ui';
import { VENDOR } from '@dental/shared';

export function About() {
  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <h1>Acerca de</h1>
      <p>
        {VENDOR.product}, desarrollada por {VENDOR.name} ({VENDOR.city}).
      </p>
      <ul>
        <li>Usuarios ilimitados; sin topes artificiales de recordatorios.</li>
        <li>
          Sus datos pertenecen a su clínica: puede exportarlos completos en cualquier momento.
        </li>
        <li>Cada lectura y cambio de datos clínicos queda en una auditoría inmutable.</li>
      </ul>
      <VendorMark />
      <p>
        <Link to="/">Volver</Link>
      </p>
    </div>
  );
}
