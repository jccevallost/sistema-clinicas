# Auditoría y evolución de la demo odontológica

Actualización del bloque D. Las citas, presupuestos con líneas y vacaciones ya residen en tablas propias. El ciclo de la cita incluye el paso por sillón, y PostgreSQL impide los cruces de horario incluso entre sucursales. Los hallazgos de la primera auditoría que describen estos puntos como pendientes se conservan como historial.

Este informe conserva la evaluación de la primera ampliación. Los cambios posteriores en reservas, consulta sin conexión, marketing, archivos, documentos y analítica están en [Recepción y analítica](RECEPCION_Y_ANALITICA.md).

Fecha: 27 de noviembre de 2026. Alcance: panel React/Vite (`apps/web`), API NestJS, contratos compartidos y PostgreSQL. El prototipo histórico Next.js no se modifica; la aplicación activa está en el puerto 5173.

## Veredicto

La versión inicial era una base técnica de Fase 0, con identidad, aislamiento por clínica, permisos, auditoría, pacientes mínimos y cobro QR. Su pantalla principal anunciaba agenda, presupuestos e interconsultas como trabajo futuro. La demo no permitía demostrar un recorrido clínico completo y su presentación no respaldaba una propuesta comercial.

La actualización incorpora una experiencia clínica y administrativa demostrable con persistencia real. Sigue siendo una demo ampliada: faltan integraciones, validación clínica y laboral, operaciones de producción y capacidades enumeradas al final. No equivale a una certificación de software clínico ni a una nómina legal validada.

## Hallazgos iniciales y respuesta

| Área | Hallazgo | Cambio implementado |
|---|---|---|
| Identidad visual | Emojis como iconos, jerarquía escasa y tarjetas genéricas | Iconografía SVG coherente, tipografías Manrope y DM Sans, menú por áreas, cabecera y estados visuales |
| Inicio | Contadores técnicos y anuncios de fases futuras | Agenda del día, pacientes, controles, derivaciones y avisos con datos reales |
| Pacientes | Alta mínima sin contexto de recepción | Formulario dividido en identidad, contacto, emergencia, representante, seguro, origen y consentimientos independientes |
| Ficha | Datos generales y alertas aisladas | Pestañas de resumen, odontograma, endodograma, presupuestos, interconsultas, evolución y trazabilidad según permisos |
| Odontograma | No existía en el panel activo | 32 piezas permanentes y 20 temporales, FDI, superficies V/L/M/D/O y pieza completa, hallazgos, estado y observaciones |
| Endodograma | No existía en el panel activo | Esquema visual de conductos, diagnóstico profesional, fases, longitudes, instrumentos y obturación por conducto |
| Presupuestos | Pendientes de desarrollo | Líneas por pieza, importación de marcas por tratar, total en centavos, vigencia, presentación y aceptación/rechazo |
| Documentos | Sin salida del plan clínico | Descarga PDF paginada y documento `.doc` editable en Word, con exportación auditada |
| Agenda | Módulo anunciado, no conectado | Calendario por profesional, lista, sillón/sede, alta, reprogramación, confirmación, llegada, cierre, cancelación e inasistencia |
| Seguimiento | Dependencia de la memoria del equipo | Control creado al completar la atención con un intervalo indicado; avisos de controles vencidos y citas próximas por confirmar |
| Interconsultas | Sin flujo operativo | Solicitud, responsable, especialidad, prioridad, plazo, aceptación, respuesta obligatoria y cierre |
| Trazabilidad | Escáner demostrativo sin enlace a la atención | Registro por paciente/pieza de procedimiento, material, lote, caducidad y ciclo de esterilización; búsqueda de usos |
| Personal | Solo cuentas y roles | Perfil económico/profesional, modalidad contractual, cupo de vacaciones y fecha de ingreso |
| Vacaciones | Sin gestión | Solicitud, aprobación/rechazo, saldo anual en días calendario y bloqueo de agenda |
| Nómina | Sin gestión | Borrador mensual con base, producción declarada, comisión, bonos, deducciones, neto, aprobación y exportación |

## Comportamientos verificables

1. Crear paciente → registrar alerta → marcar hallazgos → registrar endodoncia → importar marcas en un presupuesto → descargar PDF y Word.
2. Crear cita → registrar llegada → completar atención → crear automáticamente un control según los días elegidos por el profesional.
3. Agendar desde un control → crear la cita y vincular el seguimiento en una sola transacción → reabrir el pendiente si la cita se cancela o el paciente no asiste.
4. Solicitar interconsulta → el especialista obtiene acceso al paciente asignado → aceptar → registrar respuesta → cerrar. Recepción no puede leer registros clínicos.
5. Aprobar vacaciones → comprobar cupo y cruces → bloquear nuevas citas del profesional durante ese período. Las citas existentes deben reprogramarse antes de aprobar.
6. Configurar perfil → declarar producción y deducciones → generar borrador de nómina → revisar → aprobar → descargar. Un rol aprobado queda cerrado y no se duplica el período por persona.

