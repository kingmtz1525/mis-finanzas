// Acceso a datos de MIS FINANZAS (Fase 1): cuentas, movimientos, categorías,
// presupuestos, tarjetas de crédito, planes a meses, etiquetas, beneficiarios,
// reglas recurrentes y tipos de cambio (migración 0002, pendiente de aplicar).
// Sigue el patrón de data.ts: supabase.from(...).select/insert/update/delete
// y throw err(error). Los cálculos viven en finance2.ts, no aquí.
import { supabase } from './supabase'
import { assertWritable } from './readOnly'
import { round2 } from './money'
import {
  validateSplits,
  type Account,
  type AccountType,
  type Budget,
  type BudgetPeriod,
  type Category,
  type CreditCard,
  type ExchangeRate,
  type Installment,
  type Payee,
  type RecurringFrequency,
  type RecurringRule,
  type Tag,
  type Tx,
  type TxSplit,
  type TxStatus,
  type TxType,
} from './finance2'

function err(e: unknown): Error {
  return e instanceof Error ? e : new Error('Error de conexión')
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

// ---------------------------------------------------------------- cuentas ---
// NOTA (Fase 4, hogar): estas consultas ya NO filtran por user_id. La
// visibilidad la gobierna RLS en la base: el usuario ve sus filas y las
// compartidas de su hogar (cuentas, movimientos y presupuestos). Un
// no-miembro no ve nada, aunque quite el filtro.

export async function fetchAccounts(): Promise<Account[]> {
  const { data, error } = await supabase
    .from('finance_accounts')
    .select('*')
    .order('created_at', { ascending: true })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as Account[]
}

export async function createAccount(input: {
  userId: string
  type: AccountType
  name: string
  currency?: string
  initialBalance: number
}): Promise<Account> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_accounts')
    .insert({
      user_id: input.userId,
      type: input.type,
      name: input.name.trim(),
      currency: (input.currency ?? 'MXN').toUpperCase(),
      initial_balance: round2(input.initialBalance),
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as Account
}

export async function updateAccount(
  id: string,
  patch: { name?: string; currency?: string; is_active?: boolean },
): Promise<void> {
  assertWritable()
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.currency !== undefined) row.currency = patch.currency.toUpperCase()
  if (patch.is_active !== undefined) row.is_active = patch.is_active
  const { error } = await supabase.from('finance_accounts').update(row).eq('id', id)
  if (error) throw err(error)
}

async function accountHasTransactions(accountId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('finance_transactions')
    .select('id')
    .or(`account_id.eq.${accountId},dest_account_id.eq.${accountId}`)
    .is('deleted_at', null)
    .limit(1)
  if (error) throw err(error)
  return (data?.length ?? 0) > 0
}

export async function deleteAccount(id: string): Promise<void> {
  assertWritable()
  if (await accountHasTransactions(id)) {
    throw new Error('Esta cuenta tiene movimientos. Desactívala en vez de borrarla.')
  }
  const { error } = await supabase.from('finance_accounts').delete().eq('id', id)
  if (error) throw err(error)
}

// ----------------------------------------------------------- movimientos ---

export interface FetchTransactionsOpts {
  accountId?: string
  type?: TxType
  status?: TxStatus
  categoryId?: string
  from?: string
  to?: string
  search?: string
}

export async function fetchTransactions(
  opts: FetchTransactionsOpts = {},
): Promise<Tx[]> {
  let q = supabase
    .from('finance_transactions')
    .select('*')
    .is('deleted_at', null)
    .order('occurred_at', { ascending: false })
    .limit(1000)
  if (opts.type) q = q.eq('type', opts.type)
  if (opts.status) q = q.eq('status', opts.status)
  if (opts.categoryId) q = q.eq('category_id', opts.categoryId)
  if (opts.from) q = q.gte('occurred_at', opts.from)
  if (opts.to) q = q.lte('occurred_at', opts.to)
  if (opts.accountId) {
    q = q.or(`account_id.eq.${opts.accountId},dest_account_id.eq.${opts.accountId}`)
  }
  const { data, error } = await q
  if (error) throw err(error)
  let txs = (data ?? []) as Tx[]
  if (opts.search) {
    const needle = norm(opts.search.trim())
    if (needle) txs = txs.filter((t) => norm(t.note ?? '').includes(needle))
  }
  return txs
}

export async function fetchSplits(transactionId: string): Promise<TxSplit[]> {
  const { data, error } = await supabase
    .from('finance_transaction_splits')
    .select('*')
    .eq('transaction_id', transactionId)
  if (error) throw err(error)
  return (data ?? []) as TxSplit[]
}

export async function fetchAllSplits(): Promise<TxSplit[]> {
  // Dos pasos (el join con !inner complica los tipos): primero los ids de
  // las transacciones visibles (propias o del hogar, según RLS) y luego
  // sus splits en lotes.
  const { data: txRows, error: txError } = await supabase
    .from('finance_transactions')
    .select('id')
    .is('deleted_at', null)
    .limit(1000)
  if (txError) throw err(txError)
  const ids = (txRows ?? []).map((r) => r.id as string)
  if (ids.length === 0) return []
  const out: TxSplit[] = []
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500)
    const { data, error } = await supabase
      .from('finance_transaction_splits')
      .select('*')
      .in('transaction_id', batch)
    if (error) throw err(error)
    out.push(...((data ?? []) as TxSplit[]))
  }
  return out
}

