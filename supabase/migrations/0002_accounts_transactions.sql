-- MIS FINANZAS | Migración 0002: cuentas y movimientos
--
-- Cómo aplicar: en el panel de Supabase abre el Editor SQL, crea una consulta
-- nueva, pega todo este archivo y pulsa Run. No borra ningún dato existente:
-- solo crea tablas nuevas en el mismo proyecto del POS. Aplicar DESPUÉS de
-- la 0001.
--
-- Qué hace:
-- 1. `finance_accounts`: las cuentas del usuario (efectivo, banco, ahorro,
--    débito, crédito, inversión, activo, préstamo, hipoteca, deuda,
--    por_cobrar), cada una con su saldo inicial y su moneda.
-- 2. `finance_transactions`: los movimientos (gasto, ingreso y transferencia
--    entre cuentas), con categoría, beneficiario/comercio, estado, etiquetas,
--    desglose por categorías, meses sin intereses y regla recurrente. Una
--    transferencia exige cuenta destino distinta de la origen y solo ella
--    puede llevar comisión (`transfer_fee`).
-- 3. `finance_transaction_splits`: desglose de un movimiento en varias
--    categorías. La suma de los splits debe igualar el monto del movimiento,
--    pero esa validación se hace EN LA APP, no con trigger: los inserts
--    llegan en peticiones separadas y un trigger por fila fallaría en los
--    inserts intermedios (la suma aún no estaría completa).
-- 4. `finance_categories`: categorías de gasto e ingreso del usuario. OJO:
--    se llama `finance_categories` y NO `categories` porque ya existe una
--    tabla `public.categories` del POS (categorías de productos); usar ese
--    nombre chocaría con ella.
-- 5. `finance_budgets`: presupuestos por categoría o por grupo, con periodo,
--    límite y umbral de alerta. Exactamente una de categoría o grupo.
-- 6. `finance_credit_cards`: datos de cada tarjeta de crédito (límite, día
--    de corte y día de pago), una fila por cuenta de tipo crédito.
-- 7. `finance_installments`: compras a meses (con o sin intereses) ligadas
--    a un movimiento.
-- 8. `finance_tags` y `finance_transaction_tags`: etiquetas y su relación
--    con los movimientos.
-- 9. `finance_payees`: beneficiarios y comercios frecuentes.
-- 10. `finance_recurring_rules`: reglas de movimientos recurrentes
--     (diario, semanal, quincenal, mensual, anual).
-- 11. `finance_exchange_rates`: tipos de cambio (pesos MXN por 1 unidad de
--     la moneda), compartidos entre usuarios: es la única tabla sin
--     `user_id` y con política abierta para `authenticated`.
-- 12. RLS: cada usuario solo ve y toca sus propios registros
--     (`auth.uid() = user_id`); los splits y las etiquetas de un movimiento
--     solo si el movimiento es del usuario. Es una app de un solo usuario
--     (el dueño), así que no hay roles ni sucursales aquí.
--
-- Sin datos de ejemplo: esta migración solo crea estructura, ningún INSERT.
-- Sin funciones ni triggers: los saldos y disponibles se calculan en la app.
--
-- PENDIENTE de aplicar (2026-12-07): al aplicar, verificar que existan las
-- 12 tablas y sus políticas (por REST: 42501 = existe con RLS, sin permiso
-- anon; 404 PGRST205 = la tabla no existe).

create table if not exists public.finance_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  type text not null,
  name text not null,
  currency text not null default 'MXN',
  initial_balance numeric(14,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint finance_accounts_type_check check (type in ('efectivo', 'banco', 'ahorro', 'debito', 'credito', 'inversion', 'activo', 'prestamo', 'hipoteca', 'deuda', 'por_cobrar')),
  constraint finance_accounts_name_check check (length(name) between 1 and 80),
  constraint finance_accounts_currency_check check (length(currency) = 3)
);

create table if not exists public.finance_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  name text not null,
  group_name text not null default '',
  kind text not null,
  icon text not null default '',
  color text not null default '#166534',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint finance_categories_name_check check (length(name) between 1 and 60),
  constraint finance_categories_group_name_check check (length(group_name) <= 60),
  constraint finance_categories_kind_check check (kind in ('gasto', 'ingreso')),
  constraint finance_categories_icon_check check (length(icon) <= 40),
  constraint finance_categories_color_check check (length(color) <= 12)
);

