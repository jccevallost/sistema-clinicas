# API

La agenda conserva las rutas de operación clínica y devuelve los estados de `@dental/domain`. La llegada pasa a `CHECKED_IN`, el inicio de atención a `IN_CHAIR` y el cierre a `COMPLETED`. El portal y la cola offline reservan con el mismo servicio. Un cruce de profesional o sillón devuelve HTTP 409. El servidor admite los valores históricos `PENDING` y `ARRIVED` al leer solicitudes antiguas. En presupuestos `PRESENTED` se interpreta como `SENT` (presentación registrada).

Referencia completa: [openapi.json](openapi.json). Se genera con `pnpm openapi` y CI verifica que esté al día. Con la API levantada, Swagger UI está en `http://127.0.0.1:3100/docs`.

## Convenciones

- **Base**: `/api/v1`. `GET /health` queda fuera del prefijo.
- **Autenticación**:
  - `Authorization: Bearer <access token>` (15 min). El token lleva la **clínica activa**; toda operación ocurre en esa clínica.
  - El refresh viaja solo en la cookie `rt` (`httpOnly`, `SameSite=Strict`, `Path=/api/v1/auth`).
- **Errores**: siempre `{ code, message, fields?, requestId }`, con el mensaje en español. Puede agregar `permission` o `module` cuando aplica.

| HTTP | `code` | Cuándo |
|---|---|---|
| 400 | `VALIDATION` | Cuerpo inválido; `fields` trae el detalle por campo |
| 401 | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS`, `TOTP_REQUIRED`, `INVALID_TOTP`, `SESSION_IDLE`, `SESSION_REVOKED`, `MEMBERSHIP_INACTIVE` | Sesión |
| 403 | `FORBIDDEN` (+`permission`), `MODULE_DISABLED` (+`module`), `MFA_ENROLLMENT_REQUIRED`, `NO_CLINIC` | Autorización |
| 404 | `NOT_FOUND` | Inexistente **o de otra clínica**: no se distingue a propósito |
| 409 | `CONFLICT`, `DUPLICATE_PATIENT`, `LAST_OWNER`, `TOTP_ALREADY_ENABLED` | Estado |
| 423 | `ACCOUNT_LOCKED` | 5 intentos fallidos |
| 429 | `TOO_MANY_REQUESTS` | Límite de peticiones |

- **Request id**: se acepta `X-Request-Id` o se genera uno, y se devuelve en la cabecera y en los errores.
- **Idempotencia**: los POST con efectos externos (cobros, envíos) aceptan `Idempotency-Key` (tabla `idempotency_keys`; se usa desde la Fase 1).
- **Permisos**: cada ruta declara `recurso:acción` (matriz §6 en `@dental/domain`). Una denegación responde 403 y queda auditada.

## Rutas de la Fase 0

| Método y ruta | Permiso | Notas |
|---|---|---|
| `POST /auth/login` | público (10/min por IP) | `{ email, password, totp?, clinicId? }` → access + cookie. Para el Dueño sin 2FA, `mfaPending: true` |
| `POST /auth/refresh` | cookie | Rota el refresh. La reutilización revoca la sesión; la inactividad la cierra |
| `POST /auth/logout` | cookie | Revoca la familia |
| `GET /auth/me` | autenticado | Usuario, clínica activa, clínicas disponibles y permisos efectivos |
| `POST /auth/switch-clinic` | autenticado | `{ clinicId }` → token nuevo (especialista itinerante) |
| `POST /auth/2fa/setup` · `POST /auth/2fa/verify` | autenticado | Enrolamiento TOTP (URI `otpauth://`) y activación |
| `GET /clinics/current` · `PATCH /clinics/current` | — · `config:clinic` | Marca, datos legales, `settings` validados |
| `PUT /clinics/current/modules` | `config:clinic` | Activa o desactiva módulos (BASE es obligatorio); publica `clinic.module_changed` |
| `GET /clinics/current/usage?period=YYYY-MM` | `config:clinic` | Consumo por métrica (D1) |
| `GET/POST /memberships` · `PATCH /memberships/:id` | `config:users` | Alta de usuarios; un correo existente reutiliza la identidad (itinerante). Protege al último Dueño |
| `POST /patients` | `patient:write` | Valida cédula/RUC y teléfono +593; bloquea duplicado por identificación; advierte duplicado por apellido + teléfono; registra los opt-in en `data_consents` |
| `GET /patients?q=` | `patient:read_demographics` | Búsqueda difusa (pg_trgm), por identificación y por teléfono |
| `GET /patients/:id` | `patient:read_demographics` | Solo datos demográficos |
| `GET/POST /patients/:id/alerts` | `patient:read_clinical` · `clinical:write` | **Cada lectura queda auditada** |
| `GET /audit` · `GET /audit/verify` | `audit:read` | Bitácora y verificación de la cadena de hash |
| `POST /webhooks/deuna` | firma `X-Signature` | Idempotente; ver [integraciones/DEUNA.md](integraciones/DEUNA.md) |