/** Relación movimiento ↔ etiqueta (tabla finance_transaction_tags). */
export interface TxTag {
  transaction_id: string
  tag_id: string
}

/** Todas las relaciones movimiento ↔ etiqueta visibles (mismo patrón
 *  en dos pasos que fetchAllSplits). */
export async function fetchAllTransactionTags(): Promise<TxTag[]> {
  const { data: txRows, error: txError } = await supabase
    .from('finance_transactions')
    .select('id')
    .is('deleted_at', null)
    .limit(1000)
  if (txError) throw err(txError)
  const ids = (txRows ?? []).map((r) => r.id as string)
  if (ids.length === 0) return []
  const out: TxTag[] = []
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500)
    const { data, error } = await supabase
      .from('finance_transaction_tags')
      .select('transaction_id, tag_id')
      .in('transaction_id', batch)
    if (error) throw err(error)
    out.push(...((data ?? []) as TxTag[]))
  }
  return out
}

export interface CreateTransactionInput {
  userId: string
  type: TxType
  accountId: string
  destAccountId?: string | null
  amount: number
  currency?: string
  exchangeRate?: number | null
  occurredAt: string
  categoryId?: string | null
  note?: string
  payeeId?: string | null
  status?: TxStatus
  attachmentRef?: string | null
  transferFee?: number
  isRecurring?: boolean
  recurringRuleId?: string | null
  tripId?: string | null
}

export interface SplitInput {
  categoryId: string
  amount: number
}

export async function createTransaction(
  input: CreateTransactionInput,
  splits?: SplitInput[],
): Promise<Tx> {
  assertWritable()
  if (input.type === 'transferencia') {
    if (!input.destAccountId) {
      throw new Error('La transferencia necesita una cuenta destino.')
    }
    if (input.destAccountId === input.accountId) {
      throw new Error('La cuenta destino debe ser distinta de la cuenta origen.')
    }
  }
  if (splits && splits.length > 0 && !validateSplits(input.amount, splits)) {
    throw new Error('Los desgloses deben sumar el monto total.')
  }
  const { data, error } = await supabase
    .from('finance_transactions')
    .insert({
      user_id: input.userId,
      type: input.type,
      account_id: input.accountId,
      dest_account_id: input.type === 'transferencia' ? input.destAccountId : null,
      amount: round2(input.amount),
      currency: (input.currency ?? 'MXN').toUpperCase(),
      exchange_rate: input.exchangeRate ?? null,
      occurred_at: input.occurredAt,
      category_id: input.categoryId ?? null,
      note: (input.note ?? '').trim(),
      payee_id: input.payeeId ?? null,
      status: input.status ?? 'confirmado',
      attachment_ref: input.attachmentRef ?? null,
      transfer_fee: round2(input.transferFee ?? 0),
      is_recurring: input.isRecurring ?? false,
      recurring_rule_id: input.recurringRuleId ?? null,
      trip_id: input.tripId ?? null,
    })
    .select()
    .single()
  if (error) throw err(error)
  const tx = data as Tx
  if (splits && splits.length > 0) {
    const { error: splitError } = await supabase.from('finance_transaction_splits').insert(
      splits.map((s) => ({
        transaction_id: tx.id,
        category_id: s.categoryId,
        amount: round2(s.amount),
      })),
    )
    if (splitError) throw err(splitError)
  }
  return tx
}

