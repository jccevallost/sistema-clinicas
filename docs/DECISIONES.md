# Decisiones

Registro según el prompt v2 §0.3: fecha, decisión, alternativas y motivo.

Estados:
- **Vigente**.
- **Reemplazada por D-xxx**: se conserva por trazabilidad.
- **[confirmar]**: espera validación de New Era, del contador o de un abogado.

## Vigentes

| ID | Fecha | Decisión | Alternativas | Motivo |
|---|---|---|---|---|
| D-003 | 2026-11-26 | API **REST + OpenAPI**, con prefijo `/api/v1` | GraphQL (plan del prototipo) | Lo pide el prompt (§4 y §8). `docs/openapi.json` se versiona y CI verifica que esté al día |
| D-005 | 2026-11-26 | **Prisma 7** para el modelo y el acceso; **SQL versionado** para RLS, CHECK, triggers y funciones | TypeORM; solo SQL | Prompt §4. Una sola carpeta de migraciones; CI verifica que no haya deriva |
| D-006 | 2026-11-26 | Plataforma en la base `dental`, en el mismo servidor que el prototipo (`prototipo`) | Un servidor por app | Desarrollo simple; en producción se usa RDS propio |
| D-007 | 2026-11-26 | RLS **sin FORCE** y tres roles: `dental_admin` (solo crea roles y bases), `dental_owner` (dueño de las tablas) y `dental_app` (API y worker, `NOBYPASSRLS`) | FORCE RLS con política de bypass | El dueño migra y provisiona sin contexto; la API nunca usa ese rol. Lo verifican las pruebas |
| D-008 | 2026-11-26 | **FK compuestas `(clinic_id, x_id)`** entre entidades de una clínica | FK simples + RLS | Las FK no pasan por RLS; sin esto se podrían enlazar filas ajenas |
| D-009 | 2026-11-26 | IDs **UUIDv7** generados por PostgreSQL 18 | UUIDv4; serial | Ordenables (buen índice) y no adivinables. El cliente sin conexión también puede generarlos (§17) |
| D-010 | 2026-11-26 | Dinero en `numeric(12,2)` USD; tarifas en `numeric(12,5)` | Centavos enteros | Lo pide el prompt §7 |
| D-011 | 2026-11-26 | S3 local con **RustFS** | MinIO (prompt §3.2) | La imagen `minio/minio` ya no se publica en Docker Hub. En producción se usa S3 de AWS |
| D-012 | 2026-11-26 | **Simuladores** para WhatsApp, tarjeta, SRI y LLM, marcados `PENDIENTE_CREDENCIALES` | Integrar sin documentación | Prompt §0.4 |
| D-015 | 2026-11-26 | Auditoría con **hash encadenado por clínica en un trigger**, con lock transaccional por clínica | Sellado asíncrono | Detecta alteraciones (§5). La serialización por clínica es aceptable para clínicas de 1 a 6 profesionales; se pasa a sellado asíncrono si hace falta |
| D-016 | 2026-11-26 | Borrar una clínica es `RESTRICT` | `CASCADE` | Una sola sentencia no puede borrar su historia; el cierre se hace por procedimiento, después de exportar |
| D-017 | 2026-11-26 | Odontograma y periodontograma en **JSONB versionado** | Filas por diente y cara | Coincide con el prompt §7.4; se lee completo y se valida con zod |
| D-022 | 2026-11-26 | IVA como campo por tratamiento, hoy en 0 % para servicios de salud **[confirmar con contador]** | IVA fijo | La normativa puede cambiar |
| D-023 | 2026-11-26 | Acceso al portal del paciente **sin contraseña**: link mágico u OTP por WhatsApp o email | Contraseña | Coincide con el prompt §13 |
| D-024 | 2026-11-26 | Zona `America/Guayaquil` validada al arrancar; `sites.timezone` para el futuro | Zona libre | Prompt §2 |
| D-025 | 2026-11-26 | Agenda (Fase 1): **EXCLUDE gist** por proveedor y por sillón, y advisory lock contra bloqueos de horario | Validar solo en la app | Dos reservas simultáneas: gana solo una (§8.2.2). Ya probado en el prototipo |
| D-026 | 2026-11-26 | Imágenes fijadas: `postgres:18.0`, `redis:8.2.11-alpine`, `rustfs/rustfs:1.0.5`, `axllent/mailpit:v1.27.10` | `latest` | Reproducibilidad |
| D-028 | 2026-11-26 | **Deuna integrado de verdad** a través de la plataforma DEUNA (`api.deuna.io`): orden, widget, webhook firmado `X-Signature` y consulta de estado | Payvalida (tercero); solo conciliación manual | Pedido de New Era. Es la vía documentada con confirmación firmada. Faltan credenciales de sandbox y 3 detalles por confirmar ([DEUNA.md](integraciones/DEUNA.md)) |
| D-029 | 2026-11-26 | AWS en **São Paulo (`sa-east-1`)** | Colombia | Pedido de New Era (Brasil o Colombia). AWS no tiene región completa en Colombia. **[confirmar LOPDP con abogado]** |
| D-030 | 2026-11-26 | **WhatsApp aún no implementado**: `WHATSAPP_PROVIDER` solo acepta `simulator` | BSP o Cloud API ya | Pedido de New Era. Las reglas (plantillas aprobadas, opt-out, costo) se aplican igual sobre el simulador |
| D-031 | 2026-11-26 | **Tarjeta y link de pago simulados** | Payphone o Kushki ya | Pedido de New Era. El cobro real disponible es Deuna |
| D-032 | 2026-11-26 | Identificadores técnicos neutrales: `@dental/*`, `dental_*`, `prototipo` y citas del prototipo con prefijo `CT-` | Nombres de marca | El código no lleva la marca de ninguna clínica |
| D-033 | 2026-11-27 | **Frontend en React + Vite** (`apps/web`, `apps/patient`). El prototipo Next.js se mueve a `apps/prototype` y sigue funcionando hasta que la Fase 1 lo reemplace | Conservar Next.js (D-002) | El prompt v2 lo pide y New Era lo confirmó |
| D-034 | 2026-11-27 | **pnpm 12 + Turborepo 2**, con `packageManager` fijado y builds nativos permitidos por lista (`allowBuilds`) | npm workspaces (D-004) | Prompt §3.2. La lista explícita reduce el riesgo de *supply chain* |
| D-035 | 2026-11-27 | **Vitest** en todo el monorepo, también en la API (con `unplugin-swc` para los decoradores) | Jest | NestJS 12 se publica solo como ESM, y Jest solo hace `require(esm)` desde Node 24.9 (aquí usamos Node 22). El prompt admite Jest o Vitest |
| D-036 | 2026-11-27 | El esquema de la Fase 0 cubre **§7.1, §7.2 y las tablas transversales**; el resto se agrega por fase | Crear las 60 tablas ya | No fijar diseños antes de construir cada módulo. Las tablas del esquema v1 se descartaron; están en el respaldo de `.local/` |
| D-037 | 2026-11-27 | **Un rol por membresía** + `permissions_override` (JSON con `grant` y `revoke`) | Lista de roles por membresía | Coincide con el prompt §7.1 y §6 |
| D-038 | 2026-11-27 | Access token **en memoria**; refresh en cookie `httpOnly; SameSite=Strict; Path=/api/v1/auth`. **El rol y el estado se releen de la membresía en cada petición** | Rol solo en el JWT | Revocar un acceso tiene efecto inmediato, sin esperar los 15 min del token |
| D-039 | 2026-11-27 | Cuando el 2FA del Dueño es obligatorio (`OWNER_2FA_REQUIRED=true`), su sesión **solo permite el enrolamiento** hasta activarlo (`MFA_ENROLLMENT_REQUIRED`) | Bloquear el login | Lo hace obligatorio (§4) sin dejarlo fuera del sistema. Hoy está apagado (D-053) |
| D-040 | 2026-11-27 | RUC de sociedades: módulo 11 estricto por defecto; la validación del paciente acepta un verificador que no cumple y lo informa (`checksumVerified: false`) | Siempre estricto | El SRI ha emitido RUC de sociedades que no cumplen el módulo 11. **[confirmar con contador/SRI]** |
| D-041 | 2026-11-27 | **La marca New Era aparece solo en el login y en "Acerca de"** (`VENDOR` en `@dental/shared`, `VendorMark` en `@dental/ui`). El resto usa la marca de cada clínica | Sin marca en ningún lado (D-027); marca configurable | Prompt v2 §14, confirmado por New Era. Reemplaza a D-027 |
| D-042 | 2026-11-27 | El worker reutiliza `DatabaseModule` y `OutboxStore` de la API a través de los `exports` del paquete; reclama eventos con funciones `SECURITY DEFINER` | Paquete `packages/db`; rol `BYPASSRLS` para el worker | Sin duplicar código ni dar un acceso general por encima de RLS. Si crecen los consumidores, se extrae `packages/db` |
| D-043 | 2026-11-27 | El framework de `apps/site` (Next.js parcheado o Astro) se decide al empezar la Fase 1 | Decidirlo ahora | El sitio se construye en la Fase 1 (§8.2.1) |
| D-044 | 2026-11-27 | **Mailpit** en lugar de MailHog | MailHog (prompt §3.2) | MailHog no tiene mantenimiento |
| D-045 | 2026-11-27 | PWA: manifiesto ya en la Fase 0; *service worker* (Workbox) en la Fase 1 y modo sin conexión en la Fase 4 | `vite-plugin-pwa` ya | Evita cachear un panel que todavía cambia todos los días |
| D-046 | 2026-11-27 | El alcance `ASSIGNED` del especialista **no muestra pacientes** hasta que existan asignaciones (fases, citas, interconsultas) | Mostrar todos | Falla cerrada (regla 23.3) |
| D-047 | 2026-11-27 | Observabilidad de la Fase 0: logger de Nest y `requestId` por petición; **pino, OpenTelemetry y Sentry** en la Fase 1 | Todo ahora | Se agregan junto con los primeros flujos que conviene medir |
| D-048 | 2026-11-27 | Pruebas de integración contra el **PostgreSQL real** de `docker-compose` (local) y un *service container* (CI) | Testcontainers (prompt §4) | El mismo efecto (Postgres 18 real, no mocks) con menos dependencias. Se puede cambiar sin tocar las pruebas |
| D-049 | 2026-11-27 | Auditoría de dependencias en CI a nivel **alto**. Hoy hay 1 hallazgo moderado (`minimatch`, dentro de typescript-eslint, solo herramientas de lint) | Bloquear también los moderados | No llega a producción; se revisa en cada actualización de typescript-eslint |
| D-050 | 2026-11-27 | Prototipo: Next.js 16.4.2 → **16.4.6** | Mantener 16.4.2 | 16.4.2 tenía una vulnerabilidad conocida y el build se detenía |
| D-051 | 2026-11-27 | Mensajes de validación en **español** (`z.config(z.locales.es())` en `@dental/shared`) | Traducirlos a mano | Coherencia en la API y los formularios |
| D-053 | 2026-11-27 | **2FA no obligatorio por ahora**: `OWNER_2FA_REQUIRED=false` por defecto. El 2FA sigue disponible como opción en Seguridad; quien lo active debe ingresar el código | Mantenerlo obligatorio (prompt §4) | Pedido de New Era para la etapa actual. Para exigirlo basta cambiar la variable a `true`; las pruebas cubren ambos modos. **[revisar antes de usar datos reales]** |
| D-052 | 2026-11-27 | Sin índice `text_pattern_ops` sobre `id_number`; se usa el índice único `(clinic_id, id_type, id_number)` y trigram para el nombre | Mantenerlo (Prisma no lo modela y genera deriva) | El volumen por clínica es pequeño y CI exige cero deriva |

