# Plan de producto y arquitectura: agenda para clínica dental

Estado: propuesta inicial para validar con la clínica. Fecha: 22 de octubre de 2026.
Actualización: requisitos de diseño visual, usabilidad y validación incorporados el 22 de octubre de 2026.
Este documento define el alcance objetivo. La implementación local actual (prototipo, sin marca) incluye Next.js, backend HTTP modular, PostgreSQL persistente, sesiones de paciente y recepción separadas, RLS, transacciones de reserva, restricción de solapamientos, idempotencia e historial. NestJS, GraphQL y los demás módulos del alcance futuro no se consideran implementados. Ver [pantallas](docs/product/WIREFRAMES.md), [validación vigente](docs/product/VALIDACION_PROTOTIPO.md) y [arranque local](README.md).

## 1. Objetivo y decisiones

Reducir citas perdidas por falta de registro, confirmación y seguimiento. Cada reserva debe tener estado, responsable e historial verificable.

- Web responsive e instalable como PWA con Next.js y TypeScript.
- Backend propio con NestJS, TypeScript y GraphQL; monolito modular con límites claros por dominio.
- PostgreSQL local mediante Docker Compose. Prisma para acceso habitual y migraciones SQL para RLS y restricciones avanzadas.
- Aplicación móvil futura con React Native y Expo, consumiendo la misma API. Compartir contratos, validadores y cliente de API; las pantallas nativas se desarrollarán específicamente. React no se convierte automáticamente a Flutter.
- Una clínica y una sede en la demostración; modelo preparado para organizaciones y sedes adicionales. Aislamiento entre organizaciones desde el inicio.
- Sin pagos, historia clínica, recetas ni inventario en el primer alcance. Una reserva no necesita pasarela de pagos para ser válida.
- No desplegar microservicios inicialmente. Extraer módulos cuando existan necesidades medidas de escala, autonomía o integraciones.

## 2. Personas y permisos

| Perfil | Alcance |
| --- | --- |
| Visitante | Información de la clínica, servicios, médicos y disponibilidad sin datos de otros pacientes |
| Paciente | Su perfil y sus citas; solicitar, cancelar y reprogramar según políticas |
| Recepción | Pacientes y agenda de su clínica; registrar llamadas, confirmar y dar seguimiento |
| Odontólogo | Su agenda y datos mínimos de contacto necesarios; solicitar bloqueos y registrar asistencia |
| Administrador | Usuarios internos, permisos, servicios, médicos, horarios y configuración de su clínica |

Los permisos se comprueban por operación, organización, relación con el recurso y campos solicitados. El registro público nunca permite elegir un rol interno. Una cuenta puede tener membresías en varias organizaciones; debe seleccionar un contexto autorizado.

## 3. Experiencia y pantallas

### Portal público

Inicio breve: logo, propuesta de la clínica, servicios, profesionales, ubicación, horarios, contacto y botón principal «Agendar cita». Evitar publicidad que compita con el agendamiento. Presentar las políticas antes de enviar una solicitud.

### Portal del paciente

El agendamiento tendrá tres etapas visibles, con un resumen que conserva las selecciones:

1. **Servicio y profesional:** elegir servicio y médico, con opción «cualquier profesional disponible».
2. **Fecha y hora:** mostrar disponibilidad, duración, sede y zona horaria.
3. **Revisar y solicitar:** resumen editable y envío con el botón «Solicitar cita». Si falta iniciar sesión, resolverlo aquí y regresar al mismo paso conservando la selección; volver a validar el turno antes de guardar. La verificación de correo puede requerir acciones adicionales y se medirá como parte del recorrido real.

Después de guardar, mostrar identificador y estado «Pendiente de confirmación por recepción», plazo esperado y acceso a «Mis citas». Desde allí se consultan próximas citas e historial, se cancela o reprograma. No presentar la solicitud como cita confirmada.

Mostrar verde y texto «Disponible»; las opciones no disponibles deben tener texto o explicación, sin revelar quién reservó. En móvil ofrecer lista de horas accesible, además del calendario. Consultar disponibilidad no reserva el turno; el servidor vuelve a validarlo al guardar.

### Recepción

Panel con pendientes de confirmación, antigüedad de pendientes, citas de hoy, cancelaciones, ausencias y fallos de envío. Agenda por día/semana, filtros por profesional y estado, búsqueda de pacientes y registro de cita telefónica. Cada pendiente abre una acción concreta. Diferenciar «solicitudes sin confirmar» de «pacientes por contactar».

### Profesional y administración

Agenda propia, horarios, descansos y bloqueos. Bloquear fechas con citas existentes debe mostrar conflictos y exigir resolución explícita; nunca cancelar pacientes silenciosamente. Administración de servicios, duración, profesionales habilitados y miembros del equipo.

