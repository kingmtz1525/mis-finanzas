-- MIS FINANZAS | Migración 0005: papelera, viajes, hogar y ajustes de tablero
--
-- Cómo aplicar: en el panel de Supabase abre el Editor SQL, crea una consulta
-- nueva, pega todo este archivo y pulsa Run. No borra ningún dato existente.
-- Aplicar DESPUÉS de la 0004.
--
-- Qué hace:
-- 1. `finance_trips`: viajes con nombre, fechas, moneda y presupuesto.
--    `finance_transactions.trip_id`: asignar un movimiento a un viaje
--    (on delete set null). Los viajes son personales: no se comparten en
--    el hogar en esta fase.
-- 2. Papelera: `finance_transactions.deleted_at`. Borrado suave: lo borrado
--    desaparece de listas, totales, informes y presupuestos (la app filtra
--    `deleted_at is null`); restaurar pone deleted_at en null y el borrado
--    definitivo sí elimina la fila (los splits caen por cascade).
-- 3. `finance_user_settings.read_only`: modo solo lectura (lo hace cumplir
--    la app; no es una regla de BD). `dashboard_layout` (jsonb): tarjetas
--    visibles y su orden en el tablero, por usuario.
-- 4. Panel familiar (fundamento con RLS real): `finance_households` y
--    `finance_household_members` (invitación por correo; el miembro reclama
--    su invitación con la función `finance_claim_household_invite`). Al
--    unirse a un hogar, las CUENTAS, MOVIMIENTOS y PRESUPUESTOS del miembro
--    se comparten con los demás miembros activos: rol 'ver' solo lee,
--    rol 'editar' también escribe. El dueño del hogar siempre puede
--    gestionarlo todo. NO se comparten: PIN ni ajustes de seguridad,
--    categorías, etiquetas, beneficiarios, recurrentes, tarjetas de crédito,
--    cuotas, objetivos, viajes ni importaciones (siguen siendo owner-only).
--    Las funciones `finance_shares_household` y `finance_is_household_member`
--    son security definer para evitar recursión de RLS en las políticas.
--
-- Sin datos de ejemplo: esta migración solo crea estructura, ningún INSERT.
--
-- PENDIENTE de aplicar (2026-12-07): al aplicar, verificar que existan las
-- tablas nuevas y las columnas (por REST: 42501 = existe con RLS, sin permiso
-- anon; 404 PGRST205 = la tabla no existe).

-- ------------------------------------------------------------ viajes ---

create table if not exists public.finance_trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  name text not null,
  start_date date not null,
  end_date date,
  currency text not null default 'MXN',
  budget_amount numeric(14,2) not null default 0,
  note text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint finance_trips_name_check check (length(name) between 1 and 80),
  constraint finance_trips_currency_check check (length(currency) = 3),
  constraint finance_trips_budget_check check (budget_amount >= 0),
  constraint finance_trips_dates_check check (end_date is null or end_date >= start_date),
  constraint finance_trips_note_check check (length(note) <= 300)
);

-- ------------------------------------------------------------ hogares ---

create table if not exists public.finance_households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint finance_households_name_check check (length(name) between 1 and 80)
);

create table if not exists public.finance_household_members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.finance_households(id) on delete cascade,
  user_id uuid references auth.users(id),
  invited_email text not null,
  role text not null default 'ver',
  status text not null default 'pendiente',
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint finance_household_members_email_check check (length(invited_email) between 3 and 200),
  constraint finance_household_members_role_check check (role in ('ver', 'editar')),
  constraint finance_household_members_status_check check (status in ('pendiente', 'activo')),
  constraint finance_household_members_user_status_check check (
    (status = 'activo' and user_id is not null) or (status = 'pendiente' and user_id is null)
  ),
  unique (household_id, invited_email)
);

-- --------------------------------------- columnas en tablas existentes ---

alter table public.finance_transactions
  add column if not exists deleted_at timestamptz;
alter table public.finance_transactions
  add column if not exists trip_id uuid references public.finance_trips(id) on delete set null;

alter table public.finance_user_settings
  add column if not exists read_only boolean not null default false;
alter table public.finance_user_settings
  add column if not exists dashboard_layout jsonb;

-- ------------------------------------------- funciones de ayuda (hogar) ---
-- Security definer para que las políticas puedan consultar la membresía
-- sin recursión de RLS. auth.uid() sigue siendo el usuario que llama.