export async function updateTransaction(
  id: string,
  patch: Partial<{
    type: TxType
    accountId: string
    destAccountId: string | null
    amount: number
    currency: string
    exchangeRate: number | null
    occurredAt: string
    categoryId: string | null
    note: string
    payeeId: string | null
    status: TxStatus
    attachmentRef: string | null
    transferFee: number
    isRecurring?: boolean
    recurringRuleId?: string | null
    tripId?: string | null
  }>,
  splits?: SplitInput[] | null,
): Promise<void> {
  assertWritable()
  const row: Record<string, unknown> = {}
  if (patch.type !== undefined) row.type = patch.type
  if (patch.accountId !== undefined) row.account_id = patch.accountId
  if (patch.destAccountId !== undefined) row.dest_account_id = patch.destAccountId
  if (patch.amount !== undefined) row.amount = round2(patch.amount)
  if (patch.currency !== undefined) row.currency = patch.currency.toUpperCase()
  if (patch.exchangeRate !== undefined) row.exchange_rate = patch.exchangeRate
  if (patch.occurredAt !== undefined) row.occurred_at = patch.occurredAt
  if (patch.categoryId !== undefined) row.category_id = patch.categoryId
  if (patch.note !== undefined) row.note = patch.note.trim()
  if (patch.payeeId !== undefined) row.payee_id = patch.payeeId
  if (patch.status !== undefined) row.status = patch.status
  if (patch.attachmentRef !== undefined) row.attachment_ref = patch.attachmentRef
  if (patch.transferFee !== undefined) row.transfer_fee = round2(patch.transferFee)
  if (patch.isRecurring !== undefined) row.is_recurring = patch.isRecurring
  if (patch.recurringRuleId !== undefined) row.recurring_rule_id = patch.recurringRuleId
  if (patch.tripId !== undefined) row.trip_id = patch.tripId

  if (splits !== undefined && splits !== null) {
    let amount = patch.amount
    if (amount === undefined) {
      const { data, error } = await supabase
        .from('finance_transactions')
        .select('amount')
        .eq('id', id)
        .single()
      if (error) throw err(error)
      amount = Number((data as { amount: number }).amount)
    }
    if (splits.length > 0 && !validateSplits(amount, splits)) {
      throw new Error('Los desgloses deben sumar el monto total.')
    }
    const { error: delError } = await supabase
      .from('finance_transaction_splits')
      .delete()
      .eq('transaction_id', id)
    if (delError) throw err(delError)
    if (splits.length > 0) {
      const { error: insError } = await supabase.from('finance_transaction_splits').insert(
        splits.map((s) => ({
          transaction_id: id,
          category_id: s.categoryId,
          amount: round2(s.amount),
        })),
      )
      if (insError) throw err(insError)
    }
  }

  if (Object.keys(row).length > 0) {
    const { error } = await supabase.from('finance_transactions').update(row).eq('id', id)
    if (error) throw err(error)
  }
}

export async function duplicateTransaction(id: string, userId: string): Promise<Tx> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_transactions')
    .select('*')
    .eq('id', id)
    .single()
  if (error) throw err(error)
  const orig = data as Tx
  const copy = await createTransaction({
    userId,
    type: orig.type,
    accountId: orig.account_id,
    destAccountId: orig.dest_account_id,
    amount: Number(orig.amount),
    currency: orig.currency,
    exchangeRate: orig.exchange_rate,
    occurredAt: new Date().toISOString(),
    categoryId: orig.category_id,
    note: orig.note,
    payeeId: orig.payee_id,
    status: 'confirmado',
    attachmentRef: orig.attachment_ref,
    transferFee: Number(orig.transfer_fee ?? 0),
    tripId: orig.trip_id,
  })
  const splits = await fetchSplits(id)
  if (splits.length > 0) {
    const { error: splitError } = await supabase.from('finance_transaction_splits').insert(
      splits.map((s) => ({
        transaction_id: copy.id,
        category_id: s.category_id,
        amount: Number(s.amount),
      })),
    )
    if (splitError) throw err(splitError)
  }
  return copy
}

