---
name: Sistema Clínicas
description: Panel de gestión para una clínica dental con varias sucursales; sereno, suave y rápido de usar en consulta.
colors:
  clinic-teal: "#176b62"
  clinic-teal-soft: "#e6f2ef"
  on-teal: "#ffffff"
  ink-navy: "#172b3e"
  slate-muted: "#526479"
  mist-background: "#f2f5f8"
  surface-white: "#ffffff"
  surface-alt: "#f8fafc"
  hairline: "#dce4ed"
  danger-crimson: "#a52238"
  danger-soft: "#fff0f2"
  ok-forest: "#176445"
  ok-soft: "#e9f6ef"
  warning-amber: "#784914"
  warning-soft: "#fff4df"
  in-chair-blue: "#1f4f86"
  in-chair-blue-soft: "#e8f0fb"
  violet: "#5b4a99"
  violet-soft: "#f0edf9"
  placeholder: "#6b7a8c"
  chart-income: "#18836e"
  chart-expense: "#c56b32"
typography:
  hero:
    fontFamily: "Manrope, DM Sans, system-ui, sans-serif"
    fontSize: "clamp(36px, 4vw, 56px)"
    fontWeight: 800
    lineHeight: 1.12
    letterSpacing: "-0.035em"
  display:
    fontFamily: "Manrope, DM Sans, system-ui, sans-serif"
    fontSize: "clamp(27px, 2.5vw, 36px)"
    fontWeight: 800
    lineHeight: 1.25
    letterSpacing: "-0.035em"
  metric:
    fontFamily: "Manrope, DM Sans, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 800
    lineHeight: 1.4
    letterSpacing: "-0.03em"
  section:
    fontFamily: "Manrope, DM Sans, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 800
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Manrope, DM Sans, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Manrope, DM Sans, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  body:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  body-dense:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.5
  meta:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.45
  micro:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.4
  label:
    fontFamily: "DM Sans, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    letterSpacing: "0.055em"
rounded:
  mark: "4px"
  tag: "6px"
  field: "8px"
  button: "10px"
  card: "14px"
  modal: "18px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
components:
  button-primary:
    backgroundColor: "{colors.clinic-teal}"
    textColor: "{colors.on-teal}"
    typography: "{typography.body-dense}"
    rounded: "{rounded.button}"
    padding: "8px 16px"
    height: "40px"
  button-secondary:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.button}"
    padding: "8px 16px"
    height: "40px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.clinic-teal}"
    rounded: "{rounded.button}"
    height: "40px"
  button-danger:
    backgroundColor: "{colors.danger-crimson}"
    textColor: "{colors.on-teal}"
    rounded: "{rounded.button}"
    height: "40px"
  chip:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "36px"
  chip-selected:
    backgroundColor: "{colors.clinic-teal}"
    textColor: "{colors.on-teal}"
    rounded: "{rounded.pill}"
  input:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.field}"
    padding: "10px 12px"
    height: "44px"
  card:
    backgroundColor: "{colors.surface-white}"
    rounded: "{rounded.card}"
    padding: "24px"
  badge:
    rounded: "{rounded.tag}"
    padding: "4px 9px"
  nav-link-active:
    backgroundColor: "{colors.clinic-teal-soft}"
    textColor: "{colors.clinic-teal}"
    rounded: "{rounded.field}"
    height: "44px"
---

# Design System: Sistema Clínicas

## Overview

**Creative North Star: "El consultorio sereno"**

El panel se siente como un consultorio bien llevado: limpio, tranquilo y ordenado. Transmite confianza sin hacer ruido. Un único verde azulado clínico guía la acción sobre un fondo gris niebla. Las tarjetas son blancas, con un borde fino y una sombra apenas perceptible. Nada compite por la atención del odontólogo entre paciente y paciente.

La densidad es media. Los datos se leen de un vistazo y los toques tienen tamaño de dedo (40 px en escritorio, 44 px en móvil), porque el panel se usa con prisa y a veces con guantes. Para elegir se prefieren chips, selectores e interruptores antes que escribir. El color de estado (confirmado, en sillón, no asistió) informa; nunca decora.

