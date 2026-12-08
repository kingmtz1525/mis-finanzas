// Avisos (MIS FINANZAS, Fase 2): lista pura de recordatorios para mostrar en
// la app. Sin notificaciones push: solo datos, el tablero decide cómo
// mostrarlos.
//
// TIPOS DE AVISO:
// - tarjeta: fecha límite de pago de una tarjeta (nextDueDate), se avisa con
//   7 días de anticipación; vencida o a 2 días o menos = alta.
// - recurrente: pago recurrente con next_date en los próximos 7 días (o ya
//   vencido = alta). Solo reglas activas.
// - presupuesto: gasto >= alert_threshold del presupuesto (budgetSpent).
// - deuda / prestamo: deuda o préstamo con due_date en los próximos 7 días
//   (o vencido) y saldo pendiente > 0. Debt y Loan SÍ tienen due_date en
//   data.ts, así que estos avisos existen; si due_date es null, no hay aviso.
// - La lista se ordena por fecha de vencimiento (la más cercana primero);
//   a igual fecha, primero la severidad alta.
import { pending } from './finance'
import {
  accountBalance,
  budgetSpent,
  nextDueDate,
  type Account,
  type Budget,
  type Category,
  type CreditCard,
  type RecurringRule,
  type Tx,
  type TxSplit,
} from './finance2'
import type { Debt, Loan } from './finance'
import { parseDay } from './recurring'

export type ReminderKind = 'tarjeta' | 'recurrente' | 'presupuesto' | 'deuda' | 'prestamo'
export type ReminderSeverity = 'alta' | 'media' | 'baja'

export interface Reminder {
  kind: ReminderKind
  label: string
  due: Date
  amount?: number
  severity: ReminderSeverity
}

export const REMINDER_WINDOW_DAYS = 7

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function daysUntil(due: Date, ref: Date): number {
  const ms = startOfDay(due).getTime() - startOfDay(ref).getTime()
  return Math.round(ms / 86400000)
}

function severityFor(days: number): ReminderSeverity {
  if (days <= 2) return 'alta'
  return 'media'
}

export interface BuildRemindersInput {
  cards: (CreditCard & { account: Account })[]
  accounts: Account[]
  txs: Tx[]
  rules: RecurringRule[]
  budgets: Budget[]
  splits: TxSplit[]
  categories: Category[]
  debts: Debt[]
  loans: Loan[]
  ref?: Date
}

/** Lista ordenada de avisos (vencidos y próximos 7 días). */
export function buildReminders(input: BuildRemindersInput): Reminder[] {
  const ref = input.ref ?? new Date()
  const out: Reminder[] = []

  // Tarjetas: fecha límite de pago con saldo por pagar.
  for (const card of input.cards) {
    const due = nextDueDate(card, ref)
    const days = daysUntil(due, ref)
    if (days > REMINDER_WINDOW_DAYS) continue
    // Lo que se debe de la tarjeta = saldo de su cuenta de crédito.
    const amount = Math.max(0, accountBalance(card.account, input.txs))
    if (amount <= 0) continue
    out.push({
      kind: 'tarjeta',
      label: `Pagar tarjeta · ${card.account.name}`,
      due,
      amount,
      severity: severityFor(days),
    })
  }

  // Recurrentes próximos (o vencidos).
  for (const rule of input.rules) {
    if (!rule.is_active) continue
    const due = parseDay(rule.next_date)
    const days = daysUntil(due, ref)
    if (days > REMINDER_WINDOW_DAYS) continue
    out.push({
      kind: 'recurrente',
      label: `Pago recurrente · ${rule.name}`,
      due,
      amount: Number(rule.amount),
      severity: severityFor(days),
    })
  }

  // Presupuestos cerca del límite (o ya pasados).
  for (const budget of input.budgets) {
    if (!budget.is_active) continue
    const spent = budgetSpent(budget, input.txs, input.splits, input.categories, ref)
    if (!spent.alert) continue
    const name = budget.category_id
      ? (input.categories.find((c) => c.id === budget.category_id)?.name ?? 'Categoría')
      : (budget.group_name ?? 'Presupuesto')
    out.push({
      kind: 'presupuesto',
      label: `Presupuesto cerca del límite · ${name}`,
      due: startOfDay(ref),
      amount: spent.spent,
      severity: spent.percent >= 100 ? 'alta' : 'media',
    })
  }

  // Deudas y préstamos con vencimiento próximo y saldo pendiente.
  for (const d of input.debts) {
    const left = pending(d.total, d.paid)
    if (left <= 0 || !d.due_date) continue
    const due = parseDay(d.due_date)
    const days = daysUntil(due, ref)
    if (days > REMINDER_WINDOW_DAYS) continue
    out.push({
      kind: 'deuda',
      label: `Deuda · ${d.person}`,
      due,
      amount: left,
      severity: severityFor(days),
    })
  }
  for (const l of input.loans) {
    const left = pending(l.total, l.paid)
    if (left <= 0 || !l.due_date) continue
    const due = parseDay(l.due_date)
    const days = daysUntil(due, ref)
    if (days > REMINDER_WINDOW_DAYS) continue
    out.push({
      kind: 'prestamo',
      label: `Préstamo · ${l.person}`,
      due,
      amount: left,
      severity: severityFor(days),
    })
  }

  const rank: Record<ReminderSeverity, number> = { alta: 0, media: 1, baja: 2 }
  return out.sort((a, b) => {
    const byDate = a.due.getTime() - b.due.getTime()
    if (byDate !== 0) return byDate
    return rank[a.severity] - rank[b.severity]
  })
}