create table if not exists public.finance_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  name text not null,
  color text not null default '#166534',
  constraint finance_tags_name_check check (length(name) between 1 and 40),
  constraint finance_tags_color_check check (length(color) <= 12)
);

create table if not exists public.finance_payees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  name text not null,
  kind text not null default 'comercio',
  constraint finance_payees_name_check check (length(name) between 1 and 80),
  constraint finance_payees_kind_check check (kind in ('beneficiario', 'comercio'))
);

create table if not exists public.finance_exchange_rates (
  id uuid primary key default gen_random_uuid(),
  currency text not null,
  rate numeric(14,6) not null,
  rate_date date not null default CURRENT_DATE,
  source text not null default 'manual',
  constraint finance_exchange_rates_currency_check check (length(currency) = 3 and currency <> 'MXN'),
  constraint finance_exchange_rates_rate_check check (rate > 0),
  constraint finance_exchange_rates_source_check check (length(source) <= 60)
);

create table if not exists public.finance_recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  name text not null,
  type text not null,
  account_id uuid not null references public.finance_accounts(id) on delete restrict,
  dest_account_id uuid references public.finance_accounts(id) on delete restrict,
  amount numeric(14,2) not null,
  category_id uuid references public.finance_categories(id) on delete set null,
  payee_id uuid references public.finance_payees(id) on delete set null,
  frequency text not null,
  interval int not null default 1,
  next_date date not null,
  end_date date,
  is_active boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint finance_recurring_rules_name_check check (length(name) between 1 and 80),
  constraint finance_recurring_rules_type_check check (type in ('gasto', 'ingreso', 'transferencia')),
  constraint finance_recurring_rules_amount_check check (amount > 0),
  constraint finance_recurring_rules_frequency_check check (frequency in ('diario', 'semanal', 'quincenal', 'mensual', 'anual')),
  constraint finance_recurring_rules_interval_check check (interval >= 1),
  constraint finance_recurring_rules_note_check check (length(note) <= 300),
  constraint finance_recurring_rules_transfer_dest_check check (
    (type = 'transferencia' and dest_account_id is not null and dest_account_id <> account_id)
    or (type <> 'transferencia' and dest_account_id is null)
  )
);

create table if not exists public.finance_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  type text not null,
  account_id uuid not null references public.finance_accounts(id) on delete restrict,
  dest_account_id uuid references public.finance_accounts(id) on delete restrict,
  amount numeric(14,2) not null,
  currency text not null default 'MXN',
  exchange_rate numeric(14,6),
  occurred_at timestamptz not null default now(),
  category_id uuid references public.finance_categories(id) on delete set null,
  note text not null default '',
  payee_id uuid references public.finance_payees(id) on delete set null,
  status text not null default 'confirmado',
  attachment_ref text,
  is_recurring boolean not null default false,
  recurring_rule_id uuid references public.finance_recurring_rules(id) on delete set null,
  transfer_fee numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  constraint finance_transactions_type_check check (type in ('gasto', 'ingreso', 'transferencia')),
  constraint finance_transactions_amount_check check (amount > 0),
  constraint finance_transactions_currency_check check (length(currency) = 3),
  constraint finance_transactions_exchange_rate_check check (exchange_rate is null or exchange_rate > 0),
  constraint finance_transactions_note_check check (length(note) <= 300),
  constraint finance_transactions_status_check check (status in ('pendiente', 'confirmado', 'conciliado')),
  constraint finance_transactions_attachment_ref_check check (attachment_ref is null or length(attachment_ref) <= 300),
  constraint finance_transactions_transfer_fee_check check (transfer_fee >= 0),
  constraint finance_transactions_transfer_dest_check check (
    (type = 'transferencia' and dest_account_id is not null and dest_account_id <> account_id)
    or (type <> 'transferencia' and dest_account_id is null)
  ),
  constraint finance_transactions_transfer_fee_only_check check (
    transfer_fee = 0 or type = 'transferencia'
  )
);