## 4. Reglas de citas

Estados: PENDIENTE_CONFIRMACION, CONFIRMADA, EN_ATENCION, COMPLETADA, CANCELADA, RECHAZADA, NO_ASISTIO y EXPIRADA.

- PENDIENTE_CONFIRMACION pasa a CONFIRMADA, RECHAZADA, CANCELADA o EXPIRADA.
- CONFIRMADA pasa a EN_ATENCION, CANCELADA o NO_ASISTIO.
- EN_ATENCION pasa a COMPLETADA; correcciones excepcionales requieren permiso y auditoría.
- Reprogramar es una operación con historial: conserva la cita y registra fecha anterior y nueva. Mantener la reserva anterior hasta validar y guardar el cambio en una transacción.
- Identificar creador, canal (web/teléfono/recepción), confirmador y momentos de cada transición.
- Reservas pendientes ocupan el turno. Propuesta inicial: expirar en dos horas de atención de recepción; es una política configurable que debe validar la clínica, con fecha de vencimiento visible para el paciente.
- Fuera de horario de recepción, calcular vencimiento desde la siguiente apertura. Restringir solicitudes demasiado próximas para que exista tiempo real de revisión.
- Propuesta inicial para cancelar/reprogramar: hasta 12 horas antes; después, indicar contacto con recepción. Validar este plazo con la clínica.
- No permitir fechas pasadas, servicios incompatibles, turnos fuera de horario o solapamientos con citas y bloqueos.
- Duración por servicio más margen configurable de preparación; guardar duración efectiva en la cita para preservar el historial si cambia el catálogo.
- Guardar instantes con zona horaria en PostgreSQL y manejar zona IANA por sede; presentación inicial America/Guayaquil.
- Las citas y bloqueos comparten reservas de recursos para impedir carreras entre ambas operaciones. Restricción de exclusión por organización, recurso e intervalo activo; intervalos semiabiertos [inicio, fin).
- Admitir recursos de tipo profesional y, cuando se habiliten, sillón/consultorio. Una cita puede reservar varios recursos en una misma transacción.
- Clave de idempotencia por actor y operación para evitar duplicados al reenviar; rechazar reutilización con contenido distinto.
- Control de versión para evitar que dos operadores sobrescriban cambios.

La confirmación por recepción y la reconfirmación de asistencia por el paciente son hechos distintos. Si se añade esta última, registrar su fecha por separado; no mezclar ambas en un único estado ambiguo.

## 5. Identidad

- Primera versión: correo verificado y contraseña; Google como proveedor opcional con credenciales configuradas. Facebook en fase posterior si la clínica lo necesita.
- No simular OAuth como si estuviera conectado. La demostración local dispone de cuentas ficticias y correo capturado en Mailpit.
- Pacientes registrados por teléfono pueden existir sin cuenta; vincularlos más tarde exige verificar identidad. No fusionar por coincidencia de nombre o correo sin comprobación.
- Contraseñas con Argon2id, recuperación con token de un solo uso, expiración y respuestas que no revelen si una cuenta existe.
- MFA para administración antes de operar con datos reales; evaluar extensión a recepción.
- Web mediante BFF de Next.js: cookie de sesión opaca HttpOnly, Secure en producción y SameSite; tokens de API almacenados del lado servidor.
- API con JWT de acceso de corta duración, validando firma, algoritmo permitido, emisor, audiencia y expiración. Refresh tokens rotatorios, almacenados mediante hash, revocables y con detección de reutilización.
- En móvil futuro, flujo OAuth apropiado con PKCE y almacenamiento seguro del sistema. Nunca secretos de proveedor en el cliente.

## 6. Arquitectura y API

Navegador → Next.js/BFF → API NestJS → PostgreSQL.
Aplicación móvil futura → misma API NestJS.
API → outbox en PostgreSQL → worker → adaptador de correo.

Módulos: identidad, organizaciones, pacientes, profesionales, servicios, disponibilidad, citas, notificaciones, auditoría y reportes.

GraphQL para operaciones del producto. Endpoints HTTP específicos para autenticación, callbacks, salud e integraciones que lo requieran. La lógica vive en servicios de aplicación, reutilizable desde resolvers y otros transportes.

Queries propuestas: me, myAppointments, availableSlots, staffAgenda, confirmationQueue y dashboardMetrics.
Mutations propuestas: requestAppointment, confirmAppointment, cancelAppointment, rescheduleAppointment, recordAttendance y createScheduleBlock.

