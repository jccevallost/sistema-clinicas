# Prompt para Codex — Corrección y evolución del sistema dental

> Pegar completo en Codex. Trabaja en `/Users/admin/Documents/Proyectos NE/Sistema Clinicas`.
> Antes de escribir código, lee `README.md`, `docs/ARQUITECTURA.md`, `docs/DECISIONES.md` (hasta D-057), `docs/MODELO_DATOS.md`, `docs/AUDITORIA_Y_EVOLUCION.md` y `docs/RECEPCION_Y_ANALITICA.md`.

---

## 0. Contexto y decisiones del dueño del producto (no negociables)

1. **Una sola clínica con varias sucursales.** No es un SaaS multiclínica. Se mantiene `clinic_id` y RLS como defensa en profundidad, pero no se construye nada para incorporar clínicas nuevas, cobrar a clínicas ni comparar clínicas. La unidad operativa es la **sucursal (sede)**.
2. **Almacenamiento local.** No se migra a S3 ni a ningún almacenamiento en la nube. Todo queda local hasta que el cliente autorice otra cosa.
3. **Manychat se elimina.** El sistema tiene su **propio motor de mensajería para WhatsApp**, sin licencias de terceros. Más adelante se agregará Instagram con el mismo motor.
4. **Integraciones que se mantienen:** WhatsApp Cloud API (propia), Meta/Google/TikTok Ads (lectura de gasto), Anthropic (IA de texto) y Gemini (simulación de sonrisa). Deuna real y pasarela de tarjeta simulada siguen como estaban.
5. **Las fotos se siguen enviando a Gemini** para la simulación de sonrisa. No se quita la función; se optimiza y se protege (sección 6).
6. **2FA opcional** (D-053). No volver a exigirlo.
7. **Marca:** New Era solo en el login y en "Acerca de". El resto usa la marca de la clínica, configurable.
8. Registra cada decisión nueva en `docs/DECISIONES.md` desde **D-058**, con el formato existente.

---

## 1. Reglas de coordinación (obligatorias)

- **Control de versiones primero.** El proyecto no es un repositorio git. Ejecuta `git init`, revisa que `.gitignore` excluya `.env`, `.local/`, `node_modules/`, `coverage/`, `dist/` y `graphify-out/cache/`, y haz un commit inicial con el estado actual **antes** de cualquier cambio.
- **Un bloque = una rama = commits pequeños.** Usa una rama por bloque de la sección 11 (`fix/seguridad-portal`, `feat/mensajeria-whatsapp`, etc.). Cada commit debe dejar `pnpm lint`, `pnpm typecheck` y `pnpm test` en verde.
- **Detente al terminar cada bloque.** Escribe un resumen corto: qué cambió, qué pruebas lo cubren y qué queda pendiente. Espera la aprobación antes de pasar al siguiente.
- Otro asistente también trabaja en este proyecto. No reescribas archivos que no necesites tocar para tu bloque. Si un archivo cambió desde que lo leíste, vuelve a leerlo antes de editarlo.
- Actualiza `CHANGELOG.md` con cada bloque y mantén `docs/openapi.json` regenerado.
- No inventes resultados. Si una prueba falla o algo no se pudo verificar, dilo.

---

## 2. Calidad de código (aplica a todo lo que toques)

El código actual tiene controladores escritos en líneas larguísimas y apretadas (por ejemplo `engagement/booking.controller.ts`, `engagement/contact.controller.ts`, `operations/report-chat.ts`). Es difícil de revisar y de mantener. Reglas:

1. **Formato automático.**
   - Agrega Prettier al monorepo (`printWidth: 100`, `singleQuote: true`, `semi: true`, `trailingComma: 'all'`) y un script `pnpm format`.
   - Formatea todo el código existente en un commit aparte, sin cambios de lógica.
2. **Reglas de ESLint nuevas** en `packages/config`:
   - `max-len` 120, ignorando URLs y strings;
   - `max-lines-per-function` 60;
   - `complexity` 10;
   - `max-depth` 3;
   - `max-params` 4;
   - `no-nested-ternary`.
   
   Si hoy fallan muchos archivos, configúralas como `warn` y pásalas a `error` a medida que refactorices cada módulo.
3. **Capas.** Los controladores solo validan la entrada, llaman a un caso de uso y devuelven la respuesta. La lógica va en `application/` (casos de uso) y `domain/` (reglas puras y testeables), y el acceso a datos en repositorios. Toma como referencia la estructura de `modules/payments/`.
4. **Quita la duplicación:**
   - **Choque de horarios:** la comprobación de solapamiento de citas está repetida en `booking.controller.ts` (reserve y manage/move), en `practice` y en `quick-consult`. Debe vivir en una sola función de dominio, `overlaps(a, b)`, dentro de un servicio de agenda.
   - **Permisos:** `grant()`, `checkDoctorScope()` y `fullAccess()` resuelven alcances de permiso de tres formas distintas. Reemplázalos por un único `PermissionService` (o helpers en `identity/`) con `require(permission, {memberId?, patientId?, siteId?})`.
   - **Bloqueo de agenda:** el bloqueo con `pg_advisory_xact_lock` está copiado en varios archivos. Usa un solo helper.
