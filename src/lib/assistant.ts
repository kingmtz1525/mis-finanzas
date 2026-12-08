// Asistente financiero (MIS FINANZAS, Fase 3): análisis puros sobre los
// movimientos reales del usuario. Sin Supabase aquí, para poder probarse
// sin base de datos. Nunca inventa datos: cada función devuelve sus números
// calculados y la página muestra "faltan datos" cuando no hay suficientes.
//
// REGLAS (las mismas de finance2.ts y reports.ts):
// - Solo los movimientos 'confirmado' y 'conciliado' cuentan; los 'pendiente' no.
// - Las TRANSFERENCIAS entre cuentas propias NUNCA cuentan como ingreso ni
//   gasto (ni en totales ni por categoría). La COMISIÓN de una transferencia
//   sí es un gasto.
// - Un gasto/ingreso con splits reparte su monto entre las categorías de los
//   splits; el monto total se cuenta una sola vez.
// - Todo se expresa en MXN. Si un movimiento está en otra moneda, su monto se
//   convierte con su exchange_rate histórico (toMxn de reports.ts).
// - Todos los montos se redondean a centavos con round2.
//
// UMBRALES Y DEFINICIONES (documentados, no juicios):
// - Cargo recurrente: mismo beneficiario (o misma nota cuando no hay
//   beneficiario), al menos 3 gastos en meses distintos, con montos
//   "similares": cada monto dentro del ±10% de la mediana (o ±$10 MXN si la
//   mediana es pequeña). La frecuencia se estima por la mediana de días
//   entre cargos: 6–8 días = semanal, 13–17 = quincenal, 25–35 = mensual,
//   360–370 = anual; fuera de esos rangos = irregular.
// - Anomalía: un gasto (o parte de un gasto con desglose) mayor que 2 veces
//   el promedio de los OTROS gastos de su misma categoría, con monto mínimo
//   de $500 MXN. La categoría necesita al menos 2 otros gastos para que el
//   promedio sea significativo; si no los tiene, el gasto no se evalúa.
// - Capacidad de ahorro: promedio mensual de ingresos − promedio mensual de
//   gastos, promediando solo los meses con movimientos dentro de la ventana
//   (por defecto, los últimos 6 meses incluido el actual).
// - Comparativa mensual: el mes actual contra el promedio de los meses
//   anteriores con movimientos (hasta 12 meses hacia atrás).
// - Proyección: saldo actual + neto mensual × n meses. Supone que el ritmo
//   actual (neto mensual promedio) se mantiene constante; no es una promesa.
import { round2, money } from './money'
import { pending, type Debt, type Loan } from './finance'
import {
  type Account,
  type Category,
  type CreditCard,
  type Payee,
  type Tx,
  type TxSplit,
} from './finance2'
import {
  balanceSheet,
  cashFlowSeries,
  expensesByCategory,
  monthEnd,
  monthStart,
  periodTotals,
  toMxn,
  txCategoryAmounts,
} from './reports'
import {
  buildReminders,
  type BuildRemindersInput,
  type Reminder,
} from './reminders'

