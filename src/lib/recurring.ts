// Lógica de movimientos recurrentes (MIS FINANZAS, Fase 2): cálculo puro de
// ocurrencias + generación real de movimientos con los fetchers de data2.ts.
//
// REGLAS:
// - Una regla genera movimientos en sus fechas de ocurrencia según frequency
//   (diario, semanal, quincenal, mensual, anual) e interval (cada N periodos).
// - Se respeta end_date (no hay ocurrencias después) e is_active (una regla
//   inactiva nunca genera).
// - "Toca" una regla cuando su next_date es hoy o ya pasó (next_date <= hoy).
// - Al generar, next_date avanza a la siguiente ocurrencia: una segunda
//   generación el mismo día no duplica movimientos.
// - Una transferencia recurrente exige dest_account_id distinto de
//   account_id; si no lo tiene, se salta y se reporta (no se crea nada).
// - La comisión de transferencia, si la hay, es gasto: RecurringRule no tiene
//   campo de comisión, así que las transferencias generadas llevan comisión 0.
// - Los movimientos generados quedan marcados con is_recurring y
//   recurring_rule_id (data2.ts ya acepta esos campos).
import type { RecurringFrequency, RecurringRule, TxType } from './finance2'
import type { CreateTransactionInput } from './data2'

/** 'YYYY-MM-DD' (hora local) a Date a medianoche local. */
export function parseDay(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Date a 'YYYY-MM-DD' (hora local). */
export function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Fecha ISO a mediodía local (evita que el huso horario mueva el día). */
export function dayToISODateTime(isoDate: string): string {
  const d = parseDay(isoDate)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0).toISOString()
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
}

function addMonths(d: Date, n: number): Date {
  const day = d.getDate()
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  return new Date(target.getFullYear(), target.getMonth(), Math.min(day, last))
}

const STEP_DAYS: Record<RecurringFrequency, number | null> = {
  diario: 1,
  semanal: 7,
  quincenal: 15,
  mensual: null,
  anual: null,
}

/** Avanza una fecha un periodo de la regla (interval >= 1). */
export function stepDate(d: Date, frequency: RecurringFrequency, interval: number): Date {
  const n = Math.max(1, Math.floor(interval) || 1)
  if (frequency === 'mensual') return addMonths(d, n)
  if (frequency === 'anual') return addMonths(d, n * 12)
  return addDays(d, (STEP_DAYS[frequency] ?? 1) * n)
}

/**
 * Fechas de ocurrencia de una regla desde su next_date hasta `upTo`
 * (inclusive), respetando end_date. Como máximo `maxCount` fechas, para que
 * una regla atrasada mucho tiempo no genere cientos de movimientos de golpe.
 */
export function occurrenceDates(
  rule: RecurringRule,
  upTo: Date | string,
  maxCount = 24,
): string[] {
  if (!rule.is_active) return []
  const limit = typeof upTo === 'string' ? parseDay(upTo) : upTo
  const end = rule.end_date ? parseDay(rule.end_date) : null
  const out: string[] = []
  let current = parseDay(rule.next_date)
  // Seguridad: nunca más de 10 000 pasos aunque maxCount sea grande.
  let steps = 0
  while (current.getTime() <= limit.getTime() && out.length < maxCount && steps < 10000) {
    if (end && current.getTime() > end.getTime()) break
    out.push(toISODate(current))
    current = stepDate(current, rule.frequency, rule.interval)
    steps++
  }
  return out
}

/** Primera ocurrencia estrictamente posterior a `date` (null si ya terminó). */
export function nextOccurrenceAfter(
  rule: RecurringRule,
  date: Date | string,
): string | null {
  const ref = typeof date === 'string' ? parseDay(date) : date
  const end = rule.end_date ? parseDay(rule.end_date) : null
  let current = parseDay(rule.next_date)
  let steps = 0
  while (current.getTime() <= ref.getTime() && steps < 10000) {
    current = stepDate(current, rule.frequency, rule.interval)
    steps++
  }
  if (end && current.getTime() > end.getTime()) return null
  return toISODate(current)
}

/** Próximas N ocurrencias de una regla a partir de su next_date. */
export function upcomingOccurrences(rule: RecurringRule, count = 5): string[] {
  if (!rule.is_active) return []
  const end = rule.end_date ? parseDay(rule.end_date) : null
  const out: string[] = []
  let current = parseDay(rule.next_date)
  let steps = 0
  while (out.length < count && steps < 10000) {
    if (end && current.getTime() > end.getTime()) break
    out.push(toISODate(current))
    current = stepDate(current, rule.frequency, rule.interval)
    steps++
  }
  return out
}