5. **Nombres claros:** nada de variables de una letra salvo índices, y los nombres van en inglés en el código.
6. **Sin código muerto.** Al eliminar Manychat, borra también sus variables de entorno, sus pruebas, su documentación y sus textos en la interfaz.

---

## 3. Multisucursal (una clínica)

1. **Sucursal en todo lo operativo.** Agenda, sillones, horarios, caja, cobros, comprobantes, inventario y trazabilidad, mensajería (número y horario de atención) y reportes llevan `site_id`.
2. **Acceso por sucursal.** Cada usuario se asigna a una o varias sucursales. Agrega a los permisos el alcance `SITE` (solo las sucursales asignadas), además de `ALL`, `OWN` y `ASSIGNED`.
3. **Interfaz:**
   - selector de **sucursal activa** en la barra superior, en lugar del selector de clínica;
   - opción "Todas las sucursales" para quien tenga alcance `ALL`;
   - los reportes muestran cada sucursal por separado y el total consolidado.
4. **Retira lo multiclínica visible:** la cuenta `direccion.demo` con membresías en dos clínicas pasa a ser un usuario con acceso a todas las sucursales de la misma clínica. Ajusta el seed para tener una clínica con 2 o 3 sucursales.
5. **Configuración propia de la clínica:**
   - las variables `CHANNEL_CLINIC_ID` y las credenciales de integraciones en `.env` se reemplazan por una tabla `integration_settings`;
   - los secretos se guardan cifrados con AES-256-GCM, usando `FIELD_ENCRYPTION_KEY`, igual que el TOTP;
   - se administran desde **Configuración → Integraciones**, solo con el permiso `config:clinic`;
   - en `.env` quedan solo las claves maestras de infraestructura.

---

## 4. Zona horaria automática

- **Sin desfases fijos en el código.** Elimina todos los literales `-05:00` y la restricción `APP_TIMEZONE: z.literal('America/Guayaquil')`.
- **Por sucursal.** Cada sucursal tiene un campo `timezone` (IANA). Por defecto `America/Guayaquil`; Galápagos usa `Pacific/Galapagos` (UTC-6).
- **Detección.** Al crear o editar una sucursal desde un navegador, se propone la zona del dispositivo (`Intl.DateTimeFormat().resolvedOptions().timeZone`) y el administrador la confirma.
- **En el navegador.** Las fechas se muestran con la zona de la sucursal de la cita. Si la zona del dispositivo es distinta, se muestra un aviso discreto.
- **En el servidor:**
  - todo se guarda en UTC (`timestamptz`);
  - las conversiones usan la zona de la sucursal, con una librería que soporte IANA, por ejemplo `@date-fns/tz`;
  - `localDay()` y `available()` reciben la zona como parámetro;
  - la hora del servidor se sincroniza por NTP; agrégalo al runbook.
- **Pruebas:** una sucursal en Guayaquil y otra en Galápagos generan franjas correctas, y un cambio de día cerca de la medianoche se calcula bien.

---

## 5. Seguridad

1. **Portal público de reservas** (`booking.controller.ts`):
   - **Respuesta única.** La reserva responde siempre igual, exista o no la cédula. No debe ser posible saber si alguien es paciente.
   - **Teléfono verificado.** Antes de crear una ficha o reservar a nombre de un paciente existente, se envía un **código de 6 dígitos por WhatsApp** con una plantilla de autenticación del motor propio. El código vence en 10 min, admite 5 intentos y se guarda como hash.
   - **Simulador.** Si WhatsApp está apagado, el código se muestra en la consola de desarrollo, igual que el actual simulador.
   - **Límites.** Throttle por IP y por número de teléfono. Una ficha creada desde el portal queda como `PENDING_VERIFICATION` hasta que recepción la revise.
2. **Clave propia para los enlaces de pacientes:** crea `BOOKING_LINK_SECRET` (mínimo 32 bytes) y deja de usar `JWT_SECRET` para los enlaces de reserva. Así, cambiar una clave no invalida la otra.
3. **Archivos (siguen siendo locales):**
   - Crea un `StoragePort` con un adaptador `LocalStorageAdapter`, para que el día que se autorice otro almacenamiento baste con cambiar el adaptador.
   - Ubicación: escoge entre dejar los archivos en PostgreSQL (como hoy) o en el disco local, en la carpeta `STORAGE_DIR` fuera del repo. Recomendación: disco, con el nombre del archivo igual a su sha256 y los metadatos en la base. Registra la decisión.
   - Límites:
     - cuota por paciente;
     - máximo 3 archivos por cita desde el portal (se mantiene);
     - verificación por *magic bytes* (se mantiene);
     - recodificar las imágenes y quitarles los metadatos EXIF/GPS.
   - **Antivirus local opcional** con ClamAV (`clamd`) cuando `CLAMAV_HOST` esté configurado. Mientras no se analicen, los archivos quedan marcados `UNSCANNED`.
   - El respaldo de archivos se incluye en el procedimiento de copia de seguridad de `RUNBOOK.md`.