/** Mover a la papelera (borrado suave, Fase 4): pone deleted_at. La fila
 *  sigue en la base pero desaparece de listas, totales, informes y
 *  presupuestos. Los splits no se tocan (siguen ligados al movimiento). */
export async function deleteTransaction(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase
    .from('finance_transactions')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw err(error)
}

/** Movimientos en la papelera del usuario, los más recientes primero. */
export async function fetchDeletedTransactions(userId: string): Promise<Tx[]> {
  const { data, error } = await supabase
    .from('finance_transactions')
    .select('*')
    .eq('user_id', userId)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as Tx[]
}

/** Restaurar un movimiento de la papelera (deleted_at en null). */
export async function restoreTransaction(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase
    .from('finance_transactions')
    .update({ deleted_at: null })
    .eq('id', id)
  if (error) throw err(error)
}

/** Eliminar definitivo: borra la fila (los splits caen por cascade). */
export async function purgeTransaction(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase.from('finance_transactions').delete().eq('id', id)
  if (error) throw err(error)
}

// ------------------------------------------------------------ categorías ---

const DEFAULT_CATEGORIES: { name: string; group: string; kind: 'gasto' | 'ingreso' }[] = [
  { name: 'Comida', group: 'Casa', kind: 'gasto' },
  { name: 'Transporte', group: 'Transporte', kind: 'gasto' },
  { name: 'Vivienda', group: 'Casa', kind: 'gasto' },
  { name: 'Servicios', group: 'Casa', kind: 'gasto' },
  { name: 'Salud', group: 'Salud', kind: 'gasto' },
  { name: 'Entretenimiento', group: 'Diversión', kind: 'gasto' },
  { name: 'Ropa', group: 'Personal', kind: 'gasto' },
  { name: 'Educación', group: 'Personal', kind: 'gasto' },
  { name: 'Sueldo', group: 'Trabajo', kind: 'ingreso' },
  { name: 'Ventas', group: 'Negocio', kind: 'ingreso' },
  { name: 'Otros', group: 'Ingresos', kind: 'ingreso' },
]

export async function ensureDefaultCategories(userId: string): Promise<Category[]> {
  const { data, error } = await supabase
    .from('finance_categories')
    .select('id')
    .eq('user_id', userId)
    .limit(1)
  if (error) throw err(error)
  if ((data?.length ?? 0) > 0) {
    const { data: all, error: allError } = await supabase
      .from('finance_categories')
      .select('*')
      .eq('user_id', userId)
      .order('name', { ascending: true })
    if (allError) throw err(allError)
    return (all ?? []) as Category[]
  }
  const { data: created, error: insError } = await supabase
    .from('finance_categories')
    .insert(
      DEFAULT_CATEGORIES.map((c) => ({
        user_id: userId,
        name: c.name,
        group_name: c.group,
        kind: c.kind,
      })),
    )
    .select('*')
  if (insError) throw err(insError)
  return (created ?? []) as Category[]
}

export async function fetchCategories(userId: string): Promise<Category[]> {
  const { data, error } = await supabase
    .from('finance_categories')
    .select('*')
    .eq('user_id', userId)
    .order('name', { ascending: true })
    .limit(500)
  if (error) throw err(error)
  const rows = (data ?? []) as Category[]
  if (rows.length === 0) return ensureDefaultCategories(userId)
  return rows
}

export async function createCategory(input: {
  userId: string
  name: string
  groupName?: string
  kind: 'gasto' | 'ingreso'
  icon?: string
  color?: string
}): Promise<Category> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_categories')
    .insert({
      user_id: input.userId,
      name: input.name.trim(),
      group_name: (input.groupName ?? '').trim(),
      kind: input.kind,
      icon: input.icon ?? '',
      color: input.color ?? '#166534',
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as Category
}

export async function updateCategory(
  id: string,
  patch: { name?: string; groupName?: string; kind?: 'gasto' | 'ingreso'; is_active?: boolean },
): Promise<void> {
  assertWritable()
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.groupName !== undefined) row.group_name = patch.groupName.trim()
  if (patch.kind !== undefined) row.kind = patch.kind
  if (patch.is_active !== undefined) row.is_active = patch.is_active
  const { error } = await supabase.from('finance_categories').update(row).eq('id', id)
  if (error) throw err(error)
}