El sistema rechaza las pantallas cargadas (mucho texto, muchas cajas, demasiadas opciones a la vez) y los colores chillones (degradados llamativos, neón, muchos acentos a la vez).

**Key Characteristics:**
- Un acento: verde azulado clínico, con su versión suave para fondos activos.
- Superficies blancas sobre gris niebla, bordes finos y una sombra mínima.
- Titulares en Manrope, compactos y firmes; texto en DM Sans, cálido y legible.
- Formas suaves: esquinas redondeadas en todo y chips en píldora.
- Tema claro y oscuro con los mismos roles.

## Colors

Una paleta fría y calmada, con un solo acento verde azulado y colores de estado suaves que solo aparecen cuando dicen algo.

### Primary
- **Acento de la clínica** (clinic-teal por defecto): en el panel, el acento sale del color de marca de cada clínica (`--clinic-accent`), mezclado al 54% con azul noche para que el texto blanco siempre contraste. Con la marca demo se ve azul marino. Se usa en el botón principal, enlace, pestaña activa, chip elegido, interruptor encendido y anillo de foco. Es el único color de acción.
- **Verde clínico suave** (clinic-teal-soft): fondo del elemento activo del menú, avisos informativos y elementos seleccionados (pieza dental elegida).

### Neutral
- **Tinta azul marino** (ink-navy): texto principal y titulares.
- **Pizarra** (slate-muted): texto secundario, etiquetas y valores de apoyo en métricas.
- **Gris niebla** (mist-background): fondo de toda la aplicación.
- **Blanco superficie** (surface-white): tarjetas, campos, barra lateral y modales.
- **Superficie alterna** (surface-alt): carriles de agenda y filas alternas.
- **Línea fina** (hairline): bordes de tarjeta, campos, divisores y pestañas.

### Status
- **Carmesí** (danger-crimson / danger-soft): errores, borrar, no asistió y cancelado.
- **Bosque** (ok-forest / ok-soft): confirmado, pagado y guardado.
- **Ámbar** (warning-amber / warning-soft): pendiente, por reponer y agendado sin confirmar.
- **Azul en sillón** (in-chair-blue / in-chair-blue-soft, tokens `--info` y `--info-soft`): solo para el paciente que llegó o ya está en el sillón.

### Secondary category
- **Violeta** (violet / violet-soft, `--violet`): solo para distinguir una segunda categoría de personas o citas (avatares alternos, citas de especialista). No es un color de acción.
- **Marcador de campo** (placeholder, `--placeholder`): texto de ejemplo en campos, con contraste 4.5:1.

### Charts
- **Ingreso** (chart-income, `--chart-1`) y **Gasto o costo** (chart-expense, `--chart-2`), con versiones más claras en tema oscuro. Cada gráfico describe sus valores en `aria-label`.

### Named Rules
**The One Voice Rule.** Solo el verde clínico invita a actuar. Los colores de estado nunca se usan como botones ni como decoración.

**The Quiet Status Rule.** Los estados se muestran con un fondo suave y texto oscuro del mismo tono, nunca con un relleno saturado. El carmesí lleno se reserva para el botón de borrar.

## Typography

**Display Font:** Manrope (with DM Sans, system-ui)
**Body Font:** DM Sans (with system-ui, -apple-system, Segoe UI)
**Label/Mono Font:** ui-monospace, SFMono-Regular (solo códigos y comprobantes)

**Character:** Manrope, compacta y con tracking negativo, da a títulos y cifras un aire seguro. DM Sans, redonda y cálida, hace amable el texto largo de fichas y formularios. Ambas son fuentes variables en woff2 servidas por el propio panel (95 KB en total), con un archivo latin que cubre el español y otro latin-ext que solo se descarga si hace falta.

