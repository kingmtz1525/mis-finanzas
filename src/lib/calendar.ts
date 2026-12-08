// Calendario de MIS FINANZAS (Fase 3): vista mensual con los movimientos
// reales del mes, los vencimientos y las ocurrencias recurrentes, y el saldo
// proyectado por día. Función pura: sin Supabase, para poder probarse sin
// base de datos. Solo usa datos que existen en la app.
//
// FUENTES DE EVENTOS (nada inventado):
// - Movimientos reales: finance_transactions con occurred_at en el mes
//   (ingreso/gasto; de una transferencia solo se muestra la comisión como
//   gasto, porque el traspaso entre cuentas propias no es ingreso ni gasto).
// - Vencimiento de tarjeta: payment_due_day de finance_credit_cards, con
//   monto = saldo actual de su cuenta de crédito (lo que se debe). Sin
//   saldo, no hay vencimiento que mostrar.
// - Vencimiento de deuda/préstamo: due_date de finance_debts y
//   finance_loans (la columna SÍ existe en la migración 0001), con monto =
//   lo pendiente (total − paid). Sin due_date o ya saldado, no hay evento.
// - Recurrente: ocurrencias dentro del mes generadas desde next_date de
//   finance_recurring_rules (reglas activas, respetando end_date).
//
// SALDO PROYECTADO DEL DÍA (definición exacta):
//   saldoProyectado(día) = saldo actual + netos futuros del mes hasta ese día
// - Saldo actual (base): suma de los saldos de las cuentas de ACTIVO
//   activas, en MXN con el tipo de cambio histórico de cada movimiento
//   (balanceAtMxn de reports.ts, igual que los informes).
// - Netos futuros: efectos en efectivo de los eventos PROYECTADOS
//   (recurrentes y vencimientos) con fecha efectiva <= día. La fecha
//   efectiva de un recurrente es su fecha de ocurrencia (solo ocurrencias
//   con fecha >= hoy) y la de un vencimiento es max(fecha de vencimiento,
//   hoy): un vencimiento ya pasado y sin pagar sigue pendiente, así que se
//   descuenta desde hoy.
// - Los movimientos REALES no se suman: ya están dentro del saldo actual.
//   Las ocurrencias recurrentes pasadas se muestran pero no se proyectan,
//   porque no se sabe si ya se registraron como movimiento real (sumarlas
//   duplicaría el efecto).
// - Un vencimiento es un recordatorio de pago, no un movimiento: pagar la
//   tarjeta o una deuda baja el efectivo (salida); cobrar una deuda o un
//   préstamo otorgado lo sube (entrada). Los totales de ingresos/gastos del
//   día incluyen los vencimientos por ese mismo motivo.
import { round2 } from './money'
import { pending, type Debt, type Loan } from './finance'
import {
  isLiability,
  txEffectOnAccount,
  type Account,
  type CreditCard,
  type RecurringFrequency,
  type RecurringRule,
  type Tx,
} from './finance2'
import { balanceAtMxn, toMxn } from './reports'

export type CalendarEventType = 'ingreso' | 'gasto' | 'vencimiento' | 'recurrente'

export interface CalendarEvent {
  /** Fecha local 'YYYY-MM-DD'. */
  fecha: string
  tipo: CalendarEventType
  etiqueta: string
  /** Monto en MXN (0 cuando el evento no mueve dinero, p. ej. transferencia sin comisión). */
  monto: number
}

export interface CalendarDay {
  fecha: string
  /** Día del mes (1–31). */
  day: number
  /** Día de la semana, 0 = domingo. */
  weekday: number
  eventos: CalendarEvent[]
  ingresos: number
  gastos: number
  /** Saldo actual + netos futuros del mes hasta este día (ver arriba). */
  saldoProyectado: number
}

export interface CalendarMonth {
  year: number
  /** Mes 0–11, como en Date. */
  month: number
  label: string
  /** Saldo actual base de la proyección (efectivo en cuentas de activo). */
  saldoBase: number
  days: CalendarDay[]
}

/** Regla recurrente tal como llega de la base (la migración 0004 agregó
 *  transfer_fee; el tipo de finance2.ts aún no lo incluye). */
export type CalendarRecurringRule = RecurringRule & { transfer_fee?: number | null }

export interface CalendarInput {
  accounts: Account[]
  transactions: Tx[]
  creditCards: CreditCard[]
  debts: Debt[]
  loans: Loan[]
  recurringRules: CalendarRecurringRule[]
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 'YYYY-MM-DD' (o ISO con hora) a fecha local de medianoche. */
function parseDate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

function clampDay(year: number, month: number, day: number): Date {
  const last = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, Math.min(day, last))
}

