# MIS FINANZAS — Sistema de diseño

> Bluecoins como inspiración, identidad propia, sin copiar marcas.
> Se toma de Bluecoins la organización (muro de tarjetas reordenables,
> código semántico por tipo de movimiento, listas agrupadas por fecha con el
> importe a la derecha, presupuestos con semáforo) pero no su marca, su logo,
> sus colores exactos ni sus textos. La identidad de MIS FINANZAS es propia:
> azul sobrio como acento, tarjetas blancas/grises con radio moderado y
> sombra ligera, tipografía del sistema.

## Temas

La app tiene tres temas. `App.tsx` escribe `data-theme` en `<html>`:

| Tema | Atributo | Fondo |
|---|---|---|
| Claro (por defecto) | sin atributo (`:root`) | `#f2f4f7` |
| Oscuro | `data-theme="oscuro"` (`"dark"` se conserva como alias) | `#121214` |
| AMOLED | `data-theme="amoled"` | `#000000` (negro verdadero) |

Bug corregido: antes el tema oscuro se definía como `[data-theme='dark']`
pero `App.tsx` escribía `"oscuro"`, así que elegir "Oscuro" no cambiaba
nada. Ahora el selector es `[data-theme='oscuro']` (con `"dark"` de alias).

## Paleta (variables por tema)

Variables canónicas en `:root` (claro), `[data-theme='oscuro']` y
`[data-theme='amoled']`. En oscuro/AMOLED no hay sombra: se usa borde.

| Variable | Claro | Oscuro | AMOLED |
|---|---|---|---|
| `--bg` | `#f2f4f7` | `#121214` | `#000000` |
| `--surface` | `#ffffff` | `#1e1e21` | `#0b0b0d` |
| `--surface-2` | `#f8fafc` | `#26262a` | `#131316` |
| `--text` | `#17202a` | `#e8eaed` | `#ededed` |
| `--muted` | `#5f6b7a` | `#9aa0a6` | `#8e8e93` |
| `--border` | `#e2e8f0` | `#2e2e33` | `#1f1f23` |
| `--accent` | `#1565c0` | `#64b5f6` | `#64b5f6` |
| `--accent-contrast` | `#ffffff` | `#0b1c2c` | `#06121f` |
| `--accent-soft` | `#e3eefb` | `#1d2f45` | `#12233a` |
| `--ok` | `#2e7d32` | `#66bb6a` | `#4caf50` |
| `--ok-soft` | `#e6f4ea` | `#1d2f1e` | `#0f1f10` |
| `--err` | `#c62828` | `#ef5350` | `#e57373` |
| `--err-soft` | `#fdecea` | `#3a1d1d` | `#2a1214` |
| `--warn` | `#b45309` | `#fbbf24` | `#fbbf24` |
| `--warn-soft` | `#fef3c7` | `#33270d` | `#241b06` |
| `--transfer` | `#1565c0` | `#64b5f6` | `#64b5f6` |
| `--bar-track` | `#e5e7eb` | `#2a2a2e` | `#1c1c1e` |

Sombra (solo en claro): `0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.10)`.

### Código semántico (siempre con variables, nunca hex en línea)

- **Ingreso** → `var(--ok)` / fondo suave `var(--ok-soft)`.
- **Gasto** → `var(--err)` / fondo suave `var(--err-soft)`.
- **Transferencia** → `var(--transfer)` (azul, igual que el acento).
- **Aviso** → `var(--warn)` / `var(--warn-soft)`.

### Alias heredados

Por compatibilidad con páginas y gráficas SVG que aún usan los nombres
viejos, cada tema define también: `--card` (= `--surface`), `--ink`
(= `--text`), `--line` (= `--border`), `--accent-ink`, `--input-bg`,
`--tag-bg` (= `--accent-soft`) y `--radius` (= `--radius-card`).
El código nuevo debe usar los nombres canónicos.

## Tipografía

- Familia en todo: `system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif` (variable `--font`). **Sin serif**: el héroe y los títulos usaban Georgia; ahora son sans.
- Escala:
  - `.amount-hero` / `.hero-amount`: 2rem / 700 (cifra principal, color neutro `--text`; el color semántico lo dan `.amount-ok` / `.amount-err` / `.amount-transfer`).
  - `h1` de página / `.page-title`: 1.25rem / 700.
  - `h2` de sección / `.card-title` / `.section-title`: 1rem / 700.
  - Cuerpo: 0.95rem; secundario `.small`: 0.8rem, color `--muted`.
- Importes con `font-variant-numeric: tabular-nums` (clases `.amount`,
  `.amount-hero`, `.hero-amount`, `.big`, `.stat-card strong`, `.table .num`).

## Radios y espaciado

- `--radius-card: 16px`, `--radius-btn: 12px`, `--radius-input: 12px`, `--radius-pill: 999px`.
- Página: `padding: 16px`, `gap` entre tarjetas `12px`, ancho de contenido `720px` (`.content`).
- Tarjeta (`.card`): `padding: 16px`, `margin-bottom: 12px` (la última de la página no lleva margen extra).

## Componentes

### Tarjetas
- `.card` — fondo `--surface`, radio 16, padding 16, margen inferior 12; sombra solo en claro, borde en oscuro/AMOLED.
- `.card-title` — 1rem / 700.
- `.stat-card` — columna con `strong` de 1.3rem (cifras tabulares).
- `.hero-card` — columna para la tarjeta principal del tablero.
- `.hero-amount` / `.big` — héroe 2rem sans 700; `.big` 1.5rem (totales de Deudas/Préstamos).