### Hierarchy
Ocho tamaños, uno por rol, como tokens `--fs-*` en `packages/ui/src/tokens.css`. No se escriben tamaños sueltos en el CSS.
- **Hero** (800, clamp(36px, 4vw, 56px), 1.12): solo el mensaje del inicio de sesión.
- **Display** (800, clamp(27px, 2.5vw, 36px), 1.25): un título por página.
- **Metric** (800, 30px `--fs-metric`): la cifra grande de las tarjetas de indicadores.
- **Section** (800, 24px `--fs-section`): totales y cifras secundarias (presupuesto, contadores, ficha).
- **Headline** (700, 20px `--fs-headline`): título de tarjeta y de sección.
- **Title** (700, 18px `--fs-title`): subtítulos y nombre de la clínica en el menú.
- **Body** (400, 16px `--fs-body`, 1.55): texto base y campos.
- **Body dense** (500–600, 14px `--fs-dense`): botones, menú, tablas, chips y avisos.
- **Meta** (12px `--fs-meta`): datos de apoyo, encabezados de tabla y fechas.
- **Micro** (11px `--fs-micro`): el piso; atajos de teclado, días de la semana y detalle de citas. Nada baja de 11px.
- **Pesos:** 400, 500, 600, 700 y 800; no se usan pesos intermedios.

Los títulos llevan `text-wrap: balance` y los párrafos `text-wrap: pretty`. En tema oscuro el texto gana 0.01em de espaciado.

### Named Rules
**The Two Families Rule.** Manrope solo para títulos y cifras; DM Sans para todo lo demás. No se agrega una tercera familia.

## Layout

Una barra lateral fija de 248 px (se contrae a solo íconos o pasa a menú hamburguesa en móvil) junto a un área de trabajo con margen de 32–34 px y un ancho máximo de 1720 px. Las grillas usan columnas automáticas de 215 px mínimo con espacios de 18 px; las vistas de detalle usan dos columnas (1.65 : 1). La escala de espacio va en pasos de 4 px (4–24). Cortes principales: 1500, 1200, 1020, 760 y 680 px. Por debajo de 760 px las columnas se apilan y los toques suben a 44 px.

**The Breathing Room Rule.** Antes de agregar una caja, se quita una. Una tarjeta agrupa una sola tarea; lo secundario va en pestañas o en un desplegable.

## Elevation & Depth

Profundidad por capas de tono. Las tarjetas se separan del fondo gris niebla por el blanco y un borde fino, sin sombra (una sola forma de elevación por elemento).

### Shadow Vocabulary
- **Reposo** (`box-shadow: 0 2px 8px #152b4210`): botón principal y la perilla del interruptor. Las tarjetas no llevan sombra: se separan solo con el borde.
- **Flotante** (`box-shadow: 0 14px 32px #13263924`): modales, menús desplegables y paneles que flotan.

### Named Rules
**The Flat-By-Default Rule.** Nada pasa de la sombra de reposo salvo lo que flota encima del contenido. Al pasar el mouse, una cita de la agenda sube 1 px; nada más se mueve: tarjetas, piezas dentales y contadores responden con color de borde o de fondo.

## Shapes

Formas suaves en toda la interfaz, con esquinas que crecen con el tamaño del elemento: marcas diminutas (barras de gráfica, cuadros de leyenda, atajos de teclado) de 4 px, etiquetas de 6 px, campos de 8 px, botones de 10 px, tarjetas de 14 px y modales de 18 px. Chips e interruptores son píldoras completas. Los bordes son siempre de 1 px. Nunca se usa una franja de color en un solo lado de una caja: el estado se marca con fondo suave y borde completo.

## Components

### Buttons
Suaves y amables, con peso.
- **Shape:** esquinas suaves (10px), alto mínimo de 40px (44px en móvil), ícono y texto con 8px de separación.
- **Primary:** verde clínico con texto blanco, 14px y peso 600, sombra de reposo.
- **Hover / Focus:** se oscurece levemente (brightness 0.96); el foco es un anillo de 3px en verde clínico separado 2px.
- **Secondary:** blanco con borde fino y texto tinta, sin sombra. **Ghost:** sin fondo, texto verde. **Danger:** carmesí lleno, solo para borrar.
- **Busy:** un spinner de 14px dentro del botón; el botón queda deshabilitado.

