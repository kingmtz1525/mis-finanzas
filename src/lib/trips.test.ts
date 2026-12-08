import { describe, expect, it } from 'vitest'
import { tripTotals, validateTripInput, type Trip } from './trips'
import type { ExchangeRate, Tx } from './finance2'

function trip(partial: Partial<Trip> = {}): Trip {
  return {
    id: 'trip1',
    user_id: 'u',
    name: 'Playa',
    start_date: '2026-12-10',
    end_date: '2026-12-15',
    currency: 'MXN',
    budget_amount: 5000,
    note: '',
    is_active: true,
    created_at: '',
    ...partial,
  }
}

function tx(partial: Partial<Tx>): Tx {
  return {
    id: 't1',
    user_id: 'u',
    type: 'gasto',
    account_id: 'a1',
    dest_account_id: null,
    amount: 0,
    currency: 'MXN',
    exchange_rate: null,
    occurred_at: '2026-12-11T12:00:00',
    category_id: null,
    note: '',
    payee_id: null,
    status: 'confirmado',
    attachment_ref: null,
    is_recurring: false,
    recurring_rule_id: null,
    transfer_fee: 0,
    created_at: '',
    deleted_at: null,
    trip_id: 'trip1',
    ...partial,
  }
}

function rate(partial: Partial<ExchangeRate>): ExchangeRate {
  return {
    id: 'r1',
    currency: 'USD',
    rate: 17,
    rate_date: '2026-01-01',
    source: 'manual',
    ...partial,
  }
}

describe('tripTotals', () => {
  it('suma gastos e ingresos del viaje y calcula restante y %', () => {
    const t = tripTotals(trip(), [
      tx({ id: 'a', type: 'gasto', amount: 1000 }),
      tx({ id: 'b', type: 'gasto', amount: 500 }),
      tx({ id: 'c', type: 'ingreso', amount: 200 }),
    ])
    expect(t.spent).toBe(1500)
    expect(t.income).toBe(200)
    expect(t.remaining).toBe(3500)
    expect(t.percent).toBe(30)
    expect(t.spentMxn).toBe(1500)
    expect(t.incomeMxn).toBe(200)
    expect(t.txCount).toBe(3)
    expect(t.missingRate).toBe(false)
  })

  it('ignora movimientos de otro viaje, pendientes y borrados', () => {
    const t = tripTotals(trip(), [
      tx({ id: 'a', type: 'gasto', amount: 1000 }),
      tx({ id: 'b', type: 'gasto', amount: 999, trip_id: 'otro' }),
      tx({ id: 'c', type: 'gasto', amount: 999, status: 'pendiente' }),
      tx({ id: 'd', type: 'gasto', amount: 999, deleted_at: '2026-12-12T00:00:00' }),
      tx({ id: 'e', type: 'gasto', amount: 500, status: 'conciliado' }),
    ])
    expect(t.spent).toBe(1500)
    expect(t.txCount).toBe(2)
  })

  it('de una transferencia solo cuenta la comisión como gasto', () => {
    const t = tripTotals(trip(), [
      tx({ id: 'a', type: 'transferencia', amount: 10000, transfer_fee: 50, dest_account_id: 'a2' }),
      tx({ id: 'b', type: 'transferencia', amount: 5000, transfer_fee: 0, dest_account_id: 'a2' }),
    ])
    expect(t.spent).toBe(50)
    expect(t.income).toBe(0)
    expect(t.txCount).toBe(2)
  })

  it('convierte a la moneda del viaje y a MXN con el tipo vigente', () => {
    const t = tripTotals(trip({ currency: 'USD', budget_amount: 100 }), [
      tx({ id: 'a', type: 'gasto', amount: 170, currency: 'USD' }),
      tx({ id: 'b', type: 'gasto', amount: 1700, currency: 'MXN' }),
    ], [rate({})])
    // 170 USD + 1700 MXN (= 100 USD) = 270 USD; en MXN: 170*17 + 1700 = 4590
    expect(t.spent).toBe(270)
    expect(t.spentMxn).toBe(4590)
    expect(t.remaining).toBe(-170)
    expect(t.percent).toBe(270)
    expect(t.missingRate).toBe(false)
  })

  it('sin tipo de cambio el movimiento queda fuera y el equivalente en MXN es null', () => {
    const t = tripTotals(trip({ currency: 'MXN' }), [
      tx({ id: 'a', type: 'gasto', amount: 100, currency: 'MXN' }),
      tx({ id: 'b', type: 'gasto', amount: 100, currency: 'USD' }),
    ])
    expect(t.spent).toBe(100)
    expect(t.spentMxn).toBeNull()
    expect(t.missingRate).toBe(true)
    expect(t.txCount).toBe(1)
  })

  it('presupuesto rebasado: restante negativo y % mayor a 100', () => {
    const t = tripTotals(trip({ budget_amount: 1000 }), [
      tx({ id: 'a', type: 'gasto', amount: 1500 }),
    ])
    expect(t.spent).toBe(1500)
    expect(t.remaining).toBe(-500)
    expect(t.percent).toBe(150)
  })

  it('viaje sin movimientos: todo en cero', () => {
    const t = tripTotals(trip(), [])
    expect(t).toEqual({
      spent: 0,
      income: 0,
      remaining: 5000,
      percent: 0,
      spentMxn: 0,
      incomeMxn: 0,
      txCount: 0,
      missingRate: false,
    })
  })

  it('sin presupuesto el % es 0 y el restante es el gasto en negativo', () => {
    const t = tripTotals(trip({ budget_amount: 0 }), [
      tx({ id: 'a', type: 'gasto', amount: 100 }),
    ])
    expect(t.percent).toBe(0)
    expect(t.remaining).toBe(-100)
  })
})

describe('validateTripInput', () => {
  it('rechaza nombre vacío, moneda inválida, presupuesto negativo y fin antes que inicio', () => {
    const base = { name: 'Playa', startDate: '2026-12-10', budgetAmount: 100 }
    expect(validateTripInput({ ...base, name: '  ' })).not.toBeNull()
    expect(validateTripInput({ ...base, name: 'x'.repeat(81) })).not.toBeNull()
    expect(validateTripInput({ ...base, currency: 'MX' })).not.toBeNull()
    expect(validateTripInput({ ...base, budgetAmount: -1 })).not.toBeNull()
    expect(validateTripInput({ ...base, endDate: '2026-12-09' })).not.toBeNull()
    expect(validateTripInput({ ...base, note: 'x'.repeat(301) })).not.toBeNull()
    expect(validateTripInput(base)).toBeNull()
    expect(validateTripInput({ ...base, endDate: '2026-12-10' })).toBeNull()
  })
})
