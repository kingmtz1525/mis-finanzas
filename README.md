# MIS FINANZAS

Control financiero personal y del negocio, app aparte del POS pero con la
misma base de datos: las ventas del POS entran solas como ingresos del
negocio y las compras como egresos. Lo personal, las deudas y los préstamos
se registran a mano.

## Estado (Fase 1, 2026-12-07)

- Login con correo y contraseña (Supabase Auth, mismo usuario del POS).
- Resumen: saldo total de cuentas, patrimonio neto, ingresos/egresos del mes,
  balance mensual, negocio del mes (automático del POS + manual), lo que te
  deben y lo que debes, próximos pagos a 30 días, presupuestos con % consumido
  y gráfica de ingresos/gastos de los últimos 6 meses con comparativa mensual.
  Sin datos, todo se muestra en cero/vacío: nunca hay cifras inventadas.
- Cuentas: efectivo, banco, ahorro, débito, crédito, inversión, activo,
  préstamo, hipoteca, deuda y por cobrar; cada una con saldo individual
  (calculado en la app), historial de movimientos y moneda (MXN por defecto).
- Movimientos: gastos, ingresos y transferencias entre cuentas propias (que
  nunca cuentan como ingreso ni gasto; solo su comisión es gasto), con
  categoría, desglose por varias categorías, beneficiario, estado (pendiente,
  confirmado, conciliado), fecha y hora, nota y duplicación. Búsqueda y
  filtros por tipo, cuenta, categoría, estado y mes.
- Presupuestos por categoría o grupo (diario, semanal, mensual, trimestral,
  anual, personalizado) con límite, % consumido y alerta al llegar al umbral.
- Tarjetas de crédito: límite, utilizado, disponible, fecha de corte y fecha
  límite de pago, compras a meses (MSI y con intereses) con seguimiento de
  cuotas, y registro de pagos como transferencia.
- Menú inferior (primero para Android), modo claro / oscuro / AMOLED.
- Ingresos y Egresos: lista manual por ámbito (personal/negocio) + lo
  automático del POS del mes, etiquetado "POS · Automático"; alta manual
  (monto, categoría, fecha, nota) y borrado de manuales.
- Deudas por pagar / por cobrar y Préstamos otorgados / obtenidos: registro
  (persona, monto total, fecha límite, nota) y abonos (el abonado actualiza
  `paid` por trigger; saldada cuando `paid >= total`).
- PWA instalable (manifest "MIS FINANZAS"), todo gratis.

## Estado (Fase 2, 2026-12-07)

- Informes: gastos e ingresos por categoría, flujo de efectivo mensual,
  balance general personal, patrimonio neto y su evolución, evolución de
  ahorros, presupuesto contra gasto real, comparativas mensuales y anuales,
  informes por cuenta, etiqueta y beneficiario. Gráficas SVG y exportación
  real a CSV, Excel (.xlsx) y PDF.
- Importar: movimientos desde CSV (mapeo de columnas con vista previa,
  errores por fila con motivo, detección de duplicados por fecha+monto+cuenta
  con opción de omitirlos) y desde QIF; historial de importaciones.
- Multidivisa: cuentas en USD y EUR además de MXN; tipos de cambio
  capturados a mano con historial por fecha; totales convertidos a MXN con el
  tipo vigente; cada movimiento guarda su tipo de cambio histórico.
- Recurrentes y recordatorios: reglas recurrentes (diario, semanal,
  quincenal, mensual, anual) con generación de los movimientos que tocan, y
  sección Recordatorios en el tablero (vencimientos de tarjetas, recurrentes
  próximos, presupuestos cerca del límite, deudas y préstamos próximos).

## Estado (Fase 3, 2026-12-07)

- PIN de 4 dígitos (hash SHA-256 con sal, nunca en texto claro) con bloqueo
  por inactividad (minutos configurables) y página de Seguridad y PIN.
- Objetivos de ahorro con progreso real (cuenta ligada, meta, fecha objetivo
  y aportes como transferencias a la cuenta del objetivo).
- Asistente financiero con datos reales: suscripciones detectadas, patrones
  de gasto, anomalías, capacidad de ahorro y proyección.
- Calendario financiero con los movimientos y vencimientos del mes.
- Comisión en transferencias recurrentes (columna `transfer_fee`).

## Estado (Fase 4, 2026-12-07 — código listo, migración 0005 pendiente de aplicar)

- Papelera de movimientos: borrar mueve a la papelera (borrado suave con
  `deleted_at`); lo borrado no aparece en listas, totales, informes ni
  presupuestos y no mueve saldos ni patrimonio. Página Papelera con restaurar,
  eliminar definitivo y vaciar papelera.
