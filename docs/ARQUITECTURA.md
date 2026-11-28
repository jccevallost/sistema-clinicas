# Arquitectura — Plataforma de gestión odontológica

La instalación activa gestiona una clínica con varias sucursales. El guard comprueba las asignaciones y establece el ámbito en la transacción de PostgreSQL. El selector usa `X-Site-Id`. Cobros, existencias, citas y mensajería usan la sede seleccionada. El consolidado requiere alcance ALL.

Estado: **Fase 0, entregada para revisión.** 27 de noviembre de 2026.
Fuente del alcance: *Prompt maestro v2* (secciones 0–24). Modelo de datos: [MODELO_DATOS.md](MODELO_DATOS.md). Decisiones: [DECISIONES.md](DECISIONES.md). API: [API.md](API.md) y [openapi.json](openapi.json). Operación: [RUNBOOK.md](RUNBOOK.md).

---

## 1. Visión técnica en una página

- **Monolito modular** NestJS (`apps/api`) con contextos delimitados (*bounded contexts*) por dominio. Los módulos se hablan por **servicios de aplicación** y **eventos de dominio** publicados con un **outbox** transaccional. Ningún módulo lee ni escribe tablas de otro.
- **Worker** NestJS standalone (`apps/worker`): pasa el outbox a **BullMQ** (Redis) y ejecuta los consumidores, las tareas programadas y los reintentos con *dead-letter*.
- **PostgreSQL 18** es la fuente de verdad. La **multi-tenencia tiene defensa doble**: el guard de la API arma el contexto de clínica en cada petición, y **Row-Level Security** en la base filtra por `app.clinic_id` en cada transacción. Las claves foráneas compuestas `(clinic_id, x_id)` impiden además cruzar datos entre clínicas.
- **Panel** (`apps/web`) y **portal del paciente** (`apps/patient`) en React + Vite como PWA. La **web pública** (`apps/site`) se crea en la Fase 1.
- **Puertos y adaptadores** para todo tercero (WhatsApp, pasarelas, Deuna, SRI, IA y almacenamiento). En desarrollo hay simuladores; los adaptadores reales se activan por configuración.
- **Un solo código para los dos modelos comerciales**: SaaS "Plan Clínica" (`DEPLOYMENT_MODE=saas`, varias clínicas) e instancia propia (`DEPLOYMENT_MODE=dedicated`, una clínica y su base). Las reglas de RLS son idénticas en ambos.

```mermaid
flowchart LR
  subgraph Clientes
    WEB[apps/web<br/>Panel PWA]
    PAT[apps/patient<br/>Portal PWA]
    SITE[apps/site<br/>Web pública · Fase 1]
    LAB[Laboratorio / colega externo<br/>link con token]
  end
  subgraph Plataforma
    API[apps/api<br/>NestJS REST + webhooks]
    WRK[apps/worker<br/>BullMQ + cron]
    DB[(PostgreSQL 18<br/>RLS · auditoría encadenada)]
    REDIS[(Redis<br/>BullMQ)]
    S3[(S3<br/>cifrado SSE · URLs firmadas)]
  end
  WEB & PAT & SITE & LAB --> API
  API --> DB
  API -- outbox --> DB
  WRK -- outbox_claim() --> DB
  WRK <--> REDIS
  API --> S3
  WRK <--> WA[WhatsApp Business<br/>aún no implementado]
  API <--> DEUNA[DEUNA → billetera Deuna]
  API <--> PAY[Payphone / Kushki<br/>simulado]
  WRK --> SRI[Proveedor SRI<br/>simulado]
  WRK --> LLM[LLM vía API<br/>desactivado]
```

---

## 2. Contextos (módulos backend)

### 2.1 Mapa