### Chips
- **Style:** píldora de 36px de alto, blanca, borde fino, texto 14px peso 650.
- **State:** al pasar el mouse el borde se vuelve verde; elegido (`aria-pressed`), relleno verde clínico con texto blanco. Se usan para elegir duración, sexo, tipo de documento y secciones de la nota.

### Cards / Containers
- **Corner Style:** 14px.
- **Background:** blanco superficie sobre gris niebla.
- **Shadow Strategy:** sin sombra; solo borde.
- **Border:** 1px en línea fina.
- **Internal Padding:** 24px (20–22px en tarjetas de indicador).

### Inputs / Fields
- **Style:** blanco, borde fino, esquinas de 8px, 44px de alto, texto 16px; la etiqueta va encima en 14px peso 500.
- **Focus:** anillo de 3px en verde clínico.
- **Error / Disabled:** borde y mensaje en carmesí, con `aria-invalid`; el mensaje se anuncia como alerta.

### Navigation
- **Style:** barra lateral blanca con grupos por rol en antetítulos de 10px. Los enlaces miden 44px, con ícono y texto de 14px peso 500 en pizarra.
- **States:** enlaces de 40px de alto; hover con fondo de acento suave; la página actual con fondo de acento suave, texto de acento y peso 700, sin franja lateral. Las pestañas se marcan con una línea inferior de 2px en verde.
- **Mobile:** menú hamburguesa; en escritorio se puede contraer a solo íconos.

### Badges and Notes
- **Badges:** etiquetas de 11px peso 600 con esquina de 6px y fondo suave del color de estado.
- **Notes:** avisos de 13px con fondo verde suave y borde tenue; la variante de advertencia es ámbar.

### Agenda Event (signature)
Bloques por sillón y doctor con borde completo de 1px y fondo suave del estado (igual en tema claro y oscuro):
- agendado: borde punteado ámbar sobre blanco;
- confirmado: bosque suave;
- en sillón: azul suave con borde azul;
- completado: gris;
- no asistió o cancelado: carmesí suave, con tachado si se canceló.

Las horas sin atención llevan un rayado diagonal tenue.

### Odontogram Tooth (signature)
Botón por pieza de al menos 44 × 90px, sin borde en reposo. Al pasar el mouse toma un fondo verde muy suave; al elegirlo, fondo verde suave con borde verde. El número de la pieza va en 11px peso 600.

## Do's and Don'ts

### Do:
- **Do** usar el verde clínico (#176b62) como único color de acción, y su versión suave para lo activo o seleccionado.
- **Do** mantener los toques en 40px como mínimo (44px en móvil) y el anillo de foco de 3px visible en todo.
- **Do** elegir con chips, selectores e interruptores antes que con texto libre.
- **Do** tomar los colores de los tokens (`--accent`, `--ok-soft`, `--danger`…) para que funcionen en tema claro y oscuro.
- **Do** respetar la escala de esquinas: 6, 8, 10, 14 y 18px, más píldora.

### Don't:
- **Don't** cargar las pantallas: no se apila texto de ayuda, cajas dentro de cajas ni opciones que la tarea no necesita.
- **Don't** usar colores chillones: ni degradados llamativos, ni neón, ni varios acentos a la vez.
- **Don't** usar colores de estado como decoración o como botón.
- **Don't** poner franjas de color en un solo lado de una caja ni antetítulos sobre los encabezados.
- **Don't** mostrar a pacientes datos técnicos como zonas horarias IANA.
- **Don't** escribir colores fijos nuevos en el CSS: ya hay valores sueltos (insignias, menú, íconos de indicador) que no cambian en tema oscuro; lo nuevo usa tokens.
- **Don't** escribir el nombre de una clínica en la interfaz; la marca New Era aparece solo en el inicio de sesión y en "Acerca de".
