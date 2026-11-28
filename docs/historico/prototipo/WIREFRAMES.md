# Pantallas y flujos actuales del prototipo

La primera iteración visual evolucionó a un sistema local con persistencia en PostgreSQL y sesiones independientes. No se creó un archivo de Figma.

| Ruta | Propósito | Acceso |
| --- | --- | --- |
| `/` | Inicio y dirección de la clínica | Público |
| `/agendar` | Servicio/profesional, fecha/hora, revisión y envío | Disponibilidad pública; envío autenticado |
| `/agendar?reprogramar=CT-…` | Cambiar una cita propia sin duplicar el formulario | Paciente autorizado |
| `/ingresar` | Acceso de pacientes | Público, con límite de intentos |
| `/mis-citas` | Citas e historial del titular | Datos protegidos por sesión y RLS |
| `/admin/ingresar` | Acceso del personal | Público, con límite de intentos |
| `/admin` | Confirmación, movimiento, cancelación, motivos y tareas | Sesión exclusiva de recepción |
| `/recepcion` | Alias anterior | Redirige al acceso administrativo protegido |

El turno no queda ocupado hasta pulsar «Solicitar cita» y completar la transacción. Volver atrás o abandonar antes de enviar no escribe reservas. Recepción confirma la atención después; ese paso no decide quién obtuvo el turno en una carrera concurrente.

Cancelación y movimiento exigen un motivo. El historial muestra fecha, responsable y motivo; las reprogramaciones muestran además la hora anterior y nueva. Las citas se conservan al recargar y los cambios de otro navegador se recuperan al actualizar o volver a enfocar la ventana.

El panel de recepción muestra conteos calculados desde datos reales de la BD, búsqueda por nombre/ID, filtros por profesional/estado y actividad. La solicitud de vacaciones cargada ilustra una tarea de personal persistente; su aprobación y los bloqueos de agenda pertenecen a una fase futura.

Identidad visual: sin marca (nombre y dirección configurables, D-027), azul/blanco/gris, Inter local, componentes adaptables, foco visible, skip link, controles nativos y mensajes comprensibles.

Las verificaciones de lectores de pantalla, dispositivos reales y usuarios representativos siguen pendientes; la validación automatizada está en el informe de esta iteración.