| Contexto | Responsabilidad | Módulo comercial | Fase | Estado |
|---|---|---|---|---|
| `identity` | Usuarios, login, JWT + refresh rotativo, 2FA TOTP, bloqueo, selector de clínica | BASE | 0 | **Hecho** |
| `tenancy` | Clínicas, sedes, sillones, módulos activos, configuración sin código, medición de uso | BASE | 0 | **Hecho** (base) |
| `audit` | Auditoría inmutable encadenada; verificación de cadena | — | 0 | **Hecho** |
| `patients` | Pacientes, alertas clínicas, consentimientos de datos (LOPDP) | BASE | 0–1 | **Base hecha**: alta, búsqueda difusa, alertas |
| `scheduling` | Agenda, sillones, disponibilidad, estados de la cita | BASE | 1 | — |
| `clinical` | Notas SOAP firmadas + adendas, odontograma y periodontograma versionados, adjuntos | BASE | 1 | — |
| `catalog` | Tratamientos: precio, duración, consentimiento, checklist, protocolo, fotos, materiales, garantía | BASE | 1 | — |
| `quotes` | Presupuestos con opciones, descuentos con límite, link visual | BASE / COMMERCIAL | 1 | — |
| `crm` · `messaging` · `ai` | Interesados; WhatsApp con plantillas, opt-out y costo; chatbot | COMMERCIAL | 1 | — |
| `files` · `portability` | S3 con URLs firmadas; exportación completa e importador | — | 1 / 4 | — |
| `plans` · `collab` · `protocols` · `tasks` | Fases (DAG), traspasos, checklists, evidencia; interconsultas y derivaciones; motor de protocolos; tareas y "Mi día" | TRACE | 2 | — |
| `billing` · `invoicing` · `commissions` · `inventory` | Cuentas, cuotas, conciliación, caja; SRI; comisiones; inventario FEFO | FINANCE | 3 | **Cobro Deuna hecho** (puerto, adaptador, webhook) |
| `loyalty` · `reports` | Recall, membresías, referidos, garantías, encuestas, campañas; tableros | LOYALTY | 3 | — |
| `traceability` · `lab` | Lotes y retiros, kits y ciclos de esterilización; laboratorio con ranking | TRACE | 4 | **Parser GS1/HIBC hecho** (`packages/domain`) |
| `notifications` | In-app, push, email | — | 1 | — |

### 2.2 Capas dentro de cada módulo

```
src/modules/<contexto>/
  domain/          reglas puras y máquinas de estado (o en packages/domain si las usa el frontend)
  application/     casos de uso: abren la transacción de tenant, auditan y publican al outbox
  infrastructure/  repositorios y adaptadores de puertos (DeunaAdapter, S3Storage…)
  presentation/    controladores REST con DTO zod y OpenAPI
```

### 2.3 Reglas de dependencia

1. **Un módulo no toca las tablas de otro.** Pide un dato por el servicio de aplicación del otro módulo, o reacciona a sus eventos. Ejemplo: `quotes` no crea citas; publica `quote.accepted`, y `tasks` crea "Agendar inicio del plan".
2. **Los módulos no importan la infraestructura de otros.** Una regla de ESLint lo bloquea (`no-restricted-imports` en `@dental/config`).
3. `packages/domain` no depende de nada: lo usan igual la API, el worker y los frontends.
4. **Toda escritura de negocio pasa por `PrismaService.tenant()`.** Una auditoría que falla revierte la operación, y un evento solo existe si la transacción se confirma.

---

## 3. Eventos de dominio y colas

### 3.1 Outbox

```mermaid
sequenceDiagram
  participant UC as Caso de uso (transacción tenant)
  participant PG as PostgreSQL
  participant W as Worker (OutboxRelay)
  participant Q as BullMQ
  participant C as Consumidor
  UC->>PG: cambio + audit_logs + outbox_events (misma transacción)
  W->>PG: outbox_claim(100, 60s) · FOR UPDATE SKIP LOCKED · arrendamiento
  W->>Q: add(type, payload, jobId = event.id)  ← duplicados descartados
  W->>PG: outbox_mark_processed(ids)
  Q->>C: ejecutar (5 intentos, backoff exponencial)
  C-->>Q: falla definitiva → dead_letter + alerta
```

- `outbox_claim`, `outbox_mark_processed` y `outbox_mark_failed` son funciones `SECURITY DEFINER`. El rol de la aplicación **no puede leer `outbox_events`**: el worker atiende a todas las clínicas sin un acceso general por encima de RLS.
- Si Redis cae, los eventos esperan en PostgreSQL. Si el worker cae con un lote arrendado, otro worker lo retoma cuando vence el arrendamiento (60 s).
- **Catálogo de eventos** (§3.5, tipado en `@dental/domain` como `DOMAIN_EVENTS`): `appointment.*`, `procedure.performed`, `quote.*`, `phase.*`, `interconsult.*`, `referral.*`, `protocol.*`, `lab_order.*`, `payment.*`, `installment.*`, `invoice.*`, `membership.*`, `lot.recall_flagged`, `kit.used`, `survey.answered`, `lead.*`, `message.*`. Se agregan en la Fase 0: `patient.created`, `membership.created` y `clinic.module_changed`. El relay rechaza los eventos que no están en el catálogo.