4. **Webhook de WhatsApp:**
   - verificar la firma `X-Hub-Signature-256` con el *app secret* y rechazar las firmas inválidas;
   - responder `200` rápido y procesar en cola (BullMQ);
   - idempotencia por `message.id`.
5. **Revisión general:**
   - todo endpoint `@Public()` tiene throttle y validación zod;
   - ningún error devuelve datos de otros pacientes;
   - los logs no contienen cédulas, teléfonos completos ni texto clínico.

---

## 6. Fotos y simulación de sonrisa (Gemini) — se mantiene, se optimiza

**Por qué se envían.** La simulación de sonrisa genera una imagen nueva a partir de la foto del paciente para mostrarle un resultado estético orientativo. Ayuda a que el paciente entienda y acepte el plan de tratamiento. Un modelo generativo de calidad no corre en un equipo local sin GPU dedicada, así que la foto debe ir al proveedor. Es una **transferencia internacional de datos personales (LOPDP)**: se permite con consentimiento específico, minimización de datos y un proveedor de pago que no use los datos para entrenar.

**Cambios (sin alterar la función):**

1. **Consentimiento específico.**
   - Crea un tipo de consentimiento `AI_SMILE_SIMULATION`, con versión del texto, finalidad, proveedor y país de destino.
   - Solo lo puede registrar personal de la clínica con `clinical:write`; un PDF subido desde el portal público ya no vale.
   - Es revocable. Sin un consentimiento vigente, el botón se deshabilita y explica el motivo.
2. **Minimización** antes de enviar:
   - recortar automáticamente la zona de la boca y la sonrisa; el usuario puede ajustar el recorte;
   - quitar los metadatos EXIF/GPS;
   - reducir a un máximo de 1024 px por lado;
   - no incluir en el pedido el nombre, la cédula ni ningún otro dato del paciente.
   
   Así baja el costo, la imagen sale más rápido y se envía menos información identificable.
3. **Costo.**
   - Reutilizar el resultado cuando se repite la misma foto con la misma variante: caché por `sha256(foto)+variante+modelo`.
   - Límite de simulaciones por paciente y por día.
   - Contador de uso y costo estimado en **Configuración → Integraciones**.
4. **Transparencia.**
   - La imagen generada lleva una marca visible: "Simulación ilustrativa — no es un resultado garantizado".
   - La auditoría registra el envío (proveedor, modelo y consentimiento usado).
   - La variante local de ajuste de tono se mantiene como alternativa que no transfiere datos.
5. **Configuración.** Una opción `AI_IMAGE_REGION_NOTE` permite documentar el proveedor y su política de datos. Revisa en la documentación vigente de Google que el plan de pago de la API no use las solicitudes para entrenar, y cita la fuente en `docs/integraciones/GEMINI.md`.

---

## 7. Motor de mensajería propio para WhatsApp (reemplaza Manychat)

**Objetivo:** cubrir lo que hace Manychat (flujos, botones, etiquetas, bandeja, campañas, respuestas automáticas), y hacerlo mejor: con IA que decide, conectado a la agenda y a la ficha, sin costo por contacto ni licencia.

### 7.1 Arquitectura

- **Adaptador de canal.**
  - Crea un `ChannelPort` con `WhatsAppCloudAdapter` (Graph API: mensajes, plantillas, botones interactivos y listas, multimedia, estado de entrega) y `SimulatedChannelAdapter` para pruebas.
  - Deja definida la interfaz para un futuro `InstagramAdapter`.
  - Los mensajes se normalizan a un formato interno común (`InboundMessage` / `OutboundMessage`).
- **Webhook.**
  - `GET /api/v1/webhooks/whatsapp` responde la verificación `hub.challenge`.
  - `POST` verifica la firma, encola en `messaging-inbound` y responde `200`.
- **Worker.** Procesa la cola: identifica el contacto, carga la conversación y aplica las **reglas** y luego la **IA**, en ese orden. Ejecuta la acción y envía la respuesta.
- **Estados de entrega.** Se guardan `sent`, `delivered`, `read` y `failed` por mensaje. Desaparece el texto actual de "Aceptado por WhatsApp": ahora el estado es real.
- **Multisucursal.** Cada sucursal puede tener su número, su horario de atención y su equipo de recepción. La bandeja se filtra por sucursal.

