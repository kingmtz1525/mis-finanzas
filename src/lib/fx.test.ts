import { describe, expect, it } from 'vitest'
import {
  convertAmount,
  convertAccountBalances,
  convertToMxn,
  convertTxTotals,
  currentRate,
  findRate,
  hasExchangeRate,
  latestRateDate,
} from './fx'
import type { Account, ExchangeRate, Tx } from './finance2'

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

function account(partial: Partial<Account>): Account {
  return {
    id: 'a1',
    user_id: 'u',
    type: 'banco',
    name: 'Banco',
    currency: 'MXN',
    initial_balance: 0,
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
    occurred_at: '2026-12-05T12:00:00',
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
    trip_id: null,
    ...partial,
  }
}

describe('findRate', () => {
  it('devuelve 1 para MXN sin buscar en la lista', () => {
    expect(findRate([], 'MXN')).toBe(1)
    expect(findRate([], 'mxn')).toBe(1)
  })

  it('usa el tipo vigente por fecha (el más reciente <= fecha)', () => {
    const rates = [
      rate({ id: 'r1', rate: 17, rate_date: '2026-01-01' }),
      rate({ id: 'r2', rate: 18.5, rate_date: '2026-06-01' }),
      rate({ id: 'r3', rate: 20, rate_date: '2026-12-01' }),
    ]
    expect(findRate(rates, 'USD', '2026-03-15')).toBe(17)
    expect(findRate(rates, 'USD', '2026-06-01')).toBe(18.5)
    expect(findRate(rates, 'USD', '2026-12-31')).toBe(20)
  })

  it('si no hay tipo anterior a la fecha, usa el más antiguo disponible', () => {
    const rates = [rate({ rate: 19, rate_date: '2026-06-01' })]
    expect(findRate(rates, 'USD', '2026-01-01')).toBe(19)
  })

  it('devuelve null si la moneda no tiene ningún tipo registrado', () => {
    expect(findRate([rate({ currency: 'USD' })], 'EUR')).toBeNull()
    expect(findRate([], 'USD')).toBeNull()
  })
})

describe('convertAmount', () => {
  const rates = [
    rate({ id: 'r1', rate: 17, rate_date: '2026-01-01' }),
    rate({ id: 'r2', rate: 18.5, rate_date: '2026-06-01' }),
  ]

  it('convierte MXN a USD con el tipo histórico', () => {
    // 1700 MXN a 17 por dólar = 100 USD (tipo de enero, fecha de marzo).
    expect(convertAmount(1700, 'MXN', 'USD', rates, '2026-03-01')).toBe(100)
  })

  it('convierte USD a MXN con el tipo vigente por fecha', () => {
    // 100 USD a 18.5 (tipo de junio) = 1850 MXN.
    expect(convertAmount(100, 'USD', 'MXN', rates, '2026-07-01')).toBe(1850)
    // El mismo monto en marzo valía 1700 MXN (tipo de enero).
    expect(convertAmount(100, 'USD', 'MXN', rates, '2026-03-01')).toBe(1700)
  })

  it('misma moneda devuelve el monto tal cual', () => {
    expect(convertAmount(123.45, 'USD', 'USD', [])).toBe(123.45)
  })

  it('devuelve null cuando falta el tipo de cambio', () => {
    expect(convertAmount(100, 'EUR', 'MXN', rates)).toBeNull()
    expect(convertAmount(100, 'MXN', 'EUR', rates)).toBeNull()
  })

  it('redondea a 2 decimales', () => {
    // 10 USD a 17 = 170 exacto; 1 USD a 17.33 con decimales.
    const r = [rate({ rate: 17.333, rate_date: '2026-01-01' })]
    expect(convertAmount(3, 'USD', 'MXN', r)).toBe(52)
    expect(convertAmount(2, 'USD', 'MXN', [rate({ rate: 17.335 })])).toBe(34.67)
  })
})

