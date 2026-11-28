## Bloque 16 — Catálogo de tratamientos, precios por nivel, reglas clínicas editables e IA de apoyo

Complementa el bloque 15 (presupuesto conectado). Mismas reglas de trabajo.

### 16.1 Permisos nuevos (en `@dental/domain`, con pruebas)
- `catalog:write`: Dueño y ADMIN (Encargado). CRUD del catálogo, precios por sucursal y rangos de precio.
- `catalog:price_own`: DENTIST y SPECIALIST. Su precio dentro del rango y sus paquetes.
- `catalog:propose`: DENTIST y SPECIALIST. Proponer un tratamiento nuevo.
- `rules:write`: solo para quien tenga la marca **Director clínico**, que asigna el Dueño en Usuarios y roles. Edita las reglas hallazgo → tratamiento.

### 16.2 Catálogo base: **Configuración → Catálogo de tratamientos** (CRUD)
- **Campos del tratamiento:**
  - código interno único (p. ej. `RES-2S`), nombre técnico, nombre para el paciente y descripción para el paciente;
  - categoría (Diagnóstico, Prevención, Operatoria, Endodoncia, Periodoncia, Cirugía, Implantes, Prótesis, Ortodoncia, Estética, Odontopediatría);
  - **unidad de cobro**: por pieza, por superficie, por cuadrante, por arcada, por sesión o por tratamiento;
  - requiere pieza, superficies o cuadrante; aplica a dentición temporal, permanente o ambas;
  - duración, número de sesiones e intervalo entre sesiones;
  - especialidades que pueden realizarlo;
  - materiales que consume (inventario); costo de laboratorio, que alimenta el margen;
  - comisión por defecto en %;
  - tarifa de IVA configurable, con la nota "verificar con contador";
  - control sugerido al terminar (p. ej. profilaxis → 6 meses) y consentimiento requerido;
  - ícono y estado activo.
- **Interfaz:**
  - tabla con búsqueda, filtros por categoría y estado, y orden;
  - crear y editar en un panel lateral con validación en línea;
  - duplicar;
  - **desactivar en lugar de borrar**: los presupuestos históricos lo referencian, así que el borrado físico está prohibido;
  - **actualización masiva** por porcentaje en una categoría o sucursal, con vista previa de los cambios antes de aplicar;
  - importar y exportar CSV/Excel con validación fila por fila e informe de errores.
- **Precios con vigencia:** tabla `treatment_prices` (tratamiento, sucursal, precio, mínimo, máximo, desde, hasta). Cambiar un precio no altera los presupuestos ya emitidos; se ve el historial de precios.
- **Auditoría:** todo cambio del catálogo, de los precios o de las reglas se audita, con el antes y el después.
- **Datos demo:** un catálogo estándar de unos 70 tratamientos con códigos, duraciones y precios realistas en USD por sucursal.

### 16.3 Precios y paquetes del profesional: **Mi consulta → Mis precios y paquetes**
- **Su precio:** el odontólogo ve el catálogo con el precio de la sucursal y puede fijar el suyo dentro de [mínimo, máximo]. Fuera del rango, el sistema no lo permite y ofrece "Solicitar excepción".
- **Prioridad del precio** en el presupuesto: profesional (si existe y está vigente) → sucursal → base.
- **Paquetes personales:** combinación de tratamientos con un precio de paquete opcional dentro del rango. Se insertan en el plan con un clic.
- **Proponer un tratamiento nuevo:** un formulario corto. Administración lo aprueba (lo agrega al catálogo base) o lo rechaza con un motivo. Hasta su aprobación, no se puede usar en presupuestos.

### 16.4 Reglas clínicas: **Configuración → Reglas de tratamiento** (con `rules:write`)
- **Editor visual "Cuando… entonces…":**
  - **condiciones:** hallazgo, número de superficies, tipo de pieza (anterior o posterior; incisivo, canino, premolar o molar), dentición, edad, valores del periodontograma (profundidad, sangrado, movilidad) y tratamientos previos en la pieza;
  - **resultado:** tratamientos sugeridos, con fase, prioridad y **alternativas** (grupo de opciones).
- **Dependencias y orden:** "antes de X debe estar Y" (endodoncia → reconstrucción → corona; periodoncia antes de la estética). El plan las respeta al ordenar las fases.
- **Exclusiones:** no sugerir resina en una pieza con corona o extracción planificada, y no duplicar tratamientos en la misma pieza y superficie.
- **Explicación:** cada sugerencia del plan muestra "Sugerido por: Regla 'Caries 2 superficies posterior' v3".
- **Simulador:** un odontograma de ejemplo editable para ver qué sugiere la regla antes de activarla.
- **Versiones:** borrador → activa, con historial y opción de restaurar.
- **Métricas por regla:** sugerencias generadas, aceptadas, editadas y descartadas, para ajustar las que no sirven.
- **Datos demo:** unas 25 reglas para los casos comunes (caries por número de superficies, endodoncia según la pieza, ausencias con alternativas implante/puente/prótesis, bolsas ≥ 5 mm → raspado por cuadrante, sellantes en niños de 6–14 años).

### 16.5 IA de apoyo (en **vista previa** con datos de ejemplo; la real se conecta en `apps/ml` después)
1. **Preferencias por profesional:** reordena las alternativas según las decisiones pasadas de ese profesional. Muestra "Sueles elegir: Incrustación (8 de 10 casos)".
   - Modelo real futuro: ranking con LightGBM sobre (hallazgo, pieza, edad, alternativa elegida);
   - se activa con ≥ 200 decisiones por profesional y se reentrena cada semana.
2. **Sugerencia de reglas nuevas:** "En el 80 % de los casos reemplazas la resina de 3 superficies por una incrustación. ¿Crear una regla?". Solo la crea quien tenga `rules:write`, después de revisarla.
3. **Detector de inconsistencias** en el plan: hallazgo por tratar sin ítem, ítem sin hallazgo, paso previo faltante, precio bajo el mínimo o tratamiento no indicado para la dentición.
4. **Inteligencia de precios** (solo lectura, para el Dueño y Administración): aceptación por rango de precio y por tratamiento, y paquetes con mayor conversión. **Nunca** cambia precios sola.
5. **Descripciones para el paciente:** borradores en lenguaje simple por cada tratamiento del catálogo, que administración aprueba.
6. **Importar la lista de precios actual:** subir un PDF o Excel de precios de la clínica. La IA lo convierte en filas del catálogo, con la coincidencia sugerida con los códigos estándar, para revisar y confirmar antes de guardar.
7. Todo lo anterior con la etiqueta "Sugerencia para revisión". Ninguna sugerencia de IA cambia el catálogo, las reglas o un plan sin la confirmación de una persona.

### 16.6 Pruebas
- **CRUD:** crear, editar, desactivar e intentar un borrado físico (falla).
- **Precios:** un cambio de precio no altera un presupuesto emitido; la prioridad profesional → sucursal → base es correcta; un precio fuera de rango se rechaza.
- **Reglas:** una regla de caries O+M en un molar sugiere "Resina 2 superficies"; con una corona planificada no la sugiere; las dependencias ordenan las fases.
- **Permisos:** el odontólogo no ve Configuración → Catálogo; quien no es Director clínico no edita reglas.
- **Importación:** un CSV con errores muestra el informe por fila y no guarda nada parcial.

**Orden:** antes del bloque 15, porque el presupuesto toma sus precios y reglas de aquí.