- Esquema versionado en el repositorio, tipos generados para cliente y paginación por cursor.
- Límites de profundidad, complejidad, tamaño, paginación, aliases y operaciones por petición. Limitar batching y coste acumulado por usuario/IP.
- Autorización también por objeto y campo; conocer un identificador no concede acceso.
- Consultas con DataLoader acotado a petición y contexto para evitar N+1 y fugas entre usuarios.
- Desactivar playground público en producción; restringir introspección según entorno. Esto no sustituye controles de acceso.
- Lista explícita de operaciones anónimas; todo lo demás autenticado por defecto. Disponibilidad pública limitada, sin información de pacientes.
- Contratos de errores estables: código, mensaje entendible, errores de campos y requestId. Sin trazas internas en respuestas.

## 7. Datos y relaciones

Todas las entidades operativas incluyen organization_id y marcas de tiempo. UUID como identificador; no usar identificadores difíciles de adivinar como control de acceso.

| Entidad | Relaciones y función |
| --- | --- |
| organizations | Clínica y configuración general |
| locations | Organización 1:N sedes; zona horaria |
| users | Identidad de acceso global |
| auth_identities, sessions | Usuario 1:N proveedores y sesiones |
| memberships, roles, permissions | Usuarios N:M organizaciones; permisos internos |
| patients | Organización 1:N pacientes; user_id opcional |
| practitioners | Organización 1:N profesionales; vínculo opcional con usuario |
| practitioner_locations | Profesionales N:M sedes |
| specialties, practitioner_specialties | Catálogo y relación N:M |
| services, practitioner_services | Duración, márgenes y profesionales habilitados N:M |
| availability_rules | Profesional/sede 1:N reglas semanales y vigencia |
| schedule_blocks | Ausencias, descansos o excepciones con inicio y fin |
| appointments | Paciente, profesional, servicio y sede 1:N citas |
| resources, resource_reservations | Recursos y periodos ocupados por citas o bloqueos |
| appointment_events | Cita 1:N eventos, cambios de estado y reprogramaciones |
| notification_outbox, notification_attempts | Evento pendiente y sus intentos de envío |
| audit_events | Actor, acción, entidad, resultado y correlación |
| idempotency_keys | Actor, operación, hash de solicitud y resultado temporal |

Claves foráneas compuestas con organización cuando corresponda para impedir relaciones entre clínicas. Restricciones: inicio menor que fin, unicidad de membresías y vínculos, estados permitidos y exclusión de intervalos activos. Estados del flujo definidos en código y restricciones/migraciones; catálogos comerciales administrables. Archivar servicios y profesionales referenciados en lugar de eliminarlos.

Índices iniciales por organización/fecha/estado, profesional/fecha y paciente/fecha. Búsqueda paginada; medir consultas antes de agregar índices. Datos de demostración exclusivamente ficticios.

## 8. Seguridad

- Validación del servidor obligatoria; cliente para respuesta inmediata. Esquemas compartidos cuando sea posible, límites de longitud/tamaño, allowlists, normalización y rechazo de propiedades inesperadas.
- Consultas parametrizadas; prohibir SQL construido con entradas concatenadas. Escapar según contexto de salida; evitar HTML arbitrario. Sanitizar HTML solo si una función futura realmente lo admite.
- RLS con USING y WITH CHECK por organización y alcance del usuario. Rol de ejecución sin superusuario, propiedad de tablas ni BYPASSRLS; FORCE ROW LEVEL SECURITY cuando corresponda. Rol separado para migraciones.
- Contexto de RLS establecido únicamente desde identidad validada por backend, mediante SET LOCAL dentro de la misma transacción/conexión. Nunca confiar en organization_id o rol enviados por el navegador. Verificar aislamiento con el pool de conexiones.
- Guardas de rutas para experiencia y controles obligatorios en API/servicios. Denegación predeterminada y permisos mínimos.
- Rate limits por IP, cuenta y operación; más estrictos para login, recuperación, disponibilidad y reservas. Al escalar a varias réplicas, almacén compartido para límites.
- CSRF en operaciones autenticadas con cookies: token/origen y SameSite según flujo. No permitir mutaciones con GET. Métodos permitidos explícitos; deshabilitar method override.
- CORS con orígenes y métodos permitidos; nunca comodín con credenciales. CORS no reemplaza autenticación.
- CSP ajustada a Next.js, HSTS en HTTPS de producción, X-Content-Type-Options, Referrer-Policy, Permissions-Policy y frame-ancestors. Validar Host; confiar en cabeceras de proxy solo desde proxies conocidos. Rechazar CR/LF en valores usados en cabeceras.
- TLS en producción, secretos fuera del repositorio, configuración validada al arrancar y dependencias con versiones fijadas y análisis en CI.
- No cachear páginas privadas, respuestas de pacientes ni tokens en CDN/service worker. PWA inicialmente con caché solo de recursos públicos; ninguna reserva offline se presentará como guardada.
- Minimizar datos personales: no solicitar diagnósticos ni motivos clínicos libres en este alcance. Retención, eliminación y permisos para datos reales se definirán con la clínica y su jurisdicción antes del despliegue.
- Respaldos cifrados y restauración probada antes de producción. Auditoría con acceso restringido; no prometer que una tabla accesible al administrador de BD sea inalterable.

