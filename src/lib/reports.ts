// Informes de MIS FINANZAS (Fase 2): funciones puras que calculan informes a
// partir de los datos que se le pasan. Sin Supabase aquí, para poder probarse
// sin base de datos.
//
// REGLAS (las mismas de finance2.ts):
// - Solo los movimientos 'confirmado' y 'conciliado' cuentan; los 'pendiente' no.
// - Las TRANSFERENCIAS entre cuentas propias NUNCA cuentan como ingreso ni
//   gasto (ni en totales, ni en gráficas, ni en presupuestos). La COMISIÓN de
//   una transferencia sí es un gasto.
// - Un gasto/ingreso con splits reparte su monto entre las categorías de los
//   splits; el monto total se cuenta una sola vez.
// - Todo se expresa en MXN. Si un movimiento está en otra moneda, su monto se
//   convierte con su exchange_rate histórico (pesos por unidad de la moneda
//   del movimiento). Sin tipo de cambio, el monto se toma tal cual.
// - Precisión decimal: todos los montos se redondean a centavos con round2.
import { round2 } from './money'
import {
  budgetSpent,
  isLiability,
  shortMonthLabel,
  type Account,
  type Budget,
  type Category,
  type CreditCard,
  type Payee,
  type Tag,
  type Tx,
  type TxSplit,
} from './finance2'

/** Relación movimiento ↔ etiqueta (tabla finance_transaction_tags). */
export interface TxTag {
  transaction_id: string
  tag_id: string
}

/** Paquete de datos que necesita un informe completo. */
export interface ReportInput {
  accounts: Account[]
  txs: Tx[]
  splits: TxSplit[]
  categories: Category[]
  budgets: Budget[]
  cards: CreditCard[]
  tags: Tag[]
  payees: Payee[]
  txTags: TxTag[]
}

export interface CategoryRow {
  categoryId: string | null
  name: string
  groupName: string
  color: string
  total: number
  count: number
  percent: number
}

export interface CashFlowPoint {
  year: number
  month: number
  label: string
  ingresos: number
  gastos: number
  balance: number
}

export interface NetWorthPoint {
  year: number
  month: number
  label: string
  activos: number
  pasivos: number
  neto: number
}

export interface BalanceSheet {
  activos: number
  pasivos: number
  neto: number
  accounts: { account: Account; balance: number }[]
}

export interface BudgetRow {
  budget: Budget
  label: string
  limit: number
  spent: number
  percent: number
  remaining: number
  alert: boolean
}

export interface PeriodTotals {
  ingresos: number
  gastos: number
  balance: number
}

export interface PeriodComparison {
  a: PeriodTotals
  b: PeriodTotals
  deltaIngresos: number
  deltaGastos: number
  deltaBalance: number
  pctIngresos: number | null
  pctGastos: number | null
}

export interface YearTotals extends PeriodTotals {
  year: number
}

export interface AccountRow {
  account: Account
  saldoInicial: number
  ingresos: number
  gastos: number
  transferenciasEntrada: number
  transferenciasSalida: number
  comisiones: number
  saldoFinal: number
}

export interface TagRow {
  tag: Tag
  gastos: number
  ingresos: number
  count: number
}

export interface PayeeRow {
  payeeId: string | null
  name: string
  gastos: number
  ingresos: number
  count: number
}

// ------------------------------------------------------------ utilidades ---

/** Convierte un monto a MXN con el tipo de cambio histórico del movimiento. */
export function toMxn(tx: Tx, amount: number): number {
  const rate = tx.exchange_rate
  if (!rate || rate <= 0) return round2(amount)
  if ((tx.currency ?? 'MXN').toUpperCase() === 'MXN') return round2(amount)
  return round2(Number(amount) * Number(rate))
}

/** Efecto de un movimiento sobre el saldo de UNA cuenta, en MXN. Espejo de
 *  txEffectOnAccount de finance2.ts, con conversión de moneda. */
export function txEffectMxn(tx: Tx, account: Account): number {
  if (tx.status === 'pendiente') return 0
  const liability = isLiability(account.type)
  const amount = toMxn(tx, Number(tx.amount))
  const fee = toMxn(tx, Number(tx.transfer_fee ?? 0))
  if (tx.type === 'transferencia') {
    if (tx.account_id === account.id) {
      return round2(liability ? amount + fee : -(amount + fee))
    }
    if (tx.dest_account_id === account.id) {
      return round2(liability ? -amount : amount)
    }
    return 0
  }
  if (tx.account_id !== account.id) return 0
  if (tx.type === 'gasto') return round2(liability ? amount : -amount)
  return round2(liability ? -amount : amount) // ingreso
}

