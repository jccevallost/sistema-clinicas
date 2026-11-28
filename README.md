# Plataforma de gestión odontológica

La ampliación de recepción digital, consulta sin conexión, marketing, imágenes y analítica se documenta en [Recepción y analítica](docs/RECEPCION_Y_ANALITICA.md).

Plataforma multi-clínica, modular y configurable sin código para consultorios y clínicas de 1 a 6 profesionales. Funciona como **SaaS** ("Plan Clínica") o como **instancia propia** de una clínica, con el mismo código. Especificación: *Prompt maestro v2*.

**Estado: demo clínica ampliada, en revisión; no lista para producción.** [Auditoría, alcance y pendientes comerciales](docs/AUDITORIA_Y_EVOLUCION.md). Documentos: [arquitectura](docs/ARQUITECTURA.md) · [modelo de datos](docs/MODELO_DATOS.md) · [decisiones](docs/DECISIONES.md) · [API](docs/API.md) · [operación](docs/RUNBOOK.md) · [cambios](CHANGELOG.md).

```
apps/
  api/         NestJS — API REST + webhooks, pacientes, operación clínica, auditoría, nómina y Deuna
  worker/      NestJS standalone — outbox → BullMQ, consumidores, dead-letter
  web/         React + Vite — panel, agenda, gráficos clínicos y gestión de personal
  patient/     React + Vite — portal del paciente (esqueleto; Fase 1)
  site/        web pública de la clínica (Fase 1)
  prototype/   prototipo Next.js anterior (se reemplaza en la Fase 1)
packages/
  domain/      reglas puras: roles y permisos, módulos, estados, eventos, colas, parser GS1/HIBC
  shared/      validadores de Ecuador (cédula, RUC, teléfono), DTOs zod, constantes
  ui/          tokens y componentes accesibles
  config/      tsconfig base y ESLint
infra/docker/  docker-compose de desarrollo
docs/          arquitectura, modelo de datos, decisiones, API, runbook, legal, integraciones
```

## Levantar en local

Requisitos: Node 22, pnpm 12 (`corepack enable`) y Docker.

```sh
pnpm install
pnpm run configure     # secretos locales → .env y apps/api/.env (no sobrescribe ni imprime)
pnpm db:up             # PostgreSQL 18, Redis 8, S3 (RustFS) y Mailpit, solo en 127.0.0.1
pnpm db:init           # roles dental_owner/dental_app, bases dental y dental_test, migraciones
pnpm build             # compila paquetes y apps
pnpm db:seed           # clínica demo + equipo + 5 pacientes → accesos en .local/ACCESOS-PLATAFORMA.md
pnpm dev:api           # API      http://127.0.0.1:3100/api/v1 · Swagger http://127.0.0.1:3100/docs
pnpm dev:worker        # worker   (outbox → BullMQ)
pnpm dev:web           # panel    http://127.0.0.1:5173
```

La verificación en dos pasos es opcional por ahora (`OWNER_2FA_REQUIRED=false` en `apps/api/.env`); se activa desde **Seguridad** en el panel. Para obtener el código en desarrollo sin celular: `pnpm demo:codigo <correo>`.

Prueba visual de todo el sistema (abre Chrome y recorre cada pantalla): `pnpm test:visual`.

## Verificar

```sh
pnpm lint && pnpm typecheck && pnpm test    # reglas de dominio, contratos, documentos y API (PostgreSQL real)
pnpm openapi                                # regenera docs/openapi.json
```

Las pruebas usan solo `dental_test`. CI (`.github/workflows/ci.yml`) además verifica que no haya deriva entre el esquema y las migraciones, que OpenAPI esté al día y audita las dependencias.

| Servicio | Local |
|---|---|
| PostgreSQL | `127.0.0.1:55432` (bases `dental`, `dental_test`, `prototipo`) |
| Redis | `127.0.0.1:56379` |
| S3 (RustFS) | `127.0.0.1:59000` · consola `http://127.0.0.1:59001` |
| Mailpit | `http://127.0.0.1:58025` |

## Integraciones

| Integración | Estado |
|---|---|
| **Deuna** (QR o código) | **Integrada** vía la plataforma DEUNA; simulador activo hasta tener credenciales de sandbox ([guía](docs/integraciones/DEUNA.md)) |
| Tarjeta y link de pago (Payphone, Kushki) | Simulada |
| WhatsApp Business y Manychat | Adaptadores opcionales para recepción, traspaso a agentes y reactivación consentida con plantilla. Pendientes de credenciales reales. |
| Meta Ads, Google Ads y TikTok Ads | Lectura opcional de inversión por campaña. Seguimiento de origen UTM y enlace de reserva. |
| Gemini Image | Ajuste de tono local. Simulación generativa opcional con acuerdo clínico específico, consentimiento revocable y revisión del recorte. [Configuración y costos](docs/integraciones/GEMINI.md) |
| Facturación SRI | Simulada (Fase 3) |
| IA (LLM) | Adaptador Anthropic opcional para explicar reportes agregados y reconocer intenciones de recepción. Los gráficos y el motor de seguimiento funcionan localmente. |

Producción: AWS São Paulo (`sa-east-1`).

## Prototipo anterior (`apps/prototype`)

Agenda y recepción en Next.js con datos ficticios, que se reemplaza en la Fase 1.

```sh
pnpm proto:config && pnpm proto:db:init && pnpm proto:dev   # http://127.0.0.1:3000
pnpm proto:test                                              # integración (5 de 6 fallan: fechas fijas de octubre 2026 ya pasaron)
```