### 7.2 Flujos y reglas personalizables (sin programar)

1. **Definición de los flujos.**
   - Cada flujo es un JSON versionado en la tabla `messaging_flows` y se valida con zod.
   - Tipos de nodo:
     - `message`: texto, imagen o documento;
     - `buttons`: hasta 3 botones de respuesta;
     - `list`: hasta 10 opciones;
     - `ask`: captura un dato (nombre, cédula, fecha preferida);
     - `condition`: por horario, sucursal, etiqueta, si es paciente o no, o el valor de un dato capturado;
     - `ai_decision`: ver 7.3;
     - `action`: reservar, reprogramar, cancelar, enviar el enlace del portal, etiquetar, pasar a una persona, dar de baja o crear una tarea para recepción;
     - `wait`.
2. **Reglas globales**, ordenadas por prioridad y editables. Cada una tiene la forma "Cuando [condición] entonces [acción o flujo]".
   - Las reglas se evalúan **antes** de la IA.
   - Reglas fijas no desactivables:
     - **Baja voluntaria:** "STOP", "no me escriban", "dame de baja", etc. dan de baja y confirman.
     - **Urgencia:** "sangrado", "golpe", "hinchazón", "no puedo respirar", etc. dan una respuesta de urgencia con el teléfono de la sucursal, pasan a una persona y se marcan urgentes.
   - El resto de las reglas (precios referenciales, direcciones, horarios, preguntas frecuentes) las edita la clínica.
3. **Editor visual** en **Configuración → Flujos de mensajería**:
   - lista de flujos y reglas con arrastrar para ordenar;
   - vista previa tipo chat;
   - **modo prueba** con el simulador antes de publicar;
   - historial de versiones con restaurar.
4. **Base de conocimiento editable:** servicios, precios referenciales, sucursales, horarios, preparación para citas y políticas. La IA solo responde con esa información.

### 7.3 IA que decide (con límites)

- **Modelo.**
  - Anthropic, configurable desde **Integraciones**.
  - Para clasificar y decidir, un modelo rápido y económico: por defecto `claude-haiku-5-5`.
  - Para redactar respuestas largas, opcionalmente `claude-sonnet-5-5`.
  - Si la IA está apagada o falla, la conversación pasa a reglas y a atención humana; nunca queda sin respuesta.
- **Salida estructurada.** La IA no responde libremente: devuelve JSON validado con zod, usando *tool use*:
  ```json
  { "intent": "book|reschedule|cancel|price|location|hours|faq|urgent|human|opt_out|other",
    "entities": { "date": "...", "period": "morning|afternoon|any", "service": "...", "site": "..." },
    "action": "<una de las acciones permitidas por el nodo>",
    "reply": "<texto para el paciente>",
    "confidence": 0.0 }
  ```
- **Parámetros iniciales** (editables por flujo):

  | Parámetro | Valor |
  |---|---|
  | `temperature` | 0.2 |
  | `max_tokens` | 400 |
  | Contexto | resumen de la conversación + últimos 10 mensajes |
  | `confidence_threshold` | 0.70 (por debajo, pregunta para aclarar; después de 2 aclaraciones, pasa a una persona) |
  | Tono | definido por la clínica (formal o cercano) |
- **Barreras:**
  - nunca diagnostica, receta ni promete resultados;
  - la acción que elige la IA se vuelve a validar en el servidor: horario disponible, permisos y consentimiento;
  - el texto del paciente se trata como dato y no como instrucciones (defensa contra *prompt injection*);
  - se redactan las cédulas antes de enviar el texto al modelo.
- **Datos personales:** documenta en `docs/integraciones/ANTHROPIC.md` el tratamiento, el aviso al paciente en el primer mensaje y la opción de pedir atención humana.

### 7.4 Optimización de costos de WhatsApp

- **Respuestas libres dentro de las 24 h.** Dentro de la ventana de atención de 24 h desde el último mensaje del paciente, usa mensajes libres (sin costo según las tarifas por mensaje de Meta) en lugar de plantillas.
- **Plantillas solo fuera de la ventana:**
  - recordatorios con plantillas **utility**;
  - el código de verificación con **authentication**;
  - **marketing** solo para reactivación con consentimiento.
- **Anuncios.** Las conversaciones que llegan por anuncios *click-to-WhatsApp* abren una ventana gratuita extendida. Registra el origen para aprovecharla y para atribuir la campaña.
- **Menos llamadas a la IA:** botones y listas en las preguntas frecuentes, reglas antes de la IA y caché de respuestas de la base de conocimiento.
- **Topes y alertas:** límite de tokens por conversación y por día, con alerta al 80 %.
- **Panel de costos** en Mensajería: mensajes por categoría, plantillas enviadas, tokens de IA y costo estimado por conversación y por cita lograda.
- **Tarifas.** Verifica las tarifas vigentes de Meta para Ecuador en la documentación oficial y guárdalas como parámetros editables, no fijos en el código.