/** Saldo de una cuenta en MXN con los movimientos hasta `upTo` (excluido).
 *  Sin `upTo`, con todos los movimientos confirmados/conciliados. */
export function balanceAtMxn(account: Account, txs: Tx[], upTo?: Date): number {
  let balance = Number(account.initial_balance)
  for (const tx of txs) {
    if (upTo && new Date(tx.occurred_at) >= upTo) continue
    balance += txEffectMxn(tx, account)
  }
  return round2(balance)
}

function inRange(iso: string, from: Date, to: Date): boolean {
  const d = new Date(iso)
  return d >= from && d < to
}

/** Primer día del mes siguiente a (year, month): límite superior de un rango. */
export function monthEnd(year: number, month: number): Date {
  return new Date(year, month + 1, 1)
}

export function monthStart(year: number, month: number): Date {
  return new Date(year, month, 1)
}

function splitsByTxMap(splits: TxSplit[]): Map<string, TxSplit[]> {
  const map = new Map<string, TxSplit[]>()
  for (const s of splits) {
    const list = map.get(s.transaction_id) ?? []
    list.push(s)
    map.set(s.transaction_id, list)
  }
  return map
}

/**
 * Montos de un movimiento repartidos por categoría (en MXN). Con splits, el
 * monto se reparte entre sus categorías; sin splits, va a la categoría del
 * movimiento. La comisión de una transferencia se atribuye como gasto a la
 * categoría del movimiento (o a "Sin categoría").
 */
export function txCategoryAmounts(
  tx: Tx,
  splitsByTx: Map<string, TxSplit[]>,
): { categoryId: string | null; amount: number; kind: 'gasto' | 'ingreso' }[] {
  if (tx.type === 'transferencia') {
    const fee = Number(tx.transfer_fee ?? 0)
    if (fee <= 0) return []
    return [{ categoryId: tx.category_id, amount: toMxn(tx, fee), kind: 'gasto' }]
  }
  const kind = tx.type === 'ingreso' ? 'ingreso' : 'gasto'
  const txSplits = splitsByTx.get(tx.id)
  if (txSplits && txSplits.length > 0) {
    return txSplits.map((s) => ({
      categoryId: s.category_id,
      amount: toMxn(tx, Number(s.amount)),
      kind,
    }))
  }
  return [{ categoryId: tx.category_id, amount: toMxn(tx, Number(tx.amount)), kind }]
}

function buildCategoryRows(
  txs: Tx[],
  splits: TxSplit[],
  categories: Category[],
  kind: 'gasto' | 'ingreso',
  from: Date,
  to: Date,
): CategoryRow[] {
  const splitsByTx = splitsByTxMap(splits)
  const catById = new Map(categories.map((c) => [c.id, c]))
  const acc = new Map<string | null, { total: number; count: number }>()
  for (const tx of txs) {
    if (tx.status === 'pendiente') continue
    if (tx.type === 'transferencia' && kind === 'ingreso') continue
    if (!inRange(tx.occurred_at, from, to)) continue
    for (const part of txCategoryAmounts(tx, splitsByTx)) {
      if (part.kind !== kind) continue
      const row = acc.get(part.categoryId) ?? { total: 0, count: 0 }
      row.total = round2(row.total + part.amount)
      row.count += 1
      acc.set(part.categoryId, row)
    }
  }
  const grand = [...acc.values()].reduce((s, r) => s + r.total, 0)
  const rows: CategoryRow[] = []
  for (const [categoryId, { total, count }] of acc) {
    const cat = categoryId ? catById.get(categoryId) : undefined
    rows.push({
      categoryId,
      name: cat?.name ?? 'Sin categoría',
      groupName: cat?.group_name ?? '',
      color: cat?.color ?? '#6b7280',
      total: round2(total),
      count,
      percent: grand > 0 ? round2((total / grand) * 100) : 0,
    })
  }
  return rows.sort((a, b) => b.total - a.total)
}

// ------------------------------------------------------- gastos e ingresos ---

