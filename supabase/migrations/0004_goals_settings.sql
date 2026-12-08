-- MIS FINANZAS | Migración 0004: objetivos de ahorro, ajustes de seguridad y comisión en recurrentes
--
-- Cómo aplicar: en el panel de Supabase abre el Editor SQL, crea una consulta
-- nueva, pega todo este archivo y pulsa Run. No borra ningún dato existente:
-- solo crea dos tablas nuevas y agrega una columna a una tabla existente, en
-- el mismo proyecto del POS. Aplicar DESPUÉS de la 0003.
--
-- Qué hace:
-- 1. `finance_savings_goals`: objetivos de ahorro del usuario (nombre, monto
--    objetivo, fecha objetivo y cuenta de ahorro ligada opcional). El progreso
--    se calcula EN LA APP desde los datos reales (saldo de la cuenta ligada
--    o aportes registrados como movimientos); la tabla no guarda cifras
--    sueltas de progreso.
-- 2. `finance_user_settings`: ajustes de seguridad del usuario (una fila por
--    usuario). El PIN NUNCA se guarda en texto claro: solo su hash SHA-256
--    con sal (`pin_hash`, `pin_salt`); si ambos son nulos, no hay PIN.
--    `lock_timeout_minutes` es el bloqueo por inactividad (0 = sin bloqueo).
-- 3. Columna `transfer_fee` en `finance_recurring_rules`: las transferencias
--    recurrentes ya pueden llevar comisión (antes se generaban con 0).
-- 4. RLS: cada usuario solo ve y toca sus propios registros
--    (`auth.uid() = user_id`).
--
-- Sin datos de ejemplo: esta migración solo crea estructura, ningún INSERT.
-- Sin funciones ni triggers.
--
-- PENDIENTE de aplicar (2026-12-07): al aplicar, verificar que existan las
-- 2 tablas nuevas y la columna (por REST: 42501 = existe con RLS, sin permiso
-- anon; 404 PGRST205 = la tabla no existe).

create table if not exists public.finance_savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  name text not null,
  target_amount numeric(14,2) not null,
  target_date date,
  account_id uuid references public.finance_accounts(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint finance_savings_goals_name_check check (length(name) between 1 and 80),
  constraint finance_savings_goals_target_amount_check check (target_amount > 0)
);

create table if not exists public.finance_user_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id),
  pin_hash text,
  pin_salt text,
  lock_timeout_minutes int not null default 5,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_user_settings_pin_check check (
    (pin_hash is null and pin_salt is null) or (pin_hash is not null and pin_salt is not null)
  ),
  constraint finance_user_settings_lock_timeout_check check (lock_timeout_minutes between 0 and 120)
);

-- Comisión en reglas recurrentes (pendiente de Fase 2): la columna es nueva;
-- las reglas existentes quedan con comisión 0.
alter table public.finance_recurring_rules
  add column if not exists transfer_fee numeric(14,2) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'finance_recurring_rules_transfer_fee_check') then
    alter table public.finance_recurring_rules
      add constraint finance_recurring_rules_transfer_fee_check check (transfer_fee >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'finance_recurring_rules_transfer_fee_only_check') then
    alter table public.finance_recurring_rules
      add constraint finance_recurring_rules_transfer_fee_only_check check (
        transfer_fee = 0 or type = 'transferencia'
      );
  end if;
end $$;

alter table public.finance_savings_goals enable row level security;
alter table public.finance_user_settings enable row level security;

revoke all on table public.finance_savings_goals from public, anon;
revoke all on table public.finance_user_settings from public, anon;
grant select, insert, update, delete on table public.finance_savings_goals to authenticated;
grant select, insert, update, delete on table public.finance_user_settings to authenticated;

drop policy if exists finance_savings_goals_own on public.finance_savings_goals;
create policy finance_savings_goals_own on public.finance_savings_goals
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists finance_user_settings_own on public.finance_user_settings;
create policy finance_user_settings_own on public.finance_user_settings
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create index if not exists finance_savings_goals_user_created_idx
  on public.finance_savings_goals (user_id, created_at desc);
