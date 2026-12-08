# Migraciones de la base de datos (MIS FINANZAS)

La app usa el **mismo proyecto de Supabase que el POS** (`modas-sophie-pos`,
ref `wjaqdcetptqtfpecgvup`): las ventas y compras del POS se leen directo de
`sales` y `purchases` para los ingresos y egresos automáticos del negocio.
Estas migraciones solo agregan las tablas propias de finanzas; no tocan
ninguna tabla del POS.

## Cómo aplicar una migración nueva

1. Entra a [Supabase](https://supabase.com) → proyecto **modas-sophie-pos** → **SQL Editor**.
2. Crea una consulta nueva, pega el archivo completo de `supabase/migrations/XXXX_*.sql` y pulsa **Run**.
3. Si dice **"Success. No rows returned"**, la migración quedó aplicada.
4. Aplica las migraciones **en orden** (0001, 0002…): cada una puede depender de la anterior.
5. Ojo: el editor de Supabase a veces inserta un paréntesis de cierre de más al pegar; si Run falla con un error de sintaxis en un `)`, revisa el texto pegado antes de concluir que el archivo está mal.

Estado (diciembre 2026):

- `0001_finance_tables.sql` — APLICADA 2026-12-05 ~20:51 CST: crea
  `finance_entries` (registros manuales de ingresos/egresos, ámbito
  personal/negocio), `finance_debts` + `finance_debt_payments` (deudas por
  pagar y por cobrar con abonos) y `finance_loans` +
  `finance_loan_payments` (préstamos otorgados y obtenidos con abonos), con
  RLS de un solo usuario (`auth.uid() = user_id`) y triggers que mantienen
  `paid` al día con la suma de los abonos. Verificado: las 5 tablas existen
  en `public` y los 2 triggers `finance_*_payments_sync` existen (REST
  confirma 42501 = existe sin permiso anon, como corresponde al revoke).
  Pendiente de verificar en la app: que un `insert` en
  `finance_debt_payments` actualice `paid` en la deuda (trigger
  `finance_debt_payments_sync`).

- `0002_accounts_transactions.sql` — APLICADA 2026-12-07 ~18:15 CST: crea 12 tablas
  de cuentas y movimientos, todas con prefijo `finance_`:
  `finance_accounts` (cuentas: efectivo, banco, ahorro, débito, crédito,
  inversión, activo, préstamo, hipoteca, deuda, por_cobrar),
  `finance_transactions` (movimientos: gasto, ingreso, transferencia entre
  cuentas, con categoría, beneficiario, estado, etiquetas y comisión de
  transferencia solo en transferencias), `finance_transaction_splits`
  (desglose de un movimiento en varias categorías),
  `finance_categories` (categorías de gasto e ingreso),
  `finance_budgets` (presupuestos por categoría o por grupo, con periodo,
  límite y umbral de alerta), `finance_credit_cards` (límite, día de corte
  y día de pago por cuenta de crédito), `finance_installments` (compras a
  meses, con o sin intereses), `finance_tags` +
  `finance_transaction_tags` (etiquetas), `finance_payees`
  (beneficiarios y comercios), `finance_recurring_rules` (movimientos
  recurrentes) y `finance_exchange_rates` (tipos de cambio en MXN).
  RLS con el mismo patrón de la 0001: cada usuario solo ve y toca sus
  propios registros (`auth.uid() = user_id`); los splits y las etiquetas
  de un movimiento solo si el movimiento es del usuario. Excepción:
  `finance_exchange_rates` no lleva `user_id` y su política es abierta
  para `authenticated` (los tipos de cambio se comparten). Sin funciones
  ni triggers: los saldos y disponibles se calculan en la app; la suma de
  los splits se valida en la app (los inserts llegan en peticiones
  separadas y un trigger por fila fallaría en los intermedios). Sin datos
  de ejemplo: la migración solo crea estructura, ningún INSERT.
  Advertencia: la tabla de categorías se llama `finance_categories` y NO
  `categories` porque ya existe una `public.categories` del POS
  (categorías de productos); usar ese nombre chocaría con ella.
  Verificación por REST: 42501 = la tabla existe con RLS (sin permiso
  anon, como corresponde al revoke); 404 PGRST205 = la tabla no existe.
  Verificado 2026-12-07: las 12 tablas devuelven 42501.

- `0003_import_batches.sql` — Aplicada 2026-12-07 (verificada por REST:
  42501): crea `finance_import_batches` (un renglón por importación
  completada: nombre del archivo, fecha, filas totales, importados,
  omitidos por duplicado y errores), con RLS de un solo usuario
  (`auth.uid() = user_id`). Sin datos de ejemplo: solo estructura.

- `0004_goals_settings.sql` — Aplicada 2026-12-07 (verificada por REST:
  42501): crea `finance_savings_goals` (objetivos de ahorro) y
  `finance_user_settings` (hash SHA-256 con sal del PIN y bloqueo por
  inactividad), y agrega `transfer_fee` a `finance_recurring_rules`,
  todo con RLS de un solo usuario (`auth.uid() = user_id`). Sin datos
  de ejemplo: solo estructura. Verificación por REST: 42501 = existe
  con RLS; 404 PGRST205 = no existe. Sin ella, objetivos y PIN dan
  error de tabla inexistente; el resto de la app sigue funcionando.

- `0005_trash_trips_household.sql` — PENDIENTE de aplicar: crea
  `finance_trips` (viajes: nombre, fechas, moneda por defecto MXN,
  presupuesto, nota, activo; RLS de un solo usuario),
  `finance_households` (hogares: nombre, dueño) y
  `finance_household_members` (miembros: hogar, usuario, correo
  invitado, rol `ver`/`editar`, estado `pendiente`/`activo`, invitado
  por; único por hogar+correo; CHECK: activo ⇒ user_id no nulo,
  pendiente ⇒ user_id nulo). Agrega `deleted_at` (papelera) y
  `trip_id` (FK a finance_trips, on delete set null) a
  `finance_transactions`, y `read_only` boolean y `dashboard_layout`
  jsonb a `finance_user_settings`. Funciones `security definer`
  (evitan recursión de RLS, revocadas de public, solo authenticated):
  `finance_is_household_member`, `finance_shares_household` y
  `finance_claim_household_invite` (solo el invitado, por su correo del
  JWT — comparación insensible a mayúsculas — puede reclamar su
  invitación). RLS: hogares y miembros solo para dueño/miembro activo
  (el invitado ve su invitación pendiente por correo); las políticas de
  `finance_accounts`, `finance_transactions` y `finance_budgets` pasan
  de owner-only a lectura para dueño o miembro activo del hogar y
  escritura solo para dueño o miembro con rol `editar` (un miembro con
  rol `ver` no puede crear/editar/eliminar; un no-miembro no ve nada);
  `finance_transaction_splits` y `finance_transaction_tags` siguen a su
  movimiento. NO se comparten en esta fase: PIN y ajustes de seguridad,
  categorías, etiquetas, beneficiarios, reglas recurrentes, tarjetas,
  objetivos, viajes ni importaciones. Sin datos de ejemplo: solo
  estructura. Verificación por REST: 42501 = existe con RLS; 404
  PGRST205 = no existe. Sin ella, Papelera, Viajes, Hogar, modo solo
  lectura y tablero personalizable dan error de tabla o columna
  inexistente; el resto de la app sigue funcionando. No toca 0001–0004
  ni las tablas del negocio.
