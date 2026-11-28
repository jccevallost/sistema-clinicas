# Prompt para Codex — Agenda por rol, diseño interactivo, vista previa de IA y datos demo

Trabaja en `/Users/admin/Documents/Proyectos NE/Sistema Clinicas`. Este prompt **complementa** `docs/prompts/PROMPT_CODEX_CORRECCIONES.md`; aplica sus reglas de coordinación y calidad (git, ramas por bloque, Prettier, capas, sin duplicación). Al terminar cada bloque, detente y espera aprobación. Registra las decisiones en `docs/DECISIONES.md` como D-0XX y actualiza `CHANGELOG.md`.

Objetivo: dejar el sistema listo para **presentarlo al cliente**. Debe verse moderno, sencillo, interactivo, offline-first y preparado para móvil. Las funciones de IA se muestran como **vista previa navegable con datos de ejemplo**.

---

## Bloque 1 — Agenda según el rol (el odontólogo solo gestiona lo suyo)

### Reglas
- **Odontólogo o especialista** (alcance `OWN` en `schedule:write`):
  - **Nueva cita:** el campo "Profesional" queda fijado con su nombre. Se muestra como texto ("Dra. Paula Jaramillo"), no como desplegable. No hay manera de escoger a otro profesional.
  - **Citas de otros profesionales:**
    - se ven en modo lectura: bloque atenuado, sin arrastrar ni redimensionar y sin botones de mover, cancelar o cambiar estado;
    - al tocarlas, un panel de solo lectura muestra la hora, el sillón y "Paciente de otro profesional". El nombre del paciente aparece solo si su permiso lo permite.
  - **Sus propias citas:**
    - puede cambiar la hora y el **sillón o consultorio** ("Mover a Consultorio 2"), dentro de su sucursal y solo si el sillón está libre;
    - **no** puede reasignar la cita a otro profesional.
  - Nada de mensajes rojos de "no tiene permiso": **lo que no puede hacer, no aparece**.
- **Recepción y Dueño** (alcance `ALL`): gestionan todas las citas, con el profesional como desplegable con buscador y foto o iniciales.
- **El servidor sigue validando todo** (ya lo hace). La interfaz solo deja de ofrecer lo prohibido.
- **Un solo origen de capacidades.** Crea `useCapabilities()` en el panel. Lee los permisos de `/auth/me` y expone `canCreateFor(memberId)`, `canMove(appointment)`, `canChangeProfessional`, `canChangeChair(appointment)`. Ningún componente compara roles directamente.

### Pruebas
- **Unitarias** de `useCapabilities` por rol.
- **E2e con la cuenta de odontólogo:**
  - el formulario no tiene selector de profesional;
  - las citas ajenas no se pueden arrastrar ni tienen acciones;
  - puede cambiar el sillón de una cita propia;
  - la API devuelve 403 si se fuerza la petición.
- **E2e con recepción:** gestiona a todos los profesionales.

---

## Bloque 2 — Calendario nuevo, claro y visual

El calendario actual es difícil de leer: textos cortados, fecha duplicada en formato de EE. UU. y selectores nativos. Rediséñalo:

1. **Vistas:** Día (columnas por profesional **o** por sillón, a elección), Semana (de un profesional), Lista. Filtro de sucursal arriba.
2. **Bloques de cita legibles:**
   - nombre del paciente, tratamiento, hora de inicio y fin, y color por estado:
     - por confirmar: borde punteado;
     - confirmada: verde suave;
     - en sala de espera: ámbar;
     - en atención: azul;
     - completada: gris;
     - no asistió: rojo tenue;
   - si el bloque es corto, se muestra solo lo esencial y se abre un **tooltip al pasar el cursor o al mantener presionado** con el detalle.
3. **Interacción:**
   - **arrastrar para crear:** se selecciona el rango en una columna libre y se abre el formulario con la hora, la duración y el profesional ya cargados;
   - **arrastrar para mover y estirar para cambiar la duración**, solo en las citas permitidas por `useCapabilities`;
   - **vista previa de choque** al arrastrar: la franja se pinta en rojo si choca con otra cita, el sillón o vacaciones, y en verde si está libre;
   - **deshacer** durante 5 s después de mover una cita.
