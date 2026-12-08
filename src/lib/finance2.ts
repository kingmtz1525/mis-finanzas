// Lógica pura de MIS FINANZAS (Fase 1): cuentas, movimientos, presupuestos y
// tarjetas de crédito. Sin Supabase aquí, para poder probarse sin base de datos.
//
// REGLAS DE DINERO (decisiones documentadas):
// - Saldo de una cuenta de ACTIVO (efectivo, banco, ahorro, débito, inversión,
//   activo, por_cobrar) = dinero que tienes. Saldo de una cuenta de PASIVO
//   (crédito, préstamo, hipoteca, deuda) = dinero que debes.
// - Solo los movimientos 'confirmado' y 'conciliado' mueven saldos y totales.
//   Un movimiento 'pendiente' se muestra aparte y no afecta saldos, totales
//   ni presupuestos hasta confirmarse.
// - Las TRANSFERENCIAS entre cuentas propias NUNCA cuentan como ingreso ni
//   gasto (ni en totales, ni en gráficas, ni en presupuestos). La COMISIÓN de
//   una transferencia sí es un gasto: sale de la cuenta origen (o aumenta la
//   deuda si el origen es un pasivo).
// - Un gasto/ingreso con splits (división por categorías) reparte su monto
//   entre las categorías de los splits; el monto total se cuenta una sola vez.
// - Patrimonio neto = suma de saldos de activos − suma de saldos de pasivos.
// - Todos los montos se redondean a centavos con round2.
import { round2 } from './money'
import { monthBounds } from './finance'

export type AccountType =
  | 'efectivo'
  | 'banco'
  | 'ahorro'
  | 'debito'
  | 'credito'
  | 'inversion'
  | 'activo'
  | 'prestamo'
  | 'hipoteca'
  | 'deuda'
  | 'por_cobrar'

export const ASSET_TYPES: AccountType[] = [
  'efectivo',
  'banco',
  'ahorro',
  'debito',
  'inversion',
  'activo',
  'por_cobrar',
]

export const LIABILITY_TYPES: AccountType[] = ['credito', 'prestamo', 'hipoteca', 'deuda']

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  efectivo: 'Efectivo',
  banco: 'Banco',
  ahorro: 'Ahorro',
  debito: 'Débito',
  credito: 'Crédito',
  inversion: 'Inversión',
  activo: 'Activo',
  prestamo: 'Préstamo',
  hipoteca: 'Hipoteca',
  deuda: 'Deuda',
  por_cobrar: 'Por cobrar',
}

export const isLiability = (t: AccountType) => LIABILITY_TYPES.includes(t)

export interface Account {
  id: string
  user_id: string
  type: AccountType
  name: string
  currency: string
  initial_balance: number
  is_active: boolean
  created_at: string
}

export type TxType = 'gasto' | 'ingreso' | 'transferencia'
export type TxStatus = 'pendiente' | 'confirmado' | 'conciliado'

export interface Tx {
  id: string
  user_id: string
  type: TxType
  account_id: string
  dest_account_id: string | null
  amount: number
  currency: string
  exchange_rate: number | null
  occurred_at: string
  category_id: string | null
  note: string
  payee_id: string | null
  status: TxStatus
  attachment_ref: string | null
  is_recurring: boolean
  recurring_rule_id: string | null
  transfer_fee: number
  created_at: string
  /** Borrado suave (papelera, Fase 4): null = vigente. Lo borrado no mueve saldos ni totales. */
  deleted_at: string | null
  /** Viaje al que pertenece el movimiento (Fase 4), o null si no es de viaje. */
  trip_id: string | null
}

/** true si el movimiento está en la papelera (borrado suave). */
export const isDeleted = (tx: Tx) => tx.deleted_at !== null

export interface TxSplit {
  id: string
  transaction_id: string
  category_id: string
  amount: number
}

export interface Category {
  id: string
  user_id: string
  name: string
  group_name: string
  kind: 'gasto' | 'ingreso'
  icon: string
  color: string
  is_active: boolean
  created_at: string
}

export type BudgetPeriod =
  | 'diario'
  | 'semanal'
  | 'mensual'
  | 'trimestral'
  | 'anual'
  | 'personalizado'