## Evolución de la demo — 27 de noviembre de 2026

| ID | Decisión de alcance | Motivo y límite |
|---|---|---|
| D-054 | Registros operativos de demo en `practice_records`, con payloads tipados, FK por clínica, RLS, versiones y auditoría | Permite demostrar los flujos solicitados. Antes de escalar, separar agenda, presupuestos y nómina en tablas de dominio e índices específicos. Los importes del payload son centavos enteros; D-010 sigue siendo el criterio para las tablas financieras definitivas. |
| D-055 | Agenda de demo con estados `PENDING`, `CONFIRMED`, `ARRIVED`, `COMPLETED`, `NO_SHOW`, `CANCELLED` y bloqueo transaccional por clínica | Flujo reducido e independiente del prototipo. La integración definitiva debe mapearlo a `APPOINTMENT_STATUSES` y `APPOINTMENT_TRANSITIONS` de dominio, incorporar el paso de sillón y la exclusión GIST de D-025. |
| D-056 | Presupuestos de demo con `PRESENTED` como presentación registrada manualmente | No afirma envío o apertura del documento. Al conectar canales se mapeará al catálogo de estados de presupuesto del dominio. |
| D-057 | Resumen operativo con adaptador Anthropic opcional, apagado hasta configurar credenciales y modelo | Solo contadores agregados, sin diagnósticos, nombres ni acciones automáticas. El seguimiento por reglas no depende del LLM. Complementa D-012. |