4. **Línea de "ahora"** y desplazamiento automático a la hora actual.
5. **Bloqueos visibles:** vacaciones, horario fuera de atención y sillón en mantenimiento, con un patrón rayado.
6. **Selector de fecha propio:** mini calendario con puntos que indican los días con citas, en formato es-EC ("Vie 27 nov"). Elimina el `<input type="date">` nativo y la fecha duplicada.
7. **Selector de horario visual** (reemplaza el desplegable de horas):
   - fila de días en chips (Hoy, Mañana, Lun 30…);
   - debajo, **cuadrícula de franjas** agrupadas en Mañana, Tarde y Noche;
   - cada franja muestra su estado (libre, ocupada o con pocas opciones) y, en la vista de recepción, el sillón disponible;
   - **duración en chips** (15, 30, 45, 60, 90 min), con la duración sugerida según el tratamiento;
   - al elegir una franja aparece un resumen ("Vie 27 nov · 10:30–11:15 · Dra. Jaramillo · Consultorio 2") y un único botón "Agendar";
   - el mismo componente se usa en recepción, en la consulta rápida, en el portal del paciente y en "Agendar control".
8. **Panel lateral de sala de espera** (recepción): llegados, en atención y por llegar, con botones grandes "Llegó", "Pasar a sillón" y "Finalizar".
9. **Rendimiento:** debe funcionar fluido con 300 citas por semana y 12 profesionales. Usa virtualización si hace falta.

---

## Bloque 3 — Ficha del paciente interactiva (menos texto)

Reorganiza la ficha para que se entienda de un vistazo:

1. **Cabecera fija:**
   - foto o iniciales, nombre, edad y sucursal habitual;
   - **chips de alertas clínicas en rojo**: alergias, anticoagulantes, embarazo, etc. Al tocarlas se ve el detalle. Siempre visibles;
   - próxima cita y saldo pendiente;
   - acciones rápidas en íconos con etiqueta: Agendar, Nota, Presupuesto, Cobrar, WhatsApp.
2. **Resumen visual en tarjetas** (en lugar de párrafos):
   - **mini odontograma** clicable con los hallazgos por color; al tocarlo se abre el odontograma completo;
   - **plan de tratamiento** con barra de progreso por fases ("Fase 2 de 3 · 60 %") y las piezas en chips;
   - **línea de tiempo** con íconos (citas, procedimientos, fotos, pagos y mensajes), filtrable y con detalle desplegable;
   - **seguimientos**: próximo control y su estado (en plazo, por vencer, vencido);
   - **finanzas**: presupuestado, aceptado, cobrado y saldo, en una barra apilada;
   - **galería** de las últimas fotos, con comparación antes/después.
3. **Pestañas agrupadas:** Resumen · Clínico (odontograma, endodograma, periodontograma, evolución) · Planes y presupuestos · Archivos y estética · Seguimiento · Administrativo. En móvil se muestran como menú de segmentos desplazable, con indicador.
4. **Odontograma más interactivo:**
   - se toca **la superficie directamente sobre la pieza** (V/L/M/D/O dibujadas en la corona);
   - los hallazgos se eligen en una **paleta de botones con ícono y color** (no en un desplegable);
   - colores clínicos convencionales: rojo para por tratar, azul para realizado y existente, gris para ausente;
   - el historial de cada pieza se muestra como línea de tiempo;
   - selección múltiple de piezas para aplicar el mismo hallazgo.
5. **Divulgación progresiva:** los formularios largos se abren en paneles laterales en escritorio y en hojas que suben desde abajo en móvil. La ficha principal no muestra formularios abiertos por defecto.
6. **Escritura de los textos:** corta y concreta, sin frases decorativas.

---

## Bloque 4 — Modo sin conexión visible (offline-first)