### 3.2 Colas (§3.6)

Están registradas desde la Fase 0, con el prefijo Redis `dental:`:

| Cola | Consumidor | Fase |
|---|---|---|
| `domain.events` | Base (registro); punto de entrada por defecto | 0 ✔ |
| `dead_letter` | Jobs con reintentos agotados (alerta) | 0 ✔ |
| `messaging.send` / `messaging.webhook` | Envíos WhatsApp y email; estados de entrega | 1 |
| `protocols.schedule` / `protocols.execute` | Programación y ejecución de pasos | 2 |
| `tasks.rules` / `tasks.escalate` | Reglas evento → tarea; escalamiento | 2 |
| `billing.recurring` / `billing.reconcile` | Cuotas y membresías; conciliación | 3 |
| `invoicing.emit` | SRI | 3 |
| `ai.summaries` / `ai.chatbot` | Resumen del caso; chatbot | 1–2 |
| `reports.daily_owner` | Resumen diario al Dueño | 3 |
| `pdf.render` | Expediente, presupuestos, consentimientos | 1–4 |
| `portability.export` / `portability.import` | Exportación e importación | 1 / 4 |

El enrutamiento de evento a cola vive en `EVENT_ROUTES` (`@dental/domain`). Por ejemplo, `procedure.performed` va a `protocols.schedule` y `tasks.rules`. Todo job lleva un `jobId` determinista (idempotencia), 5 intentos con *backoff* exponencial y se conserva al fallar.

---

## 4. Multi-tenencia (§3.4, regla 23.3)

| Capa | Mecanismo | Prueba automática |
|---|---|---|
| **(a) API** | `AuthGuard`: verifica el JWT, **relee la membresía vigente** (activa, rol, permisos) bajo RLS y arma el `TenantContext`. `TenantInterceptor` lo propaga con AsyncLocalStorage. `PrismaService.tenant()` es la única puerta a los datos de negocio. | `api.int-spec.ts`: un UUID de otra clínica da 404; una membresía desactivada da 401 en la siguiente petición |
| **(b) Base** | RLS `tenant_isolation` (`clinic_id = app_clinic_id()`) en toda tabla con `clinic_id`. Sin contexto, la base no devuelve nada. La API se conecta como `dental_app` (`NOBYPASSRLS`). | `tenant-isolation.int-spec.ts`: lectura, inserción y modificación cruzadas bloqueadas; **una tabla nueva sin RLS hace fallar CI** |
| **(c) Integridad** | FK compuestas `(clinic_id, x_id) → (clinic_id, id)`. Las FK no pasan por RLS: sin esto se podría enlazar la fila de otra clínica conociendo su UUID. | FK compuesta en `tenant-isolation.int-spec.ts` |

- **Especialista itinerante (D12).** Es **un** `user` con varias `clinic_memberships`. El token lleva la clínica activa y `POST /auth/switch-clinic` emite uno nuevo. La vista "todas mis clínicas" (Fase 4) hará una consulta **por clínica, cada una con su propio contexto**; nunca habrá una consulta que cruce clínicas. Su alcance `ASSIGNED` solo le muestra los pacientes con una fase, interconsulta o cita asignada; hasta que existan esas relaciones (Fases 1–2), no ve ninguno (falla cerrada).
- **Provisión.** `dental_app` no puede crear clínicas. El alta la hace el rol dueño (`dental_owner`), con el seed o un proceso de provisión. Las tablas globales sin RLS son `users`, `refresh_tokens` y `webhook_events`: no tienen datos clínicos y solo se consultan por clave.

---

## 5. Seguridad (§5)