export interface Budget {
  id: string
  user_id: string
  category_id: string | null
  group_name: string | null
  period: BudgetPeriod
  limit_amount: number
  alert_threshold: number
  custom_start: string | null
  custom_end: string | null
  is_active: boolean
  created_at: string
}

export interface CreditCard {
  id: string
  user_id: string
  account_id: string
  credit_limit: number
  closing_day: number
  payment_due_day: number
  billing_cycle: string
  created_at: string
}

export interface Installment {
  id: string
  user_id: string
  transaction_id: string
  months_total: number
  months_paid: number
  monthly_amount: number
  interest_rate: number
  start_date: string
}

export interface Tag {
  id: string
  user_id: string
  name: string
  color: string
}

export interface Payee {
  id: string
  user_id: string
  name: string
  kind: string
}

export type RecurringFrequency = 'diario' | 'semanal' | 'quincenal' | 'mensual' | 'anual'

export interface RecurringRule {
  id: string
  user_id: string
  name: string
  type: TxType
  account_id: string
  dest_account_id: string | null
  amount: number
  category_id: string | null
  payee_id: string | null
  frequency: RecurringFrequency
  interval: number
  next_date: string
  end_date: string | null
  is_active: boolean
  note: string
  transfer_fee: number
}

export interface ExchangeRate {
  id: string
  currency: string
  rate: number
  rate_date: string
  source: string
}

/** Un movimiento solo mueve saldos y totales cuando está confirmado o conciliado. */
export const countsForBalance = (status: TxStatus) => status !== 'pendiente'

/**
 * Efecto de un movimiento sobre el saldo de UNA cuenta.
 * Activo: el saldo es dinero que tienes. Pasivo: el saldo es dinero que debes.
 */
export function txEffectOnAccount(tx: Tx, account: Account): number {
  if (tx.deleted_at) return 0
  if (!countsForBalance(tx.status)) return 0
  const liability = isLiability(account.type)
  const amount = Number(tx.amount)
  const fee = Number(tx.transfer_fee ?? 0)
  if (tx.type === 'transferencia') {
    if (tx.account_id === account.id) {
      // Origen: en un activo sale el dinero (y la comisión); en un pasivo
      // se debe más (disposición o desembolso: la deuda crece, y también la comisión).
      return round2(liability ? amount + fee : -(amount + fee))
    }
    if (tx.dest_account_id === account.id) {
      // Destino: entra el monto (o se reduce la deuda si es pasivo).
      return round2(liability ? -amount : amount)
    }
    return 0
  }
  if (tx.account_id !== account.id) return 0
  if (tx.type === 'gasto') return round2(liability ? amount : -amount)
  return round2(liability ? -amount : amount) // ingreso
}

/** Saldo actual de una cuenta: saldo inicial + efectos de sus movimientos. */
export function accountBalance(account: Account, txs: Tx[]): number {
  let balance = Number(account.initial_balance)
  for (const tx of txs) balance += txEffectOnAccount(tx, account)
  return round2(balance)
}

/** Saldos actuales de todas las cuentas, por id. */
export function accountBalances(
  accounts: Account[],
  txs: Tx[],
): Record<string, number> {
  const out: Record<string, number> = {}
  for (const a of accounts) out[a.id] = accountBalance(a, txs)
  return out
}

/** Activos, pasivos y patrimonio neto (activos − pasivos). */
export function netWorth(
  accounts: Account[],
  txs: Tx[],
): { activos: number; pasivos: number; neto: number } {
  const balances = accountBalances(accounts, txs)
  let activos = 0
  let pasivos = 0
  for (const a of accounts) {
    if (!a.is_active) continue
    if (isLiability(a.type)) pasivos += balances[a.id] ?? 0
    else activos += balances[a.id] ?? 0
  }
  return { activos: round2(activos), pasivos: round2(pasivos), neto: round2(activos - pasivos) }
}

/** Saldo total de las cuentas de activo (dinero disponible en cuentas). */
export function totalCash(accounts: Account[], txs: Tx[]): number {
  const balances = accountBalances(accounts, txs)
  let total = 0
  for (const a of accounts) {
    if (!a.is_active || isLiability(a.type)) continue
    total += balances[a.id] ?? 0
  }
  return round2(total)
}