function advanceRecurring(d: Date, frequency: RecurringFrequency, interval: number): Date {
  const step = Math.max(1, interval)
  switch (frequency) {
    case 'diario':
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + step)
    case 'semanal':
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * step)
    case 'quincenal':
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 14 * step)
    case 'mensual':
      return clampDay(d.getFullYear(), d.getMonth() + step, d.getDate())
    case 'anual':
      return clampDay(d.getFullYear() + step, d.getMonth(), d.getDate())
  }
}

/** Ocurrencias de una regla dentro del mes (desde next_date en adelante). */
function occurrencesInMonth(rule: CalendarRecurringRule, year: number, month: number): Date[] {
  if (!rule.is_active) return []
  const start = new Date(year, month, 1)
  const end = new Date(year, month + 1, 1)
  const endDate = rule.end_date ? parseDate(rule.end_date) : null
  const out: Date[] = []
  let d = parseDate(rule.next_date)
  let guard = 0
  while (d < start && guard < 1200) {
    d = advanceRecurring(d, rule.frequency, rule.interval)
    guard += 1
  }
  guard = 0
  while (d < end && guard < 366) {
    if (!endDate || d <= endDate) out.push(new Date(d))
    d = advanceRecurring(d, rule.frequency, rule.interval)
    guard += 1
  }
  return out
}

/** Efecto en efectivo (cuentas de activo) de un movimiento, en MXN. */
function cashEffect(tx: Tx, accounts: Account[]): number {
  let effect = 0
  for (const a of accounts) {
    if (a.is_active && !isLiability(a.type)) effect += txEffectOnAccount(tx, a)
  }
  return round2(effect)
}

interface InternalEvent extends CalendarEvent {
  /** Efecto en efectivo si el evento se concreta (0 si no es proyectable). */
  cashEffect: number
  /** Fecha a partir de la cual el efecto entra en la proyección, o null si no se proyecta. */
  effectiveFrom: Date | null
  income: number
  expense: number
}