## Acuerdos del dueño y base de trabajo — 28 de noviembre de 2026

| ID | Fecha | Decisión | Alternativas | Motivo |
|---|---|---|---|---|
| D-058 | 2026-11-28 | Conservar la demo inicial en `main` y trabajar en una rama local por bloque, con aprobación antes del siguiente | Acumular los bloques en una rama | Permite revisar y recuperar cada entrega independientemente. |
| D-059 | 2026-11-28 | Usar Prettier a 100 columnas, el formateador de Prisma para el esquema y seis reglas compartidas de ESLint inicialmente como avisos | Refactorizar los módulos junto al primer formateo | La revisión del formato queda en un commit propio. Las reglas pasarán a error según se refactorice cada módulo. |
| D-060 | 2026-11-28 | Una clínica con varias sucursales. La sede será la unidad de agenda, acceso y reportes, manteniendo `clinic_id` y RLS | Operar como SaaS multiclínica | Decisión del dueño para el bloque C. Sustituye el alcance comercial anterior. |
| D-061 | 2026-11-28 | Mantener los archivos y sus respaldos en almacenamiento local hasta autorización expresa | Migrar archivos a S3 en la nube | Decisión del dueño. El bloque B definirá el adaptador y el soporte físico. |
| D-062 | 2026-11-28 | Sustituir Manychat por mensajería propia sobre WhatsApp Cloud API, con una interfaz reutilizable para Instagram | Mantener el puente con Manychat | El bloque F concentrará los flujos, las reglas y la bandeja de recepción. |
| D-063 | 2026-11-28 | Conservar los conectores de lectura de Ads, Anthropic, Gemini para fotos autorizadas, Deuna y la pasarela de tarjeta simulada | Retirar las integraciones actuales | Se preservan las funciones elegidas por la clínica. La minimización y el consentimiento de Gemini corresponden al bloque B. Siguen vigentes D-041 para la marca y D-053 para el 2FA opcional. |

