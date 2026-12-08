-- MIS FINANZAS | Migración 0003: historial de importaciones
--
-- Cómo aplicar: en el panel de Supabase abre el Editor SQL, crea una consulta
-- nueva, pega todo este archivo y pulsa Run. No borra ningún dato existente:
-- solo crea una tabla nueva en el mismo proyecto del POS. Aplicar DESPUÉS de
-- la 0002.
--
-- Qué hace:
-- 1. `finance_import_batches`: un renglón por cada importación (CSV o QIF)
--    que el usuario completa: nombre del archivo, cuándo se importó, cuántas
--    filas traía el archivo, cuántas se importaron como movimientos, cuántas
--    se omitieron por ser posibles duplicados y cuántas tuvieron errores.
--    No guarda el contenido del archivo, solo el resumen del lote.
-- 2. RLS: cada usuario solo ve y toca sus propios lotes
--    (`auth.uid() = user_id`).
--
-- Sin datos de ejemplo: esta migración solo crea estructura, ningún INSERT.
-- Sin funciones ni triggers.
--
-- PENDIENTE de aplicar (2026-12-07): al aplicar, verificar que exista la
-- tabla y su política (por REST: 42501 = existe con RLS, sin permiso anon;
-- 404 PGRST205 = la tabla no existe).

create table if not exists public.finance_import_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  filename text not null,
  imported_at timestamptz not null default now(),
  rows_total int not null default 0,
  imported_count int not null default 0,
  skipped_duplicates int not null default 0,
  errors_count int not null default 0,
  constraint finance_import_batches_filename_check check (length(filename) between 1 and 200),
  constraint finance_import_batches_rows_total_check check (rows_total >= 0),
  constraint finance_import_batches_imported_count_check check (imported_count >= 0),
  constraint finance_import_batches_skipped_duplicates_check check (skipped_duplicates >= 0),
  constraint finance_import_batches_errors_count_check check (errors_count >= 0)
);

alter table public.finance_import_batches enable row level security;

revoke all on table public.finance_import_batches from public, anon;
grant select, insert, update, delete on table public.finance_import_batches to authenticated;

drop policy if exists finance_import_batches_own on public.finance_import_batches;
create policy finance_import_batches_own on public.finance_import_batches
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create index if not exists finance_import_batches_user_date_idx
  on public.finance_import_batches (user_id, imported_at desc);
