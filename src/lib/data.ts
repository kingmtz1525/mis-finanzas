// Acceso a datos de MIS FINANZAS. Las tablas finance_* son propias de esta
// app (migración 0001, pendiente de aplicar); sales y purchases se leen del
// POS, solo lectura y solo ventas/compras completadas.
import { supabase } from './supabase'
import { assertWritable } from './readOnly'
import { monthBounds } from './finance'
import type { Debt, DebtDirection, EntryKind, Loan, LoanDirection, ManualEntry, Scope } from './finance'

export interface PosSaleRow {
  id: string
  total: number
  created_at: string
}

export interface PosPurchaseRow {
  id: string
  total: number
  purchase_date: string
}

function err(e: unknown): Error {
  return e instanceof Error ? e : new Error('Error de conexión')
}

export async function fetchManualEntries(userId: string): Promise<ManualEntry[]> {
  const { data, error } = await supabase
    .from('finance_entries')
    .select('*')
    .eq('user_id', userId)
    .order('entry_date', { ascending: false })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as ManualEntry[]
}

export async function addManualEntry(input: {
  userId: string
  scope: Scope
  kind: EntryKind
  amount: number
  category: string
  note: string
  entryDate: string
}) {
  assertWritable()
  const { error } = await supabase.from('finance_entries').insert({
    user_id: input.userId,
    scope: input.scope,
    kind: input.kind,
    amount: input.amount,
    category: input.category,
    note: input.note,
    entry_date: input.entryDate,
  })
  if (error) throw err(error)
}

export async function deleteManualEntry(id: string) {
  assertWritable()
  const { error } = await supabase.from('finance_entries').delete().eq('id', id)
  if (error) throw err(error)
}

export async function fetchDebts(userId: string, direction: DebtDirection): Promise<Debt[]> {
  const { data, error } = await supabase
    .from('finance_debts')
    .select('*')
    .eq('user_id', userId)
    .eq('direction', direction)
    .order('created_at', { ascending: false })
  if (error) throw err(error)
  return (data ?? []) as Debt[]
}

export async function addDebt(input: {
  userId: string
  direction: DebtDirection
  person: string
  total: number
  dueDate: string | null
  note: string
}) {
  assertWritable()
  const { error } = await supabase.from('finance_debts').insert({
    user_id: input.userId,
    direction: input.direction,
    person: input.person,
    total: input.total,
    due_date: input.dueDate,
    note: input.note,
  })
  if (error) throw err(error)
}

export async function addDebtPayment(debtId: string, amount: number, note: string) {
  assertWritable()
  // El trigger de la base actualiza `paid` en la deuda al insertar el abono.
  const { error } = await supabase
    .from('finance_debt_payments')
    .insert({ debt_id: debtId, amount, note })
  if (error) throw err(error)
}

export async function fetchLoans(userId: string, direction: LoanDirection): Promise<Loan[]> {
  const { data, error } = await supabase
    .from('finance_loans')
    .select('*')
    .eq('user_id', userId)
    .eq('direction', direction)
    .order('created_at', { ascending: false })
  if (error) throw err(error)
  return (data ?? []) as Loan[]
}

export async function addLoan(input: {
  userId: string
  direction: LoanDirection
  person: string
  total: number
  dueDate: string | null
  note: string
}) {
  assertWritable()
  const { error } = await supabase.from('finance_loans').insert({
    user_id: input.userId,
    direction: input.direction,
    person: input.person,
    total: input.total,
    due_date: input.dueDate,
    note: input.note,
  })
  if (error) throw err(error)
}

export async function addLoanPayment(loanId: string, amount: number, note: string) {
  assertWritable()
  // El trigger de la base actualiza `paid` en el préstamo al insertar el abono.
  const { error } = await supabase
    .from('finance_loan_payments')
    .insert({ loan_id: loanId, amount, note })
  if (error) throw err(error)
}

export interface PosTotals {
  salesAll: number
  salesMonth: number
  purchasesAll: number
  purchasesMonth: number
  salesMonthRows: PosSaleRow[]
  purchasesMonthRows: PosPurchaseRow[]
}

/** Ventas y compras del POS (solo completadas): lo automático del negocio. */
export async function fetchPosTotals(): Promise<PosTotals> {
  const { start, end } = monthBounds()
  const [sales, purchases] = await Promise.all([
    supabase
      .from('sales')
      .select('id,total,created_at')
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .limit(5000),
    supabase
      .from('purchases')
      .select('id,total,purchase_date')
      .eq('status', 'completed')
      .order('purchase_date', { ascending: false })
      .limit(5000),
  ])
  if (sales.error) throw err(sales.error)
  if (purchases.error) throw err(purchases.error)
  const saleRows = (sales.data ?? []) as PosSaleRow[]
  const purchaseRows = (purchases.data ?? []) as PosPurchaseRow[]
  const sum = (rows: { total: number }[]) => rows.reduce((s, r) => s + Number(r.total), 0)
  const inMonth = (iso: string) => {
    const d = new Date(iso)
    return d >= start && d < end
  }
  const salesMonthRows = saleRows.filter((r) => inMonth(r.created_at))
  const purchasesMonthRows = purchaseRows.filter((r) => {
    const d = new Date(`${r.purchase_date}T00:00:00`)
    return d >= start && d < end
  })
  return {
    salesAll: sum(saleRows),
    salesMonth: sum(salesMonthRows),
    purchasesAll: sum(purchaseRows),
    purchasesMonth: sum(purchasesMonthRows),
    salesMonthRows,
    purchasesMonthRows,
  }
}
