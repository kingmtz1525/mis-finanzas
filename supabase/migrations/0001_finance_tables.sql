-- MIS FINANZAS | Migración 0001: tablas de control financiero
--
-- Cómo aplicar: en el panel de Supabase abre el Editor SQL, crea una consulta
-- nueva, pega todo este archivo y pulsa Run. No borra ningún dato existente:
-- solo crea tablas nuevas en el mismo proyecto del POS.
--
-- Qué hace:
-- 1. `finance_entries`: registros manuales de ingresos y egresos, con ámbito
--    ('personal' o 'negocio'). Lo automático del negocio NO va aquí: las
--    ventas y compras del POS se leen directo de `sales` y `purchases`.
-- 2. `finance_debts` y `finance_debt_payments`: deudas por pagar y por
--    cobrar, con sus abonos. `finance_loans` y `finance_loan_payments`:
--    préstamos otorgados y obtenidos, con sus abonos. Un trigger mantiene
--    `paid` al día con la suma de los abonos; la deuda o préstamo queda
--    saldado cuando `paid >= total`.
-- 3. RLS: cada usuario solo ve y toca sus propios registros
--    (`auth.uid() = user_id`); los abonos solo si la deuda o el préstamo es
--    del usuario. Es una app de un solo usuario (el dueño), así que no hay
--    roles ni sucursales aquí.
--
-- PENDIENTE de aplicar (2026-12-05): al aplicar, verificar que existan las
-- 5 tablas y sus políticas, y que un `insert` en `finance_debt_payments`
-- actualice `paid` en la deuda (trigger `finance_debt_payments_sync`).

create table if not exists public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  scope text not null,
  kind text not null,
  amount numeric(12,2) not null,
  category text not null default '',
  note text not null default '',
  entry_date date not null default CURRENT_DATE,
  created_at timestamptz not null default now(),
  constraint finance_entries_scope_check check (scope in ('personal', 'negocio')),
  constraint finance_entries_kind_check check (kind in ('ingreso', 'egreso')),
  constraint finance_entries_amount_check check (amount > 0),
  constraint finance_entries_category_check check (length(category) <= 60),
  constraint finance_entries_note_check check (length(note) <= 300)
);

create table if not exists public.finance_debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  direction text not null,
  person text not null,
  total numeric(12,2) not null,
  paid numeric(12,2) not null default 0,
  due_date date,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint finance_debts_direction_check check (direction in ('por_pagar', 'por_cobrar')),
  constraint finance_debts_person_check check (length(person) between 1 and 80),
  constraint finance_debts_total_check check (total > 0),
  constraint finance_debts_paid_check check (paid >= 0 and paid <= total),
  constraint finance_debts_note_check check (length(note) <= 300)
);

create table if not exists public.finance_debt_payments (
  id uuid primary key default gen_random_uuid(),
  debt_id uuid not null references public.finance_debts(id) on delete cascade,
  amount numeric(12,2) not null,
  paid_at timestamptz not null default now(),
  note text not null default '',
  constraint finance_debt_payments_amount_check check (amount > 0),
  constraint finance_debt_payments_note_check check (length(note) <= 300)
);

create table if not exists public.finance_loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  direction text not null,
  person text not null,
  total numeric(12,2) not null,
  paid numeric(12,2) not null default 0,
  due_date date,
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint finance_loans_direction_check check (direction in ('otorgado', 'obtenido')),
  constraint finance_loans_person_check check (length(person) between 1 and 80),
  constraint finance_loans_total_check check (total > 0),
  constraint finance_loans_paid_check check (paid >= 0 and paid <= total),
  constraint finance_loans_note_check check (length(note) <= 300)
);

create table if not exists public.finance_loan_payments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.finance_loans(id) on delete cascade,
  amount numeric(12,2) not null,
  paid_at timestamptz not null default now(),
  note text not null default '',
  constraint finance_loan_payments_amount_check check (amount > 0),
  constraint finance_loan_payments_note_check check (length(note) <= 300)
);