-- La suma de los splits debe igualar el monto del movimiento, pero esa
-- validación se hace EN LA APP, no con trigger: los inserts llegan en
-- peticiones separadas y un trigger por fila fallaría en los inserts
-- intermedios (la suma aún no estaría completa).
create table if not exists public.finance_transaction_splits (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.finance_transactions(id) on delete cascade,
  category_id uuid not null references public.finance_categories(id) on delete restrict,
  amount numeric(14,2) not null,
  constraint finance_transaction_splits_amount_check check (amount > 0)
);

create table if not exists public.finance_transaction_tags (
  transaction_id uuid not null references public.finance_transactions(id) on delete cascade,
  tag_id uuid not null references public.finance_tags(id) on delete cascade,
  primary key (transaction_id, tag_id)
);

create table if not exists public.finance_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  category_id uuid references public.finance_categories(id) on delete cascade,
  group_name text,
  period text not null,
  limit_amount numeric(14,2) not null,
  alert_threshold numeric(5,2) not null default 80,
  custom_start date,
  custom_end date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint finance_budgets_group_name_check check (group_name is null or length(group_name) <= 60),
  constraint finance_budgets_period_check check (period in ('diario', 'semanal', 'mensual', 'trimestral', 'anual', 'personalizado')),
  constraint finance_budgets_limit_amount_check check (limit_amount > 0),
  constraint finance_budgets_alert_threshold_check check (alert_threshold between 0 and 100),
  constraint finance_budgets_scope_xor_check check (
    (category_id is null) <> (group_name is null)
  ),
  constraint finance_budgets_custom_period_check check (
    period <> 'personalizado'
    or (custom_start is not null and custom_end is not null and custom_end >= custom_start)
  )
);

create table if not exists public.finance_credit_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  account_id uuid not null unique references public.finance_accounts(id) on delete cascade,
  credit_limit numeric(14,2) not null,
  closing_day int not null,
  payment_due_day int not null,
  billing_cycle text not null default 'mensual',
  created_at timestamptz not null default now(),
  constraint finance_credit_cards_credit_limit_check check (credit_limit > 0),
  constraint finance_credit_cards_closing_day_check check (closing_day between 1 and 31),
  constraint finance_credit_cards_payment_due_day_check check (payment_due_day between 1 and 31),
  constraint finance_credit_cards_billing_cycle_check check (length(billing_cycle) <= 40)
);

create table if not exists public.finance_installments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  transaction_id uuid not null references public.finance_transactions(id) on delete cascade,
  months_total int not null,
  months_paid int not null default 0,
  monthly_amount numeric(14,2) not null,
  interest_rate numeric(6,4) not null default 0,
  start_date date not null,
  constraint finance_installments_months_total_check check (months_total >= 1),
  constraint finance_installments_months_paid_check check (months_paid >= 0),
  constraint finance_installments_monthly_amount_check check (monthly_amount > 0),
  constraint finance_installments_interest_rate_check check (interest_rate >= 0),
  constraint finance_installments_months_paid_total_check check (months_paid <= months_total)
);

alter table public.finance_accounts enable row level security;
alter table public.finance_transactions enable row level security;
alter table public.finance_transaction_splits enable row level security;
alter table public.finance_categories enable row level security;
alter table public.finance_budgets enable row level security;
alter table public.finance_credit_cards enable row level security;
alter table public.finance_installments enable row level security;
alter table public.finance_tags enable row level security;
alter table public.finance_transaction_tags enable row level security;
alter table public.finance_payees enable row level security;
alter table public.finance_recurring_rules enable row level security;
alter table public.finance_exchange_rates enable row level security;