1. **Indicador global en la barra superior**, siempre visible:
   - "Sincronizado · hace 1 min", con un punto verde;
   - "Sin conexión · 3 cambios por enviar", ámbar;
   - "Sincronizando…", con animación;
   - "Error · reintentar", rojo.

   Al tocarlo se abre un panel con la cola, el estado de cada cambio y los botones "Reintentar" y "Resolver conflicto".
2. **Estado de sincronización en cada registro:** las notas, citas y fichas creadas sin conexión llevan una etiqueta "En este dispositivo" hasta que se sincronizan.
3. **Banner discreto** al perder la conexión: "Trabajando sin conexión. Tus cambios se guardan en este dispositivo".
4. **Pantallas sin conexión.** Las que lo permiten (agenda del día, fichas preparadas y consulta rápida) siguen funcionando. Las que no, muestran un estado vacío explicativo, no un error.
5. **App instalable (PWA) completa:** manifiesto con el nombre y el ícono de la clínica, service worker para la app entera (no solo la consulta rápida), pantalla de inicio y aviso de "Instalar en este dispositivo".
6. **Para la demo:** en Configuración → Avanzado, un interruptor "Simular sin conexión" que fuerza el modo sin conexión, para mostrarlo al cliente sin desconectar el wifi.
7. **Prueba e2e:** cortar la red, crear una cita y una nota, ver el indicador y la etiqueta, volver la red y ver "Sincronizado" sin duplicados.

---

## Bloque 5 — Preparado para móvil (app nativa a futuro)

1. **Navegación móvil:**
   - barra inferior con 4 accesos según el rol más "Más";
   - **menú hamburguesa** con panel deslizable para el resto;
   - botón flotante "+" con acciones rápidas (cita, paciente, nota, cobro).
2. **Patrones táctiles:** hojas que suben desde abajo en lugar de ventanas emergentes; objetivos de 44 px; deslizar en las listas (confirmar o llegada); tirar hacia abajo para actualizar.
3. **Preparación para Capacitor** (no se publica todavía):
   - crea `apps/web/src/platform/` con interfaces `Camera`, `Push`, `Biometrics`, `SecureStorage`, `Share` e implementación web;
   - el día de pasar a nativo, solo se agregan las implementaciones de Capacitor;
   - ningún componente usa APIs del navegador de cámara, notificaciones o almacenamiento directamente.
4. **Diseño de referencia:** captura las pantallas clave a 390 px (Inicio, Agenda, Ficha, Consulta rápida, Bandeja WhatsApp) y guárdalas en `.local/revision-movil/`.

---

## Bloque 6 — Vista previa de IA (diseño navegable para el cliente)

Todo funciona con **datos de ejemplo locales**, sin llamar a ningún proveedor:

- **Activación:** `VITE_PREVIEW_AI=true` (activo en la demo).
- **Etiqueta:** cada pantalla lleva una etiqueta discreta **"Vista previa"**.
- **Arquitectura:** los componentes reciben los datos por una interfaz (`AiPreviewSource`). Cuando la IA real exista, se reemplaza la fuente de datos sin rediseñar.

1. **Bandeja de WhatsApp con IA:**
   - lista de conversaciones por sucursal;
   - en cada mensaje, la intención detectada (chip), la confianza, la **respuesta sugerida** y los botones "Enviar", "Editar" y "Tomar conversación";
   - indicador de ventana de 24 h, etiquetas y vínculo a la ficha;
   - una conversación de ejemplo que termina en cita agendada con botones de WhatsApp.
2. **Editor de flujos:**
   - lienzo con nodos (mensaje, botones, pregunta, condición, decisión IA, acción) conectados;
   - vista previa del chat en un marco de teléfono;
   - lista de reglas con prioridad;
   - modo prueba.
3. **Reportes conversacionales:**
   - lo que entendió, en chips editables: Período · Comparado con · Métrica · Sucursal · Tratamiento;
   - tarjetas de indicadores con variación;
   - gráficos reales con Recharts: barras comparativas, líneas de tendencia y ranking por profesional;
   - una explicación de 2 líneas, preguntas sugeridas y "¿Fue correcto? Sí / Corregir" (muestra cómo aprende).