create or replace function public.finance_is_household_member(p_household_id uuid)
returns boolean
language sql
stable
security definer
as $$
  select exists (
    select 1 from public.finance_household_members m
    where m.household_id = p_household_id
      and m.user_id = auth.uid()
      and m.status = 'activo'
  );
$$;

create or replace function public.finance_shares_household(p_owner_id uuid, p_min_role text default 'ver')
returns boolean
language sql
stable
security definer
as $$
  select p_owner_id = auth.uid()
    or exists (
      select 1
      from public.finance_household_members m1
      join public.finance_household_members m2
        on m1.household_id = m2.household_id
      where m1.user_id = auth.uid()
        and m1.status = 'activo'
        and (p_min_role = 'ver' or m1.role = 'editar')
        and m2.user_id = p_owner_id
        and m2.status = 'activo'
    );
$$;

-- Reclamar una invitación pendiente: solo quien tiene ese correo puede
-- hacerlo, y solo pone su propio user_id y status 'activo' (no puede
-- cambiarse el rol ni tocar otras invitaciones).
create or replace function public.finance_claim_household_invite(p_member_id uuid)
returns boolean
language plpgsql
security definer
as $$
declare
  v_email text := auth.jwt() ->> 'email';
begin
  update public.finance_household_members
  set user_id = auth.uid(), status = 'activo'
  where id = p_member_id
    and status = 'pendiente'
    and lower(invited_email) = lower(v_email);
  return found;
end;
$$;

revoke all on function public.finance_is_household_member(uuid) from public;
revoke all on function public.finance_shares_household(uuid, text) from public;
revoke all on function public.finance_claim_household_invite(uuid) from public;
grant execute on function public.finance_is_household_member(uuid) to authenticated;
grant execute on function public.finance_shares_household(uuid, text) to authenticated;
grant execute on function public.finance_claim_household_invite(uuid) to authenticated;

-- ------------------------------------------------------------------ RLS ---

alter table public.finance_trips enable row level security;
alter table public.finance_households enable row level security;
alter table public.finance_household_members enable row level security;

revoke all on table public.finance_trips from public, anon;
revoke all on table public.finance_households from public, anon;
revoke all on table public.finance_household_members from public, anon;
grant select, insert, update, delete on table public.finance_trips to authenticated;
grant select, insert, update, delete on table public.finance_households to authenticated;
grant select, insert, update, delete on table public.finance_household_members to authenticated;

-- Viajes: solo el dueño (no se comparten en el hogar en esta fase).
drop policy if exists finance_trips_own on public.finance_trips;
create policy finance_trips_own on public.finance_trips
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Hogares: ver si eres dueño o miembro activo; crear/gestionar solo el dueño.
drop policy if exists finance_households_select on public.finance_households;
create policy finance_households_select on public.finance_households
  for select to authenticated
  using (
    owner_id = auth.uid()
    or public.finance_is_household_member(id)
  );
drop policy if exists finance_households_insert on public.finance_households;
create policy finance_households_insert on public.finance_households
  for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists finance_households_update on public.finance_households;
create policy finance_households_update on public.finance_households
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());
drop policy if exists finance_households_delete on public.finance_households;
create policy finance_households_delete on public.finance_households
  for delete to authenticated
  using (owner_id = auth.uid());

-- Miembros: ver si eres el invitado (por correo), el dueño del hogar o un
-- miembro activo. Invitar y gestionar roles solo el dueño del hogar.
-- Reclamar una invitación se hace con la función RPC, no con UPDATE directo.
drop policy if exists finance_household_members_select on public.finance_household_members;
create policy finance_household_members_select on public.finance_household_members
  for select to authenticated
  using (
    lower(invited_email) = lower((auth.jwt() ->> 'email'))
    or exists (
      select 1 from public.finance_households h
      where h.id = finance_household_members.household_id
        and h.owner_id = auth.uid()
    )
    or public.finance_is_household_member(finance_household_members.household_id)
  );
drop policy if exists finance_household_members_insert on public.finance_household_members;
create policy finance_household_members_insert on public.finance_household_members
  for insert to authenticated
  with check (
    exists (
      select 1 from public.finance_households h
      where h.id = household_id
        and h.owner_id = auth.uid()
    )
  );