### Importes
- `.amount` — base: tabular-nums, 700.
- `.amount-hero` — 2rem / 700.
- `.amount-ok` (verde), `.amount-err` (rojo), `.amount-transfer` (azul).
- `.amount-strong` — solo peso 700 (para importes neutros destacados).

### Listas de movimientos
- `.tx-group-date` — fecha de grupo: 0.8rem, 700, `--muted`, mayúsculas, `padding: 16px 0 6px`.
- `.tx-row` — fila flex, gap 12, `padding: 12px 0`, borde inferior sutil salvo la última.
- `.tx-icon` — círculo de 40px, fondo `var(--icon-bg, var(--accent-soft))`, color `var(--icon-fg, var(--accent))`, glifo centrado. Para colorear por tipo, define `--icon-bg` / `--icon-fg` en línea (p. ej. `--ok-soft` / `--ok` para ingresos).

### Barras de progreso (presupuestos, tarjetas, objetivos)
- `.bar-track` — alto 8px, radio 999, fondo `var(--bar-track)`.
- `.bar-fill` — alto 100%, radio 999; color por defecto `--ok`.
- Variantes: `.bar-fill-ok`, `.bar-fill-warn` (ámbar, ≥80%), `.bar-fill-err` (rojo, ≥100%), `.bar-fill-accent` (azul). `.bar-fill-bad` se conserva como alias de rojo.

### Chips y etiquetas
- `.chip` — píldora con borde, texto `--muted`. Activo: `.chip.active` (alias `.chip-on`) — fondo `--accent`, texto `--accent-contrast`.
- `.tag` — píldora con borde, fondo `--accent-soft`, texto `--accent`.
- `.tag-ok` — fondo `var(--ok-soft)`, texto `var(--ok)` (antes tenía `#e3efe4` hardcodeado).

### Botones
- `.btn` — radio 12, `padding: 10px 16px`, peso 600, altura mínima 48px.
- `.btn-primary` — fondo `--accent`, texto `--accent-contrast`, **ancho AUTO** (antes era `width: 100%` y rompía los headers).
- `.btn-block` — `width: 100%`; úsalo en botones de formularios y modales (p. ej. `<Button className="btn-block">`). `Button` acepta `className` extra sin romper su API.
- `.btn-ghost` — fondo transparente, borde `var(--border)`, texto `var(--text)` (antes tenía `#f0f6f0` / `#bcd8bf` hardcodeados).
- `.btn-danger` — **nuevo**: fondo `var(--err)`, texto `#fff` (antes no existía y "Quitar PIN" / "Vaciar papelera" se veían neutros).
- `.link` — acción de texto color `--accent`; `.link.danger` color `--err`.

### Tablas
- `.table` — tabla limpia: `th` 0.8rem `--muted`, filas con borde inferior sutil, celdas `padding: 10px 8px`. Importes a la derecha con `.num` o `td.amount` (tabular-nums, sin salto de línea).

### Encabezados
- `.page-head` — título + acciones en fila (`space-between`, gap 12).
- `.section-title` — 1rem / 700, `margin: 20px 0 8px`.

### Shell
- `.appbar` — fondo `--surface`, borde inferior `var(--border)`.
- `.bottom-nav` — fondo `--surface`, borde superior `var(--border)`, sombra superior solo en claro. Pestaña activa (`.bottom-tab-on`): color `--accent`, fondo `--accent-soft` e indicador superior de 2px en `--accent`.
- `.readonly-banner` — fondo `var(--warn-soft)`, texto `var(--warn)`, centrado, 0.85rem / 600.

### Formularios y modal
- `.field` / `.field-label` (700, 0.92rem) / `.field-hint` (muted, 0.85rem).
- `input/select/textarea`: altura mínima 48px, radio 12, borde `var(--border)`, fondo `var(--input-bg)`; foco con outline de 2px en `--accent`.
- `.modal` (480px máx., radio 20) dentro de `.overlay`; `.modal-x` botón circular de cierre.

### PIN
- `.pinpad` / `.pinpad-dots` / `.pinpad-dot` (+ `.pinpad-dot-on`) / `.pinpad-grid` / `.pinpad-key`. Tecla: fondo `var(--surface-2)`, borde `var(--border)`, texto `var(--text)` (antes usaba `var(--border)` / `var(--surface)`, que no existían, y caía a blanco/gris claro en todos los temas).

## Estados

- **Cargando / error**: `p.muted` ("Cargando…") y `p.bad` (error, `--err` 600).
- **Vacío**: tarjeta con `strong` + enlace, sin color de error.
- **Solo lectura**: `.readonly-banner` fijo bajo el appbar.
- **Deshabilitado**: botones y teclas del PIN con `opacity: 0.55` / `0.45`.
- **Foco**: outline de 2px en `--accent` en campos y enlaces.

## Reglas para las páginas

1. Nunca hex hardcodeado en línea para colores de importe, barra o fondo: usa las variables o las clases de este documento.
2. Un importe lleva **un** color semántico: verde ingreso, rojo gasto, azul transferencia; los saldos y totales van en `--text` salvo que la página les dé significado con `.amount-ok` / `.amount-err`.
3. Las barras de progreso usan siempre `.bar-track` + `.bar-fill-*`; el semáforo es ámbar a partir del 80% y rojo al 100% (o según el umbral que defina la página, pero con estas clases).
4. Los botones primarios dentro de un header van sin `.btn-block`; los de formulario/modal, con `.btn-block`.
5. Las listas de movimientos se agrupan por fecha con `.tx-group-date` y cada fila es `.tx-row` con `.tx-icon` a la izquierda y el importe a la derecha.