## 9. Notificaciones confiables

Guardar cita y evento de outbox en una misma transacción. El worker procesa eventos con reintentos limitados, backoff, reclamación segura de tareas y registro de errores. Consumidores idempotentes; no prometer entrega exactamente una vez del correo.

Avisos: solicitud recibida al paciente y recepción; confirmación/cancelación/reprogramación al paciente; recordatorio configurable, inicialmente 24 horas antes. Al enviar, volver a comprobar estado y horario para descartar recordatorios obsoletos.

El panel es la fuente de pendientes. Un fallo de correo no deshace una reserva ni la convierte en confirmada. Mostrar «Tu solicitud quedó registrada. El aviso por correo está pendiente» cuando corresponda. Correo sin información clínica; enlaces sensibles de duración limitada y de un solo uso cuando ejecuten una acción.

Mailpit permite demostrar el envío local sin entregar correos reales. Google y correo externo requieren conectividad y configuración real; la demo principal no depende de ellos.

## 10. Accesibilidad y errores

Objetivo: WCAG 2.2 AA, a verificar con pruebas automáticas y manuales.

- HTML semántico, título de documento por pantalla, encabezados jerárquicos, landmarks y skip link al contenido.
- Etiquetas visibles asociadas a inputs, instrucciones y errores mediante aria-describedby; aria-invalid cuando corresponda. ARIA complementa la semántica nativa.
- Navegación completa con teclado, foco visible, manejo/restauración de foco en diálogos y calendario accesible con alternativa en lista.
- Contraste suficiente, zoom/reflow, movimiento reducido y controles táctiles cómodos. No depender solo de verde/rojo.
- Texto alternativo útil para imágenes informativas; alt vacío en decorativas. No describir decoración innecesaria al lector de pantalla.
- Resumen de errores y mensajes junto al campo; anuncios de cambios con regiones de estado sin saturar al usuario. Conservar datos válidos tras errores.
- «Ese horario acaba de ocuparse. Elige otra hora» en conflicto de reserva.
- «No encontramos esta página. Puedes volver a tu agenda» en página inexistente.
- «Tu sesión terminó. Inicia sesión para continuar» en expiración, preservando una intención de reserva sin guardar datos sensibles en URL.
- Operadores ven acción recomendada y código de seguimiento; detalles técnicos restringidos a logs.

### 10.1. Identidad visual del prototipo

Estética limpia y cercana: azul dental, blanco y gris claro, espacio suficiente y jerarquía visual. Evitar carruseles, animaciones decorativas, fondos que dificulten leer y exceso de tarjetas o indicadores. Modo claro inicial; modo oscuro queda fuera del primer alcance para concentrar la validación.

| Token | Valor inicial | Uso previsto |
| --- | --- | --- |
| primary | #1D4ED8 | Acción principal y enlaces sobre fondos claros |
| primary-hover | #1E40AF | Respuesta al pasar el puntero |
| background | #F8FAFC | Fondo de la aplicación |
| surface | #FFFFFF | Formularios y superficies |
| text | #0F172A | Títulos y texto principal |
| text-secondary | #475569 | Ayudas y texto secundario legible |
| border-control | #64748B | Contorno de controles sobre blanco |
| border-subtle | #E2E8F0 | Separación decorativa; no delimitar controles solo con este gris |
| success | #166534 | Disponible/completado, acompañado de texto o icono |
| warning | #92400E | Pendientes que requieren atención |
| danger | #B91C1C | Errores y acciones destructivas |

Texto blanco sobre acciones sólidas azules; los estados usan texto oscuro sobre fondos claros comprobados. Son tokens iniciales, no una certificación de contraste: verificar cada pareja y estado real. Umbrales AA: texto normal al menos 4.5:1, texto grande 3:1 y elementos visuales necesarios para identificar controles/estados 3:1. No usar azul para representar simultáneamente selección y error.