/** ¿La regla "toca" hoy (o ya se pasó su fecha)? Solo reglas activas. */
export function isDue(rule: RecurringRule, ref: Date | string = new Date()): boolean {
  if (!rule.is_active) return false
  const today = typeof ref === 'string' ? parseDay(ref) : ref
  const next = parseDay(rule.next_date)
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return next.getTime() <= dayStart.getTime()
}

/** Reglas que tocan en la fecha dada, ordenadas por próxima fecha. */
export function dueRules(rules: RecurringRule[], ref: Date | string = new Date()): RecurringRule[] {
  return rules
    .filter((r) => isDue(r, ref))
    .sort((a, b) => a.next_date.localeCompare(b.next_date))
}

export interface GenerateDeps {
  createTransaction: (input: CreateTransactionInput) => Promise<unknown>
  updateRecurringRule: (id: string, patch: { nextDate?: string; is_active?: boolean }) => Promise<void>
  /** Moneda de cada cuenta (para el movimiento generado); si falta, MXN. */
  currencyByAccount?: Record<string, string>
}

export interface GenerateResult {
  generated: { ruleId: string; ruleName: string; dates: string[] }[]
  skipped: { ruleId: string; ruleName: string; reason: string }[]
  /** Total de movimientos creados. */
  total: number
}

/**
 * Genera los movimientos de las reglas que tocan (next_date <= hoy) y avanza
 * su next_date a la siguiente ocurrencia. Cada regla genera como máximo una
 * ocurrencia por fecha pendiente; al avanzar next_date, una segunda llamada
 * el mismo día ya no encuentra nada que generar (sin duplicados).
 */
export async function generateDueTransactions(
  rules: RecurringRule[],
  ref: Date | string,
  deps: GenerateDeps,
): Promise<GenerateResult> {
  const today = typeof ref === 'string' ? parseDay(ref) : ref
  const result: GenerateResult = { generated: [], skipped: [], total: 0 }
  for (const rule of dueRules(rules, today)) {
    if (rule.type === 'transferencia') {
      if (!rule.dest_account_id) {
        result.skipped.push({
          ruleId: rule.id,
          ruleName: rule.name,
          reason: 'La transferencia no tiene cuenta destino.',
        })
        continue
      }
      if (rule.dest_account_id === rule.account_id) {
        result.skipped.push({
          ruleId: rule.id,
          ruleName: rule.name,
          reason: 'La cuenta destino debe ser distinta de la cuenta origen.',
        })
        continue
      }
    }
    const dates = occurrenceDates(rule, today)
    if (dates.length === 0) {
      // La regla terminó (end_date ya pasó): se desactiva para no volver a tocar.
      await deps.updateRecurringRule(rule.id, { is_active: false })
      result.skipped.push({
        ruleId: rule.id,
        ruleName: rule.name,
        reason: 'La regla llegó a su fecha de fin.',
      })
      continue
    }
    const currency = deps.currencyByAccount?.[rule.account_id] ?? 'MXN'
    const note = rule.note ? `${rule.name} — ${rule.note}` : rule.name
    for (const date of dates) {
      const input: CreateTransactionInput = {
        userId: rule.user_id,
        type: rule.type as TxType,
        accountId: rule.account_id,
        destAccountId: rule.type === 'transferencia' ? rule.dest_account_id : null,
        amount: Number(rule.amount),
        currency,
        occurredAt: dayToISODateTime(date),
        categoryId: rule.category_id,
        note,
        payeeId: rule.payee_id,
        status: 'confirmado',
        transferFee: rule.type === 'transferencia' ? Number(rule.transfer_fee ?? 0) : 0,
        isRecurring: true,
        recurringRuleId: rule.id,
      }
      await deps.createTransaction(input)
      result.total++
    }
    const next = nextOccurrenceAfter(rule, today)
    if (next) {
      await deps.updateRecurringRule(rule.id, { nextDate: next })
    } else {
      await deps.updateRecurringRule(rule.id, { is_active: false })
    }
    result.generated.push({ ruleId: rule.id, ruleName: rule.name, dates })
  }
  return result
}