describe('hasExchangeRate / currentRate / latestRateDate', () => {
  const rates = [rate({ rate: 17, rate_date: '2026-01-01' })]

  it('MXN siempre tiene tipo de cambio', () => {
    expect(hasExchangeRate([], 'MXN')).toBe(true)
  })

  it('detecta monedas con y sin tipo', () => {
    expect(hasExchangeRate(rates, 'USD')).toBe(true)
    expect(hasExchangeRate(rates, 'EUR')).toBe(false)
    expect(currentRate(rates, 'USD')).toBe(17)
    expect(currentRate(rates, 'EUR')).toBeNull()
  })

  it('latestRateDate devuelve la fecha del tipo más reciente', () => {
    const more = [...rates, rate({ id: 'r2', rate: 18, rate_date: '2026-05-01' })]
    expect(latestRateDate(more, 'USD')).toBe('2026-05-01')
    expect(latestRateDate(more, 'EUR')).toBeNull()
  })
})

describe('convertAccountBalances', () => {
  it('convierte saldos de cuentas en USD y MXN y suma activos/pasivos', () => {
    const accounts = [
      account({ id: 'mxn', currency: 'MXN', initial_balance: 1000 }),
      account({ id: 'usd', currency: 'USD', initial_balance: 100 }),
      account({ id: 'cc', type: 'credito', currency: 'MXN', initial_balance: 500 }),
    ]
    const rates = [rate({ rate: 20, rate_date: '2026-01-01' })]
    const out = convertAccountBalances(accounts, [], rates)
    expect(out.byAccount['mxn']).toBe(1000)
    expect(out.byAccount['usd']).toBe(2000)
    expect(out.byAccount['cc']).toBe(500)
    expect(out.activos).toBe(3000)
    expect(out.pasivos).toBe(500)
    expect(out.neto).toBe(2500)
    expect(out.sinTipo).toEqual([])
  })

  it('deja fuera de los totales las cuentas sin tipo de cambio y las reporta', () => {
    const accounts = [
      account({ id: 'mxn', currency: 'MXN', initial_balance: 1000 }),
      account({ id: 'eur', currency: 'EUR', initial_balance: 50 }),
    ]
    const out = convertAccountBalances(accounts, [], [rate({})])
    expect(out.byAccount['eur']).toBeNull()
    expect(out.activos).toBe(1000)
    expect(out.sinTipo).toEqual(['EUR'])
  })
})

describe('convertTxTotals', () => {
  it('convierte ingresos y gastos con el tipo vigente en la fecha de cada movimiento', () => {
    const rates = [
      rate({ id: 'r1', rate: 17, rate_date: '2026-01-01' }),
      rate({ id: 'r2', rate: 20, rate_date: '2026-12-01' }),
    ]
    const txs = [
      tx({ id: 't1', type: 'ingreso', amount: 100, currency: 'USD', occurred_at: '2026-02-01T10:00:00' }),
      tx({ id: 't2', type: 'gasto', amount: 50, currency: 'USD', occurred_at: '2026-12-05T10:00:00' }),
      tx({ id: 't3', type: 'gasto', amount: 200, currency: 'MXN' }),
    ]
    const out = convertTxTotals(txs, rates)
    expect(out.ingresos).toBe(1700) // 100 USD a 17
    expect(out.gastos).toBe(1200) // 50 USD a 20 = 1000 + 200 MXN
    expect(out.balance).toBe(500)
    expect(out.sinTipo).toEqual([])
  })

  it('las transferencias no cuentan; solo su comisión es gasto', () => {
    const txs = [
      tx({ id: 't1', type: 'transferencia', amount: 5000, currency: 'MXN', transfer_fee: 25, dest_account_id: 'a2' }),
    ]
    const out = convertTxTotals(txs, [])
    expect(out.ingresos).toBe(0)
    expect(out.gastos).toBe(25)
  })

  it('los pendientes no cuentan y los movimientos sin tipo se reportan aparte', () => {
    const txs = [
      tx({ id: 't1', type: 'ingreso', amount: 100, currency: 'EUR' }),
      tx({ id: 't2', type: 'gasto', amount: 100, currency: 'MXN', status: 'pendiente' }),
    ]
    const out = convertTxTotals(txs, [rate({})])
    expect(out.ingresos).toBe(0)
    expect(out.gastos).toBe(0)
    expect(out.sinTipo).toEqual([{ txId: 't1', currency: 'EUR' }])
  })
})

describe('convertToMxn', () => {
  it('MXN a MXN no necesita tipo', () => {
    expect(convertToMxn(123.456, 'MXN', [])).toBe(123.46)
  })
})
