'use client';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="empty">
      <h1>No pudimos cargar esta pantalla.</h1>
      <p>
        Inténtalo otra vez. Si estabas enviando una solicitud, revisa tus citas antes de repetirla.
      </p>
      <button className="button primary" onClick={reset}>
        Volver a intentar
      </button>
    </section>
  );
}