export function buildCalendarMonth(
  year: number,
  month: number,
  input: CalendarInput,
  ref = new Date(),
): CalendarMonth {
  const today = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate())
  const start = new Date(year, month, 1)
  const end = new Date(year, month + 1, 1)
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const accountById = new Map(input.accounts.map((a) => [a.id, a]))

  // Base: saldo actual de las cuentas de activo, en MXN.
  let saldoBase = 0
  for (const a of input.accounts) {
    if (a.is_active && !isLiability(a.type)) saldoBase += balanceAtMxn(a, input.transactions)
  }
  saldoBase = round2(saldoBase)

  const byDay = new Map<number, InternalEvent[]>()
  const push = (day: number, ev: InternalEvent) => {
    const list = byDay.get(day) ?? []
    list.push(ev)
    byDay.set(day, list)
  }

  // --- movimientos reales del mes ---
  for (const tx of input.transactions) {
    if (tx.status === 'pendiente') continue
    const d = new Date(tx.occurred_at)
    if (d < start || d >= end) continue
    const day = d.getDate()
    const label = tx.note.trim() !== '' ? tx.note.trim() : tx.type === 'ingreso' ? 'Ingreso' : 'Gasto'
    if (tx.type === 'transferencia') {
      const dest = tx.dest_account_id ? accountById.get(tx.dest_account_id) : undefined
      const fee = toMxn(tx, Number(tx.transfer_fee ?? 0))
      push(day, {
        fecha: isoLocal(d),
        tipo: 'gasto',
        etiqueta: `Transferencia a ${dest?.name ?? 'otra cuenta'}`,
        monto: fee,
        cashEffect: 0,
        effectiveFrom: null,
        income: 0,
        expense: fee,
      })
    } else if (tx.type === 'ingreso') {
      const amount = toMxn(tx, Number(tx.amount))
      push(day, {
        fecha: isoLocal(d),
        tipo: 'ingreso',
        etiqueta: label,
        monto: amount,
        cashEffect: 0,
        effectiveFrom: null,
        income: amount,
        expense: 0,
      })
    } else {
      const amount = toMxn(tx, Number(tx.amount))
      push(day, {
        fecha: isoLocal(d),
        tipo: 'gasto',
        etiqueta: label,
        monto: amount,
        cashEffect: 0,
        effectiveFrom: null,
        income: 0,
        expense: amount,
      })
    }
  }

  // --- vencimientos de tarjetas (fecha límite de pago del mes) ---
  for (const card of input.creditCards) {
    const account = accountById.get(card.account_id)
    const due = clampDay(year, month, card.payment_due_day)
    const amount = round2(Math.max(0, account ? balanceAtMxn(account, input.transactions) : 0))
    if (amount <= 0) continue
    const effective = due < today ? today : due
    push(due.getDate(), {
      fecha: isoLocal(due),
      tipo: 'vencimiento',
      etiqueta: `Pago tarjeta ${account?.name ?? 'de crédito'}`,
      monto: amount,
      cashEffect: -amount,
      effectiveFrom: effective,
      income: 0,
      expense: amount,
    })
  }

  // --- vencimientos de deudas y préstamos con due_date en el mes ---
  const dueItems: { label: string; due: Date; amount: number; inflow: boolean }[] = []
  for (const debt of input.debts) {
    if (!debt.due_date) continue
    const rest = pending(Number(debt.total), Number(debt.paid))
    if (rest <= 0) continue
    const due = parseDate(debt.due_date)
    if (due < start || due >= end) continue
    dueItems.push({
      label: `Deuda ${debt.direction === 'por_pagar' ? 'por pagar' : 'por cobrar'}: ${debt.person}`,
      due,
      amount: rest,
      inflow: debt.direction === 'por_cobrar',
    })
  }
  for (const loan of input.loans) {
    if (!loan.due_date) continue
    const rest = pending(Number(loan.total), Number(loan.paid))
    if (rest <= 0) continue
    const due = parseDate(loan.due_date)
    if (due < start || due >= end) continue
    dueItems.push({
      label: `Préstamo ${loan.direction === 'obtenido' ? 'obtenido' : 'otorgado'}: ${loan.person}`,
      due,
      amount: rest,
      inflow: loan.direction === 'otorgado',
    })
  }
  for (const item of dueItems) {
    const effective = item.due < today ? today : item.due
    push(item.due.getDate(), {
      fecha: isoLocal(item.due),
      tipo: 'vencimiento',
      etiqueta: item.label,
      monto: item.amount,
      cashEffect: item.inflow ? item.amount : -item.amount,
      effectiveFrom: effective,
      income: item.inflow ? item.amount : 0,
      expense: item.inflow ? 0 : item.amount,
    })
  }

  // --- ocurrencias recurrentes del mes ---
  for (const rule of input.recurringRules) {
    for (const occ of occurrencesInMonth(rule, year, month)) {
      const pseudoTx: Tx = {
        id: `rec-${rule.id}`,
        user_id: rule.user_id,
        type: rule.type,
        account_id: rule.account_id,
        dest_account_id: rule.dest_account_id,
        amount: Number(rule.amount),
        currency: 'MXN',
        exchange_rate: null,
        occurred_at: occ.toISOString(),
        category_id: rule.category_id,
        note: rule.name,
        payee_id: rule.payee_id,
        status: 'confirmado',
        attachment_ref: null,
        is_recurring: true,
        recurring_rule_id: rule.id,
        transfer_fee: Number(rule.transfer_fee ?? 0),
        created_at: occ.toISOString(),
        deleted_at: null,
        trip_id: null,
      }
      const effect = cashEffect(pseudoTx, input.accounts)
      const future = occ >= today
      const amount = round2(Number(rule.amount))
      push(occ.getDate(), {
        fecha: isoLocal(occ),
        tipo: 'recurrente',
        etiqueta: rule.name,
        monto: amount,
        cashEffect: future ? effect : 0,
        effectiveFrom: future ? occ : null,
        income: rule.type === 'ingreso' ? amount : 0,
        expense: rule.type === 'gasto' ? amount : rule.type === 'transferencia' ? Number(rule.transfer_fee ?? 0) : 0,
      })
    }
  }

  // --- armar los días con totales y saldo proyectado ---
  const projected: { effectiveFrom: Date; cashEffect: number }[] = []
  for (const events of byDay.values()) {
    for (const ev of events) {
      if (ev.effectiveFrom && ev.cashEffect !== 0) {
        projected.push({ effectiveFrom: ev.effectiveFrom, cashEffect: ev.cashEffect })
      }
    }
  }

  const days: CalendarDay[] = []
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, month, day)
    const events = (byDay.get(day) ?? []).map((ev) => ({
      fecha: ev.fecha,
      tipo: ev.tipo,
      etiqueta: ev.etiqueta,
      monto: ev.monto,
    }))
    let ingresos = 0
    let gastos = 0
    for (const ev of byDay.get(day) ?? []) {
      ingresos += ev.income
      gastos += ev.expense
    }
    let projectedBalance = saldoBase
    for (const p of projected) {
      if (p.effectiveFrom <= date) projectedBalance += p.cashEffect
    }
    days.push({
      fecha: isoLocal(date),
      day,
      weekday: date.getDay(),
      eventos: events,
      ingresos: round2(ingresos),
      gastos: round2(gastos),
      saldoProyectado: round2(projectedBalance),
    })
  }

  return {
    year,
    month,
    label: new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(start),
    saldoBase,
    days,
  }
}