Tipografía: Inter alojada localmente con fallback system-ui/sans-serif, sin depender de descargar fuentes durante la demo. Cuerpo base de 16 px y altura de línea aproximada de 1.5; texto auxiliar de 14 px solo si es legible. Títulos con escala coherente (por ejemplo 24/32/40 px adaptable), pesos 400/500/600/700 y unidades relativas. Evitar texto importante en mayúsculas, párrafos centrados extensos y etiquetas truncadas.

Espaciado basado en 4/8/12/16/24/32/48 px; radios y sombras discretos y consistentes. Formularios con ancho de lectura acotado y una columna como opción predeterminada. Usar Grid/Flex, tamaños fluidos y ajuste de contenido; reservar posicionamiento absoluto para elementos que lo requieran, nunca para sostener el layout principal. Imágenes con proporción reservada y tamaño adaptable para evitar saltos y superposición.

### 10.2. Botones y navegación consistentes

- Componentes reutilizables: botón, enlace, input, selector, tarjeta de cita, etiqueta de estado, diálogo y mensaje. Definir estados normal, hover, foco, presionado, cargando, deshabilitado y error.
- Un botón principal por área de tarea. Textos con acción concreta: «Continuar», «Solicitar cita», «Confirmar cita» o «Guardar horario». Reservar «Confirmar cita» para la acción que cambia ese estado.
- En el flujo, «Volver» a la izquierda y la acción de avance a la derecha; mantener el orden en todas las etapas. En móvil, el avance puede ocupar el ancho disponible conservando el orden lógico y sin tapar contenido.
- Objetivo de tamaño interactivo de al menos 44 × 44 píxeles CSS y separación suficiente, incluidos iconos. Las acciones solo con icono necesitan nombre accesible y ayuda visible cuando su significado no sea evidente.
- Cancelar/rechazar separados de la acción principal; pedir confirmación solo cuando exista una consecuencia relevante, explicando cita, fecha y resultado. Los errores de formulario no borran campos.
- Encabezado, navegación y ayuda permanecen en posiciones predecibles. Indicar sección actual, título descriptivo y «Paso 1 de 3», etc. Evitar más niveles de menú de los necesarios.
- No ejecutar cambios al enfocar un control o al cambiar un filtro sin que el comportamiento sea comprensible. Diferenciar enlaces de navegación y botones de acción con semántica nativa.

### 10.3. Menor carga cognitiva para paciente y recepción

- Mostrar primero lo necesario para la tarea actual. El paciente no debe aprender términos administrativos ni completar una historia clínica para reservar.
- Registro mínimo: nombre, correo, contraseña si se usa ese método, y teléfono cuando la clínica lo necesite para coordinar. No pedir otra vez datos ya disponibles y verificados; permitir corregirlos.
- Indicador de progreso, resumen breve y edición de pasos anteriores sin reiniciar. Mostrar fecha en formato inequívoco: «martes 27 de octubre, 10:30» y zona horaria cuando sea relevante.
- Separar estados de carga, sin resultados, sin disponibilidad y error. Cada uno explica qué sucede y ofrece el siguiente paso: otra fecha, otro profesional, reintentar o contactar recepción.
- Al enviar, mostrar estado de progreso y prevenir dobles envíos. Si la conexión falla y no se sabe si se guardó, reconciliar con el servidor usando idempotencia antes de invitar a crear otra solicitud.
- No imponer arrastrar elementos para reprogramar: siempre ofrecer botones y formulario. No depender de tooltips, gestos, memoria de códigos o reconocimiento de colores.
- Recepción entra directamente a los pendientes prioritarios y la agenda de hoy. Mostrar paciente, fecha/hora, profesional, estado y acción en un mismo contexto, sin abrir varias páginas para una confirmación sencilla.
- Mantener filtros y fecha al volver de una cita durante la sesión; permitir limpiar filtros. No mostrar datos personales en URLs ni almacenarlos como preferencia persistente del navegador.
- Búsqueda de pacientes existentes antes de dar de alta desde recepción, con comparación de datos suficiente para evitar duplicados sin fusionar personas automáticamente.

### 10.4. Teclado, lectores y adaptación

- Recorridos completos con Tab y Shift+Tab, Enter/Espacio para activar y Escape para cerrar diálogos cuando corresponda. Los controles compuestos usan flechas según su patrón; ofrecer lista de horarios con controles nativos para una alternativa sencilla.
- Orden de foco acorde al orden visual y del DOM; sin tabindex positivo, trampas de teclado ni contenido que solo aparece al pasar el mouse. Skip link visible al enfocarlo.
- Foco con indicador contrastante y sin quedar oculto por encabezados o barras fijas; no robar foco por una actualización de disponibilidad. Gestionarlo al cambiar de etapa, mostrar errores o abrir/cerrar un diálogo.
- Permitir pegar contraseñas, autocompletar y usar gestores de contraseñas; no exigir pruebas de memoria para autenticarse. Indicar idioma español del documento.
- Verificar desde 320 píxeles CSS de ancho, texto ampliado al 200 % y zoom al 400 %. Sin pérdida de información ni scroll horizontal global; tablas/calendarios genuinamente bidimensionales pueden tener región desplazable identificada y alternativa de lista.
- Ningún título, botón, imagen o mensaje queda recortado o superpuesto con nombres largos, errores de varias líneas, teclado virtual, imágenes ausentes o listas vacías.