export type { Reminder, BuildRemindersInput }

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? round2((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid]
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function isCounted(tx: Tx): boolean {
  return tx.status !== 'pendiente'
}

// ------------------------------------------------------- cargos recurrentes ---

export type RecurringFrequency = 'semanal' | 'quincenal' | 'mensual' | 'anual' | 'irregular'

export interface RecurringCharge {
  payeeId: string | null
  /** Nombre del beneficiario, o la nota del movimiento cuando no lo hay. */
  name: string
  /** Mediana de los montos en MXN. */
  amount: number
  occurrences: number
  months: number
  frequency: RecurringFrequency
  firstDate: string
  lastDate: string
  total: number
}

function frequencyFromGapDays(medianGap: number): RecurringFrequency {
  if (medianGap >= 6 && medianGap <= 8) return 'semanal'
  if (medianGap >= 13 && medianGap <= 17) return 'quincenal'
  if (medianGap >= 25 && medianGap <= 35) return 'mensual'
  if (medianGap >= 360 && medianGap <= 370) return 'anual'
  return 'irregular'
}

/**
 * Cargos que se repiten como posibles suscripciones: mismo beneficiario (o
 * misma nota) con al menos 3 gastos en meses distintos y montos similares
 * (dentro del ±10% de la mediana, o ±$10 MXN). Solo movimientos confirmados
 * o conciliados. No afirma que sea una suscripción: la página lo presenta
 * como "posible suscripción" para que el usuario lo confirme.
 */
export function detectRecurringCharges(txs: Tx[], payees: Payee[] = []): RecurringCharge[] {
  const payeeById = new Map(payees.map((p) => [p.id, p.name]))
  const groups = new Map<string, { payeeId: string | null; txs: Tx[] }>()
  for (const tx of txs) {
    if (tx.type !== 'gasto' || !isCounted(tx)) continue
    const key = tx.payee_id
      ? `payee:${tx.payee_id}`
      : tx.note?.trim()
        ? `nota:${norm(tx.note.trim())}`
        : null
    if (!key) continue // Sin beneficiario ni nota no se puede identificar el cargo.
    const group = groups.get(key) ?? { payeeId: tx.payee_id, txs: [] }
    group.txs.push(tx)
    groups.set(key, group)
  }

  const out: RecurringCharge[] = []
  for (const group of groups.values()) {
    const months = new Set(group.txs.map((t) => monthKey(new Date(t.occurred_at))))
    if (group.txs.length < 3 || months.size < 3) continue
    const amounts = group.txs.map((t) => toMxn(t, Number(t.amount)))
    const med = median(amounts)
    const tolerance = Math.max(med * 0.1, 10)
    if (amounts.some((a) => Math.abs(a - med) > tolerance)) continue
    const dates = group.txs.map((t) => new Date(t.occurred_at)).sort((a, b) => a.getTime() - b.getTime())
    const gaps: number[] = []
    for (let i = 1; i < dates.length; i++) {
      gaps.push(Math.round((dates[i].getTime() - dates[i - 1].getTime()) / 86400000))
    }
    const sorted = [...group.txs].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    const name =
      (group.payeeId ? payeeById.get(group.payeeId) : undefined) ??
      sorted[0].note?.trim() ??
      'Sin nombre'
    out.push({
      payeeId: group.payeeId,
      name,
      amount: med,
      occurrences: group.txs.length,
      months: months.size,
      frequency: frequencyFromGapDays(median(gaps)),
      firstDate: sorted[0].occurred_at,
      lastDate: sorted[sorted.length - 1].occurred_at,
      total: round2(amounts.reduce((s, a) => s + a, 0)),
    })
  }
  return out.sort((a, b) => b.total - a.total)
}

// --------------------------------------------------------- patrones de gasto ---

export interface CategoryPattern {
  categoryId: string | null
  name: string
  total: number
  count: number
  average: number
  percent: number
}

export interface WeekdayPattern {
  weekday: number
  name: string
  total: number
  count: number
  average: number
}

export interface SpendingPatterns {
  byCategory: CategoryPattern[]
  byWeekday: WeekdayPattern[]
  totalExpenses: number
  count: number
}

const WEEKDAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/**
 * Patrones de gasto: total, conteo y promedio por categoría y por día de la
 * semana. Son promedios descriptivos, sin juicios ("gastas mucho en X" no
 * aparece aquí). Los gastos con desglose se reparten por categoría; por día
 * de semana cada movimiento cuenta una sola vez con su monto total.
 */
export function spendingPatterns(
  txs: Tx[],
  splits: TxSplit[] = [],
  categories: Category[] = [],
): SpendingPatterns {
  const splitsByTx = new Map<string, TxSplit[]>()
  for (const s of splits) {
    const list = splitsByTx.get(s.transaction_id) ?? []
    list.push(s)
    splitsByTx.set(s.transaction_id, list)
  }
  const catById = new Map(categories.map((c) => [c.id, c]))
  const byCat = new Map<string | null, { total: number; count: number }>()
  const byDay: { total: number; count: number }[] = Array.from({ length: 7 }, () => ({
    total: 0,
    count: 0,
  }))
  let totalExpenses = 0
  let count = 0
  for (const tx of txs) {
    if (!isCounted(tx)) continue
    // Gasto del movimiento en MXN (transferencia: solo su comisión).
    const txExpense =
      tx.type === 'gasto'
        ? toMxn(tx, Number(tx.amount))
        : tx.type === 'transferencia'
          ? toMxn(tx, Number(tx.transfer_fee ?? 0))
          : 0
    if (txExpense <= 0) continue
    totalExpenses = round2(totalExpenses + txExpense)
    count += 1
    const weekday = new Date(tx.occurred_at).getDay()
    byDay[weekday].total = round2(byDay[weekday].total + txExpense)
    byDay[weekday].count += 1
    for (const part of txCategoryAmounts(tx, splitsByTx)) {
      if (part.kind !== 'gasto') continue
      const row = byCat.get(part.categoryId) ?? { total: 0, count: 0 }
      row.total = round2(row.total + part.amount)
      row.count += 1
      byCat.set(part.categoryId, row)
    }
  }
  const byCategory: CategoryPattern[] = [...byCat.entries()]
    .map(([categoryId, { total, count: c }]) => ({
      categoryId,
      name: categoryId ? (catById.get(categoryId)?.name ?? 'Categoría') : 'Sin categoría',
      total,
      count: c,
      average: c > 0 ? round2(total / c) : 0,
      percent: totalExpenses > 0 ? round2((total / totalExpenses) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total)
  const byWeekday: WeekdayPattern[] = byDay.map((d, i) => ({
    weekday: i,
    name: WEEKDAY_NAMES[i],
    total: d.total,
    count: d.count,
    average: d.count > 0 ? round2(d.total / d.count) : 0,
  }))
  return { byCategory, byWeekday, totalExpenses, count }
}

// ------------------------------------------------------- comparativa mensual ---

export interface MonthComparison {
  current: { year: number; month: number; label: string; ingresos: number; gastos: number; balance: number }
  /** Meses anteriores con movimientos que se promediaron. */
  previousMonths: number
  average: { ingresos: number; gastos: number; balance: number }
  diffIngresos: number
  diffGastos: number
  diffBalance: number
  pctIngresos: number | null
  pctGastos: number | null
}

/**
 * Mes actual contra el promedio mensual de los meses anteriores con
 * movimientos (hasta 12 meses hacia atrás). Si no hay meses anteriores con
 * datos, previousMonths es 0 y los promedios son 0: la página debe decir
 * que faltan datos en vez de comparar contra nada.
 */
export function compareWithAverage(
  txs: Tx[],
  currentMonth: { year: number; month: number },
): MonthComparison {
  const { year, month } = currentMonth
  const current = periodTotals(txs, monthStart(year, month), monthEnd(year, month))
  const label = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(
    new Date(year, month, 1),
  )
  let monthsWithData = 0
  let sumIngresos = 0
  let sumGastos = 0
  for (let back = 1; back <= 12; back++) {
    const d = new Date(year, month - back, 1)
    const t = periodTotals(txs, monthStart(d.getFullYear(), d.getMonth()), monthEnd(d.getFullYear(), d.getMonth()))
    if (t.ingresos === 0 && t.gastos === 0) continue
    monthsWithData += 1
    sumIngresos += t.ingresos
    sumGastos += t.gastos
  }
  const average =
    monthsWithData > 0
      ? {
          ingresos: round2(sumIngresos / monthsWithData),
          gastos: round2(sumGastos / monthsWithData),
          balance: round2((sumIngresos - sumGastos) / monthsWithData),
        }
      : { ingresos: 0, gastos: 0, balance: 0 }
  const pct = (next: number, prev: number) =>
    prev !== 0 ? round2(((next - prev) / Math.abs(prev)) * 100) : null
  return {
    current: { year, month, label, ...current },
    previousMonths: monthsWithData,
    average,
    diffIngresos: round2(current.ingresos - average.ingresos),
    diffGastos: round2(current.gastos - average.gastos),
    diffBalance: round2(current.balance - average.balance),
    pctIngresos: pct(current.ingresos, average.ingresos),
    pctGastos: pct(current.gastos, average.gastos),
  }
}

// ----------------------------------------------------------------- anomalías ---

export const ANOMALY_MIN_AMOUNT_MXN = 500
export const ANOMALY_RATIO = 2
export const ANOMALY_MIN_OTHERS = 2

export interface Anomaly {
  tx: Tx
  categoryId: string | null
  categoryName: string
  amount: number
  categoryAverage: number
  ratio: number
}

/**
 * Gastos mucho mayores que el promedio de su categoría. UMBRAL: el gasto
 * supera 2 veces el promedio de los OTROS gastos de su misma categoría
 * (sin contar el gasto evaluado, para que no se infle a sí mismo), el monto
 * es de al menos $500 MXN, y la categoría tiene al menos 2 otros gastos para
 * que el promedio sea significativo. Un gasto alto en una categoría donde
 * todo es alto no es anomalía: es su nivel normal.
 */
export function detectAnomalies(
  txs: Tx[],
  splits: TxSplit[] = [],
  categories: Category[] = [],
): Anomaly[] {
  const splitsByTx = new Map<string, TxSplit[]>()
  for (const s of splits) {
    const list = splitsByTx.get(s.transaction_id) ?? []
    list.push(s)
    splitsByTx.set(s.transaction_id, list)
  }
  const catById = new Map(categories.map((c) => [c.id, c]))
  interface Part {
    tx: Tx
    categoryId: string | null
    amount: number
  }
  const parts: Part[] = []
  for (const tx of txs) {
    if (!isCounted(tx)) continue
    for (const part of txCategoryAmounts(tx, splitsByTx)) {
      if (part.kind !== 'gasto') continue
      parts.push({ tx, categoryId: part.categoryId, amount: part.amount })
    }
  }
  const byCat = new Map<string | null, Part[]>()
  for (const p of parts) {
    const list = byCat.get(p.categoryId) ?? []
    list.push(p)
    byCat.set(p.categoryId, list)
  }
  const out: Anomaly[] = []
  for (const [categoryId, list] of byCat) {
    for (const part of list) {
      if (part.amount < ANOMALY_MIN_AMOUNT_MXN) continue
      // Promedio de los OTROS gastos de la categoría (sin este movimiento).
      const others = list.filter((p) => p.tx.id !== part.tx.id)
      if (others.length < ANOMALY_MIN_OTHERS) continue
      const avg = round2(others.reduce((s, p) => s + p.amount, 0) / others.length)
      if (avg <= 0) continue
      if (part.amount <= ANOMALY_RATIO * avg) continue
      out.push({
        tx: part.tx,
        categoryId,
        categoryName: categoryId ? (catById.get(categoryId)?.name ?? 'Categoría') : 'Sin categoría',
        amount: part.amount,
        categoryAverage: avg,
        ratio: round2(part.amount / avg),
      })
    }
  }
  return out.sort((a, b) => b.ratio - a.ratio)
}

// -------------------------------------------------------- capacidad de ahorro ---

export interface SavingsCapacity {
  months: number
  monthsWithData: number
  avgIngresos: number
  avgGastos: number
  capacity: number
}

/**
 * Capacidad de ahorro: ingresos promedio − gastos promedio mensuales, sobre
 * los últimos `months` meses (incluido el actual). Solo se promedian los
 * meses con movimientos; si monthsWithData es 0 no hay de dónde calcular y
 * la página debe decir que faltan datos.
 */
export function savingsCapacity(txs: Tx[], months = 6, ref = new Date()): SavingsCapacity {
  const series = cashFlowSeries(txs, months, ref)
  const withData = series.filter((p) => p.ingresos > 0 || p.gastos > 0)
  if (withData.length === 0) {
    return { months, monthsWithData: 0, avgIngresos: 0, avgGastos: 0, capacity: 0 }
  }
  const avgIngresos = round2(
    withData.reduce((s, p) => s + p.ingresos, 0) / withData.length,
  )
  const avgGastos = round2(withData.reduce((s, p) => s + p.gastos, 0) / withData.length)
  return {
    months,
    monthsWithData: withData.length,
    avgIngresos,
    avgGastos,
    capacity: round2(avgIngresos - avgGastos),
  }
}

// -------------------------------------------------------------- proyección ---

export interface BalanceProjection {
  assumption: string
  projections: { months: number; projected: number }[]
}

/**
 * Proyección del saldo: saldo actual + neto mensual × n meses. La suposición
 * se devuelve como texto para mostrarla en la UI: el ritmo actual se
 * mantiene constante. No predice nada: si el ritmo cambia, la proyección
 * cambia.
 */
export function projectBalance(
  currentTotalBalance: number,
  monthlyNet: number,
  months: number[] = [3, 6],
): BalanceProjection {
  return {
    assumption:
      'Supone que tu neto mensual actual (ingresos − gastos) se mantiene constante cada mes. Si tu ritmo cambia, la proyección cambia.',
    projections: [...months]
      .sort((a, b) => a - b)
      .map((n) => ({
        months: n,
        projected: round2(Number(currentTotalBalance) + Number(monthlyNet) * n),
      })),
  }
}

// ------------------------------------------------------------------- alertas ---

/**
 * Alertas reales reutilizando buildReminders (reminders.ts): presupuesto
 * por rebasar su umbral de alerta, tarjeta cerca de su fecha límite de pago
 * (próximos 7 días o vencida), pago recurrente próximo, deuda o préstamo
 * con vencimiento próximo. Mismo orden: por fecha de vencimiento, primero
 * la severidad alta.
 */
export function buildAlerts(input: BuildRemindersInput): Reminder[] {
  return buildReminders(input)
}

// ----------------------------------------------------------------- preguntas ---

export interface AssistantData {
  txs: Tx[]
  splits: TxSplit[]
  categories: Category[]
  accounts: Account[]
  debts: Debt[]
  loans: Loan[]
  cards: (CreditCard & { account: Account })[]
  ref?: Date
}

export interface AssistantAnswer {
  matched: boolean
  kind: 'gasto_categoria' | 'deuda_total' | 'ingreso_mes' | 'gasto_mes' | 'ahorro' | null
  answer: string
  values?: Record<string, number>
}

const SUGGESTED_QUESTIONS = [
  '¿Cuánto gasté en comida este mes?',
  '¿Cuánto gané este mes?',
  '¿Cuánto debo en total?',
  '¿Cuánto puedo ahorrar?',
]

export { SUGGESTED_QUESTIONS }

/** Lo que debes en total: deudas por pagar + préstamos obtenidos + tarjetas. */
export function totalDebt(
  debts: Debt[],
  loans: Loan[],
  accounts: Account[],
  txs: Tx[],
  cards: (CreditCard & { account: Account })[],
): { deudas: number; prestamos: number; tarjetas: number; total: number } {
  const deudas = round2(
    debts
      .filter((d) => d.direction === 'por_pagar')
      .reduce((s, d) => s + pending(d.total, d.paid), 0),
  )
  const prestamos = round2(
    loans
      .filter((l) => l.direction === 'obtenido')
      .reduce((s, l) => s + pending(l.total, l.paid), 0),
  )
  const sheet = balanceSheet(accounts, txs)
  const balanceById = new Map(sheet.accounts.map((r) => [r.account.id, r.balance]))
  const tarjetas = round2(
    cards.reduce((s, c) => s + Math.max(0, balanceById.get(c.account_id) ?? 0), 0),
  )
  return { deudas, prestamos, tarjetas, total: round2(deudas + prestamos + tarjetas) }
}

const NO_MATCH_ANSWER =
  'No puedo responder esa pregunta con tus datos. Puedo decirte cuánto gastaste en una categoría este mes, cuánto gastaste en total este mes, cuánto ganaste este mes, cuánto debes en total o cuánto puedes ahorrar.'

/**
 * Preguntas predefinidas por palabras clave, respondidas CALCULANDO desde
 * los datos reales, no con texto fijo. Cada respuesta incluye los números
 * calculados. Si la pregunta no coincide con ninguna plantilla, lo dice
 * honestamente en vez de inventar una respuesta.
 */
export function answerQuestion(question: string, data: AssistantData): AssistantAnswer {
  const q = norm(question)
  const ref = data.ref ?? new Date()
  const year = ref.getFullYear()
  const month = ref.getMonth()
  const monthLabel = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(ref)
  const totals = periodTotals(data.txs, monthStart(year, month), monthEnd(year, month))

  // ¿Cuánto debo en total? (deudas por pagar + préstamos obtenidos + tarjetas)
  if (/\bdebo\b/.test(q) || q.includes('deuda') || q.includes('debo en total')) {
    const debt = totalDebt(data.debts, data.loans, data.accounts, data.txs, data.cards)
    return {
      matched: true,
      kind: 'deuda_total',
      answer: `Debes ${money(debt.total)} en total: ${money(debt.deudas)} en deudas por pagar, ${money(debt.prestamos)} en préstamos obtenidos y ${money(debt.tarjetas)} en tarjetas de crédito.`,
      values: debt,
    }
  }

  // ¿Cuánto puedo ahorrar?
  if (q.includes('ahorr')) {
    const cap = savingsCapacity(data.txs, 6, ref)
    if (cap.monthsWithData === 0) {
      return {
        matched: true,
        kind: 'ahorro',
        answer:
          'Aún no hay suficientes movimientos para calcular cuánto puedes ahorrar. Registra ingresos y gastos durante al menos un mes y vuelve a preguntar.',
        values: { avgIngresos: 0, avgGastos: 0, capacity: 0 },
      }
    }
    return {
      matched: true,
      kind: 'ahorro',
      answer: `Con tu ritmo de los últimos ${cap.monthsWithData} ${cap.monthsWithData === 1 ? 'mes' : 'meses'}, ganas en promedio ${money(cap.avgIngresos)} y gastas ${money(cap.avgGastos)} al mes, así que podrías ahorrar ${money(cap.capacity)} al mes. Es un promedio de tus datos reales, no una meta.`,
      values: { avgIngresos: cap.avgIngresos, avgGastos: cap.avgGastos, capacity: cap.capacity },
    }
  }

  // ¿Cuánto gané este mes?
  if (q.includes('gan') || q.includes('ingres')) {
    return {
      matched: true,
      kind: 'ingreso_mes',
      answer: `En ${monthLabel} ganaste ${money(totals.ingresos)}.`,
      values: { ingresos: totals.ingresos },
    }
  }

  // ¿Cuánto gasté en <categoría> este mes? La categoría se detecta por su
  // nombre dentro de la pregunta.
  if (q.includes('gast')) {
    const cat = data.categories.find((c) => q.includes(norm(c.name)))
    if (cat) {
      const rows = expensesByCategory(
        data.txs,
        data.splits,
        data.categories,
        monthStart(year, month),
        monthEnd(year, month),
      )
      const row = rows.find((r) => r.categoryId === cat.id)
      const total = row?.total ?? 0
      const count = row?.count ?? 0
      return {
        matched: true,
        kind: 'gasto_categoria',
        answer:
          total > 0
            ? `En ${monthLabel} gastaste ${money(total)} en ${cat.name}, en ${count} ${count === 1 ? 'movimiento' : 'movimientos'}.`
            : `En ${monthLabel} no registraste gastos en ${cat.name}.`,
        values: { total, count },
      }
    }
    // ¿Cuánto gasté este mes? (sin categoría)
    return {
      matched: true,
      kind: 'gasto_mes',
      answer: `En ${monthLabel} gastaste ${money(totals.gastos)} en total.`,
      values: { gastos: totals.gastos },
    }
  }

  return { matched: false, kind: null, answer: NO_MATCH_ANSWER }
}