function inRange(iso: string, from: Date, to: Date): boolean {
  const d = new Date(iso)
  return d >= from && d < to
}

/**
 * Ingresos y gastos de un mes. Las transferencias no cuentan; la comisión de
 * transferencia sí cuenta como gasto. Solo movimientos confirmados/conciliados.
 */
export function monthTotals(
  txs: Tx[],
  year: number,
  month: number,
): { ingresos: number; gastos: number; balance: number } {
  const { start, end } = monthBounds(new Date(year, month, 1))
  let ingresos = 0
  let gastos = 0
  for (const tx of txs) {
    if (tx.deleted_at) continue
    if (!countsForBalance(tx.status)) continue
    if (!inRange(tx.occurred_at, start, end)) continue
    if (tx.type === 'ingreso') ingresos += Number(tx.amount)
    else if (tx.type === 'gasto') gastos += Number(tx.amount)
    else gastos += Number(tx.transfer_fee ?? 0) // transferencia: solo la comisión
  }
  ingresos = round2(ingresos)
  gastos = round2(gastos)
  return { ingresos, gastos, balance: round2(ingresos - gastos) }
}

/** Serie de ingresos/gastos de los últimos N meses (el último es el mes actual). */
export function monthlySeries(
  txs: Tx[],
  months: number,
  ref = new Date(),
): { label: string; ingresos: number; gastos: number }[] {
  const out: { label: string; ingresos: number; gastos: number }[] = []
  const fmt = new Intl.DateTimeFormat('es-MX', { month: 'short', year: 'numeric' })
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1)
    const t = monthTotals(txs, d.getFullYear(), d.getMonth())
    out.push({ label: fmt.format(d), ingresos: t.ingresos, gastos: t.gastos })
  }
  return out
}

/**
 * Los splits de un movimiento deben sumar exactamente su monto total.
 * La suma se compara en centavos para evitar errores de punto flotante.
 */
export function validateSplits(amount: number, splits: { amount: number }[]): boolean {
  if (splits.length === 0) return false
  if (splits.some((s) => Number(s.amount) <= 0)) return false
  const sum = splits.reduce((s, x) => s + Number(x.amount), 0)
  return round2(sum) === round2(amount)
}

/** Gasto de una categoría en un rango: reparte por splits cuando los hay. */
export function categoryExpense(
  txs: Tx[],
  splits: TxSplit[],
  categories: Category[],
  categoryId: string | null,
  groupName: string | null,
  from: Date,
  to: Date,
): number {
  const splitsByTx = new Map<string, TxSplit[]>()
  for (const s of splits) {
    const list = splitsByTx.get(s.transaction_id) ?? []
    list.push(s)
    splitsByTx.set(s.transaction_id, list)
  }
  const catById = new Map(categories.map((c) => [c.id, c]))
  const matches = (catId: string | null) => {
    if (categoryId) return catId === categoryId
    if (groupName) {
      const c = catId ? catById.get(catId) : undefined
      return c?.group_name === groupName
    }
    return false
  }
  let total = 0
  for (const tx of txs) {
    if (tx.deleted_at) continue
    if (tx.type !== 'gasto') continue
    if (!countsForBalance(tx.status)) continue
    if (!inRange(tx.occurred_at, from, to)) continue
    const txSplits = splitsByTx.get(tx.id)
    if (txSplits && txSplits.length > 0) {
      for (const s of txSplits) if (matches(s.category_id)) total += Number(s.amount)
    } else if (matches(tx.category_id)) {
      total += Number(tx.amount)
    }
  }
  return round2(total)
}

/** Límites de un periodo de presupuesto respecto a una fecha de referencia. */
export function budgetPeriodBounds(
  budget: Budget,
  ref = new Date(),
): { start: Date; end: Date } {
  const day = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate())
  switch (budget.period) {
    case 'diario':
      return { start: day, end: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1) }
    case 'semanal': {
      // Semana de lunes a domingo.
      const dow = (day.getDay() + 6) % 7
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate() - dow)
      return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7) }
    }
    case 'mensual':
      return monthBounds(ref)
    case 'trimestral': {
      const q = Math.floor(ref.getMonth() / 3)
      const start = new Date(ref.getFullYear(), q * 3, 1)
      return { start, end: new Date(ref.getFullYear(), q * 3 + 3, 1) }
    }
    case 'anual':
      return {
        start: new Date(ref.getFullYear(), 0, 1),
        end: new Date(ref.getFullYear() + 1, 0, 1),
      }
    case 'personalizado': {
      const start = budget.custom_start
        ? new Date(`${budget.custom_start}T00:00:00`)
        : new Date(0)
      const end = budget.custom_end
        ? new Date(
            new Date(`${budget.custom_end}T00:00:00`).getFullYear(),
            new Date(`${budget.custom_end}T00:00:00`).getMonth(),
            new Date(`${budget.custom_end}T00:00:00`).getDate() + 1,
          )
        : new Date(8640000000000000)
      return { start, end }
    }
  }
}