## Reemplazadas

| ID | Fecha | Decisión original | Reemplazada por |
|---|---|---|---|
| D-001 | 2026-11-26 | Evolucionar el prototipo como base del sistema | D-033 (el prototipo queda en `apps/prototype` solo hasta la Fase 1) |
| D-002 | 2026-11-26 | Panel en Next.js | D-033 |
| D-004 | 2026-11-26 | npm workspaces | D-034 |
| D-013 | 2026-11-26 | TypeScript 6 solo en la API | Todo el código nuevo usa TypeScript 6.0.3 (typescript-eslint exige < 6.1); el prototipo conserva 7.0.2 |
| D-014 | 2026-11-26 | SWC + Jest | D-035 (el build sigue con SWC) |
| D-018 | 2026-11-26 | Materiales del catálogo hasta la Fase 3 | Prompt v2 §7.5: `treatments.materials` (JSONB) en la Fase 1; el consumo de inventario en la Fase 3 |
| D-019 | 2026-11-26 | Planes, fases y tareas en el esquema de la Fase 1 | D-036 (cada tabla en su fase, con el modelo v2) |
| D-020 | 2026-11-26 | `apps/patient` en Next.js | D-033 |
| D-021 | 2026-11-26 | Estados de cita `IN_ROOM`/`ATTENDED` | Prompt v2 §8.1.1: `SCHEDULED → CONFIRMED → CHECKED_IN → IN_CHAIR → COMPLETED` / `NO_SHOW` / `CANCELLED` (`@dental/domain`) |
| D-027 | 2026-11-26 | Sistema sin marca en ningún lado | D-041 |