## Persistencia y controles técnicos

- Migraciones aditivas `20261127002000_practice` y `20261127002100_practice_links`. Amplía pacientes con ocupación y contacto de emergencia; conserva los registros anteriores.
- `practice_records` almacena diez tipos de registro con contratos Zod compartidos, vínculos por paciente/profesional, versión, fechas y autor.
- Aislamiento por RLS y claves foráneas compuestas de clínica/paciente y clínica/profesional. El usuario de ejecución no recibe permisos de borrado físico.
- Comprobación de permisos y de asignación en el servidor. Un especialista solo ve pacientes asignados mediante cita o interconsulta. Se respetan los módulos TRACE y FINANCE para sus registros.
- Escrituras y auditoría ocurren dentro de la misma transacción. Una versión obsoleta devuelve 409. Se serializan las comprobaciones de agenda/vacaciones por clínica para evitar cruces concurrentes.
- Exportar vuelve a comprobar permisos y paciente; registra el evento de exportación. Los documentos se generan localmente, sin enviar información a un servicio de terceros.
- La nómina se recalcula en el servidor y se comprueba contra los valores recibidos. Los importes se representan como enteros en centavos en el payload; las comisiones se redondean al centavo.
- Hay datos ficticios de los módulos nuevos en el seed; solo se agregan si la clínica demo aún no tiene registros de operación.

Esta tabla de registros tipados permite ampliar la demo sin multiplicar migraciones. Antes de escalar se recomienda separar agenda, presupuestos y nómina en tablas de dominio con columnas de fecha/importe e índices específicos. El bloqueo por clínica es deliberadamente conservador y requiere revisar su rendimiento para centros grandes.

## Estado del asistente y automatizaciones

El asistente actual usa reglas transparentes: controles pendientes/vencidos y citas de hoy/mañana por confirmar. Los recordatorios no necesitan un modelo de IA. Se incluye un adaptador opcional de Anthropic para resumir indicadores operativos al solicitarlo, con límite de frecuencia, timeout, auditoría y medición de tokens. Está apagado por defecto y no se probó con credenciales reales. Solo envía contadores, sin nombres ni notas clínicas. La indicación del intervalo de control corresponde al profesional. Los pendientes se crean en el servidor dentro del cierre de la atención; el panel los consulta periódicamente mientras está abierto.

WhatsApp, SMS y correo transaccional no están conectados para estos recordatorios. No hay envío desatendido ni confirmación de entrega. Mientras tanto, recepción debe contactar al paciente y registrar la confirmación. Para producción faltan proveedor, plantillas, consentimiento vigente, horario de contacto, cola programada, reintentos, idempotencia y estado de entrega. El resumen opcional de IA no modifica registros ni decide diagnósticos o intervalos clínicos. Para habilitarlo: configurar `LLM_PROVIDER=anthropic`, `ANTHROPIC_API_KEY` y `ANTHROPIC_MODEL` en el servidor, luego reiniciar la API. La interfaz muestra si está disponible.

## Límites explícitos de esta entrega

- El endodograma es un esquema de registro, no una radiografía ni un modelo anatómico individual. Requiere revisión de profesionales y protocolos de la clínica.
- El odontograma muestra el estado más reciente de las marcas registradas. La auditoría conserva las modificaciones; falta la interfaz para comparar instantáneas clínicas por fecha y rectificar hallazgos con motivo.
- El presupuesto es un plan valorizado, sin facturación, cobro o firma electrónica vinculados. El documento Word es HTML compatible con `.doc`, no un archivo OOXML `.docx`. El PDF utiliza tipografía estándar y no incluye gráficos dentales adjuntos.
- La nómina es administrativa y configurable: no calcula automáticamente IESS, décimos, fondos de reserva, retenciones, horas extra ni liquidaciones. La producción es declarada manualmente y las comisiones no están conciliadas con cobros.
- Las vacaciones usan el cupo anual configurado y días calendario; no calculan devengo por antigüedad ni reglas laborales particulares. Una ausencia aprobada queda cerrada; su anulación requiere una futura operación específica.
- La trazabilidad registra el uso; no demuestra por sí misma la validación biológica de un ciclo ni reemplaza un inventario con movimientos y kardex.
- Los estados de agenda y presupuesto de la demo usan un contrato reducido: `PENDING`/`ARRIVED` y `PRESENTED`. Antes de integrar la agenda definitiva se deben mapear al catálogo de `@dental/domain`, añadir el paso de sillón y la restricción de exclusión GIST. Ver D-055 y D-056.
- Los listados operativos tienen un límite de 1.000 registros y los selectores de pacientes usan hasta 50 pacientes. Se requiere paginación y búsqueda remota antes de operar con una cartera grande.
- Las tipografías DM Sans y Manrope se alojan en el proyecto, con sus licencias OFL y alternativas del sistema; el panel no requiere contactar a Google Fonts.
- No se ha desplegado ni publicado información de la clínica en un servicio externo.