### 10.5. Validación visual y de usabilidad al construir

La calidad se verificará sobre la implementación. El plan no permite afirmar que ya está probada ni garantizar ausencia absoluta de fallos.

| Área | Validación prevista | Evidencia de aceptación |
| --- | --- | --- |
| Recorridos | Playwright para solicitar, confirmar, cancelar, reprogramar, iniciar/cerrar sesión y recuperar acceso | Flujos críticos completos; datos/estados correctos y sin excepciones sin manejar |
| Teclado y lector | Revisión manual de paciente y recepción; VoiceOver/Safari y NVDA/Firefox cuando esté disponible el entorno | Acciones alcanzables, nombres comprensibles y foco predecible; registrar cualquier entorno pendiente |
| Accesibilidad automática | axe-core sobre pantallas y estados principales, más revisión manual de contraste y semántica | Corregir hallazgos aplicables; la herramienta no certifica por sí sola WCAG |
| Responsive | Capturas en 320, 375, 768, 1024 y 1440 px, zoom y contenidos largos | Sin superposiciones, recortes ni controles inaccesibles |
| Compatibilidad | Chromium, Firefox y WebKit automatizados; revisión en Safari/iOS y Chrome/Android reales antes del piloto | Identificar diferencias entre simulación y dispositivo real y resolver bloqueos |
| Resiliencia | Red lenta, desconexión, timeout, error de API, turno ocupado y sesión expirada | Mensaje útil, recuperación y estado de reserva reconciliado; sin duplicación |
| Rutas | Inventario de rutas y navegación por rol, URL directa, recarga, atrás/adelante y enlaces internos | Una ruta canónica por pantalla/función, sin enlaces rotos, bucles ni pantallas duplicadas accidentales |

Separar vistas por rol cuando sus tareas lo exijan y reutilizar componentes; esto no se considera duplicación accidental. Redirigir alias de rutas a la canónica. Las rutas dinámicas deben resolver registros válidos, inexistentes y no autorizados sin filtrar información.

Prueba formativa propuesta: cinco personas representativas como pacientes y dos de recepción, inicialmente sin explicación de la interfaz y con datos ficticios. Medir éxito, tiempo, errores, dudas y necesidad de ayuda. Meta inicial orientativa: al menos cuatro de cinco pacientes envían una solicitud sin ayuda en menos de tres minutos desde la elección del servicio con sesión ya iniciada; medir registro y verificación por separado. Recepción debe localizar y confirmar una solicitud en menos de un minuto en el escenario de prueba. Estas metas se revisan tras observar a usuarios reales y no equivalen a una validación estadística.

Entrega de cada hito: matriz de pantallas/estados/roles, resultados de pruebas, capturas y lista de incidencias. No presentar como listo para demo con bloqueos en tareas críticas, reservas duplicadas, fallos de permisos o errores sin manejar conocidos en los recorridos probados. Las limitaciones restantes deben quedar visibles en el informe; repetir pruebas cuando cambie el flujo afectado.

## 11. Logs, métricas y operación

- Pino con salida JSON en texto, archivo logs/app-YYYY-MM-DD.log para demo y stdout para producción. Rotación y retención configurables; archivos fuera del repositorio.
- Registrar timestamp, nivel, servicio, requestId, operación, duración y resultado. No registrar JWT, contraseñas, cuerpos completos de formularios ni datos personales innecesarios.
- Auditoría del negocio separada del log técnico. Acceso a métricas y logs limitado a operadores autorizados.
- Métricas técnicas: latencia, errores, conexiones de BD, cola/outbox, reintentos y fallos de envío. OpenTelemetry como punto de instrumentación; visualización externa cuando se necesite.
- Métricas de negocio: solicitudes creadas, confirmadas, tiempo hasta confirmación, cancelaciones, ausencias y ocupación sobre minutos efectivamente disponibles. Documentar periodo, zona horaria y denominadores para no mezclar indicadores.
- Readiness y liveness sin información sensible. Health detallado y panel de métricas protegidos.
- Escala progresiva: índices/paginación → réplicas de API sin estado → rate limits compartidos → workers separados → caché de catálogo/disponibilidad con invalidación y revalidación transaccional → servicios independientes si se justifican.
- Capacidad pendiente de benchmark. No afirmar soporte para miles de usuarios sin carga definida y mediciones.

