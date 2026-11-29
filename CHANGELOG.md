## Sin publicar — 2026-11-28

- Ajustes del bloque E. La agenda permite elegir día y hora mediante calendario y franjas de disponibilidad. El profesional clínico agenda con su propia membresía. Las tarjetas de Inicio abren sus módulos.
- Presupuestos y consulta rápida ofrecen servicios con precios base de demostración y selección FDI por dentición. Los servicios generales se guardan sin pieza.

- Bloque E. Menú lateral contraíble y navegación móvil por rol, búsqueda por teclado de pacientes, citas y pantallas, modo claro y oscuro con acento de la clínica y estados de carga y validación.
- La consulta rápida muestra la cola en el panel, reintenta el envío con intervalos crecientes y permite conservar la evolución ante un choque de agenda. La frase se puede recuperar con sesión y confirmación de contraseña. Los dispositivos con WebAuthn PRF pueden habilitar el desbloqueo local.

- Bloque D. Citas, presupuestos, líneas y vacaciones tienen tablas propias. La migración reversible conserva identificadores, versiones, vínculos clínicos y centavos. PostgreSQL impide citas superpuestas por profesional y sillón.
- La agenda registra la llegada, el paso por sillón y la atención completada. El portal, recepción y la consulta sin conexión comparten el servicio de reservas. Los borradores guardados con los estados anteriores siguen sincronizando.

- Bloque C. Una clínica con tres sucursales en la demo, asignación de personal, selector de sede y reporte consolidado. La agenda interna y el portal convierten los horarios con la zona IANA del sillón. Los borradores locales se identifican por profesional y sucursal.
- Configuración de canales cifrada en PostgreSQL, administración por permiso y números y horarios de mensajería por sede.
- Se incorporaron los requisitos del catálogo y del presupuesto enlazado al diagnóstico. El bloque 16 precede al 15.

- Bloque B. Reserva con verificación del celular y revisión de identidad, enlaces independientes de la sesión, archivos locales con cuota, limpieza de imágenes y antivirus opcional.
- La ficha permite registrar y revocar el consentimiento específico para simulación de sonrisa, ajustar el recorte y reutilizar variantes. Integraciones muestra el consumo estimado. El envío a Google Cloud requiere un acuerdo particular para el uso clínico y un destino configurado.
- Corregida la consulta de fichas por identificador de profesionales con pacientes asignados y la vinculación de archivos de una ficha provisional tras la revisión de identidad.
- Incorporado el encargo de presentación al cliente con sus ocho bloques y criterios de aceptación.

- Bloque A. Historial Git local con una rama por bloque y un commit reservado al formato.
- Prettier en el monorepo mediante `pnpm format`, formato nativo para Prisma y seis avisos de mantenibilidad en ESLint compartido.

## 0.5.0 — 2026-11-27

- Rediseño del panel con iconografía SVG, tipografía, navegación por áreas y vistas adaptables.
- Agenda por profesional y sillón, estados, reprogramación y controles automáticos al completar la atención.
- Ficha ampliada, odontograma por superficies y dentición temporal/permanente, endodograma por conductos.
- Presupuestos desde marcas clínicas, PDF y documento Word con exportación auditada.
- Interconsultas con responsables y respuesta; trazabilidad por lote, material y esterilización.
- Perfiles del personal, vacaciones con control de cupo y cruces; nómina administrativa configurable.
- Persistencia con RLS, permisos, alcance por asignación, versiones y auditoría transaccional.
- Pruebas de integración y recorrido en navegador; informe de auditoría y brechas comerciales.

# Cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versiones con [SemVer](https://semver.org/lang/es/).

## [0.4.0] — 2026-11-27 — Fase 0 según el prompt v2

### Cambiado
- **Monorepo según §3.2**: pnpm 12 + Turborepo.
  - `apps/` tiene `api`, `worker`, `web`, `patient`, `site` y `prototype`.
  - `packages/` tiene `domain`, `shared`, `ui` y `config`.
  - El entorno de desarrollo está en `infra/docker` y la documentación en `docs/`.
- **Frontend en React + Vite** (D-033). El prototipo Next.js pasa a `apps/prototype` con Next 16.4.6 (corrige una vulnerabilidad).
- **Marca New Era solo en el login y en "Acerca de"** (D-041).
- **Esquema reescrito según §7.1 y §7.2**. Se agregan las tablas transversales: auditoría, outbox, uso, tarifas, idempotencia y webhooks. Las bases `dental*` se recrearon.
- Pruebas con **Vitest** en todo el monorepo (D-035).
- Prefijo de la API: `/api/v1`. El webhook de Deuna queda en `/api/v1/webhooks/deuna`.

### Agregado
- **Identidad**:
  - login con argon2id;
  - JWT de 15 min y refresh rotativo en cookie httpOnly, con detección de reutilización;
  - cierre por inactividad (30 min);
  - bloqueo tras 5 fallos y límite de peticiones por IP;
  - **2FA TOTP obligatorio para el Dueño**;
  - cambio de clínica activa (especialista itinerante).