export async function deleteCategory(id: string): Promise<void> {
  assertWritable()
  const [inTx, inSplits, inBudgets] = await Promise.all([
    supabase.from('finance_transactions').select('id').eq('category_id', id).limit(1),
    supabase.from('finance_transaction_splits').select('id').eq('category_id', id).limit(1),
    supabase.from('finance_budgets').select('id').eq('category_id', id).limit(1),
  ])
  if (inTx.error) throw err(inTx.error)
  if (inSplits.error) throw err(inSplits.error)
  if (inBudgets.error) throw err(inBudgets.error)
  if ((inTx.data?.length ?? 0) > 0 || (inSplits.data?.length ?? 0) > 0 || (inBudgets.data?.length ?? 0) > 0) {
    throw new Error('Esta categoría está en uso. Desactívala en vez de borrarla.')
  }
  const { error } = await supabase.from('finance_categories').delete().eq('id', id)
  if (error) throw err(error)
}

// ----------------------------------------------------------- presupuestos ---

export async function fetchBudgets(): Promise<Budget[]> {
  const { data, error } = await supabase
    .from('finance_budgets')
    .select('*')
    .order('created_at', { ascending: true })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as Budget[]
}

export async function createBudget(input: {
  userId: string
  categoryId?: string | null
  groupName?: string | null
  period: BudgetPeriod
  limitAmount: number
  alertThreshold?: number
  customStart?: string | null
  customEnd?: string | null
}): Promise<Budget> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_budgets')
    .insert({
      user_id: input.userId,
      category_id: input.categoryId ?? null,
      group_name: input.groupName ?? null,
      period: input.period,
      limit_amount: round2(input.limitAmount),
      alert_threshold: input.alertThreshold ?? 80,
      custom_start: input.customStart ?? null,
      custom_end: input.customEnd ?? null,
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as Budget
}

export async function updateBudget(
  id: string,
  patch: {
    categoryId?: string | null
    groupName?: string | null
    period?: BudgetPeriod
    limitAmount?: number
    alertThreshold?: number
    customStart?: string | null
    customEnd?: string | null
    is_active?: boolean
  },
): Promise<void> {
  assertWritable()
  const row: Record<string, unknown> = {}
  if (patch.categoryId !== undefined) row.category_id = patch.categoryId
  if (patch.groupName !== undefined) row.group_name = patch.groupName
  if (patch.period !== undefined) row.period = patch.period
  if (patch.limitAmount !== undefined) row.limit_amount = round2(patch.limitAmount)
  if (patch.alertThreshold !== undefined) row.alert_threshold = patch.alertThreshold
  if (patch.customStart !== undefined) row.custom_start = patch.customStart
  if (patch.customEnd !== undefined) row.custom_end = patch.customEnd
  if (patch.is_active !== undefined) row.is_active = patch.is_active
  const { error } = await supabase.from('finance_budgets').update(row).eq('id', id)
  if (error) throw err(error)
}

export async function deleteBudget(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase.from('finance_budgets').delete().eq('id', id)
  if (error) throw err(error)
}

// ------------------------------------------------------ tarjetas de crédito ---

export async function fetchCreditCards(
  userId: string,
): Promise<(CreditCard & { account: Account })[]> {
  const { data, error } = await supabase
    .from('finance_credit_cards')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(500)
  if (error) throw err(error)
  const cards = (data ?? []) as CreditCard[]
  if (cards.length === 0) return []
  const accountIds = [...new Set(cards.map((c) => c.account_id))]
  const { data: accData, error: accError } = await supabase
    .from('finance_accounts')
    .select('*')
    .in('id', accountIds)
  if (accError) throw err(accError)
  const byId = new Map(((accData ?? []) as Account[]).map((a) => [a.id, a]))
  return cards
    .filter((c) => byId.has(c.account_id))
    .map((c) => ({ ...c, account: byId.get(c.account_id) as Account }))
}

export async function createCreditCard(input: {
  userId: string
  name: string
  creditLimit: number
  closingDay: number
  paymentDueDay: number
  billingCycle?: string
  initialBalance?: number
}): Promise<CreditCard> {
  assertWritable()
  const account = await createAccount({
    userId: input.userId,
    type: 'credito',
    name: input.name,
    currency: 'MXN',
    initialBalance: input.initialBalance ?? 0,
  })
  try {
    const { data, error } = await supabase
      .from('finance_credit_cards')
      .insert({
        user_id: input.userId,
        account_id: account.id,
        credit_limit: round2(input.creditLimit),
        closing_day: input.closingDay,
        payment_due_day: input.paymentDueDay,
        billing_cycle: input.billingCycle ?? 'mensual',
      })
      .select()
      .single()
    if (error) throw err(error)
    return data as CreditCard
  } catch (e) {
    // La tarjeta no se creó: no dejar la cuenta huérfana.
    await supabase.from('finance_accounts').delete().eq('id', account.id)
    throw e
  }
}

export async function deleteCreditCard(id: string): Promise<void> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_credit_cards')
    .select('account_id')
    .eq('id', id)
    .single()
  if (error) throw err(error)
  const accountId = (data as { account_id: string }).account_id
  if (await accountHasTransactions(accountId)) {
    throw new Error(
      'Esta tarjeta tiene movimientos. Desactiva su cuenta en vez de borrarla.',
    )
  }
  const { error: delError } = await supabase.from('finance_credit_cards').delete().eq('id', id)
  if (delError) throw err(delError)
  const { error: accError } = await supabase.from('finance_accounts').delete().eq('id', accountId)
  if (accError) throw err(accError)
}

