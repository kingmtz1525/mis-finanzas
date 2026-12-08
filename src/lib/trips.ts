// Viajes (modo viaje, MIS FINANZAS Fase 4).
// Acceso a datos sobre finance_trips (migración 0005) y totales puros del
// viaje. Sigue el patrón de goals.ts / data2.ts: supabase.from(...)
// .select/insert/update/delete y throw err(error). Los cálculos viven aquí
// solo como funciones puras sobre datos que ya existen; los totales NUNCA
// se guardan en la base.
//
// REGLAS DE LOS TOTALES (mismas que en finance2.ts / fx.ts):
// - Solo cuentan los movimientos del viaje (trip_id) confirmados o
//   conciliados; los 'pendiente' no mueven totales y los borrados
//   (deleted_at) no cuentan.
// - Las TRANSFERENCIAS nunca cuentan como ingreso ni gasto: solo su
//   comisión cuenta como gasto (en la moneda del movimiento).
// - Los montos se suman en la moneda del viaje: cada movimiento se
//   convierte con el tipo vigente en su fecha (occurred_at). Si falta el
//   tipo de cambio de algún movimiento, ese movimiento queda fuera y el
//   equivalente en MXN es null: NUNCA se inventa un tipo de cambio.
import { supabase } from './supabase'
import { assertWritable } from './readOnly'
import { round2 } from './money'
import { countsForBalance, type ExchangeRate, type Tx } from './finance2'
import { convertAmount, convertToMxn } from './fx'

function err(e: unknown): Error {
  return e instanceof Error ? e : new Error('Error de conexión')
}

/** Un viaje (tabla finance_trips, migración 0005). */
export interface Trip {
  id: string
  user_id: string
  name: string
  start_date: string
  end_date: string | null
  currency: string
  budget_amount: number
  note: string
  is_active: boolean
  created_at: string
}

export interface TripInput {
  name: string
  startDate: string
  endDate?: string | null
  currency?: string
  budgetAmount: number
  note?: string
}

/**
 * Valida los datos de un viaje antes de guardarlo. Devuelve el mensaje de
 * error en español o null si todo es válido. Las mismas reglas que los
 * CHECK de la migración 0005 (nombre 1–80, moneda de 3 letras,
 * presupuesto >= 0, fin >= inicio, nota <= 300 caracteres).
 */
export function validateTripInput(input: TripInput): string | null {
  const name = input.name.trim()
  if (name.length === 0) return 'Escribe un nombre para el viaje.'
  if (name.length > 80) return 'El nombre debe tener como máximo 80 caracteres.'
  if (!input.startDate) return 'Elige la fecha de inicio del viaje.'
  if (input.endDate && input.endDate < input.startDate) {
    return 'La fecha de fin no puede ser anterior a la de inicio.'
  }
  const currency = (input.currency ?? 'MXN').trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) return 'La moneda debe ser un código de 3 letras (MXN, USD, EUR…).'
  if (!Number.isFinite(input.budgetAmount) || input.budgetAmount < 0) {
    return 'El presupuesto debe ser 0 o más.'
  }
  if ((input.note ?? '').length > 300) return 'La nota debe tener como máximo 300 caracteres.'
  return null
}

/** Formatea un monto en la moneda dada (es-MX); si el código no es válido, texto plano. */
export function moneyIn(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: currency.trim().toUpperCase(),
    }).format(amount)
  } catch {
    return `${currency.trim().toUpperCase()} ${round2(amount).toFixed(2)}`
  }
}

// ------------------------------------------------------------------ datos ---

export async function fetchTrips(userId: string): Promise<Trip[]> {
  const { data, error } = await supabase
    .from('finance_trips')
    .select('*')
    .eq('user_id', userId)
    .order('start_date', { ascending: false })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as Trip[]
}

