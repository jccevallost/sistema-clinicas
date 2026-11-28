# Simulación de sonrisa con Gemini

Revisión del 28 de noviembre de 2026. El ajuste de tono se ejecuta en el navegador. La simulación generativa requiere conexión y está desactivada por defecto.

## Condiciones para fotos de pacientes

Las condiciones estándar de la Gemini Developer API excluyen la práctica clínica, también en la modalidad de pago. Google Cloud tiene condiciones distintas. La sección 18 exige instrucciones o permiso previo del cliente para utilizar sus datos en entrenamiento o ajuste de modelos. La sección 20.e excluye expresamente los fines clínicos. Para utilizar fotos de una consulta con este fin se requiere un acuerdo particular firmado que cubra ese uso y el tratamiento de datos. La clínica conserva el acuerdo y revisa el destino, la retención y la información entregada al paciente antes de habilitar la integración. [Condiciones de la Developer API](https://ai.google.dev/gemini-api/terms) · [Condiciones específicas de Google Cloud](https://cloud.google.com/terms/service-terms)

La retención para supervisión de abusos depende de las condiciones y funciones de la cuenta. La nota que lee el paciente debe describir las condiciones verificadas para el proyecto contratado. [Retención de datos de Google Cloud](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/zero-data-retention)

## Configuración en Integraciones de la clínica

| Parámetro | Uso |
| --- | --- |
| `GEMINI_VERTEX_PROJECT` | Identificador del proyecto con facturación, API `aiplatform.googleapis.com` habilitada y permiso para invocar el modelo mediante Application Default Credentials. |
| `GEMINI_VERTEX_REGION` | `us` para procesamiento en Estados Unidos o `eu` para la Unión Europea. La segunda opción abarca varios países. |
| `AI_IMAGE_DESTINATION_COUNTRY` | Destino documentado en el acuerdo. Si incluye varios países, declarar el alcance acordado y detallarlo en la nota. |
| `AI_IMAGE_REGION_NOTE` | Texto visible sobre el procesamiento y la política de datos aplicable. |
| `AI_IMAGE_CLINICAL_AGREEMENT_REF` | Referencia privada al acuerdo particular que autoriza expresamente este uso clínico. El responsable verifica el documento fuera de la aplicación. Dejar sin configurar bajo las condiciones estándar. |
| `GEMINI_IMAGE_MODEL` | Modelo de imagen habilitado en la jurisdicción. Predeterminado `gemini-3.1-flash-image`. |
| `SMILE_DAILY_LIMIT` | Intentos por paciente y día, tres por defecto. Un fallo tras reservar el intento cuenta para este límite. |
| `SMILE_IMAGE_USD` | Estimación en dólares por imagen de salida a 1K, ajustable al contrato. |

La API usa el punto de acceso jurisdiccional de Google Cloud para `generateContent`. El cambio de destino, nota o referencia del acuerdo exige volver a registrar el consentimiento. La aplicación conserva una huella de la referencia junto a la autorización. [Disponibilidad del modelo](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-1-flash-image) · [Puntos de acceso jurisdiccionales](https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations)

## Recorrido en la ficha

1. En **Estética y archivos**, seleccionar una foto de evolución y abrir **Revisar imagen**. El personal con permiso de escritura clínica puede registrar el consentimiento que el paciente haya otorgado para la finalidad, proveedor y destino mostrados. Los PDF firmados se conservan como documentos independientes.
2. En **Preparar simulación**, revisar el encuadre sugerido localmente. Ajustar posición, ancho y alto hasta que solo se vea la boca, elegir el cambio estético y confirmar. El servidor vuelve a validar el permiso, recorta, elimina los metadatos y limita la imagen a 1024 píxeles por lado. El proveedor recibe el JPEG y una instrucción fija.
3. El archivo generado lleva una marca ilustrativa visible. La ficha conserva el resultado localmente y la auditoría registra proveedor, modelo, región y consentimiento. Repetir una variante con idéntica foto, recorte y modelo recupera el archivo existente.
4. **Revocar autorización** bloquea los siguientes envíos y descarta una respuesta en tránsito si la autorización dejó de estar vigente. Las ilustraciones que ya forman parte del expediente conservan su trazabilidad.

## Estimación de costo

Para el modelo predeterminado, una salida de 1K consume 1120 tokens. Con la tarifa estándar regional consultada de USD 66 por millón, la aplicación estima **USD 0,07392 por imagen de salida**. Para 100 pacientes con dos variantes nuevas cada uno, serían **USD 14,78 por las salidas**. La factura puede incluir las entradas, impuestos y otros consumos. **Configuración → Integraciones** muestra los intentos, las imágenes guardadas, el límite y la estimación acumulada de los últimos 30 días. [Ficha del modelo](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-1-flash-image) · [Precios de Google Cloud](https://cloud.google.com/model-garden/pricing)

Las pruebas usan imágenes sintéticas y respuestas simuladas. Una prueba en una cuenta autorizada sigue pendiente.