## 12. Carpetas propuestas

```text
apps/
  web/
    src/app/                 # Rutas públicas, paciente y personal
    src/features/            # Citas, perfil, agenda, administración
    src/components/          # Composición y componentes accesibles
    src/lib/                 # BFF, sesión y cliente de API
  api/
    src/modules/
      appointments/
        domain/              # Reglas y transiciones
        application/         # Casos de uso
        infrastructure/      # Repositorios
        presentation/        # Resolvers y DTO
      identity/
      organizations/
      patients/
      practitioners/
      services/
      availability/
      notifications/
      audit/
      reporting/
    src/common/              # Guardas, errores y observabilidad
  worker/                    # Outbox, recordatorios y expiraciones
packages/
  contracts/                 # Esquema GraphQL y tipos generados
  validation/                # Esquemas compartidos sin secretos
  design-tokens/             # Color, espacios, tipografía
  ui-web/                    # Componentes web
  database/                  # Prisma, SQL, migraciones, RLS y seeds
  config/                    # TypeScript, lint y validación de entorno
infra/
  compose/                   # PostgreSQL y Mailpit locales
docs/
  architecture/              # Decisiones y diagramas
  product/                   # Flujos, alcance y políticas
  api/                       # Contratos e integraciones
  security/                  # Modelo de amenazas y permisos
  operations/                # Instalación, backups y recuperación
tests/
  integration/
  e2e/
```

Crear solo carpetas con contenido real durante la implementación. pnpm workspaces para el monorepo. Agregar apps/mobile cuando empiece esa fase. Compartir código de negocio independiente de plataforma; no forzar componentes DOM dentro de React Native.

## 13. Fases y criterios de aceptación

1. Definición: validar políticas, datos mínimos, roles y wireframes de paciente/recepción. Entregable: backlog priorizado y decisiones aprobadas.
2. Base técnica: monorepo, BD, migraciones, autenticación, permisos, RLS, observabilidad y entorno reproducible.
3. Recorrido vertical: disponibilidad real → solicitud → confirmación → correo local → consulta de cita desde paciente.
4. Operación: citas telefónicas, cancelación/reprogramación, horarios, bloqueos, asistencia y panel de pendientes.
5. Calidad: accesibilidad, seguridad, concurrencia, pruebas end-to-end y documentación. Preparar demo repetible.
6. Piloto: identidad visual real, correo real, OAuth si se habilita, HTTPS, MFA, respaldos, monitoreo y políticas de datos antes de pacientes reales.

Pruebas imprescindibles:

- Dos solicitudes simultáneas al mismo recurso/intervalo dejan solo una reserva válida.
- Un bloqueo y una cita concurrentes no pueden ocupar el mismo recurso.
- Paciente A no lee ni modifica citas de B; personal de una clínica no accede a otra, incluso con IDs válidos.
- Reprogramación fallida conserva la cita original; reintentos no duplican citas ni eventos.
- Transiciones inválidas, sesiones vencidas, revocación, CSRF y límites de consultas reciben tratamiento controlado.
- Caída/reinicio del worker conserva eventos; fallos de correo aparecen en el panel.
- Fechas, vencimientos y recordatorios se comportan correctamente en zona local y cambios de horario.
- Flujo completo con teclado, lector de pantalla y móvil; análisis automático como complemento.
- Migrar desde BD vacía, cargar demo, respaldar y restaurar con instrucciones reproducibles.

Demo sugerida: solicitar cita como paciente, verla en pendientes como recepción, confirmarla, mostrar el correo en Mailpit, reprogramarla y comprobar que el turno anterior vuelve a estar disponible. Cerrar mostrando auditoría y un intento de acceso denegado.

## 14. Documentación viva y configuración pendiente

Mantener README de arranque, .env.example sin secretos, diccionario de datos, matriz de permisos, esquema GraphQL, decisiones de arquitectura, manuales por rol, catálogo de errores, guía de backups y cambios por versión. Actualizar documentos y migraciones en el mismo cambio que modifica el comportamiento.

Datos por proporcionar: nombre/logo/contacto, profesionales, servicios y duraciones, horarios, descansos, política de confirmación y cancelación, responsable de recepción y prioridad de Google/Facebook. Hasta recibirlos, usar marca y personas ficticias claramente identificadas. El país operativo y las reglas aplicables a datos reales deben confirmarse antes del piloto.

Decisiones operativas adicionales antes de cerrar el alcance:

