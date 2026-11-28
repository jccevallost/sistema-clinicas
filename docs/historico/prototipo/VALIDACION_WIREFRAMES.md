# Validación de wireframes · histórico

Informe de la primera iteración, anterior a PostgreSQL. La validación vigente está en [VALIDACION_PROTOTIPO.md](VALIDACION_PROTOTIPO.md).

Fecha: 22 de octubre de 2026. Estado: validación automatizada de esta iteración completada.

La revisión se limita al frontend de demostración. No acredita autenticación, RLS, entrega de correo, persistencia ni concurrencia multiusuario.

## Resultados ejecutados

| Comprobación | Resultado |
| --- | --- |
| `npm run typecheck` | Correcto |
| `npm run build` | Correcto; cuatro rutas del producto y manejo de página inexistente |
| `npm run test:e2e` | 16 pruebas aprobadas; ocho en Chrome y ocho en WebKit |
| Recorrido de citas | Solicitud, validación de hora, confirmación en recepción, reprogramación que vuelve a pendiente y cancelación |
| Diálogo | Escape cierra y devuelve foco al botón de origen en ambos motores |
| Teclado | Skip link y avance de las tres etapas; WebKit usa Option+Tab para incluir enlaces según configuración nativa |
| Accesibilidad automática | Sin infracciones detectadas por axe en las pantallas iniciales y las tres etapas, para las reglas WCAG configuradas |
| Anchos | 320, 375, 768, 1024 y 1440 píxeles CSS; sin desbordamiento horizontal global en las cuatro rutas |
| Navegación de error | Ruta inexistente devuelve HTTP 404 con mensaje comprensible y enlace de recuperación |
| Estado temporal | Al recargar se restauran los datos ficticios, tal como anuncia la interfaz |

Inspección visual de capturas: inicio de escritorio, agendamiento de escritorio y recepción móvil. No se observaron superposiciones en esas capturas. Las imágenes de referencia se archivaron fuera del repositorio porque mostraban una marca (D-027); el resto se regenera en `artifacts/` al ejecutar las pruebas.

## Correcciones derivadas de las pruebas

- Retirada una animación de opacidad que reducía temporalmente el contraste durante la entrada del texto.
- Restauración explícita del foco al elemento que abre un diálogo, incluyendo WebKit, donde hacer clic no siempre enfoca el botón.
- Selector de prueba acotado al mensaje de formulario, porque Next.js también utiliza una región de anuncio de rutas.

## Límites y trabajo pendiente

- La comprobación automática no certifica conformidad completa con WCAG ni ausencia absoluta de errores.
- Pendientes: recorrido manual completo sin mouse, VoiceOver/NVDA, texto al 200 %, zoom al 400 %, dispositivos iOS/Android reales y prueba con pacientes/recepción representativos.
- WebKit automatizado no equivale a Safari en un iPhone real. Firefox aún no se probó.
- No hay simulación validada de fallos del backend, de red al guardar, expiración de sesión ni carreras entre usuarios: requieren el backend real.
- La interfaz no se publicó y el servidor temporal de pruebas se detuvo al finalizar. Para abrirla, seguir README y ejecutar `npm run dev`.