/** Gastos por categoría en un rango, en MXN, con % sobre el total de gastos. */
export function expensesByCategory(
  txs: Tx[],
  splits: TxSplit[],
  categories: Category[],
  from: Date,
  to: Date,
): CategoryRow[] {
  return buildCategoryRows(txs, splits, categories, 'gasto', from, to)
}

/** Ingresos por categoría en un rango, en MXN, con % sobre el total de ingresos. */
export function incomeByCategory(
  txs: Tx[],
  splits: TxSplit[],
  categories: Category[],
  from: Date,
  to: Date,
): CategoryRow[] {
  return buildCategoryRows(txs, splits, categories, 'ingreso', from, to)
}

/** Totales de ingresos y gastos de un rango, en MXN. */
export function periodTotals(txs: Tx[], from: Date, to: Date): PeriodTotals {
  let ingresos = 0
  let gastos = 0
  for (const tx of txs) {
    if (tx.status === 'pendiente') continue
    if (!inRange(tx.occurred_at, from, to)) continue
    if (tx.type === 'ingreso') ingresos += toMxn(tx, Number(tx.amount))
    else if (tx.type === 'gasto') gastos += toMxn(tx, Number(tx.amount))
    else gastos += toMxn(tx, Number(tx.transfer_fee ?? 0))
  }
  ingresos = round2(ingresos)
  gastos = round2(gastos)
  return { ingresos, gastos, balance: round2(ingresos - gastos) }
}

// --------------------------------------------------------- flujo de efectivo ---

/**
 * Flujo de efectivo mensual: serie de N meses terminando en el mes de `ref`
 * (incluido). Las transferencias no cuentan; solo su comisión como gasto.
 */
export function cashFlowSeries(txs: Tx[], months: number, ref = new Date()): CashFlowPoint[] {
  const out: CashFlowPoint[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1)
    const t = periodTotals(txs, monthStart(d.getFullYear(), d.getMonth()), monthEnd(d.getFullYear(), d.getMonth()))
    out.push({
      year: d.getFullYear(),
      month: d.getMonth(),
      label: shortMonthLabel(d),
      ingresos: t.ingresos,
      gastos: t.gastos,
      balance: t.balance,
    })
  }
  return out
}

// ------------------------------------------------- balance y patrimonio neto ---

/** Balance general personal (activos, pasivos, patrimonio) con los
 *  movimientos hasta `upTo` (excluido). Sin `upTo`, con todos. */
export function balanceSheet(accounts: Account[], txs: Tx[], upTo?: Date): BalanceSheet {
  let activos = 0
  let pasivos = 0
  const rows: { account: Account; balance: number }[] = []
  for (const a of accounts) {
    if (!a.is_active) continue
    const balance = balanceAtMxn(a, txs, upTo)
    rows.push({ account: a, balance })
    if (isLiability(a.type)) pasivos += balance
    else activos += balance
  }
  return {
    activos: round2(activos),
    pasivos: round2(pasivos),
    neto: round2(activos - pasivos),
    accounts: rows,
  }
}

/** Patrimonio neto a una fecha (movimientos con occurred_at anterior a `upTo`). */
export function netWorthAt(accounts: Account[], txs: Tx[], upTo: Date): BalanceSheet {
  return balanceSheet(accounts, txs, upTo)
}

/** Evolución mensual del patrimonio neto: un punto por mes, al cierre de
 *  cada mes, durante los últimos N meses terminando en el mes de `ref`. */
export function netWorthSeries(
  accounts: Account[],
  txs: Tx[],
  months: number,
  ref = new Date(),
): NetWorthPoint[] {
  const out: NetWorthPoint[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1)
    const upTo = monthEnd(d.getFullYear(), d.getMonth())
    const sheet = balanceSheet(accounts, txs, upTo)
    out.push({
      year: d.getFullYear(),
      month: d.getMonth(),
      label: shortMonthLabel(d),
      activos: sheet.activos,
      pasivos: sheet.pasivos,
      neto: sheet.neto,
    })
  }
  return out
}

/** Evolución de los ahorros: saldo al cierre de cada mes de las cuentas de
 *  tipo 'ahorro' (activas), durante los últimos N meses. */