4. **Predicciones en la agenda y en la ficha:**
   - insignia "Riesgo de inasistencia alto", con los 3 motivos al tocarla ("Faltó 2 veces · Reservó hace 30 días · Sin confirmar");
   - "Probabilidad de aceptar el presupuesto: 72 %";
   - "Paciente con alta probabilidad de volver si se le contacta".
5. **Simulador de sonrisa** (en Ficha → Archivos y estética):
   - paso 1: elegir la foto, con el consentimiento específico marcado;
   - paso 2: **recorte de la zona de la boca** ajustable;
   - paso 3: elegir el tratamiento (blanqueamiento, carillas, alineación, diseño de sonrisa) y la intensidad;
   - paso 4: resultado con **deslizador antes/después**, la marca "Simulación ilustrativa — no es un resultado garantizado", "Agregar al presupuesto" y "Enviar al paciente por WhatsApp".

   En vista previa usa **imágenes ilustradas o de banco con licencia libre**, nunca fotos reales de pacientes. Deja una nota de las fuentes en `docs/`.
6. **Tratamiento y seguimiento con IA:**
   - **asistente de plan de tratamiento:** a partir del odontograma, propone fases, piezas, citas estimadas y costo referencial. El profesional acepta, edita o descarta cada sugerencia. Siempre visible: "Sugerencia para revisión profesional";
   - **seguimiento postratamiento:** línea de tiempo automática (control a 7 días, 1 mes y 6 meses) con mensajes de WhatsApp programados ("¿Cómo sigues después de tu extracción?"); las respuestas del paciente se clasifican ("bien" o "dolor/sangrado → avisar al doctor");
   - **adherencia:** porcentaje de controles cumplidos por paciente y tratamiento, y una lista de pacientes en riesgo de abandonar el tratamiento;
   - **evolución con fotos:** comparación de fotos de control en el tiempo (por ejemplo, ortodoncia mes 1, 3 y 6).
7. **Panel de costos de IA y WhatsApp:** mensajes por categoría, tokens, costo estimado por conversación y por cita lograda, con un gráfico mensual.
8. **Barreras visibles en el diseño:** la IA nunca diagnostica; toda sugerencia clínica requiere aceptación del profesional; las urgencias pasan a una persona.

---

## Bloque 7 — Datos demo abundantes y realistas

El sistema se ve vacío. Crea un **seed de demostración** separado del seed mínimo de pruebas:

- **Comandos:** `pnpm db:seed:demo` y `pnpm db:reset:demo`.
- **Datos deterministas:** semilla fija con `@faker-js/faker` en `es`, para que siempre genere lo mismo.
- **Aislamiento:** las pruebas siguen usando el seed mínimo.

**Contenido:**

1. **Clínica, sucursales y equipo:**
   - 1 clínica con **3 sucursales** (Quito norte, Quito valle y Guayaquil, con zonas y horarios propios);
   - **10 sillones**;
   - **12 profesionales** con especialidad, color y horario: generales, ortodoncia, endodoncia, cirugía, estética y odontopediatría;
   - 4 de recepción, 1 de caja y 1 dueño.
2. **Pacientes y agenda:**
   - **450 pacientes**, con nombres ecuatorianos, **cédulas válidas generadas con dígito verificador**, teléfonos ficticios +593 9…, edades de 4 a 80 años, alertas en el 15 % y consentimientos;
   - **6 meses de historial más 1 mes futuro**, unas 3.500 citas, con distribución realista: inasistencia 10–14 %, cancelación 6 %, más carga martes a jueves y picos en la mañana;
   - **la semana actual llena**, para que la agenda luzca ocupada.
3. **Clínico:**
   - odontogramas con hallazgos coherentes con la edad;
   - 40 endodoncias, 60 planes de ortodoncia, 120 profilaxis e implantes;
   - notas de evolución breves.