export async function createTrip(input: TripInput & { userId: string }): Promise<Trip> {
  assertWritable()
  const validation = validateTripInput(input)
  if (validation) throw new Error(validation)
  const { data, error } = await supabase
    .from('finance_trips')
    .insert({
      user_id: input.userId,
      name: input.name.trim(),
      start_date: input.startDate,
      end_date: input.endDate ?? null,
      currency: (input.currency ?? 'MXN').trim().toUpperCase(),
      budget_amount: round2(input.budgetAmount),
      note: (input.note ?? '').trim(),
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as Trip
}

export async function updateTrip(id: string, patch: Partial<TripInput>): Promise<void> {
  assertWritable()
  if (patch.name !== undefined || patch.budgetAmount !== undefined) {
    const validation = validateTripInput({
      name: patch.name ?? 'x',
      startDate: patch.startDate ?? '2000-01-01',
      endDate: patch.endDate,
      currency: patch.currency,
      budgetAmount: patch.budgetAmount ?? 0,
      note: patch.note,
    })
    if (validation) throw new Error(validation)
  }
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.startDate !== undefined) row.start_date = patch.startDate
  if (patch.endDate !== undefined) row.end_date = patch.endDate
  if (patch.currency !== undefined) row.currency = patch.currency.trim().toUpperCase()
  if (patch.budgetAmount !== undefined) row.budget_amount = round2(patch.budgetAmount)
  if (patch.note !== undefined) row.note = patch.note.trim()
  if (Object.keys(row).length === 0) return
  const { error } = await supabase.from('finance_trips').update(row).eq('id', id)
  if (error) throw err(error)
}

/** Desactiva un viaje (deja de mostrarse como activo, no se borra). */
export async function deactivateTrip(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase
    .from('finance_trips')
    .update({ is_active: false })
    .eq('id', id)
  if (error) throw err(error)
}

/** Reactiva un viaje desactivado. */
export async function reactivateTrip(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase
    .from('finance_trips')
    .update({ is_active: true })
    .eq('id', id)
  if (error) throw err(error)
}

/** Borra un viaje para siempre. Sus movimientos NO se borran: quedan sin
 *  viaje (trip_id en null, por el on delete set null de la migración 0005). */
export async function deleteTrip(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase.from('finance_trips').delete().eq('id', id)
  if (error) throw err(error)
}

// ----------------------------------------------------------------- totales ---

export interface TripTotals {
  /** Gastado en la moneda del viaje (gastos + comisiones de transferencia). */
  spent: number
  /** Ingresos del viaje, en la moneda del viaje. */
  income: number
  /** Presupuesto menos gastado, en la moneda del viaje (negativo si se rebasó). */
  remaining: number
  /** % del presupuesto consumido (puede pasar de 100; 0 si no hay presupuesto). */
  percent: number
  /** Gastado convertido a MXN; null si algún movimiento no tiene tipo de cambio. */
  spentMxn: number | null
  /** Ingresos convertidos a MXN; null si algún movimiento no tiene tipo de cambio. */
  incomeMxn: number | null
  /** Movimientos del viaje que sí contaron en los totales. */
  txCount: number
  /** true si algún movimiento quedó fuera por falta de tipo de cambio. */
  missingRate: boolean
}

/**
 * Totales de un viaje a partir de sus movimientos. `txs` puede ser la lista
 * completa de movimientos visibles: aquí se filtran los del viaje
 * (trip_id), los vigentes (deleted_at null) y los confirmados/conciliados.
 * Cada movimiento se convierte a la moneda del viaje (y a MXN) con el tipo
 * vigente en su fecha; sin tipo de cambio, el movimiento queda fuera y el
 * equivalente en MXN es null (nunca se inventa un tipo).
 */
export function tripTotals(
  trip: Trip,
  txs: Tx[],
  rates: ExchangeRate[] = [],
): TripTotals {
  const budget = Number(trip.budget_amount)
  let spent = 0
  let income = 0
  let spentMxn = 0
  let incomeMxn = 0
  let spentMxnOk = true
  let incomeMxnOk = true
  let txCount = 0
  let missingRate = false

  for (const tx of txs) {
    if (tx.trip_id !== trip.id) continue
    if (tx.deleted_at) continue
    if (!countsForBalance(tx.status)) continue
    const date = tx.occurred_at.slice(0, 10)
    // La transferencia solo aporta su comisión como gasto.
    const kind: 'gasto' | 'ingreso' | 'comision' =
      tx.type === 'ingreso' ? 'ingreso' : tx.type === 'gasto' ? 'gasto' : 'comision'
    const amount = kind === 'comision' ? Number(tx.transfer_fee ?? 0) : Number(tx.amount)
    if (amount === 0) {
      txCount += 1
      continue
    }
    const inTrip = convertAmount(amount, tx.currency, trip.currency, rates, date)
    const inMxn = convertToMxn(amount, tx.currency, rates, date)
    if (inTrip === null || inMxn === null) {
      missingRate = true
      if (kind === 'ingreso') incomeMxnOk = false
      else spentMxnOk = false
      continue
    }
    txCount += 1
    if (kind === 'ingreso') {
      income += inTrip
      incomeMxn += inMxn
    } else {
      spent += inTrip
      spentMxn += inMxn
    }
  }

  spent = round2(spent)
  income = round2(income)
  return {
    spent,
    income,
    remaining: round2(budget - spent),
    percent: budget > 0 ? round2((spent / budget) * 100) : 0,
    spentMxn: spentMxnOk ? round2(spentMxn) : null,
    incomeMxn: incomeMxnOk ? round2(incomeMxn) : null,
    txCount,
    missingRate,
  }
}
