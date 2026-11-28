import Link from 'next/link';
export default function NotFound() {
  return (
    <section className="empty">
      <span className="eyebrow">Página no encontrada</span>
      <h1>Vamos a volver a tu agenda.</h1>
      <p>Este enlace no está disponible. Puedes revisar tus citas o solicitar una nueva.</p>
      <Link className="button primary" href="/mis-citas">
        Ir a mis citas
      </Link>
    </section>
  );
}