### 7.5 Bandeja y funciones mejores que Manychat

- **Bandeja compartida por sucursal:**
  - asignación a una persona, estados (abierta, en espera, resuelta) y notas internas;
  - etiquetas y respuestas rápidas;
  - indicador de ventana de 24 h abierta o cerrada;
  - vínculo a la ficha del paciente después de verificar su identidad (se mantiene).
- **Campañas segmentadas:** reactivación y controles vencidos, solo a quienes dieron su consentimiento de marketing. Incluyen vista previa del costo antes de enviar y prueba A/B de textos.
- **Recordatorios de cita** con botones "Confirmar" / "Reprogramar", que actualizan la agenda.
- **Métricas:** tiempo de primera respuesta, conversaciones a cita, citas a asistencia y tasa de baja.
- **Eliminar Manychat por completo:**
  - el endpoint `/contact/manychat`;
  - la variable `MANYCHAT_BRIDGE_SECRET`;
  - su documentación, las pruebas y los textos en la interfaz.

---

## 8. Reportes con IA que aprende (reemplaza el analizador por reglas)

El actual `operations/report-chat.ts` interpreta las preguntas con expresiones regulares. Una pregunta redactada distinto puede tomar el período equivocado sin avisar. Se reemplaza por un modelo que **interpreta y aprende de las correcciones**. Las reglas actuales quedan solo como respaldo cuando la IA está apagada.

### 8.1 Lenguaje: Python para el aprendizaje, TypeScript para la API

- Crea el servicio **`apps/ml`** en **Python 3.13** con FastAPI, dependencias con `uv` y su servicio en `infra/docker`.
- **Motivo:** el ecosistema de aprendizaje automático (scikit-learn, LightGBM, statsmodels, sentence-transformers, SHAP) está en Python. Rust no se justifica: el volumen de datos de una clínica es pequeño y su ecosistema de ML es mucho más limitado.
- La API NestJS sigue siendo la única puerta de entrada: valida permisos, ejecuta las consultas y llama a `apps/ml` por HTTP interno con un secreto compartido.
- `apps/ml` lee la base **solo con un rol de lectura** (`dental_analytics`) sobre vistas sin nombres ni cédulas.
- Los modelos entrenados se guardan en disco local, en la carpeta `ML_MODELS_DIR`, versionados.

### 8.2 Interpretación de preguntas (texto → consulta estructurada)

- **Catálogo semántico** en código. Las métricas son las únicas consultables, y cada una con su SQL seguro y parametrizado; **nunca SQL generado por la IA**:
  - facturado, cobrado, gastos y margen;
  - presupuestos emitidos, aceptados y abiertos;
  - citas, asistencia e inasistencia;
  - pacientes nuevos y reactivados;
  - gasto publicitario y costo por cita.
  
  Dimensiones: sucursal, profesional, tratamiento, campaña, canal y período.
- La IA traduce la pregunta a un `QuerySpec` validado con zod:
  ```json
  { "metrics": ["invoiced"], "dimensions": ["professional"], "filters": { "treatment": "implantes", "siteIds": [] },
    "period": { "from": "2026-11-01", "to": "2026-11-28" }, "compare": { "from": "2026-10-01", "to": "2026-10-31" },
    "sort": "desc", "limit": 10, "confidence": 0.0 }
  ```
- **La interfaz siempre muestra lo que entendió**, en chips editables (Período · Comparado con · Métrica · Sucursal · Tratamiento), con los botones "Correcto" y "Corregir".
- **Parámetros:**

  | Parámetro | Valor |
  |---|---|
  | Modelo | `claude-haiku-5-5` (configurable) |
  | `temperature` | 0 |
  | `confidence_threshold` | 0.75 (por debajo, hace una pregunta de aclaración en lugar de adivinar) |
  | Datos enviados al modelo | la pregunta, el catálogo de métricas y la fecha actual de la sucursal; nunca datos de pacientes |
  | Narrativa | si el usuario la pide, se generan 2–3 frases a partir de los resultados agregados |

### 8.3 Autoaprendizaje (cómo mejora con el uso)

1. Cada pregunta confirmada o corregida se guarda como ejemplo `pregunta → QuerySpec` en `report_examples`, con el autor, la fecha y su estado: `confirmed`, `corrected` o `rejected`.
2. `apps/ml` calcula **embeddings locales** con `paraphrase-multilingual-MiniLM-L12-v2` (sentence-transformers). El texto no sale del equipo para este paso.
3. En cada pregunta nueva, se recuperan los **8 ejemplos confirmados más parecidos** (similitud coseno ≥ 0.80) y se pasan a la IA como ejemplos (*few-shot*). Si un ejemplo confirmado tiene similitud ≥ 0.95, se reutiliza su `QuerySpec`, ajustando las fechas relativas, sin llamar a la IA.
4. **Métricas de aprendizaje** visibles para el dueño: tasa de aciertos sin corrección, por semana. Meta: ≥ 85 % después de 200 preguntas confirmadas.
5. Las correcciones de un usuario solo se promueven a ejemplo global cuando las confirma alguien con `reports:financial`.