- Identificar si se agenda únicamente al titular de la cuenta o también a menores/dependientes. Propuesta del prototipo: titular adulto; representantes y permisos por dependiente requieren alcance explícito.
- Definir quién confirma, en qué horario, cuánto puede tardar y qué ocurre con pendientes vencidos; comprobar que recepción puede cumplir el plazo comunicado.
- Acordar anticipación mínima/máxima para reservar y si se permite más de una cita activa por paciente para el mismo servicio.
- Definir si reprogramar una cita confirmada requiere nueva aprobación de recepción. Propuesta inicial: volver a pendiente, avisarlo antes de guardar y aplicar vencimiento al nuevo horario.
- Precisar qué tratamientos requieren varios bloques, profesionales o sillones. La demo inicial usa un servicio y profesional principal por cita; tratamientos complejos quedan para otra fase.
- Establecer atención fuera del sistema para urgencias y un contacto visible. El agendamiento no realiza triaje clínico ni promete atención urgente.
- Elegir dispositivos y navegadores reales de la clínica, conectividad disponible y responsables de la prueba de usabilidad.
- Antes del piloto, acordar volumen esperado y objetivos de latencia, disponibilidad, recuperación y pérdida máxima de datos; medirlos y preparar soporte operativo.

Estos puntos no bloquean los wireframes ni el entorno con datos ficticios; las políticas elegidas deben quedar documentadas y visibles antes de usarse con pacientes reales.

## 15. Referencias técnicas consultadas

- Next.js PWA: https://nextjs.org/docs/app/guides/progressive-web-apps
- Next.js BFF: https://nextjs.org/docs/app/guides/backend-for-frontend
- NestJS GraphQL: https://docs.nestjs.com/graphql/quick-start
- Expo: https://docs.expo.dev/tutorial/introduction/
- PostgreSQL RLS: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- PostgreSQL intervalos y exclusión: https://www.postgresql.org/docs/15/rangetypes.html
- OWASP GraphQL: https://cheatsheetseries.owasp.org/cheatsheets/GraphQL_Cheat_Sheet.html
- GraphQL autorización: https://graphql.org/learn/authorization/
- W3C objetivos táctiles: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum/
- W3C contraste de texto: https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html
- W3C foco no oculto: https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum/
- W3C WCAG 2.2: https://www.w3.org/TR/WCAG22/

## 16. Decisiones de la implementación local del prototipo

- Sin marca: el nombre y la dirección de la clínica se configuran (`NEXT_PUBLIC_CLINIC_NAME`, `NEXT_PUBLIC_CLINIC_ADDRESS`); ver D-027.
- Se retiraron los avisos de prototipo/simulación de la interfaz. La documentación conserva el origen generado de los datos de carga inicial.
- La BD persistente es PostgreSQL 18.0 en Docker. Se cargan 14 citas; recargar el navegador no las elimina.
- Seleccionar horario o volver atrás no escribe reservas. Solo el envío final realiza una transacción que reserva el intervalo. La confirmación posterior de recepción es un paso diferente.
- Restricción EXCLUDE en la BD por profesional e intervalo activo; SQL parametrizado, control de versión y claves de idempotencia por actor. Auditoría y cita se confirman o revierten juntas.
- Recepción se protege en `/admin` y su API, con sesión independiente de paciente. RLS opera con rol de ejecución sin privilegios administrativos.
- El backend propio funciona inicialmente dentro del servidor de Next.js, organizado por módulos en `src/server`. La extracción a NestJS y el adaptador GraphQL continúan en el alcance pendiente. No se presentan endpoints REST como si ya fueran GraphQL.
- La web usa sesiones opacas HttpOnly con tokens aleatorios almacenados por hash. JWT para clientes móviles queda pendiente; no se almacenan tokens en localStorage.
- Recepción puede confirmar, reprogramar y cancelar con motivo, historial y responsable. Una solicitud de vacaciones persistente se muestra entre tareas, pero su aprobación y el bloqueo de agenda no están implementados.
- El catálogo inicial ofrece cinco días configurados, del 26 al 30 de octubre de 2026. Sustituir por reglas de disponibilidad administrables, horarios reales y un horizonte de reserva antes del piloto.
- Las políticas propuestas de expiración/cancelación todavía deben acordarse y codificarse; actualmente la reserva pendiente se mantiene hasta una acción explícita.
- No se implementaron envíos de correo ni se muestran mensajes de correo entregado. Notificaciones, registro, recuperación de acceso, OAuth, MFA y copias de seguridad son trabajo posterior.
- Pruebas de concurrencia y navegación se ejecutan en `prototipo_test`, aislada de las 14 citas de la instalación local.
