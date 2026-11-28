# Validación del prototipo · 22 de octubre de 2026

> Nota (26 nov 2026): el prototipo ya no lleva marca ni datos de clínica (D-027). Las bases se llaman `prototipo` y `prototipo_test`, y las citas usan el prefijo `CT-`. Las capturas de esta validación mostraban la marca anterior y se archivaron fuera del repositorio; se regeneran con las pruebas E2E.

Estado: compilación, tipos, seis pruebas de integración y 24 pruebas de navegador aprobadas. Esta iteración utiliza un backend y una base persistente; reemplaza el alcance del informe histórico de wireframes en memoria.

## Integridad y atomicidad verificadas

Las pruebas de integración se ejecutaron con PostgreSQL real, en `prototipo_test`, con un rol de ejecución sin superusuario ni BYPASSRLS:

1. Doce solicitudes simultáneas a un mismo horario: una reserva válida y once conflictos controlados, con un único evento de creación.
2. Seis reintentos concurrentes con la misma clave de idempotencia: una cita y un evento. Reutilizar la clave con otro contenido se rechaza.
3. RLS: el paciente solo ve su cita; no ve otras ni puede cancelarlas. Sin contexto transaccional, la consulta directa no devuelve citas. El paciente no puede confirmar atención como recepción.
4. Fallo inducido al insertar auditoría: la actualización del horario y la versión se revierten; se conserva la cita anterior y no aparece un evento parcial.
5. Reprogramación hacia un horario ocupado: conserva la reserva anterior. Una versión antigua no sobrescribe una confirmación posterior.
6. La BD rechaza intervalos solapados, incluso con minutos distintos. Cancelar libera el intervalo para otra reserva.

La transacción incluye cita, evento y registro de idempotencia. La restricción de exclusión `no_doctor_overlap` es la protección final frente a carreras; la validación visual no reemplaza esa restricción. La primera transacción válida que logra reservar gana, sin utilizar timestamps del navegador para decidir prioridad.

## Navegador y API

Doce escenarios por motor: Chrome instalado y WebKit automatizado. Resultado final: **24 aprobados**.

- Elegir horario, avanzar y volver no cambia la disponibilidad almacenada.
- Acceso del paciente desde la revisión final, envío, recarga, confirmación desde cuenta de recepción, reprogramación y cancelación con historial.
- Movimiento/cancelación por recepción con motivo y valores anterior/nuevo persistentes tras recargar.
- Respuesta HTTP perdida después de guardar: se muestra un error comprensible; reintentar reutiliza la clave y no duplica la cita ni el evento.
- Recepción no aparece en navegación del paciente; su API rechaza acceso anónimo y con cookie exclusiva de paciente.
- Citas privadas no se filtran en el endpoint público de disponibilidad. Métodos no admitidos y un origen ajeno se rechazan.
- Ocho reservas HTTP concurrentes: una respuesta de éxito y siete conflictos.
- Skip link, avance con teclado y análisis axe de las tres etapas.
- Disposición y análisis automático de inicio, formulario, Mis citas y panel administrativo en 320, 375, 768, 1024 y 1440 píxeles CSS.
- Escape y restauración de foco en el diálogo de cancelación. En WebKit se utiliza Option+Tab para incluir enlaces, conforme a la configuración nativa de Safari/macOS.

No se detectó desbordamiento horizontal global ni infracciones axe aplicables en los estados analizados. Se revisaron capturas de inicio/escritorio, formulario/escritorio y panel/móvil; las acciones permanecen visibles, incluida la cancelación en móvil. Las capturas no equivalen a validar todos los posibles contenidos.

## Rendimiento medido

Modo optimizado (`next build` + `next start`), servidor y base locales. Se mide la página de inicio con una sesión de navegador nueva; las cifras son una ejecución de laboratorio, no un percentil de usuarios reales.

| Condición | Evento de carga | FCP | LCP |
| --- | --- | --- | --- |
| Chrome local | 46 ms | 40 ms | 40 ms |
| WebKit local | 57 ms | 37 ms | 37 ms |
| Chrome, caché desactivada, descarga 4 Mbps, latencia 150 ms y CPU ×4 | 814 ms | No registrado | 412 ms |

El objetivo de carga inferior a tres segundos pasó en estas condiciones. Debe repetirse con hosting, TLS, ubicación de usuarios, dispositivos y red reales. No se ha demostrado todavía ese objetivo para cada ruta, para alta concurrencia o para el percentil 95 de producción.

Mediciones regenerables con las pruebas E2E (`performance-chromium.json`, `performance-webkit.json` y `performance-4g.json`).

## Estado de datos y límites

- Las pruebas restablecen exclusivamente `prototipo_test`. La base local de presentación `prototipo` conserva sus 14 citas iniciales.
- Auditoría en PostgreSQL: actor, acción, instante, motivo y datos anterior/nuevo; el rol de aplicación no tiene permiso para modificar/eliminar eventos. Esto no impide que el administrador propietario de la BD altere datos; una garantía mayor exige infraestructura adicional.
- Log de texto operativo generado al realizar cambios en la aplicación; los logs de prueba se separan en `.local/test-logs`.
- Pendientes: validación manual completa con lector de pantalla y teclado, zoom, dispositivos físicos, Firefox y usuarios representativos.
- La agenda inicial tiene cinco días/horarios configurados. Se requiere catálogo real, reglas de disponibilidad administrables y políticas de vencimiento/cancelación antes de operar con pacientes.
- Pendientes técnicos del plan: registro/recuperación, Google/Facebook, correo/recordatorios, MFA, backups/restauración, JWT móvil, extracción a NestJS, GraphQL y módulo completo de vacaciones/bloqueos.
- Servidor de pruebas detenido automáticamente al finalizar. PostgreSQL permanece disponible en Docker; para abrir el sistema local seguir README.