drop policy if exists finance_household_members_update on public.finance_household_members;
create policy finance_household_members_update on public.finance_household_members
  for update to authenticated
  using (
    exists (
      select 1 from public.finance_households h
      where h.id = household_id
        and h.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.finance_households h
      where h.id = household_id
        and h.owner_id = auth.uid()
    )
  );
drop policy if exists finance_household_members_delete on public.finance_household_members;
create policy finance_household_members_delete on public.finance_household_members
  for delete to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.finance_households h
      where h.id = household_id
        and h.owner_id = auth.uid()
    )
  );

-- Cuentas, movimientos y presupuestos compartidos en el hogar: leer lo
-- puede el dueño o cualquier miembro activo; escribir (crear) solo el dueño
-- de la fila; modificar/borrar el dueño o un miembro con rol 'editar'.
drop policy if exists finance_accounts_own on public.finance_accounts;
create policy finance_accounts_select on public.finance_accounts
  for select to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'ver'));
create policy finance_accounts_insert on public.finance_accounts
  for insert to authenticated
  with check (user_id = auth.uid());
create policy finance_accounts_update on public.finance_accounts
  for update to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'))
  with check (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'));
create policy finance_accounts_delete on public.finance_accounts
  for delete to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'));

drop policy if exists finance_transactions_own on public.finance_transactions;
create policy finance_transactions_select on public.finance_transactions
  for select to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'ver'));
create policy finance_transactions_insert on public.finance_transactions
  for insert to authenticated
  with check (user_id = auth.uid());
create policy finance_transactions_update on public.finance_transactions
  for update to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'))
  with check (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'));
create policy finance_transactions_delete on public.finance_transactions
  for delete to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'));

drop policy if exists finance_budgets_own on public.finance_budgets;
create policy finance_budgets_select on public.finance_budgets
  for select to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'ver'));
create policy finance_budgets_insert on public.finance_budgets
  for insert to authenticated
  with check (user_id = auth.uid());
create policy finance_budgets_update on public.finance_budgets
  for update to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'))
  with check (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'));
create policy finance_budgets_delete on public.finance_budgets
  for delete to authenticated
  using (user_id = auth.uid() or public.finance_shares_household(user_id, 'editar'));

-- Desgloses y etiquetas de movimientos: siguen a su movimiento (ver si se
-- ve el movimiento; escribir solo si se puede editar el movimiento).
drop policy if exists finance_transaction_splits_own on public.finance_transaction_splits;
create policy finance_transaction_splits_select on public.finance_transaction_splits
  for select to authenticated
  using (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_splits.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'ver'))
  ));
create policy finance_transaction_splits_insert on public.finance_transaction_splits
  for insert to authenticated
  with check (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_splits.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'editar'))
  ));
create policy finance_transaction_splits_update on public.finance_transaction_splits
  for update to authenticated
  using (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_splits.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'editar'))
  ))
  with check (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_splits.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'editar'))
  ));
create policy finance_transaction_splits_delete on public.finance_transaction_splits
  for delete to authenticated
  using (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_splits.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'editar'))
  ));

drop policy if exists finance_transaction_tags_own on public.finance_transaction_tags;
create policy finance_transaction_tags_select on public.finance_transaction_tags
  for select to authenticated
  using (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_tags.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'ver'))
  ));
create policy finance_transaction_tags_insert on public.finance_transaction_tags
  for insert to authenticated
  with check (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_tags.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'editar'))
  ));
create policy finance_transaction_tags_update on public.finance_transaction_tags
  for update to authenticated
  using (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_tags.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'editar'))
  ))
  with check (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_tags.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'editar'))
  ));
create policy finance_transaction_tags_delete on public.finance_transaction_tags
  for delete to authenticated
  using (exists (
    select 1 from public.finance_transactions t
    where t.id = finance_transaction_tags.transaction_id
      and (t.user_id = auth.uid() or public.finance_shares_household(t.user_id, 'editar'))
  ));

-- --------------------------------------------------------------- índices ---

create index if not exists finance_trips_user_idx
  on public.finance_trips (user_id);
create index if not exists finance_household_members_household_idx
  on public.finance_household_members (household_id);
create index if not exists finance_household_members_email_idx
  on public.finance_household_members (invited_email);
create index if not exists finance_transactions_trip_idx
  on public.finance_transactions (trip_id);
create index if not exists finance_transactions_deleted_idx
  on public.finance_transactions (user_id, deleted_at)
  where deleted_at is not null;