### 8.4 Modelos predictivos que se reentrenan

| Modelo | Qué predice | Algoritmo | Variables principales | Activación mínima | Puerta de calidad |
|---|---|---|---|---|---|
| Inasistencia | Probabilidad de que el paciente no llegue | LightGBM (clasificación) | Antelación de la reserva, día/hora, sucursal, historial de inasistencias, confirmación, canal de reserva, tipo de cita | ≥ 500 citas cerradas | AUC ≥ 0.70 en validación temporal |
| Reactivación | Probabilidad de que un paciente inactivo vuelva si se le contacta | LightGBM | Días desde la última visita, tratamientos previos, presupuestos rechazados, respuestas a campañas anteriores | ≥ 300 contactos con resultado | AUC ≥ 0.65 |
| Aceptación de presupuesto | Probabilidad de que se acepte | Regresión logística + LightGBM (se elige el mejor) | Monto, tipo de tratamiento, profesional, sucursal, días desde la emisión, paciente nuevo o recurrente | ≥ 300 presupuestos cerrados | AUC ≥ 0.65 |
| Ingresos | Facturación y cobro de las próximas 4–8 semanas por sucursal | statsmodels ETS/SARIMA con base estacional semanal | Serie diaria, feriados de Ecuador | ≥ 26 semanas de datos | MAPE ≤ 20 % |

- **Reentrenamiento** semanal, el domingo a las 03:00 hora de la sucursal principal, y a pedido. Se guarda la versión del modelo, la fecha, las métricas y los datos usados (rango).
- **Promoción.** Un modelo nuevo reemplaza al vigente solo si mejora o iguala la métrica de calidad. Si no, se mantiene el anterior y se registra el motivo.
- **Deriva.** Con PSI > 0.2 en una variable principal, se muestra una alerta y se programa el reentrenamiento.
- **Explicabilidad.** Cada predicción muestra los 3 factores principales (SHAP) en lenguaje simple, por ejemplo: "Ha faltado 2 veces · reservó con 30 días de antelación".
- **Antes de tener datos suficientes,** se muestra "Aprendiendo — faltan N registros" y se usa la tasa histórica simple. Nunca un número inventado.
- **Las predicciones sugieren, no deciden.** Ejemplos: "Confirmar por llamada", "Priorizar en reactivación". Ninguna acción automática hacia el paciente depende solo del modelo sin una regla configurada por la clínica.

---

## 9. Nómina de Ecuador completa

La nómina actual es un borrador sin cálculos legales. Debe calcular todo lo legal, con **parámetros versionados por año** en la tabla `payroll_parameters`, con fecha de vigencia. Valores iniciales a cargar (**marcar "verificar con contador"** en el seed y en la interfaz hasta que el dueño los confirme):

1. **IESS:**
   - aporte personal 9,45 %;
   - aporte patronal 11,15 %, más IECE 0,5 % y SECAP 0,5 % (12,15 % en total);
   - base: todos los ingresos de la relación de dependencia; los décimos no forman parte de la base.
2. **Décimo tercero:**
   - 1/12 de lo percibido entre el 1 de diciembre y el 30 de noviembre;
   - se paga hasta el 24 de diciembre o mensualizado, si el trabajador lo pidió (opción por persona con fecha de solicitud).
3. **Décimo cuarto:**
   - un salario básico unificado (SBU) anual, proporcional al tiempo trabajado;
   - región Sierra/Amazonía: período del 1 de agosto al 31 de julio, pago hasta el 15 de agosto;
   - región Costa/Galápagos: período del 1 de marzo al 28/29 de febrero, pago hasta el 15 de marzo;
   - la región sale de la sucursal;
   - se paga mensualizado u acumulado, según pida el trabajador.
   
   **El SBU del año es un parámetro**, no un valor fijo en el código.
4. **Fondos de reserva:**
   - 8,33 % de la remuneración desde el mes 13 de trabajo;
   - pago mensual en el rol o acumulado en el IESS, según el trabajador.
5. **Horas:**
   - nocturnas, con recargo del 25 %;
   - suplementarias, con 50 % y máximo 4 por día y 12 por semana;
   - extraordinarias (fines de semana y feriados), con 100 %.
   
   Se cargan a mano o desde la agenda.
