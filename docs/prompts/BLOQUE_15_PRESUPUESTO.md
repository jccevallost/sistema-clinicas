# Bloque 15 — Presupuesto conectado al diagnóstico

El flujo une diagnóstico, plan, presupuesto, agenda, realización y cobro. Actualmente «Importar marcas por tratar» genera líneas a precio cero y pierde la superficie y la referencia al hallazgo. Este bloque depende de los hallazgos por superficie del bloque 13, del catálogo y las reglas del bloque 16 y de la reserva de agenda del bloque 12.

1. Usar las tablas del catálogo y las reglas del bloque 16. Crear `treatment_plans`, `plan_phases` y `plan_items` con hallazgo de origen, pieza, superficies, tratamiento, grupo de opciones y estado (SUGGESTED, ACCEPTED, SCHEDULED, DONE, DISCARDED). Las líneas de `quotes` versionados apuntan a ítems del plan. Coordinar las tablas con la migración del bloque D.
2. Generar el plan a partir de odontograma, endodograma, periodontograma y valoración estética. Proponer cuatro fases por prioridad clínica (urgencias, periodoncia/higiene, restauraciones, rehabilitación/estética). Mostrar tarjetas movibles, pieza y superficies. El profesional acepta, edita o descarta. Tomar precios y duración del catálogo vigente. La edición manual requiere permiso.
3. Comparar lado a lado alternativas como implante, puente o prótesis. El paciente selecciona solo una de cada grupo.
4. Descuentos por línea o total con motivo obligatorio. Sobre `quote:discount.maxDiscountPct`, solicitar aprobación al dueño o encargado.
5. Registrar entrada y N cuotas con fecha. Vincular cobros programados a Cobros y Deuna.
6. Aceptación total, por fase o por línea, con firma en tablet o desde un enlace del portal, fecha, hora y hash del documento. Lo aceptado pasa a «Por agendar».
7. Agendar la fase con las duraciones del catálogo, franjas verdes consecutivas y `BookingService.reserve()` del bloque 12.
8. Al marcar ítems realizados, actualizar los hallazgos del odontograma, el progreso del plan, el cobro pendiente para recepción y el consumo de materiales de inventario.
9. Editar un presupuesto presentado crea una versión. Las anteriores se conservan en solo lectura y se pueden comparar.
10. Exportar PDF y enlace web con odontograma dibujado, fases, opciones, totales, cuotas, vigencia e ilustración de sonrisa si existe. Enviar por WhatsApp y conservar el formato de impresión actual.
11. Vista previa de IA con explicación sencilla para el paciente, probabilidad de aceptación con motivos, plan de pagos sugerido y recordatorios a los 3 y 7 días sin respuesta. Etiqueta «Sugerencia para revisión profesional».
12. Datos demo con al menos 60 tratamientos (unos 70 en el catálogo compartido), precios plausibles en USD por sede, reglas comunes y 600 presupuestos procedentes de los odontogramas del seed, con cuotas y 55 % de aceptación, incluida la parcial.
13. Pruebas de aceptación. Caries O+M en pieza 16 propone «Resina 2 superficies · 16» al precio vigente. Aceptar y agendar la fase 1 crea citas sin cruces. Marcar realizado actualiza el odontograma y genera cobro. Un descuento que excede el tope queda pendiente. Editar tras presentar crea la versión 2.