export function savingsEvolution(
  accounts: Account[],
  txs: Tx[],
  months: number,
  ref = new Date(),
): { year: number; month: number; label: string; ahorro: number }[] {
  const savings = accounts.filter((a) => a.is_active && a.type === 'ahorro')
  const out: { year: number; month: number; label: string; ahorro: number }[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1)
    const upTo = monthEnd(d.getFullYear(), d.getMonth())
    let ahorro = 0
    for (const a of savings) ahorro += balanceAtMxn(a, txs, upTo)
    out.push({
      year: d.getFullYear(),
      month: d.getMonth(),
      label: shortMonthLabel(d),
      ahorro: round2(ahorro),
    })
  }
  return out
}

// ------------------------------------------------------------- presupuestos ---

/** Presupuesto contra gasto real: un renglón por presupuesto activo, con el
 *  gasto de su periodo respecto a la fecha de referencia. */
export function budgetVsActual(
  budgets: Budget[],
  txs: Tx[],
  splits: TxSplit[],
  categories: Category[],
  ref = new Date(),
): BudgetRow[] {
  const catById = new Map(categories.map((c) => [c.id, c]))
  return budgets
    .filter((b) => b.is_active)
    .map((b) => {
      const spent = budgetSpent(b, txs, splits, categories, ref)
      const label = b.category_id
        ? (catById.get(b.category_id)?.name ?? 'Categoría')
        : b.group_name
          ? `Grupo ${b.group_name}`
          : 'Presupuesto'
      return {
        budget: b,
        label,
        limit: round2(Number(b.limit_amount)),
        spent: spent.spent,
        percent: spent.percent,
        remaining: spent.remaining,
        alert: spent.alert,
      }
    })
    .sort((a, b) => b.percent - a.percent)
}

// --------------------------------------------------------------- comparativas ---

/** Compara dos periodos: totales de cada uno, diferencia y variación %. */
export function comparePeriods(
  txs: Tx[],
  fromA: Date,
  toA: Date,
  fromB: Date,
  toB: Date,
): PeriodComparison {
  const a = periodTotals(txs, fromA, toA)
  const b = periodTotals(txs, fromB, toB)
  const pct = (next: number, prev: number) =>
    prev !== 0 ? round2(((next - prev) / Math.abs(prev)) * 100) : null
  return {
    a,
    b,
    deltaIngresos: round2(b.ingresos - a.ingresos),
    deltaGastos: round2(b.gastos - a.gastos),
    deltaBalance: round2(b.balance - a.balance),
    pctIngresos: pct(b.ingresos, a.ingresos),
    pctGastos: pct(b.gastos, a.gastos),
  }
}

/** Totales anuales de ingresos y gastos para una lista de años. */
export function yearlyTotals(txs: Tx[], years: number[]): YearTotals[] {
  return years.map((year) => {
    const t = periodTotals(txs, new Date(year, 0, 1), new Date(year + 1, 0, 1))
    return { year, ...t }
  })
}

// ------------------------------------------------------------------- cuentas ---

/** Informe por cuenta: movimientos del rango desglosados y saldos inicial y
 *  final (en MXN). Las transferencias aparecen como entrada/salida y su
 *  comisión como gasto de la cuenta origen. */
export function accountReport(
  accounts: Account[],
  txs: Tx[],
  from: Date,
  to: Date,
): AccountRow[] {
  return accounts.map((account) => {
    let saldoInicial = Number(account.initial_balance)
    let ingresos = 0
    let gastos = 0
    let transferenciasEntrada = 0
    let transferenciasSalida = 0
    let comisiones = 0
    for (const tx of txs) {
      if (tx.status === 'pendiente') continue
      const d = new Date(tx.occurred_at)
      if (d < from) {
        saldoInicial += txEffectMxn(tx, account)
        continue
      }
      if (d >= to) continue
      if (tx.type === 'ingreso' && tx.account_id === account.id) {
        ingresos += toMxn(tx, Number(tx.amount))
      } else if (tx.type === 'gasto' && tx.account_id === account.id) {
        gastos += toMxn(tx, Number(tx.amount))
      } else if (tx.type === 'transferencia') {
        if (tx.account_id === account.id) {
          transferenciasSalida += toMxn(tx, Number(tx.amount))
          comisiones += toMxn(tx, Number(tx.transfer_fee ?? 0))
        } else if (tx.dest_account_id === account.id) {
          transferenciasEntrada += toMxn(tx, Number(tx.amount))
        }
      }
    }
    saldoInicial = round2(saldoInicial)
    ingresos = round2(ingresos)
    gastos = round2(gastos)
    transferenciasEntrada = round2(transferenciasEntrada)
    transferenciasSalida = round2(transferenciasSalida)
    comisiones = round2(comisiones)
    const saldoFinal = round2(
      saldoInicial +
        txEffectMxnSum(txs, account, from, to),
    )
    return {
      account,
      saldoInicial,
      ingresos,
      gastos,
      transferenciasEntrada,
      transferenciasSalida,
      comisiones,
      saldoFinal,
    }
  })
}