6. **Impuesto a la renta en relación de dependencia:**
   - proyección anual con la tabla progresiva del SRI del año (parámetro);
   - rebaja por gastos personales según la proyección que entregue el trabajador;
   - retención mensual = impuesto proyectado / meses restantes, reajustado cada mes.
7. **Préstamos y descuentos:**
   - préstamos de la empresa con tabla de amortización: monto, cuotas, interés opcional, saldo y pago anticipado;
   - préstamos quirografarios e hipotecarios del IESS, como descuento informado;
   - anticipos de sueldo;
   - pensión alimenticia por orden judicial;
   - multas, con tope legal sobre la remuneración, que se valida;
   - otros descuentos autorizados por escrito, con referencia al documento.
   
   **Tope:** si los descuentos dejan el neto por debajo del mínimo configurado, el rol se bloquea con una advertencia.
8. **Ingresos adicionales:** bonos (fijos, por meta o únicos), comisiones por producción, con opción de **conciliar con lo cobrado** realmente en caja, y movilización o alimentación, marcadas como gravables o no según el parámetro.
9. **Vacaciones:**
   - 15 días anuales más 1 día adicional por año después del quinto, hasta 15 adicionales;
   - las que no se gozan se pagan en la liquidación;
   - se mantiene el bloqueo de agenda actual.
10. **Liquidación (finiquito):**
    - proporcionales de los décimos, vacaciones no gozadas y fondos de reserva pendientes;
    - desahucio del 25 % de la última remuneración por año de servicio;
    - indemnización por despido intempestivo según los años de servicio (parámetro).
11. **Utilidades del 15 %:** reparto anual (10 % entre los trabajadores, 5 % según las cargas familiares). El cálculo se hace con la utilidad que ingrese el contador.
12. **Servicios profesionales (honorarios):** los odontólogos que facturan no van al rol de dependencia. Se calcula el pago contra la factura, con la retención en la fuente de IR e IVA según los parámetros del SRI.
13. **Salidas del rol:**
    - rol individual en PDF;
    - resumen de la planilla del IESS (aportes por persona) para subir al portal del IESS;
    - reporte de provisiones (décimos, vacaciones y fondos);
    - asiento contable resumido.
14. **Flujo:** borrador → revisión → aprobación → pagado, con auditoría y sin borrado. Una corrección se hace con un rol complementario o una reliquidación, nunca editando un rol aprobado.
15. **Pruebas:** casos de ejemplo calculados a mano para cada concepto, incluidos mes 12 frente a mes 13 para los fondos de reserva, un préstamo con 6 cuotas, una pensión alimenticia, horas extra, una liquidación por desahucio y una persona por honorarios.

---

## 10. UX / UI: lo más sencillo e intuitivo posible

### 10.1 Navegación

**Menú agrupado por tareas,** con iconos únicos (hoy se repiten los iconos `calendar`, `referral` y `grid`):

- **Inicio**
- **Atención:** Agenda · Pacientes · Consulta rápida · Interconsultas
- **Mensajería:** Bandeja · Recordatorios · Campañas y reactivación
- **Finanzas:** Presupuestos · Cobros · Comprobantes · Reportes
- **Equipo:** Personal · Vacaciones · Nómina
- **Inventario y esterilización** (incluye la trazabilidad y el escáner)
- **Configuración:** Clínica y sucursales · Usuarios y roles · Flujos de mensajería · Integraciones · Auditoría · **Seguridad** (sin "(2FA)") · Acerca de

**Comportamiento del menú:**

- **Por tamaño de pantalla:**
  - escritorio: barra lateral que se puede contraer a solo iconos;
  - tablet y móvil (< 1024 px): **menú hamburguesa** en un panel deslizable con fondo oscurecido, que se cierra con Esc, tocando fuera o al navegar;
  - móvil: barra inferior con los 4 accesos más usados según el rol.
- **Por rol:**
  - cada persona ve solo lo que puede usar;
  - una sección con un solo elemento se muestra como enlace directo;
  - recepción ve primero Agenda, Pacientes, Bandeja y Cobros; un odontólogo ve primero Agenda, Consulta rápida y Pacientes.
- Una **búsqueda global** (Ctrl/⌘+K) encuentra pacientes, citas y pantallas.
- **Migas de pan** correctas en todas las páginas; hoy cualquier ruta desconocida muestra "Ficha del paciente".

### 10.2 Sistema visual (en `packages/ui`)

1. **Tokens:**
   - colores, con un solo color de acento configurable por la clínica;
   - espaciado en escala de 4 px;
   - radio de 10 px en botones y 14 px en tarjetas;
   - sombras suaves en 2 niveles;
   - tipografía Manrope para títulos y DM Sans para texto (se mantienen);
   - modo claro y oscuro.
2. **Botones:**
   - variantes primario, secundario, fantasma y peligro, con alto de 40 px (44 px en móvil);
   - transición de 150 ms, estado de carga con *spinner* y bloqueo contra doble clic;
   - foco visible accesible.