| Requisito | Implementación (Fase 0) |
|---|---|
| Contraseñas | **argon2id** (m=19 MiB, t=2, p=1). Si el correo no existe se usa un hash ficticio, para igualar el tiempo de respuesta |
| Sesión | **Access JWT de 15 min** (HS256, `iss`/`aud`) en memoria del panel. **Refresh opaco rotativo** en cookie `httpOnly; SameSite=Strict; Path=/api/v1/auth` (`Secure` en producción). En la base solo se guarda su hash |
| Reutilización de refresh | Revoca **toda la familia** (posible robo) |
| Inactividad | 30 min (configurable por clínica: `settings.sessionIdleMinutes`) → `SESSION_IDLE` |
| Bloqueo | 5 intentos fallidos → bloqueo de 15 min (`ACCOUNT_LOCKED`); límite de 10 logins/min por IP |
| 2FA | TOTP **opcional por ahora** (D-053). Con `OWNER_2FA_REQUIRED=true` pasa a ser obligatorio para el Dueño, y mientras no lo active su sesión solo permite el enrolamiento. Quien lo active debe ingresar el código siempre. El secreto se guarda cifrado con AES-256-GCM |
| Permisos | Matriz §6 en `@dental/domain` (`recurso:acción` con alcance `ALL` / `OWN` / `ASSIGNED` y límite de descuento) y sobrescritura por clínica (`permissions_override`). Las denegaciones se auditan |
| Auditoría | `audit_logs` solo admite inserciones, con **hash encadenado por clínica**. UPDATE, DELETE y TRUNCATE están bloqueados **para todos los roles**. Se audita: lectura clínica, cambios, inicio y cierre de sesión, fallos, cambio de clínica, activación de 2FA y permisos denegados. `GET /audit/verify` verifica la cadena |
| Cabeceras y límites | Helmet; *throttling* global (300/min) y por ruta |
| Errores | Contrato estable `{ code, message, fields?, requestId }`, en español, sin trazas internas |
| Secretos | Archivos ignorados por Git, generados con `pnpm run configure`; en producción, el gestor de secretos |
| Datos de pago | Webhooks verificados por firma sobre el **cuerpo crudo** (`rawBody`) e idempotentes en `webhook_events` |
| Pendiente | Cifrado de columnas clínicas (notas, antecedentes) en la Fase 1 con el mismo `encryptField`; ClamAV opcional al subir archivos; Sentry/OpenTelemetry (D-047) |

**LOPDP.** `data_consents` registra el consentimiento por tipo: tratamiento de datos, WhatsApp, **marketing por separado** y terceros por derivación. Al crear un paciente con opt-in queda su registro. La plantilla del contrato de encargo está en [legal/](legal/), como borrador para revisión de un abogado.

---

## 6. Frontend

- **`apps/web`**: React 19 + Vite 8 + React Router + TanStack Query.
  - El access token vive **solo en memoria**. Al cargar la página se recupera la sesión con `POST /auth/refresh` (cookie). Nunca se usa `localStorage` para tokens.
  - Hoy tiene login (con TOTP si se pide), "Acerca de", "Mi día" (esqueleto), el selector de clínica activa y el aviso de 2FA pendiente.
  - **La marca del proveedor solo aparece en el login y en "Acerca de"** (`VendorMark` en `@dental/ui`, D-041). El resto usa la marca de la clínica: su nombre y `brand_colors` sobrescriben `--accent`.
- **`packages/ui`**: tokens con contraste AA, objetivos táctiles ≥ 44 px, modo claro y oscuro, y foco visible.
- **PWA**: el manifiesto ya existe. El *service worker* (Workbox) y el modo sin conexión con IndexedDB llegan en las Fases 1 y 4 (D-045).
- **`apps/patient`**: esqueleto. **`apps/site`**: Fase 1.
- **`apps/prototype`**: el prototipo Next.js anterior. Sigue funcionando hasta que la Fase 1 lo reemplace; sus reglas de reserva (EXCLUDE, idempotencia, versión) pasan a `scheduling`.

---

## 7. Despliegue

### 7.1 Desarrollo

`infra/docker/docker-compose.yml` levanta PostgreSQL 18, Redis 8, RustFS (S3) y Mailpit, todo en `127.0.0.1`. Los pasos están en el [README](../README.md).

### 7.2 Producción (AWS, región **São Paulo `sa-east-1`**, D-029)