function txEffectMxnSum(txs: Tx[], account: Account, from: Date, to: Date): number {
  let sum = 0
  for (const tx of txs) {
    if (!inRange(tx.occurred_at, from, to)) continue
    sum += txEffectMxn(tx, account)
  }
  return round2(sum)
}

// ----------------------------------------------------------------- etiquetas ---

/** Informe por etiqueta: gastos e ingresos de los movimientos marcados con
 *  cada etiqueta en el rango. Un movimiento con varias etiquetas suma en
 *  cada una de ellas. */
export function tagReport(
  txs: Tx[],
  tags: Tag[],
  txTags: TxTag[],
  from: Date,
  to: Date,
): TagRow[] {
  const tagIdsByTx = new Map<string, string[]>()
  for (const tt of txTags) {
    const list = tagIdsByTx.get(tt.transaction_id) ?? []
    list.push(tt.tag_id)
    tagIdsByTx.set(tt.transaction_id, list)
  }
  const acc = new Map<string, { gastos: number; ingresos: number; count: number }>()
  for (const tx of txs) {
    if (tx.status === 'pendiente') continue
    if (!inRange(tx.occurred_at, from, to)) continue
    const tagIds = tagIdsByTx.get(tx.id)
    if (!tagIds || tagIds.length === 0) continue
    const amount = toMxn(tx, Number(tx.amount))
    const fee = tx.type === 'transferencia' ? toMxn(tx, Number(tx.transfer_fee ?? 0)) : 0
    for (const tagId of tagIds) {
      const row = acc.get(tagId) ?? { gastos: 0, ingresos: 0, count: 0 }
      if (tx.type === 'ingreso') row.ingresos += amount
      else if (tx.type === 'gasto') row.gastos += amount
      else row.gastos += fee
      row.count += 1
      acc.set(tagId, row)
    }
  }
  const tagById = new Map(tags.map((t) => [t.id, t]))
  return [...acc.entries()]
    .map(([tagId, { gastos, ingresos, count }]) => ({
      tag: tagById.get(tagId) ?? { id: tagId, user_id: '', name: 'Etiqueta', color: '#6b7280' },
      gastos: round2(gastos),
      ingresos: round2(ingresos),
      count,
    }))
    .sort((a, b) => b.gastos + b.ingresos - (a.gastos + a.ingresos))
}

// -------------------------------------------------------------- beneficiarios ---

/** Informe por beneficiario: gastos e ingresos por payee en el rango.
 *  Los movimientos sin beneficiario se agrupan como "Sin beneficiario". */
export function payeeReport(txs: Tx[], payees: Payee[], from: Date, to: Date): PayeeRow[] {
  const acc = new Map<string | null, { gastos: number; ingresos: number; count: number }>()
  for (const tx of txs) {
    if (tx.status === 'pendiente') continue
    if (!inRange(tx.occurred_at, from, to)) continue
    const row = acc.get(tx.payee_id) ?? { gastos: 0, ingresos: 0, count: 0 }
    const amount = toMxn(tx, Number(tx.amount))
    if (tx.type === 'ingreso') row.ingresos += amount
    else if (tx.type === 'gasto') row.gastos += amount
    else row.gastos += toMxn(tx, Number(tx.transfer_fee ?? 0))
    row.count += 1
    acc.set(tx.payee_id, row)
  }
  const payeeById = new Map(payees.map((p) => [p.id, p]))
  return [...acc.entries()]
    .map(([payeeId, { gastos, ingresos, count }]) => ({
      payeeId,
      name: payeeId ? (payeeById.get(payeeId)?.name ?? 'Beneficiario') : 'Sin beneficiario',
      gastos: round2(gastos),
      ingresos: round2(ingresos),
      count,
    }))
    .sort((a, b) => b.gastos + b.ingresos - (a.gastos + a.ingresos))
}