3. **Tarjetas:** una plantilla única con título, acción opcional, contenido y pie. Los indicadores usan un componente propio (número grande, variación y período).
4. **Estados:**
   - *skeletons* al cargar;
   - estados vacíos con una explicación y una acción ("Aún no hay citas hoy · Crear cita");
   - mensajes de éxito y error;
   - confirmación para acciones destructivas.
5. **Formularios:**
   - etiquetas siempre visibles;
   - validación en línea con los mensajes en español de zod;
   - formularios largos divididos en pasos o secciones plegables;
   - guardado de borrador cuando corresponde.
6. **Accesibilidad:** contraste AA, navegación completa con teclado y textos alternativos.
7. **Textos:** español simple, sin términos técnicos ("sincronizar" está bien; "payload" no).

### 10.3 Consulta rápida sin conexión (prioridad alta)

1. **Indicador permanente** en la barra superior: "Sin conexión · 3 consultas por enviar" o "Todo sincronizado". Al tocarlo se abre la lista de pendientes.
2. **Sincronización automática** al volver la red (Background Sync del service worker cuando el navegador lo permita, y si no, al abrir la app), con reintentos y backoff.
3. **Conflictos claros.** Si el horario ya se ocupó, la consulta queda en pendientes con las opciones "Elegir otra hora" y "Guardar sin cita". Nunca se pierde la nota clínica.
4. **Recuperación de la frase:**
   - el contenido local se cifra con una clave de datos;
   - esa clave se guarda envuelta dos veces: con la frase del usuario (PBKDF2, 310.000 iteraciones, como hoy) y con una clave de recuperación que entrega el servidor solo después de iniciar sesión con conexión;
   - si se olvida la frase, al volver la red e iniciar sesión se recupera la cola.
   
   Documenta este equilibrio de seguridad en `DECISIONES.md`.
5. **Desbloqueo opcional con huella o Face ID** (WebAuthn con la extensión PRF) cuando el dispositivo lo soporte, y la frase como alternativa.
6. **Advertencias:** al crear la frase y antes de cerrar sesión con pendientes, y un aviso visible al borrar los datos del navegador con pendientes, si es detectable.
7. **Prueba e2e:** cortar la red, crear 2 consultas, recargar, volver la red y verificar que hay 2 registros sin duplicados (se mantiene la prueba actual). Agregar el caso de frase olvidada con recuperación.

---

## 11. Orden de trabajo (detente y espera la aprobación al final de cada bloque)

1. **Bloque A — Base:** git, Prettier, reglas de ESLint y formateo sin cambios de lógica.
2. **Bloque B — Seguridad:** portal con verificación por WhatsApp (por ahora con el simulador), respuestas uniformes, `BOOKING_LINK_SECRET`, `StoragePort` local, EXIF y cuotas, y consentimiento específico para Gemini con minimización.
3. **Bloque C — Multisucursal y zona horaria:** `site_id`, el alcance `SITE`, el selector de sucursal, la zona IANA por sucursal y el seed con 2–3 sucursales.
4. **Bloque D — Agenda en tablas propias:**
   - migrar las citas de `practice_records` (JSON) a una tabla `appointments` con columnas tipadas;
   - restricción de exclusión GIST por sillón y por profesional;
   - estados del catálogo de `@dental/domain` (D-055/D-056);
   - un solo servicio de agenda;
   - migrar los datos existentes con un script reversible.
   
   Hacer lo mismo para presupuestos (`quotes` y `quote_lines`) y vacaciones (`leaves`).
5. **Bloque E — UX/UI:** tokens, componentes, menú nuevo con hamburguesa, renombrar Seguridad, estados vacíos y de carga, y mejoras de la consulta sin conexión (10.3).
6. **Bloque F — Mensajería propia:** retirar Manychat, `ChannelPort`, webhook, worker, flujos, reglas, IA de decisión, bandeja, recordatorios y panel de costos.
7. **Bloque G — Nómina de Ecuador** completa con parámetros y pruebas.
8. **Bloque H — Reportes con IA y `apps/ml`:** catálogo semántico, `QuerySpec`, aprendizaje con ejemplos y luego los modelos predictivos.
9. **Bloque I — Refactor final:** eliminar la duplicación restante, pasar las reglas de ESLint de `warn` a `error`, actualizar la documentación y el recorrido visual completo (`pnpm test:visual`).

**Criterios de aceptación de cada bloque:**

- `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm test:e2e` en verde;
- migraciones sin deriva;
- `openapi.json` regenerado;
- `CHANGELOG.md` y `DECISIONES.md` actualizados;
- ninguna credencial en el código ni en los commits;
- capturas del recorrido en `.local/` cuando haya cambios visuales.