revoke all on table public.finance_accounts from public, anon;
revoke all on table public.finance_transactions from public, anon;
revoke all on table public.finance_transaction_splits from public, anon;
revoke all on table public.finance_categories from public, anon;
revoke all on table public.finance_budgets from public, anon;
revoke all on table public.finance_credit_cards from public, anon;
revoke all on table public.finance_installments from public, anon;
revoke all on table public.finance_tags from public, anon;
revoke all on table public.finance_transaction_tags from public, anon;
revoke all on table public.finance_payees from public, anon;
revoke all on table public.finance_recurring_rules from public, anon;
revoke all on table public.finance_exchange_rates from public, anon;
grant select, insert, update, delete on table public.finance_accounts to authenticated;
grant select, insert, update, delete on table public.finance_transactions to authenticated;
grant select, insert, update, delete on table public.finance_transaction_splits to authenticated;
grant select, insert, update, delete on table public.finance_categories to authenticated;
grant select, insert, update, delete on table public.finance_budgets to authenticated;
grant select, insert, update, delete on table public.finance_credit_cards to authenticated;
grant select, insert, update, delete on table public.finance_installments to authenticated;
grant select, insert, update, delete on table public.finance_tags to authenticated;
grant select, insert, update, delete on table public.finance_transaction_tags to authenticated;
grant select, insert, update, delete on table public.finance_payees to authenticated;
grant select, insert, update, delete on table public.finance_recurring_rules to authenticated;
grant select, insert, update, delete on table public.finance_exchange_rates to authenticated;

drop policy if exists finance_accounts_own on public.finance_accounts;
create policy finance_accounts_own on public.finance_accounts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_transactions_own on public.finance_transactions;
create policy finance_transactions_own on public.finance_transactions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_transaction_splits_own on public.finance_transaction_splits;
create policy finance_transaction_splits_own on public.finance_transaction_splits
  for all to authenticated
  using (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_splits.transaction_id and t.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_splits.transaction_id and t.user_id = auth.uid()
  ));

drop policy if exists finance_categories_own on public.finance_categories;
create policy finance_categories_own on public.finance_categories
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_budgets_own on public.finance_budgets;
create policy finance_budgets_own on public.finance_budgets
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_credit_cards_own on public.finance_credit_cards;
create policy finance_credit_cards_own on public.finance_credit_cards
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_installments_own on public.finance_installments;
create policy finance_installments_own on public.finance_installments
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_tags_own on public.finance_tags;
create policy finance_tags_own on public.finance_tags
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_transaction_tags_own on public.finance_transaction_tags;
create policy finance_transaction_tags_own on public.finance_transaction_tags
  for all to authenticated
  using (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_tags.transaction_id and t.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_tags.transaction_id and t.user_id = auth.uid()
  ));

drop policy if exists finance_payees_own on public.finance_payees;
create policy finance_payees_own on public.finance_payees
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_recurring_rules_own on public.finance_recurring_rules;
create policy finance_recurring_rules_own on public.finance_recurring_rules
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Los tipos de cambio se comparten entre usuarios: no llevan `user_id`
-- y la política es abierta para `authenticated`.
drop policy if exists finance_exchange_rates_shared on public.finance_exchange_rates;
create policy finance_exchange_rates_shared on public.finance_exchange_rates
  for all to authenticated
  using (true)
  with check (true);

create unique index if not exists finance_categories_user_kind_name_idx
  on public.finance_categories (user_id, kind, lower(name));
create unique index if not exists finance_tags_user_name_idx
  on public.finance_tags (user_id, lower(name));
create unique index if not exists finance_payees_user_name_idx
  on public.finance_payees (user_id, lower(name));
create unique index if not exists finance_exchange_rates_currency_date_idx
  on public.finance_exchange_rates (currency, rate_date);

create index if not exists finance_transactions_user_date_idx
  on public.finance_transactions (user_id, occurred_at desc);
create index if not exists finance_transactions_user_account_idx
  on public.finance_transactions (user_id, account_id);
create index if not exists finance_transactions_user_category_idx
  on public.finance_transactions (user_id, category_id);
create index if not exists finance_transactions_user_status_idx
  on public.finance_transactions (user_id, status);
create index if not exists finance_accounts_user_type_idx
  on public.finance_accounts (user_id, type);
create index if not exists finance_budgets_user_category_idx
  on public.finance_budgets (user_id, category_id);
create index if not exists finance_credit_cards_user_idx
  on public.finance_credit_cards (user_id);
create index if not exists finance_installments_user_transaction_idx
  on public.finance_installments (user_id, transaction_id);
create index if not exists finance_recurring_rules_user_next_idx
  on public.finance_recurring_rules (user_id, next_date);
create index if not exists finance_exchange_rates_currency_date_desc_idx
  on public.finance_exchange_rates (currency, rate_date desc);