// ------------------------------------------------------------ planes a meses ---

export async function fetchInstallments(
  userId: string,
  transactionId?: string,
): Promise<Installment[]> {
  let q = supabase
    .from('finance_installments')
    .select('*')
    .eq('user_id', userId)
    .order('start_date', { ascending: false })
    .limit(500)
  if (transactionId) q = q.eq('transaction_id', transactionId)
  const { data, error } = await q
  if (error) throw err(error)
  return (data ?? []) as Installment[]
}

export async function createInstallment(input: {
  userId: string
  transactionId: string
  monthsTotal: number
  monthlyAmount: number
  interestRate?: number
  startDate: string
}): Promise<Installment> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_installments')
    .insert({
      user_id: input.userId,
      transaction_id: input.transactionId,
      months_total: input.monthsTotal,
      months_paid: 0,
      monthly_amount: round2(input.monthlyAmount),
      interest_rate: input.interestRate ?? 0,
      start_date: input.startDate,
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as Installment
}

export async function updateInstallmentMonthsPaid(id: string, monthsPaid: number): Promise<void> {
  assertWritable()
  const { error } = await supabase
    .from('finance_installments')
    .update({ months_paid: monthsPaid })
    .eq('id', id)
  if (error) throw err(error)
}

// ---------------------------------------------------------------- etiquetas ---

export async function fetchTags(userId: string): Promise<Tag[]> {
  const { data, error } = await supabase
    .from('finance_tags')
    .select('*')
    .eq('user_id', userId)
    .order('name', { ascending: true })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as Tag[]
}

export async function createTag(input: {
  userId: string
  name: string
  color?: string
}): Promise<Tag> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_tags')
    .insert({ user_id: input.userId, name: input.name.trim(), color: input.color ?? '#166534' })
    .select()
    .single()
  if (error) throw err(error)
  return data as Tag
}

// -------------------------------------------------------------- beneficiarios ---

export async function fetchPayees(userId: string): Promise<Payee[]> {
  const { data, error } = await supabase
    .from('finance_payees')
    .select('*')
    .eq('user_id', userId)
    .order('name', { ascending: true })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as Payee[]
}

