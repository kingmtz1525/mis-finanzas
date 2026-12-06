// Lógica pura de MIS FINANZAS: saldos, pendientes y resumen. Sin Supabase
// aquí, para que se pueda probar sin base de datos.
import { round2 } from './money'

export type Scope = 'personal' | 'negocio'
export type EntryKind = 'ingreso' | 'egreso'
export type DebtDirection = 'por_pagar' | 'por_cobrar'
export type LoanDirection = 'otorgado' | 'obtenido'

export interface ManualEntry {
  id: string
  user_id: string
  scope: Scope
  kind: EntryKind
  amount: number
  category: string
  note: string
  entry_date: string
  created_at: string
}

export interface Debt {
  id: string
  user_id: string
  direction: DebtDirection
  person: string
  total: number
  paid: number
  due_date: string | null
  note: string
  created_at: string
}

export interface Loan {
  id: string
  user_id: string
  direction: LoanDirection
  person: string
  total: number
  paid: number
  due_date: string | null
  note: string
  created_at: string
}

/** Lo que falta por pagar/cobrar de una deuda o préstamo. */
export const pending = (total: number, paid: number) => Math.max(0, round2(total - paid))

/** Una deuda o préstamo queda saldado cuando lo abonado cubre el total. */
export const isSettled = (total: number, paid: number) => paid >= total

/** Límites del mes en curso (hora local del teléfono). */
export function monthBounds(d = new Date()) {
  const start = new Date(d.getFullYear(), d.getMonth(), 1)
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 1)
  return { start, end }
}

export function monthLabel(d = new Date()) {
  return new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(d)
}

/** Suma de registros manuales por tipo, ámbito y rango de fechas opcional. */
export function sumEntries(
  entries: ManualEntry[],
  kind: EntryKind,
  scope?: Scope,
  from?: Date,
  to?: Date,
) {
  let sum = 0
  for (const e of entries) {
    if (e.kind !== kind) continue
    if (scope && e.scope !== scope) continue
    if (from || to) {
      const d = new Date(`${e.entry_date}T00:00:00`)
      if (from && d < from) continue
      if (to && d >= to) continue
    }
    sum += Number(e.amount)
  }
  return round2(sum)
}

export interface SummaryInput {
  /** Registros manuales (personales y de negocio, ingresos y egresos). */
  manual: ManualEntry[]
  /** Ventas del POS completadas: total histórico y total del mes. */
  posSalesAll: number
  posSalesMonth: number
  /** Compras del POS completadas: total histórico y total del mes. */
  posPurchasesAll: number
  posPurchasesMonth: number
  /** Deudas y préstamos (se suman solo los pendientes). */
  debts: Debt[]
  loans: Loan[]
}

export interface Summary {
  /** Ingresos menos egresos de todo lo registrado (manual + POS). */
  saldo: number
  ingresos: number
  egresos: number
  /** Lo que le deben: deudas por cobrar + préstamos otorgados pendientes. */
  teDeben: number
  /** Lo que debe: deudas por pagar + préstamos obtenidos pendientes. */
  debes: number
  /** Negocio este mes: POS automático + manual de negocio. */
  negocioMesIngresos: number
  negocioMesEgresos: number
}

export function buildSummary(input: SummaryInput): Summary {
  const { start, end } = monthBounds()
  const ingresosManuales = sumEntries(input.manual, 'ingreso')
  const egresosManuales = sumEntries(input.manual, 'egreso')
  const ingresosManualesMes = sumEntries(input.manual, 'ingreso', 'negocio', start, end)
  const egresosManualesMes = sumEntries(input.manual, 'egreso', 'negocio', start, end)
  const teDeben = round2(
    input.debts
      .filter((d) => d.direction === 'por_cobrar')
      .reduce((s, d) => s + pending(d.total, d.paid), 0) +
      input.loans
        .filter((l) => l.direction === 'otorgado')
        .reduce((s, l) => s + pending(l.total, l.paid), 0),
  )
  const debes = round2(
    input.debts
      .filter((d) => d.direction === 'por_pagar')
      .reduce((s, d) => s + pending(d.total, d.paid), 0) +
      input.loans
        .filter((l) => l.direction === 'obtenido')
        .reduce((s, l) => s + pending(l.total, l.paid), 0),
  )
  const ingresos = round2(ingresosManuales + input.posSalesAll)
  const egresos = round2(egresosManuales + input.posPurchasesAll)
  return {
    saldo: round2(ingresos - egresos),
    ingresos,
    egresos,
    teDeben,
    debes,
    negocioMesIngresos: round2(input.posSalesMonth + ingresosManualesMes),
    negocioMesEgresos: round2(input.posPurchasesMonth + egresosManualesMes),
  }
}
