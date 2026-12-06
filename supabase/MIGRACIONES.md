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