export async function createPayee(input: {
  userId: string
  name: string
  kind?: string
}): Promise<Payee> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_payees')
    .insert({
      user_id: input.userId,
      name: input.name.trim(),
      kind: input.kind ?? 'comercio',
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as Payee
}

/** Busca un beneficiario por nombre (sin acentos) o lo crea si no existe. */
export async function findOrCreatePayee(userId: string, name: string): Promise<Payee | null> {
  assertWritable()
  const clean = name.trim()
  if (!clean) return null
  const payees = await fetchPayees(userId)
  const found = payees.find((p) => norm(p.name) === norm(clean))
  if (found) return found
  return createPayee({ userId, name: clean })
}

// --------------------------------------------------------- reglas recurrentes ---

export async function fetchRecurringRules(userId: string): Promise<RecurringRule[]> {
  const { data, error } = await supabase
    .from('finance_recurring_rules')
    .select('*')
    .eq('user_id', userId)
    .order('next_date', { ascending: true })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as RecurringRule[]
}

export async function createRecurringRule(input: {
  userId: string
  name: string
  type: TxType
  accountId: string
  destAccountId?: string | null
  amount: number
  categoryId?: string | null
  payeeId?: string | null
  frequency: RecurringFrequency
  interval?: number
  nextDate: string
  endDate?: string | null
  note?: string
  transferFee?: number
}): Promise<RecurringRule> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_recurring_rules')
    .insert({
      user_id: input.userId,
      name: input.name.trim(),
      type: input.type,
      account_id: input.accountId,
      dest_account_id: input.type === 'transferencia' ? input.destAccountId : null,
      amount: round2(input.amount),
      category_id: input.categoryId ?? null,
      payee_id: input.payeeId ?? null,
      frequency: input.frequency,
      interval: input.interval ?? 1,
      next_date: input.nextDate,
      end_date: input.endDate ?? null,
      note: (input.note ?? '').trim(),
      transfer_fee: round2(input.transferFee ?? 0),
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as RecurringRule
}

export async function updateRecurringRule(
  id: string,
  patch: {
    name?: string
    type?: TxType
    accountId?: string
    destAccountId?: string | null
    amount?: number
    categoryId?: string | null
    payeeId?: string | null
    frequency?: RecurringFrequency
    interval?: number
    nextDate?: string
    endDate?: string | null
    is_active?: boolean
    note?: string
    transferFee?: number
  },
): Promise<void> {
  assertWritable()
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.type !== undefined) row.type = patch.type
  if (patch.accountId !== undefined) row.account_id = patch.accountId
  if (patch.destAccountId !== undefined) row.dest_account_id = patch.destAccountId
  if (patch.amount !== undefined) row.amount = round2(patch.amount)
  if (patch.categoryId !== undefined) row.category_id = patch.categoryId
  if (patch.payeeId !== undefined) row.payee_id = patch.payeeId
  if (patch.frequency !== undefined) row.frequency = patch.frequency
  if (patch.interval !== undefined) row.interval = patch.interval
  if (patch.nextDate !== undefined) row.next_date = patch.nextDate
  if (patch.endDate !== undefined) row.end_date = patch.endDate
  if (patch.is_active !== undefined) row.is_active = patch.is_active
  if (patch.note !== undefined) row.note = patch.note.trim()
  if (patch.transferFee !== undefined) row.transfer_fee = round2(patch.transferFee)
  const { error } = await supabase.from('finance_recurring_rules').update(row).eq('id', id)
  if (error) throw err(error)
}

export async function deleteRecurringRule(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase.from('finance_recurring_rules').delete().eq('id', id)
  if (error) throw err(error)
}

// ------------------------------------------------------------ tipos de cambio ---

export async function fetchExchangeRates(): Promise<ExchangeRate[]> {
  const { data, error } = await supabase
    .from('finance_exchange_rates')
    .select('*')
    .order('rate_date', { ascending: false })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as ExchangeRate[]
}

export async function upsertExchangeRate(input: {
  currency: string
  rate: number
  rateDate: string
  source?: string
}): Promise<void> {
  assertWritable()
  const { error } = await supabase.from('finance_exchange_rates').upsert(
    {
      currency: input.currency.toUpperCase(),
      rate: input.rate,
      rate_date: input.rateDate,
      source: input.source ?? 'manual',
    },
    { onConflict: 'currency,rate_date' },
  )
  if (error) throw err(error)
}
