# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Odontólogo en consulta (principal).** Trabaja entre pacientes, con poco tiempo y a veces sin internet. Registra evolución clínica (también por dictado), odontograma, presupuesto y próxima cita desde la consulta rápida.
- **Recepción (principal).** Lleva la agenda por sillón y doctor, registra pacientes, cobra, emite comprobantes y atiende WhatsApp y la bandeja.
- **Dueño / dirección (secundario).** Revisa caja, gastos, reportes, marketing, nómina y el consolidado de todas las sucursales.
- **Paciente.** Reserva desde el portal público de la clínica (`/reservar/<clínica>`).

## Product Purpose

Sistema de gestión para **una clínica dental con varias sucursales** en Ecuador (no es un SaaS multiclínica). Une en un solo panel la operación clínica (agenda, ficha, odontograma, endodoncia, interconsultas, laboratorio, inventario y trazabilidad), la operación administrativa (caja, comprobantes, cobros, nómina, vacaciones, personal) y el crecimiento (WhatsApp, marketing, reactivación, reportes con IA). Éxito: el odontólogo y la recepción hacen su trabajo diario con el menor número de pasos, y dirección ve la clínica completa sin pedir reportes.

## Positioning

- **Hecho para Ecuador:** cédula y RUC validados, comprobantes SRI, nómina completa con IESS, décimos, fondos de reserva e impuesto a la renta con parámetros por año, pagos con Deuna.
- **Funciona sin internet:** la consulta rápida sigue operando sin conexión (bóveda local cifrada) y se sincroniza al volver.
- **WhatsApp e IA propios:** motor propio sobre WhatsApp Cloud API (sin Manychat), reglas primero y luego IA, reactivación de pacientes con señales clínicas.

## Operating Context

- Sucursales con zona horaria propia; el selector superior cambia de sede y dirección puede elegir **Todas las sucursales**.
- Consultorio real: manos ocupadas, pantalla compartida con el paciente, conexión inestable.
- Demo con sucursales La Carolina, Cumbayá y Guayaquil, desplegada en Azure.

## Capabilities and Constraints

- Monorepo pnpm/Turborepo: API NestJS, panel React + Vite (`apps/web`), portal de pacientes (`apps/patient`, esqueleto), web pública (`apps/site`), componentes y tokens en `packages/ui`.
- Almacenamiento solo local hasta que el cliente autorice la nube.
- El dictado por voz usa el servicio de Google con aviso y consentimiento; sin internet usa el modelo del equipo si está instalado.
- Todo el texto de la interfaz está en español.
- Pendiente: catálogo de tratamientos editable (precios hoy estáticos), portal de pacientes completo, copias de seguridad en la demo.

## Brand Commitments

- Marca blanca: nunca se escribe el nombre de una clínica en el código. La marca New Era aparece solo en el inicio de sesión y en "Acerca de".
- UX lo más simple posible: menú hamburguesa, menús agrupados por rol, botones suaves, tarjetas consistentes. El menú de seguridad se llama solo "Seguridad".

## Evidence on Hand

- Datos demo coherentes (pacientes, citas, caja, campañas, nómina, inventario) generados por `apps/api/src/seed.ts` y `apps/api/src/demo-showcase.ts`. Son ficticios: no se usan como testimonios ni cifras reales.
- No hay clientes, testimonios, precios comerciales ni casos de éxito reales. No se inventan.
- Documentación en `docs/` (arquitectura, decisiones, auditoría, legal, integraciones).

## Product Principles

1. **El tiempo del odontólogo manda.** Cada paso extra en consulta es un costo; se prefieren selectores, chips y valores por defecto a escribir.
2. **Nunca perder un dato clínico.** Sin internet, la consulta sigue y se sincroniza; nada se descarta en silencio.
3. **La realidad ecuatoriana es nativa**, no un añadido: documentos, impuestos, nómina y pagos locales.
4. **Simple por rol.** Cada persona ve lo que su trabajo necesita; dirección ve el consolidado.
5. **Privacidad del paciente por defecto.** Se envía a terceros (Google, Gemini, Anthropic) solo con aviso y consentimiento.

## Accessibility & Inclusion

WCAG 2.2 AA en el panel y el portal: contraste, uso completo con teclado y lectores de pantalla.
