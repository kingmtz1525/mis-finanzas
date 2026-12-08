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
recurrentes). Todo con RLS de un solo usuario. **Pendiente de aplicar**
(ver `supabase/MIGRACIONES.md`): sin ella, los objetivos y el PIN dan
error de tabla inexistente; la app sigue funcionando sin ellos.

## Desarrollo

```bash
cp .env.example .env   # ya trae la URL y la clave pública del proyecto
npm install
npm run dev            # http://localhost:5173
npm test               # Vitest
npm run build          # tsc + vite build
npm run lint           # ESLint
```