- Modo solo lectura: interruptor global en Seguridad y PIN (protegido por el
  PIN si hay uno) que bloquea toda creación/edición/eliminación; aviso
  persistente mientras está activo; todo sigue consultable.
- Viajes: viajes con nombre, fechas, moneda y presupuesto; movimientos
  asignables a un viaje; tablero del viaje con gastado vs presupuesto en su
  moneda y convertido a MXN, y lista de sus movimientos.
- Tablero personalizable: mostrar/ocultar y reordenar las tarjetas del
  tablero principal, guardado por usuario. Nota: la app es PWA y en web no
  existen widgets de pantalla de inicio; esto cubre lo viable en web.
- Hogar (panel familiar): hogares con miembros por invitación (correo del
  miembro, que debe tener cuenta en la app) y roles ver/editar; se comparten
  cuentas, movimientos y presupuestos entre miembros activos, con RLS que lo
  hace cumplir (rol «ver» no escribe; un no-miembro no ve nada). El PIN y
  los ajustes de seguridad nunca se comparten. Fuera del hogar en esta fase:
  categorías, etiquetas, beneficiarios, recurrentes, tarjetas, objetivos,
  viajes e importaciones (cada quien ve solo los suyos).

## Base de datos

La migración `supabase/migrations/0001_finance_tables.sql` crea las 5
tablas propias (`finance_entries`, `finance_debts`, `finance_debt_payments`,
`finance_loans`, `finance_loan_payments`) con RLS de un solo usuario.
**Aplicada 2026-12-05.**

La migración `supabase/migrations/0002_accounts_transactions.sql` crea 12
tablas nuevas (`finance_accounts`, `finance_transactions`,
`finance_transaction_splits`, `finance_categories`, `finance_budgets`,
`finance_credit_cards`, `finance_installments`, `finance_tags`,
`finance_transaction_tags`, `finance_payees`, `finance_recurring_rules`,
`finance_exchange_rates`) con el mismo patrón RLS. **Aplicada 2026-12-07**
(verificada por REST: 42501 = existen con RLS).
No toca ninguna tabla del POS ni las tablas de la 0001. La tabla de
categorías se llama `finance_categories` porque `public.categories` ya existe
en el POS.

La migración `supabase/migrations/0003_import_batches.sql` crea la tabla
`finance_import_batches` (un renglón por importación: archivo, fecha,
filas, importados, omitidos por duplicado y errores) con RLS de un solo
usuario. **Aplicada 2026-12-07** (verificada por REST: 42501 = existe con
RLS).

La migración `supabase/migrations/0004_goals_settings.sql` crea
`finance_savings_goals` (objetivos de ahorro: nombre, monto objetivo,
fecha objetivo y cuenta ligada opcional) y `finance_user_settings`
(ajustes de seguridad: hash SHA-256 con sal del PIN — nunca en texto
claro — y minutos de bloqueo por inactividad), y agrega la columna
`transfer_fee` a `finance_recurring_rules` (comisión de transferencias
recurrentes). Todo con RLS de un solo usuario. **Aplicada 2026-12-07**
(verificada por REST: 42501 = existen con RLS).

La migración `supabase/migrations/0005_trash_trips_household.sql` crea
`finance_trips` (viajes: nombre, fechas, moneda, presupuesto, nota,
activo; RLS de un solo usuario), `finance_households` (hogares) y
`finance_household_members` (miembros por invitación: correo, rol
ver/editar, estado pendiente/activo; la invitación se reclama con la
función `finance_claim_household_invite`), agrega `deleted_at` (papelera)
y `trip_id` (viaje) a `finance_transactions`, y `read_only` y
`dashboard_layout` a `finance_user_settings`. Además cambia las políticas
RLS de `finance_accounts`, `finance_transactions` y `finance_budgets`
(lectura para el dueño o miembro activo del hogar; escritura solo para
el dueño o miembro con rol editar) y de `finance_transaction_splits` y
`finance_transaction_tags` (siguen a su movimiento). **Pendiente de
aplicar** (ver `supabase/MIGRACIONES.md`): sin ella, Papelera, Viajes,
Hogar, modo solo lectura y tablero personalizable dan error de tabla o
columna inexistente; el resto de la app sigue funcionando. Sin datos de
ejemplo: solo estructura.

## Desarrollo

```bash
cp .env.example .env   # ya trae la URL y la clave pública del proyecto
npm install
npm run dev            # http://localhost:5173
npm test               # Vitest
npm run build          # tsc + vite build
npm run lint           # ESLint
```
