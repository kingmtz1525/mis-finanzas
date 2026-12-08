// Conversión multidivisa (MIS FINANZAS, Fase 2): lógica pura, sin Supabase.
//
// REGLAS:
// - Un ExchangeRate es "pesos MXN por 1 unidad" de la moneda (rate_date es la
//   fecha en que ese tipo estaba vigente).
// - MXN siempre vale 1: convertir de MXN a MXN no necesita tipo de cambio.
// - El tipo vigente en una fecha es el más reciente con rate_date <= fecha.
//   Si no hay ninguno anterior, se usa el más antiguo disponible (mejor que
//   inventar uno). Si la moneda no tiene ningún tipo registrado, se devuelve
//   null: NUNCA se inventa un tipo de cambio.
// - Todos los montos se redondean a centavos con round2 (numeric, nunca float
//   para dinero: el redondeo es solo de presentación, no de almacenamiento).
import { round2 } from './money'
import {
  accountBalance,
  countsForBalance,
  isLiability,
  type Account,
  type ExchangeRate,
  type Tx,
} from './finance2'

export const BASE_CURRENCY = 'MXN'

/** Clave 'YYYY-MM-DD' (hora local) de una fecha o de un string ISO/fecha. */
export function dateKey(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const normCurrency = (c: string) => c.trim().toUpperCase()

/**
 * Tipo de cambio vigente de una moneda en una fecha: el más reciente con
 * rate_date <= fecha; si no hay ninguno anterior, el más antiguo disponible.
 * MXN devuelve 1 sin buscar en la lista. Sin tipos registrados, null.
 */
export function findRate(
  rates: ExchangeRate[],
  currency: string,
  date: Date | string = new Date(),
): number | null {
  const code = normCurrency(currency)
  if (code === BASE_CURRENCY) return 1
  const key = dateKey(date)
  const rows = rates.filter((r) => normCurrency(r.currency) === code)
  if (rows.length === 0) return null
  const sorted = [...rows].sort((a, b) => a.rate_date.localeCompare(b.rate_date))
  let best: ExchangeRate | null = null
  for (const r of sorted) {
    if (r.rate_date <= key) best = r
    else break
  }
  // Sin tipo anterior a la fecha: el más antiguo disponible.
  return Number((best ?? sorted[0]).rate)
}

/** ¿Hay tipo de cambio para esta moneda (MXN siempre lo tiene)? */
export function hasExchangeRate(
  rates: ExchangeRate[],
  currency: string,
  date: Date | string = new Date(),
): boolean {
  return findRate(rates, currency, date) !== null
}

/** Tipo de cambio vigente hoy (o en la fecha dada) para una moneda. */
export function currentRate(
  rates: ExchangeRate[],
  currency: string,
  date: Date | string = new Date(),
): number | null {
  return findRate(rates, currency, date)
}

/** Fecha del tipo de cambio más reciente registrado para una moneda. */
export function latestRateDate(rates: ExchangeRate[], currency: string): string | null {
  const code = normCurrency(currency)
  const rows = rates.filter((r) => normCurrency(r.currency) === code)
  if (rows.length === 0) return null
  return [...rows].sort((a, b) => b.rate_date.localeCompare(a.rate_date))[0].rate_date
}

/** Monedas distintas con al menos un tipo de cambio registrado. */
export function currenciesWithRates(rates: ExchangeRate[]): string[] {
  return [...new Set(rates.map((r) => normCurrency(r.currency)))].sort()
}

/**
 * Convierte un monto de una moneda a otra. Devuelve null si falta el tipo de
 * cambio de alguna de las dos monedas (nunca inventa un tipo).
 */
export function convertAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  rates: ExchangeRate[],
  date: Date | string = new Date(),
): number | null {
  const from = normCurrency(fromCurrency)
  const to = normCurrency(toCurrency)
  if (from === to) return round2(amount)
  const rateFrom = findRate(rates, from, date)
  const rateTo = findRate(rates, to, date)
  if (rateFrom === null || rateTo === null) return null
  return round2((Number(amount) * rateFrom) / rateTo)
}

/** Convierte un monto a MXN (la moneda base de la app). */
export function convertToMxn(
  amount: number,
  currency: string,
  rates: ExchangeRate[],
  date: Date | string = new Date(),
): number | null {
  return convertAmount(amount, currency, BASE_CURRENCY, rates, date)
}

/**
 * Saldos de cuentas convertidos a MXN. Las cuentas sin tipo de cambio quedan
 * fuera de los totales y se listan en `sinTipo` para avisar al usuario.
 */
export function convertAccountBalances(
  accounts: Account[],
  txs: Tx[],
  rates: ExchangeRate[],
  date: Date | string = new Date(),
): {
  byAccount: Record<string, number | null>
  activos: number
  pasivos: number
  neto: number
  sinTipo: string[]
} {
  const byAccount: Record<string, number | null> = {}
  const missing = new Set<string>()
  let activos = 0
  let pasivos = 0
  for (const a of accounts) {
    if (!a.is_active) {
      byAccount[a.id] = null
      continue
    }
    const balance = accountBalance(a, txs)
    const converted = convertToMxn(balance, a.currency, rates, date)
    byAccount[a.id] = converted
    if (converted === null) {
      missing.add(normCurrency(a.currency))
      continue
    }
    if (isLiability(a.type)) pasivos += converted
    else activos += converted
  }
  activos = round2(activos)
  pasivos = round2(pasivos)
  return { byAccount, activos, pasivos, neto: round2(activos - pasivos), sinTipo: [...missing].sort() }
}

/**
 * Ingresos y gastos de movimientos convertidos a MXN. Las transferencias no
 * cuentan (ni como ingreso ni como gasto); su comisión sí cuenta como gasto.
 * Cada movimiento se convierte con el tipo vigente en su fecha (occurred_at).
 * Los movimientos sin tipo de cambio se cuentan en `sinTipo` y no en los
 * totales (nunca se inventa un tipo).
 */
export function convertTxTotals(
  txs: Tx[],
  rates: ExchangeRate[],
): {
  ingresos: number
  gastos: number
  balance: number
  sinTipo: { txId: string; currency: string }[]
} {
  let ingresos = 0
  let gastos = 0
  const sinTipo: { txId: string; currency: string }[] = []
  for (const tx of txs) {
    if (!countsForBalance(tx.status)) continue
    const date = dateKey(tx.occurred_at)
    if (tx.type === 'ingreso') {
      const v = convertToMxn(tx.amount, tx.currency, rates, date)
      if (v === null) sinTipo.push({ txId: tx.id, currency: normCurrency(tx.currency) })
      else ingresos += v
    } else if (tx.type === 'gasto') {
      const v = convertToMxn(tx.amount, tx.currency, rates, date)
      if (v === null) sinTipo.push({ txId: tx.id, currency: normCurrency(tx.currency) })
      else gastos += v
    } else {
      // Transferencia: solo la comisión es gasto (en la moneda del movimiento).
      const fee = Number(tx.transfer_fee ?? 0)
      if (fee > 0) {
        const v = convertToMxn(fee, tx.currency, rates, date)
        if (v === null) sinTipo.push({ txId: tx.id, currency: normCurrency(tx.currency) })
        else gastos += v
      }
    }
  }
  ingresos = round2(ingresos)
  gastos = round2(gastos)
  return { ingresos, gastos, balance: round2(ingresos - gastos), sinTipo }
}