## Brechas para una versión comercial, por prioridad

**Antes de un piloto con datos reales**

- Revisión clínica del odontograma, endodograma y protocolos; historia clínica completa, anamnesis, consentimientos clínicos con versión/evidencia y rectificaciones auditables.
- Consentimientos con revocación y evidencias, gestión de representantes, retención, copias de seguridad cifradas, recuperación probada y revisión de permisos/exportaciones.
- Mensajería real con estados de entrega, lista de espera, recordatorios previos y controles desatendidos.
- Validación laboral/contable de Ecuador para nómina, vacaciones, comisiones y factura electrónica, con parámetros vigentes y trazabilidad de su versión.
- Pruebas de concurrencia y volumen, paginación completa, separación de tablas de dominio, monitoreo, restauración y procedimientos operativos.

**Para una propuesta competitiva**

- Periodontograma, fotografía/radiología y archivos clínicos, planes por fases y responsables, notas de evolución firmadas y comparación histórica de gráficos.
- Inventario con mínimos, compras, caducidades, consumos y retiro de lotes; kits y validación de esterilización; laboratorio y entregas.
- Caja y conciliación, cartera/cuotas, producción cobrada, comisiones conciliadas, rentabilidad por tratamiento y facturación SRI.
- Reserva y portal del paciente, formularios previos a la visita, aceptación digital del presupuesto, reprogramación y pagos.
- Indicadores de ocupación, inasistencia, conversión de planes, recuperación de pacientes y satisfacción con métricas verificables.

## Referencias funcionales consultadas

Se contrastaron recorridos, sin trasladar normativa de otros países:

- Open Dental, [seguimiento de derivaciones](https://www.opendental.com/manual/referrals.html): responsables, tratamiento derivado y seguimiento de la respuesta.
- Open Dental, [tipos de recall](https://www.opendental.com/manual/recalltypes.html): procedimientos que disparan el siguiente control.
- Dentally, [reporte de controles](https://help.dentally.com/en/articles/3563878-how-to-use-the-recalls-report): pendientes, vencimientos y continuidad hacia la agenda.
- Anthropic, [API de mensajes](https://platform.claude.com/docs/en/api/overview): contrato del adaptador opcional para resúmenes de indicadores.
- Open Dental, [control horario y nómina](https://www.opendental.com/site/0_timecards.html): períodos, ajustes y exportación para procesamiento administrativo.

## Comprobación local

```sh
pnpm --filter @dental/api exec prisma migrate deploy
node scripts/migrate-test.mjs
pnpm --filter @dental/shared build
pnpm --filter @dental/api build
pnpm --filter @dental/api seed
pnpm --filter @dental/web build
pnpm --filter @dental/api test
pnpm --filter @dental/shared test
pnpm --filter @dental/domain test
pnpm --filter @dental/web test
pnpm test:e2e
```

Los accesos permanecen en `.local/ACCESOS-PLATAFORMA.md`, fuera del código. No se deben compartir contraseñas ni copias de datos reales en reportes de revisión.

## Resultados de verificación de esta entrega

- 101 pruebas automáticas aprobadas: 57 de API, 26 de dominio, 16 de contratos compartidos y 2 del cliente/documentos.
- Dos recorridos completos en Chrome aprobados: módulos originales y flujo clínico/administrativo nuevo, incluidas descargas y pantalla móvil de 390 px.
- Lint y comprobación de tipos aprobados en el monorepo; compilación de API y panel aprobada.
- La comparación entre las migraciones y `schema.prisma` devuelve una migración vacía (sin deriva).
- OpenAPI regenerado; migraciones aplicadas a las bases locales `dental` y `dental_test`.
- Capturas y documentos de revisión en `.local/revision-clinica/`; el informe HTML del navegador queda en `.local/e2e-reporte/`.
- El adaptador de IA se verificó con respuestas controladas de prueba. No se hicieron solicitudes pagadas a un modelo ni envíos a pacientes.