4. **Finanzas:**
   - **presupuestos:** 600, con aceptación del 55 %, montos realistas en USD y fases;
   - comprobantes, cobros (efectivo, transferencia, Deuna simulado, tarjeta simulada), gastos y caja por sucursal;
   - **nómina** de 6 meses con IESS, décimos, fondos de reserva, 2 préstamos con cuotas, bonos y 1 persona por honorarios, todo marcado "datos demo".
5. **Mensajería y marketing:**
   - **WhatsApp:** 120 conversaciones con mezcla de intenciones (reservar, precio, urgencia, reprogramar, baja), 3 flujos configurados y recordatorios con estados de entrega;
   - **campañas:** 4 con gasto diario en Meta, Google y TikTok, atribución a chats, citas y cobros, y la reactivación con resultados.
6. **Inventario y trazabilidad:** 80 insumos con lotes, caducidades (algunos por vencer), ciclos de esterilización y usos por paciente.
7. **Datos de la vista previa de IA:** predicciones, sugerencias de plan, seguimientos postratamiento, ejemplos de reportes y simulaciones de sonrisa con imágenes ilustradas.
8. **Usuarios demo:** `duena@demo.test`, `recepcion@demo.test`, `odontologo@demo.test`, `especialista@demo.test` y `caja@demo.test`. Las contraseñas se generan en `.local/ACCESOS-PLATAFORMA.md`, nunca en el código.
9. **Rendimiento:** el seed completo corre en menos de 60 s. Todas las pantallas cargan en menos de 1 s con estos datos (con paginación donde haga falta).

---

## Bloque 8 — Pulido visual general

1. **Elimina las frases de relleno:**
   - etiquetas en mayúsculas sobre los títulos ("TU CLÍNICA, EN EQUILIBRIO", "VALORES CLAROS PARA TU EQUIPO");
   - eslóganes ("Un buen día para cuidar", "Diseñado para cuidar cada detalle").

   Cada pantalla lleva un título breve y sus acciones.
2. **Mi día:** el banner decorativo se reemplaza por una franja **"Ahora"** (próximo paciente, sala de espera, sillones ocupados por sucursal y alertas). Las tarjetas de indicadores llevan su variación ("+2 vs ayer") y llevan al detalle al tocarlas. Quita textos técnicos como "Hasta 50 en esta vista".
3. **Color:**
   - **un solo color de marca configurable** por la clínica;
   - los colores de estado (éxito, aviso, error, información) se usan solo para estados;
   - quita la mezcla actual de verde, azul y morado como acentos.
4. **Botones:**
   - los enlaces azules subrayados de acción pasan a ser botones fantasma con ícono;
   - botones suaves (radio de 10 px, transición de 150 ms, estado de carga);
   - tarjetas con una sola plantilla.
5. **Menú lateral:**
   - de alto completo (hoy termina a media pantalla y abajo se ve gris);
   - contraíble a solo íconos;
   - íconos únicos;
   - agrupado como se define en el prompt de correcciones.
6. **Detalles:**
   - plurales correctos ("1 hallazgo");
   - fechas siempre en formato es-EC;
   - ningún dato de prueba visible en la interfaz ("UX-ab5e3b");
   - estados vacíos con ilustración y acción;
   - *skeletons* al cargar.
7. **Modo oscuro y modo compacto** (para recepción), seleccionables en el perfil.
8. **Recorrido visual completo:** actualiza `pnpm test:visual` para que recorra la demo con cada rol y guarde capturas en escritorio y a 390 px en `.local/recorrido-demo/`.

---

## Orden y criterios de aceptación

**Orden:** Bloque 7 (datos) → 1 → 2 → 3 → 4 → 5 → 8 → 6.

**Criterios en cada bloque:**
- `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm test:e2e` en verde;
- capturas antes y después en `.local/`;
- un resumen de lo hecho y de lo pendiente;
- no se toca la lógica de los cálculos legales ni la mensajería real (van en el prompt de correcciones).