## Referencias normativas por verificar antes de implementar

- **SRI, facturación electrónica** (Fase 3): ficha técnica vigente de comprobantes electrónicos, esquema offline o transmisión inmediata, e información adicional obligatoria (RUC del proveedor del sistema de facturación). Se registrará aquí con el enlace y la fecha de consulta.
- **LOPDP** (Ecuador): transferencia internacional (región Brasil), contrato de encargo y plazos de retención. Ver [legal/](legal/).
- **WhatsApp Business**: precios por categoría y país vigentes, que se cargan en `pricing_config` y nunca en el código.

## Seguridad y presentación — 28 de noviembre de 2026

| ID | Fecha | Decisión | Alternativas | Motivo |
|---|---|---|---|---|
| D-064 | 2026-11-28 | Mantener el orden de correcciones aprobado e incorporar la serie de presentación del cliente como bloques revisables. Dentro de esa serie el orden es 7, 1, 2, 3, 4, 5, 8 y 6. | Combinar cambios de permisos, datos y diseño en una sola entrega | La agenda por rol, el calendario, la ficha, la PWA, la preparación móvil, el pulido visual y la vista previa de IA tienen aceptación propia. El seed de presentación será independiente del de pruebas. [Encargo completo](prompts/PROMPT_PRESENTACION_CLIENTE.md) |
| D-065 | 2026-11-28 | Verificar el celular con un código de seis dígitos antes de reservar. Usar una clave independiente para los enlaces y revisión de identidad por recepción. | Vincular por la cédula declarada | La posesión del celular y la comprobación del documento son hechos distintos. Una discrepancia genera una ficha provisional independiente con la misma respuesta pública. |
| D-066 | 2026-11-28 | Usar PostgreSQL en el equipo de la clínica como adaptador local de archivos. | Guardar los objetos en un segundo árbol de disco | RLS, cuota, metadatos y contenido se confirman en una sola transacción. El respaldo local incluye los objetos y los archivos históricos siguen disponibles. |
| D-067 | 2026-11-28 | Mantener operativo el ajuste local y dejar Gemini en Google Cloud desactivado por defecto. Para habilitarlo se requiere un acuerdo particular que autorice el uso clínico, un destino jurisdiccional y consentimiento específico por paciente. | API de consumo o condiciones estándar de Cloud | Las dos ofertas excluyen el uso clínico en sus condiciones estándar. La integración minimiza el envío, registra la autorización y permite revocarla. [Condiciones, parámetros y costos](integraciones/GEMINI.md) |
| D-068 | 2026-11-28 | Incorporar el catálogo del bloque 16 antes del presupuesto del 15. El 15 requiere además agenda del 12 y hallazgos por superficie del 13. | Crear precios y reglas dentro de cada presupuesto | Un catálogo compartido de unos 70 tratamientos cubre ambos encargos. La selección de tarifa profesional → sucursal → base se resuelve al presupuestar y queda congelada por versión. [Bloque 16](prompts/BLOQUE_16_CATALOGO.md) · [Bloque 15](prompts/BLOQUE_15_PRESUPUESTO.md) |
| D-069 | 2026-11-28 | La sucursal es el ámbito operativo. Cada cita usa la zona IANA de su sillón y se guarda como instante UTC. Los permisos y la selección se validan en el servidor. | Fijar un desfase para Ecuador | Una persona puede trabajar en varias sedes con husos distintos. Los pacientes conservan una ficha en la clínica. |
| D-070 | 2026-11-28 | Guardar los parámetros de proveedores cifrados con AES-256-GCM en la base local. La interfaz exige `config:clinic` y versión de escritura. | Credenciales de canales en el entorno del proceso | Permite administrar y rotar las conexiones de la clínica con registro de los campos modificados. |
| D-071 | 2026-11-28 | Guardar agenda, presupuestos con líneas y vacaciones en tablas propias. Mantener una proyección de lectura con los permisos del usuario para la ficha y los informes históricos. | Mantener también una copia JSON editable | Una sola fuente por registro conserva los vínculos, los importes y las versiones. El ensayo de migración compara todas las filas en ambos sentidos. |
| D-072 | 2026-11-28 | Aplicar los estados de dominio y centralizar las reservas en `BookingService`. Proteger profesional y sillón con restricciones GiST sobre intervalos semiabiertos. | Comprobar solo desde la aplicación | PostgreSQL protege también ante escrituras simultáneas. El paso por sillón queda explícito antes de completar. La presentación histórica de un presupuesto sigue sin certificar entrega ni lectura por el paciente. |
| D-073 | 2026-11-28 | Usar tokens compartidos, un acento de clínica con ajuste de contraste y navegación por permisos. En pantallas menores a 1024 px se usa un panel modal, con cuatro accesos por rol en móvil. | Mantener un menú horizontal en móvil | Conserva espacio para la atención y la búsqueda. Los accesos abren la pestaña correspondiente y reconocen la ubicación actual. |
| D-074 | 2026-11-28 | Cifrar la consulta local con una clave de datos aleatoria. La frase la protege con PBKDF2 de 310 000 iteraciones. Una segunda copia de la clave se cifra con material derivado en el servidor para la clínica, membresía y sucursal. Su entrega exige sesión válida y confirmación de contraseña. WebAuthn PRF puede proteger una tercera copia con verificación del dispositivo. | Conservar solo la frase o entregar una clave sin verificar de nuevo la identidad | Permite recuperar una frase olvidada mientras exista el espacio local. El servidor audita la emisión y nunca recibe la cola cifrada, la frase ni la clave biométrica. Los espacios históricos necesitan su frase anterior para incorporar la segunda copia. |
| D-075 | 2026-11-28 | Mantener las claves de desbloqueo en la pestaña. Background Sync despierta una ventana autorizada, y la app reintenta al recuperar la red o al reabrir y desbloquear. | Persistir en el service worker una credencial para enviar cuando el panel esté cerrado | Los borradores continúan protegidos cuando se cierra o bloquea la app. Una operación tiene identificador estable y se retira de la cola solo tras confirmación del servidor. |
| D-076 | 2026-11-28 | Usar el calendario y las franjas internas del profesional y sillón en la creación de citas. Mantener el horario de la sede como respaldo cuando no haya horario del profesional. | Pedir una fecha y hora como texto | Hace visible la ocupación y permite operar aun cuando la reserva pública no esté publicada. La membresía de un odontólogo o especialista se fija en la interfaz y se valida en el servidor. |
| D-077 | 2026-11-28 | Incorporar un catálogo base de demostración con precios en centavos y selección FDI. Importar piezas del odontograma y dejar que el profesional elija el servicio. | Presupuestar el hallazgo a precio cero | La selección evita números de pieza inexistentes y separa el hallazgo del tratamiento. Los precios ya guardados se mantienen en cada línea. |
| D-078 | 2026-12-02 | Un odontograma vivo por paciente con historia por consulta. Un disparador de PostgreSQL copia cada alta, cambio o baja de odontograma y endodograma en `practice_record_revisions`, que solo admite lectura e inserción; la consulta rápida agrupa sus cambios con su identificador. | Un odontograma separado por consulta, o guardar la historia desde cada pantalla | La ficha muestra siempre el estado actual y permite ver cómo quedó la boca en cada visita. El disparador cubre cualquier camino de escritura y las marcas previas entraron como primera revisión. |
| D-079 | 2026-12-02 | El presupuesto de la consulta rápida deja sus piezas planificadas en el odontograma por defecto (el profesional puede desmarcarlo) y la endodoncia crea un registro en el endodograma en etapa de diagnóstico. Las sugerencias desde la nota dictada son reglas locales con la frase de origen visible. | Marcar solo a pedido, o interpretar la nota con un modelo externo | El plan dictado llega a la ficha sin pasos extra y sin enviar la nota a terceros. No se duplica una marca ya pendiente en esa pieza. Acierto medido en notas nuevas: 86 % de precisión y 92 % de exhaustividad. |
| D-080 | 2026-12-02 | Agregar un odontograma 3D estilizado (three.js) como vista de apoyo, cargado solo al abrirlo. El registro por caras sigue en el esquema 2D. | Reemplazar el esquema por el 3D o comprar modelos escaneados | Sirve para revisar y explicar el plan al paciente sin frenar el registro ni la accesibilidad por teclado. Las medidas por pieza salen de tablas de anatomía dental. |