- **Tenancy**: clínica actual, configuración sin código validada, módulos activables, medición de uso, alta de usuarios que reutiliza la identidad y protección del último Dueño.
- **Permisos** de la matriz §6, con alcances `ALL`/`OWN`/`ASSIGNED`, límite de descuento y sobrescritura por clínica. Las denegaciones se auditan.
- **Defensa doble multi-tenant**: el guard relee la membresía vigente en cada petición, y RLS + FK compuestas protegen la base.
- **Auditoría encadenada** (lecturas clínicas, cambios y sesiones) con verificación por API.
- **Outbox → BullMQ**: funciones `SECURITY DEFINER`, worker con relay, consumidor base y dead-letter. Todas las colas de §3.6 quedan registradas.
- **Pacientes (base)**: alta con validación de cédula/RUC/teléfono, duplicados, consentimientos LOPDP, búsqueda difusa (pg_trgm) y alertas clínicas con lectura auditada.
- `packages/shared`: validadores de cédula, RUC (natural, pública, privada) y teléfono +593.
- `packages/domain`: parser **GS1-128/DataMatrix y HIBC**, catálogo de eventos y colas, y estados.
- Panel web: login, "Acerca de", "Mi día" (esqueleto) y selector de clínica.
- Seed mínimo: "Clínica Dental Demo — Quito" (sedes La Carolina y Cumbayá) y "Clínica Demo Valle", con 9 usuarios y 5 pacientes.
- CI: lint, typecheck, pruebas contra PostgreSQL 18, build, deriva de migraciones, OpenAPI y auditoría de dependencias.
- Documentación: `ARQUITECTURA.md`, `MODELO_DATOS.md` (ERD §7.1–7.14), `DECISIONES.md` (formato del prompt), `API.md`, `RUNBOOK.md`, `openapi.json` y el borrador del contrato de encargo.
- Pruebas: 83 en total (26 de dominio, 12 de shared, 45 de la API, de las cuales 29 van contra PostgreSQL real). Cobertura del dominio ≥ 93 % de ramas.

## [0.3.0] — 2026-11-26 — Sin marca, Deuna y región AWS

### Cambiado
- **Sistema sin marca** (D-027, D-032). Se retiraron el nombre y la dirección de la clínica anterior y el nombre de la empresa del código, la interfaz, la base de datos, Docker y los documentos. El nombre y la dirección se configuran con `NEXT_PUBLIC_CLINIC_NAME` y `NEXT_PUBLIC_CLINIC_ADDRESS`.
- Nombres técnicos neutrales:
  - paquetes `@dental/api` y `@dental/shared`;
  - roles `dental_owner` y `dental_app`;
  - bases `dental`, `dental_test`, `dental_shadow`, `prototipo` y `prototipo_test`;
  - superusuario local `dental_admin` y volumen `pgdata`;
  - citas del prototipo con prefijo `CT-`;
  - cookies `panel_staff` y `portal_patient`.
- Entorno local recreado con secretos nuevos. Las bases del prototipo y de la plataforma se recrearon con datos ficticios. Respaldos: el volumen Docker anterior (intacto) y `.local/respaldo-2026-11-26/` (volcado completo y configuración anterior).
- Las capturas de pantalla con la marca anterior se archivaron en `.local/archivo-marca/`, fuera de Git.
- Producción en **AWS São Paulo (`sa-east-1`)**; no hay región en Colombia (D-029).
- WhatsApp **aún no implementado**: `WHATSAPP_PROVIDER` solo acepta `simulator` (D-030).
- Tarjeta y link de pago **simulados**: `PAYMENT_PROVIDER` solo acepta `simulator` (D-031).

### Agregado
- **Cobro con Deuna** (D-028), a través de la plataforma DEUNA:
  - puerto `QrPaymentProvider`;
  - `DeunaAdapter` (crear orden, consultar estado, verificar la firma `X-Signature` y leer el webhook);
  - `SimulatedQrAdapter` con el mismo contrato;
  - webhook `POST /v1/webhooks/deuna`, idempotente en `webhook_events`.
- 12 pruebas nuevas de pagos (22 en total en la API). Guía en `docs/integraciones/DEUNA.md`.

## [0.2.0] — 2026-11-26 — Fase 0: arquitectura

### Agregado
- `docs/arquitectura/ARQUITECTURA.md`: módulos, capas, puertos y adaptadores, multi-tenencia, seguridad, colas, despliegue y plan de la Fase 1.
- `DECISIONES.md` con las decisiones D-001 a D-027.
- `apps/api`: esqueleto NestJS 12 con validación de configuración (zod), `/health` contra la base de datos, OpenAPI en `/docs` y `PrismaService.tenant()` para transacciones con contexto de clínica.
- Esquema Prisma inicial con el alcance de la Fase 1 (45 tablas) y dos migraciones: `init` y `security` (CHECK, EXCLUDE, RLS, privilegios mínimos, auditoría inmutable con cadena de hash, notas firmadas inmutables).
- `packages/shared`: roles, permisos, módulos, estados, numeración FDI, normalización de móviles +593 y contrato de error.
- Pruebas de integración en PostgreSQL real: aislamiento entre clínicas, FK compuestas, privilegios, RLS obligatorio en tablas nuevas, solapamiento de citas y auditoría inmutable.
- `compose.yaml`: Redis 8, S3 (RustFS) y Mailpit junto al PostgreSQL existente.
- Scripts `api:config` y `api:db:init` (roles y bases de la plataforma; nombres actuales en 0.3.0).

### Sin cambios
- Prototipo (`apps/web`): sigue funcionando.

### Conocido
- 5 de las 6 pruebas de integración del prototipo fallan porque sus fechas fijas (26 al 30 de octubre de 2026) ya pasaron. Se resuelve en la Fase 1 al reemplazar el catálogo fijo por `availability_rules`.

## [0.1.0] — 2026-10-22 — Prototipo
- Agenda con reserva del paciente, confirmación, reprogramación y cancelación por recepción, RLS, EXCLUDE, idempotencia e historial. Ver la sección del prototipo en el README.
