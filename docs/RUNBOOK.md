# Runbook de operación

## Levantar en local
Ver el [README](../README.md#levantar-en-local).

## Respaldos (objetivo: RPO ≤ 24 h, RTO ≤ 4 h)

En la instalación local se respalda PostgreSQL, incluido el contenido clínico y las credenciales cifradas. Custodiar una copia de `FIELD_ENCRYPTION_KEY` y de la clave de enlaces en un medio protegido separado del volcado. Comprobar la recuperación de una conexión de prueba después de restaurar.

**Prueba de restauración mensual (obligatoria; se registra en la tabla del final)**
1. Restaurar el `pg_dump` más reciente en una instancia aislada: `pg_restore -d dental_restore …`.
2. Ejecutar `pnpm db:init` contra esa instancia para validar que las migraciones están al día.
3. Para cada clínica, con `SET app.clinic_id`, comprobar que `SELECT * FROM audit_verify_chain()` devuelve vacío.
4. Comparar los conteos por tabla con el manifiesto de la exportación del día.
5. Medir el tiempo total (debe ser menor que el RTO) y anotarlo.

| Fecha | Responsable | Respaldo usado | Tiempo | Cadena de auditoría | Resultado |
|---|---|---|---|---|---|
| — | — | — | — | — | — |

**Local**: `docker compose --project-directory . -f infra/docker/docker-compose.yml exec -T postgres pg_dumpall -U dental_admin > .local/respaldo.sql`

## Migraciones
- Se aplican **antes** de desplegar, con `dental_owner`: `pnpm --filter @dental/api exec prisma migrate deploy`.
- Nunca se edita una migración ya aplicada en producción: se crea otra.
- CI falla si `schema.prisma` y las migraciones no coinciden.

## Alta de una clínica (SaaS)
La API no puede crear clínicas (`dental_app` no tiene `INSERT` sobre `clinics`). El alta la hace un proceso con `dental_owner`:
1. Crear la fila en `clinics` y sus `clinic_modules` según el plan contratado.
2. Crear el usuario Dueño con su membresía `OWNER`.
3. En su primer ingreso, el Dueño debe activar el 2FA.

El seed (`apps/api/src/seed.ts`) es el ejemplo de referencia.

## Retención y depuración de la auditoría
`audit_logs` bloquea UPDATE, DELETE y TRUNCATE para todos los roles. Depurar por política de retención es un procedimiento del DBA con doble aprobación (Dueño de la clínica + New Era):
1. Exportar y archivar el rango.
2. En una ventana de mantenimiento, ejecutar `ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update`.
3. Borrar el rango (siempre desde el inicio de la cadena de esa clínica).
4. Volver a habilitar el trigger y verificar la cadena.
5. Registrar la operación en este documento.

## Incidentes
| Síntoma | Revisar |
|---|---|
| Eventos sin procesar | `SELECT count(*) FROM outbox_events WHERE processed_at IS NULL` (con `dental_owner`); logs del worker; Redis |
| Jobs fallidos | Cola `dental:dead_letter` (el log del worker emite `ALERTA: job agotó reintentos`) |
| Webhooks de pago | `webhook_events` con `status = 'PENDING'` y más de 5 minutos; firma inválida → 401 en los logs |
| Usuario bloqueado | `users.locked_until`. Desbloquear con `UPDATE users SET locked_until = NULL, failed_login_count = 0 WHERE email = …` (queda en la bitácora del DBA) |
| Sospecha de alteración de datos | `GET /api/v1/audit/verify` por clínica |

## Archivos locales y claves del portal

El adaptador almacena los originales PDF y las fotografías recodificadas en la tabla local `clinical_artifacts`. La copia completa debe incluir esa tabla con las columnas binarias y los metadatos, los consentimientos, los registros operativos y la auditoría. Desde la cuenta local de respaldo ejecute `pg_dump -Fc -d dental -f dental.dump` sobre un volumen cifrado. Restaure en una base de ensayo aislada mediante `pg_restore --exit-on-error -d dental_restauracion dental.dump`. Verifique la cantidad de archivos y las huellas SHA-256 de los contenidos restaurados. Guarde las claves de infraestructura cifradas por separado del archivo de base. Compruebe la restauración antes de rotar los respaldos.

`pnpm run configure` añade `BOOKING_LINK_SECRET` a las instalaciones existentes. La primera actualización requiere volver a emitir los enlaces anteriores. Rotar esta clave afecta a enlaces y verificaciones del portal. El JWT de personal tiene su propia clave.

La cuota local por paciente parte de 128 MiB. Un archivo nuevo sin antivirus figura como UNSCANNED. Con `CLAMAV_HOST` y `CLAMAV_PORT`, se solicita un análisis a clamd antes de aceptar el archivo. Si falla el servicio o detecta contenido infectado, la carga se rechaza. Mantenga clamd en la red privada del equipo. La consola de desarrollo muestra el código OTP temporal y el identificador de la solicitud. El modo simulado de códigos está deshabilitado en producción.

## Sucursales, reloj y conexiones

Mantener la sincronización NTP activa en el servidor. En Linux comprobar `timedatectl show -p NTPSynchronized` o `chronyc tracking`. En macOS activar el ajuste automático en Fecha y hora. Un desfase repercute en las reservas, los códigos de verificación y el envío de recordatorios. PostgreSQL guarda instantes UTC. La agenda aplica la zona IANA confirmada en la sede.

Para actualizar una instalación con parámetros antiguos, detener la API y el worker, hacer un respaldo y aplicar `pnpm db:init`. Después de compilar la API, ejecutar `pnpm --filter @dental/api integrations:import-env demo-quito` con el slug de destino. El importador verifica el destino y la configuración existente, confirma el cifrado en la base y retira los parámetros transferidos del archivo local. Puede repetirse tras una interrupción. Reiniciar los servicios. Las instalaciones nuevas se configuran desde Integraciones con el permiso `config:clinic`.

Las sedes pueden compartir el emisor de la clínica o indicar su propio identificador de número de WhatsApp Cloud. La selección del horario toma en cuenta la zona de la sede, sus intervalos de atención y la ventana de mensajería de la clínica.

## Migración de agenda, presupuestos y vacaciones

Respaldar la base local y detener API y worker durante el cambio de versión. Desde `apps/api`, ejecutar `node --env-file=.env prisma/rollback/check-schedule.mjs`. El ensayo bloquea las tablas mientras compara cada identificador, vínculo, línea, fecha, importe, versión y estado antes y después del viaje de ida y vuelta. La transacción finaliza con ROLLBACK. Si aparecen solapamientos históricos de citas, revisar los identificadores y horarios con la clínica antes de reintentar.

Aplicar `pnpm db:init`, desplegar API y panel juntos y verificar una reserva, su reprogramación y la exportación de un presupuesto. La versión anterior del panel usa nombres de estados distintos.

Para regresar al bloque C en una restauración local, detener los servicios y ejecutar desde `apps/api` el SQL de [reversión](../apps/api/prisma/rollback/20261128003000_typed_schedule.sql) con `pnpm exec prisma db execute --file prisma/rollback/20261128003000_typed_schedule.sql`. La operación restaura en JSON los registros vigentes, incluidos los creados después del cambio. Las etapas nuevas se conservan en el campo auxiliar `blockDStatus` junto al estado legible por el cliente anterior. Si se edita ese registro con la aplicación del bloque C, prevalece el último estado guardado por esa versión. Para un despliegue administrado por Prisma, versionar este SQL como migración compensatoria y aplicar con `prisma migrate deploy`, de modo que el historial de migraciones refleje la reversión.

## Recuperación de la consulta rápida

En Consulta rápida, preparar el dispositivo con una frase de al menos 12 caracteres y la contraseña de la cuenta. La contraseña solicita la clave de recuperación al servidor y la frase protege el acceso sin red. Si se pierde la frase, iniciar sesión en la misma clínica y sucursal, pulsar **Olvidé mi frase** e indicar la contraseña y la frase nueva. En espacios que se prepararon antes de esta función, usar **Activar recuperación con mi frase actual** mientras aún se conoce la frase.

Si el sistema ofrece **Activar huella o Face ID**, el autenticador de la plataforma debe ofrecer WebAuthn PRF. Puede usar un PIN del dispositivo según el sistema. La frase queda disponible como alternativa. El desbloqueo del dispositivo no concede acceso a funciones del panel que requieran autenticación de la clínica. [Especificación WebAuthn PRF](https://www.w3.org/TR/webauthn-3/#prf-extension)

El aviso de pendientes aparece antes de cerrar sesión. El envío se reintenta al volver la red con el espacio desbloqueado. Si la pestaña se cerró o se bloqueó, volver a abrir y desbloquear. Cuando el navegador permite Background Sync, su aviso también activa el reintento. El panel puede detectar una pérdida parcial de almacenamiento si sigue presente el indicador de pendientes. Borrar todos los datos del sitio elimina también el indicador. El respaldo de PostgreSQL incluye las consultas sincronizadas. [Disponibilidad de Background Sync](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)