-- Los abonos mantienen `paid` al día: la app solo inserta el abono y el
-- trigger recalcula la suma, así `paid` nunca se desfasa de los abonos.
create or replace function private.sync_finance_debt_paid()
returns trigger language plpgsql as $$
declare
  v_debt uuid := case when TG_OP = 'DELETE' then old.debt_id else new.debt_id end;
begin
  update public.finance_debts d
     set paid = (select coalesce(sum(p.amount), 0)
                   from public.finance_debt_payments p
                  where p.debt_id = v_debt)
   where d.id = v_debt;
  return case when TG_OP = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists finance_debt_payments_sync on public.finance_debt_payments;
create trigger finance_debt_payments_sync
  after insert or update or delete on public.finance_debt_payments
  for each row execute function private.sync_finance_debt_paid();

create or replace function private.sync_finance_loan_paid()
returns trigger language plpgsql as $$
declare
  v_loan uuid := case when TG_OP = 'DELETE' then old.loan_id else new.loan_id end;
begin
  update public.finance_loans l
     set paid = (select coalesce(sum(p.amount), 0)
                   from public.finance_loan_payments p
                  where p.loan_id = v_loan)
   where l.id = v_loan;
  return case when TG_OP = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists finance_loan_payments_sync on public.finance_loan_payments;
create trigger finance_loan_payments_sync
  after insert or update or delete on public.finance_loan_payments
  for each row execute function private.sync_finance_loan_paid();

alter table public.finance_entries enable row level security;
alter table public.finance_debts enable row level security;
alter table public.finance_debt_payments enable row level security;
alter table public.finance_loans enable row level security;
alter table public.finance_loan_payments enable row level security;

revoke all on table public.finance_entries from public, anon;
revoke all on table public.finance_debts from public, anon;
revoke all on table public.finance_debt_payments from public, anon;
revoke all on table public.finance_loans from public, anon;
revoke all on table public.finance_loan_payments from public, anon;
grant select, insert, update, delete on table public.finance_entries to authenticated;
grant select, insert, update, delete on table public.finance_debts to authenticated;
grant select, insert, delete on table public.finance_debt_payments to authenticated;
grant select, insert, update, delete on table public.finance_loans to authenticated;
grant select, insert, delete on table public.finance_loan_payments to authenticated;

drop policy if exists finance_entries_own on public.finance_entries;
create policy finance_entries_own on public.finance_entries
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_debts_own on public.finance_debts;
create policy finance_debts_own on public.finance_debts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_debt_payments_own on public.finance_debt_payments;
create policy finance_debt_payments_own on public.finance_debt_payments
  for all to authenticated
  using (exists (
    select 1 from public.finance_debts d
    where d.id = finance_debt_payments.debt_id and d.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.finance_debts d
    where d.id = finance_debt_payments.debt_id and d.user_id = auth.uid()
  ));

drop policy if exists finance_loans_own on public.finance_loans;
create policy finance_loans_own on public.finance_loans
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_loan_payments_own on public.finance_loan_payments;
create policy finance_loan_payments_own on public.finance_loan_payments
  for all to authenticated
  using (exists (
    select 1 from public.finance_loans l
    where l.id = finance_loan_payments.loan_id and l.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.finance_loans l
    where l.id = finance_loan_payments.loan_id and l.user_id = auth.uid()
  ));

create index if not exists finance_entries_user_date_idx
  on public.finance_entries (user_id, entry_date desc);
create index if not exists finance_entries_user_scope_kind_idx
  on public.finance_entries (user_id, scope, kind);
create index if not exists finance_debts_user_direction_idx
  on public.finance_debts (user_id, direction);
create index if not exists finance_debts_user_due_idx
  on public.finance_debts (user_id, due_date);
create index if not exists finance_debt_payments_debt_idx
  on public.finance_debt_payments (debt_id);
create index if not exists finance_loans_user_direction_idx
  on public.finance_loans (user_id, direction);
create index if not exists finance_loans_user_due_idx
  on public.finance_loans (user_id, due_date);
create index if not exists finance_loan_payments_loan_idx
  on public.finance_loan_payments (loan_id);