```mermaid
flowchart LR
  CF[CloudFront + WAF] --> ALB
  CF --> S3W[(S3: web y patient estáticos)]
  ALB --> API[ECS Fargate: api ×2]
  WRK[ECS Fargate: worker]
  API & WRK --> RDS[(RDS PostgreSQL 18 Multi-AZ · KMS)]
  API & WRK --> EC[(ElastiCache Redis)]
  API & WRK --> S3D[(S3 datos · SSE-KMS · versionado)]
  RDS -. snapshot diario + PITR 7 d .-> BK[(Cuenta/región de respaldo)]
  S3D -. replicación .-> BK
  API & WRK --> SM[Secrets Manager]
```

- **Respaldos**: diarios, cifrados, en otra cuenta o región, con retención de 30 días. **RPO ≤ 24 h, RTO ≤ 4 h.** Prueba de restauración mensual según el [RUNBOOK](RUNBOOK.md).
- **Instancia propia**: la misma imagen con `DEPLOYMENT_MODE=dedicated`, una base y una clínica. La clínica contrata Meta, la pasarela, Deuna y el SRI con sus propias cuentas (§15).
- **Migraciones**: se aplican con `dental_owner` (`prisma migrate deploy`) antes del despliegue. La API y el worker corren con `dental_app`.

---

## 8. Calidad y CI

`.github/workflows/ci.yml` ejecuta, en orden:
1. `pnpm install --frozen-lockfile`;
2. configuración efímera;
3. roles y migraciones sobre **PostgreSQL 18 real**;
4. **lint** (incluida la regla de dependencias entre módulos);
5. **typecheck** de los 11 proyectos;
6. **pruebas**: dominio, shared y API (aislamiento multi-tenant, auth, auditoría);
7. **build**;
8. **verificación de deriva** entre `schema.prisma` y las migraciones;
9. **OpenAPI versionado** al día;
10. **auditoría de dependencias** (nivel alto).

Cobertura actual del dominio: `@dental/domain` 97 % de sentencias / 93 % de ramas, y `@dental/shared` 98 % / 96 %. El umbral es 80 % (§16).

---

## 9. Plan de la Fase 1 (propuesta)

Cada módulo se entrega con modelo, eventos, endpoints, pantallas, pruebas y una nota de entrega (§0.6):

1. **`files`**: S3 con URLs firmadas y miniaturas (lo necesitan la ficha y los consentimientos).
2. **`catalog`**: la configuración que conecta todo (§8.1.6).
3. **`scheduling`**: agenda con EXCLUDE por proveedor y sillón, buffers, estados, alertas en contexto. Reemplaza el prototipo.
4. **`patients`** completo (representante, duplicados por nombre y teléfono, alertas por verificar) y **`clinical`** (SOAP firmada, adendas, odontograma y periodontograma versionados en JSONB).
5. **`quotes`** con opciones y descuentos por rol, y creación del plan al aceptar.
6. **`messaging`** (simulador) con plantillas semilla y recordatorios, más **`crm`** y **chatbot** de reglas con detección de urgencias.
7. **Presupuesto visual** con anticipo (Deuna real o simulador; tarjeta simulada).
8. **Reserva en línea**, **`apps/site`** y **`apps/patient`** (OTP por WhatsApp o email).
9. **`portability.export`**: exportación completa (regla 23.7, "desde la Fase 1").
10. **Datos demo completos** (§21) y **E2E** con Playwright de los flujos de la Fase 1.

## 10. Preguntas abiertas

| # | Tema | Propuesta | Decide |
|---|---|---|---|
| P-1 | Clínica piloto para la Fase 1 | Por definir; la demo usa datos ficticios | New Era |
| P-2 | WhatsApp: Cloud API directa o un BSP | Aún no se implementa (D-030); el simulador aplica las mismas reglas | New Era |
| P-3 | Pasarela de tarjeta | Simulada (D-031); interfaz lista para Payphone y Kushki | New Era |
| P-4 | Credenciales sandbox de DEUNA y 3 detalles por confirmar | [integraciones/DEUNA.md](integraciones/DEUNA.md) | New Era + DEUNA |
| P-5 | Proveedor SRI del catastro y normativa vigente | Se elige en la Fase 3 y se verifica antes | New Era + contador |
| P-6 | LOPDP: transferencia internacional (región Brasil) y contrato de encargo | Revisión legal antes de usar datos reales | Abogado |
| P-7 | Firma electrónica de consentimientos | Desactivada; modo híbrido (regla 23.5) | Abogado |
| P-8 | Framework de `apps/site` | Next.js parcheado o Astro (D-043) | Equipo |