/** Gasto real de un presupuesto en su periodo, con % consumido y restante. */
export function budgetSpent(
  budget: Budget,
  txs: Tx[],
  splits: TxSplit[],
  categories: Category[],
  ref = new Date(),
): { spent: number; percent: number; remaining: number; alert: boolean } {
  const { start, end } = budgetPeriodBounds(budget, ref)
  const spent = categoryExpense(txs, splits, categories, budget.category_id, budget.group_name, start, end)
  const limit = Number(budget.limit_amount)
  const percent = limit > 0 ? round2((spent / limit) * 100) : 0
  return {
    spent,
    percent,
    remaining: round2(limit - spent),
    alert: percent >= Number(budget.alert_threshold),
  }
}

/** Uso de una tarjeta: utilizado = saldo de su cuenta de crédito (lo que se debe). */
export function creditCardUsage(
  card: CreditCard,
  used: number,
): { used: number; available: number; percent: number } {
  const limit = Number(card.credit_limit)
  const usedAmount = round2(Math.max(0, used))
  return {
    used: usedAmount,
    available: round2(Math.max(0, limit - usedAmount)),
    percent: limit > 0 ? round2((usedAmount / limit) * 100) : 0,
  }
}

/** Lo que falta de un plan a meses: cuotas y monto restantes. */
export function installmentRemaining(inst: Installment): {
  monthsLeft: number
  amountLeft: number
} {
  const monthsLeft = Math.max(0, inst.months_total - inst.months_paid)
  return { monthsLeft, amountLeft: round2(Number(inst.monthly_amount) * monthsLeft) }
}

function clampDay(year: number, month: number, day: number): Date {
  const last = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, Math.min(day, last))
}

/** Próxima fecha de corte (día closing_day) a partir de la referencia. */
export function nextClosingDate(card: CreditCard, ref = new Date()): Date {
  const thisMonth = clampDay(ref.getFullYear(), ref.getMonth(), card.closing_day)
  if (thisMonth.getTime() >= new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()).getTime()) {
    return thisMonth
  }
  return clampDay(ref.getFullYear(), ref.getMonth() + 1, card.closing_day)
}

/**
 * Próxima fecha límite de pago: el primer día payment_due_day estrictamente
 * posterior a la fecha de corte (el pago vence en el ciclo siguiente al corte).
 */
export function nextDueDate(card: CreditCard, ref = new Date()): Date {
  const closing = nextClosingDate(card, ref)
  let due = clampDay(closing.getFullYear(), closing.getMonth(), card.payment_due_day)
  if (due.getTime() <= closing.getTime()) {
    due = clampDay(closing.getFullYear(), closing.getMonth() + 1, card.payment_due_day)
  }
  return due
}

/** Próximos pagos de tarjetas (fecha límite + saldo por pagar), ordenados por fecha. */
export function upcomingCardPayments(
  cards: CreditCard[],
  accounts: Account[],
  txs: Tx[],
  ref = new Date(),
): { cardId: string; accountId: string; dueDate: Date; amount: number }[] {
  const balances = accountBalances(accounts, txs)
  return cards
    .map((card) => ({
      cardId: card.id,
      accountId: card.account_id,
      dueDate: nextDueDate(card, ref),
      amount: round2(Math.max(0, balances[card.account_id] ?? 0)),
    }))
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
}

/** Etiqueta corta de mes para gráficas, ej. "dic 2026". */
export function shortMonthLabel(d: Date): string {
  return new Intl.DateTimeFormat('es-MX', { month: 'short', year: 'numeric' }).format(d)
}
