// Tests de los informes (Fase 2). Datos de ejemplo solo dentro del test.
import { describe, expect, it } from 'vitest'
import {
  accountReport,
  balanceSheet,
  budgetVsActual,
  cashFlowSeries,
  comparePeriods,
  expensesByCategory,
  incomeByCategory,
  netWorthSeries,
  payeeReport,
  periodTotals,
  savingsEvolution,
  tagReport,
  toMxn,
  yearlyTotals,
  type TxTag,
} from './reports'
import type {
  Account,
  Budget,
  Category,
  Payee,
  Tag,
  Tx,
  TxSplit,
} from './finance2'

function account(partial: Partial<Account>): Account {
  return {
    id: 'a1',
    user_id: 'u',
    type: 'banco',
    name: 'Banco',
    currency: 'MXN',
    initial_balance: 1000,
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
    amount: 100,
    currency: 'MXN',
    exchange_rate: null,
    occurred_at: '2026-11-10T12:00:00',
    category_id: 'c-comida',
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

function category(partial: Partial<Category>): Category {
  return {
    id: 'c-comida',
    user_id: 'u',
    name: 'Comida',
    group_name: 'Casa',
    kind: 'gasto',
    icon: '',
    color: '#166534',
    is_active: true,
    created_at: '',
    ...partial,
  }
}

const CATS: Category[] = [
  category({}),
  category({ id: 'c-transporte', name: 'Transporte', group_name: 'Transporte' }),
  category({ id: 'c-sueldo', name: 'Sueldo', group_name: 'Trabajo', kind: 'ingreso' }),
]

const NOV = { from: new Date(2026, 10, 1), to: new Date(2026, 11, 1) }

describe('toMxn', () => {
  it('convierte con el tipo de cambio histórico del movimiento', () => {
    const usd = tx({ currency: 'USD', exchange_rate: 17.5, amount: 100 })
    expect(toMxn(usd, 100)).toBe(1750)
  })
  it('no convierte movimientos en MXN aunque tengan tipo de cambio', () => {
    const mxn = tx({ currency: 'MXN', exchange_rate: 17.5, amount: 100 })
    expect(toMxn(mxn, 100)).toBe(100)
  })
  it('sin tipo de cambio toma el monto tal cual', () => {
    const usd = tx({ currency: 'USD', exchange_rate: null, amount: 100 })
    expect(toMxn(usd, 100)).toBe(100)
  })
})

describe('expensesByCategory / incomeByCategory', () => {
  const txs: Tx[] = [
    tx({ id: 't1', amount: 200 }),
    tx({ id: 't2', amount: 50, category_id: 'c-transporte' }),
    tx({ id: 't3', type: 'ingreso', amount: 5000, category_id: 'c-sueldo' }),
    // Pendiente: no cuenta.
    tx({ id: 't4', amount: 999, status: 'pendiente' }),
    // Fuera del mes: no cuenta.
    tx({ id: 't5', amount: 999, occurred_at: '2026-10-05T12:00:00' }),
    // Sin categoría.
    tx({ id: 't6', amount: 30, category_id: null }),
  ]
  it('suma gastos por categoría con porcentaje y sin categoría', () => {
    const rows = expensesByCategory(txs, [], CATS, NOV.from, NOV.to)
    expect(rows.map((r) => [r.name, r.total])).toEqual([
      ['Comida', 200],
      ['Transporte', 50],
      ['Sin categoría', 30],
    ])
    expect(rows[0].percent).toBeCloseTo(71.43, 2)
    expect(rows.reduce((s, r) => s + r.total, 0)).toBe(280)
  })
  it('suma ingresos por categoría y excluye los gastos', () => {
    const rows = incomeByCategory(txs, [], CATS, NOV.from, NOV.to)
    expect(rows).toHaveLength(1)
    expect(rows[0].name).toBe('Sueldo')
    expect(rows[0].total).toBe(5000)
    expect(rows[0].percent).toBe(100)
  })
  it('reparte por splits y cuenta el total una sola vez', () => {
    const splitTx = tx({ id: 't7', amount: 100 })
    const splits: TxSplit[] = [
      { id: 's1', transaction_id: 't7', category_id: 'c-comida', amount: 60 },
      { id: 's2', transaction_id: 't7', category_id: 'c-transporte', amount: 40 },
    ]
    const rows = expensesByCategory([splitTx], splits, CATS, NOV.from, NOV.to)
    expect(rows.map((r) => [r.name, r.total])).toEqual([
      ['Comida', 60],
      ['Transporte', 40],
    ])
  })
  it('convierte montos en otra moneda con el tipo de cambio histórico', () => {
    const usd = tx({
      id: 't8',
      currency: 'USD',
      exchange_rate: 20,
      amount: 10,
    })
    const rows = expensesByCategory([usd], [], CATS, NOV.from, NOV.to)
    expect(rows[0].total).toBe(200)
  })
})

describe('periodTotals y transferencias', () => {
  const txs: Tx[] = [
    tx({ id: 't1', type: 'ingreso', amount: 1000, category_id: 'c-sueldo' }),
    tx({ id: 't2', amount: 100 }),
    tx({
      id: 't3',
      type: 'transferencia',
      amount: 500,
      dest_account_id: 'a2',
      transfer_fee: 15,
    }),
    tx({ id: 't4', amount: 777, status: 'pendiente' }),
  ]
  it('la transferencia no cuenta como ingreso ni gasto, solo su comisión', () => {
    const t = periodTotals(txs, NOV.from, NOV.to)
    expect(t).toEqual({ ingresos: 1000, gastos: 115, balance: 885 })
  })
  it('la comisión de transferencia aparece como gasto en su categoría', () => {
    const rows = expensesByCategory(txs, [], CATS, NOV.from, NOV.to)
    expect(rows.find((r) => r.name === 'Comida')?.total).toBe(115)
  })
})

describe('cashFlowSeries', () => {
  it('serie de N meses con ingresos, gastos y balance por mes', () => {
    const txs: Tx[] = [
      tx({ id: 't1', type: 'ingreso', amount: 1000, occurred_at: '2026-09-05T12:00:00' }),
      tx({ id: 't2', amount: 100, occurred_at: '2026-09-06T12:00:00' }),
      tx({ id: 't3', type: 'ingreso', amount: 2000, occurred_at: '2026-11-05T12:00:00' }),
      tx({ id: 't4', amount: 300, occurred_at: '2026-11-06T12:00:00' }),
    ]
    const series = cashFlowSeries(txs, 3, new Date(2026, 10, 15))
    expect(series.map((s) => [s.label, s.ingresos, s.gastos, s.balance])).toEqual([
      ['sep 2026', 1000, 100, 900],
      ['oct 2026', 0, 0, 0],
      ['nov 2026', 2000, 300, 1700],
    ])
  })
})

describe('balanceSheet y netWorthSeries', () => {
  const accounts: Account[] = [
    account({ id: 'a1', initial_balance: 1000 }),
    account({ id: 'a2', type: 'ahorro', name: 'Ahorro', initial_balance: 500 }),
    account({ id: 'a3', type: 'credito', name: 'Tarjeta', initial_balance: 200 }),
  ]
  const txs: Tx[] = [
    tx({ id: 't1', type: 'ingreso', amount: 500, occurred_at: '2026-10-05T12:00:00' }),
    tx({ id: 't2', amount: 100, occurred_at: '2026-11-05T12:00:00' }),
  ]
  it('balance general: activos, pasivos y patrimonio', () => {
    const sheet = balanceSheet(accounts, txs)
    // Banco 1000+500-100=1400, Ahorro 500, Tarjeta 200.
    expect(sheet.activos).toBe(1900)
    expect(sheet.pasivos).toBe(200)
    expect(sheet.neto).toBe(1700)
  })
  it('evolución mensual del patrimonio al cierre de cada mes', () => {
    const series = netWorthSeries(accounts, txs, 2, new Date(2026, 10, 15))
    expect(series.map((s) => [s.label, s.neto])).toEqual([
      ['oct 2026', 1800],
      ['nov 2026', 1700],
    ])
    expect(series[0].activos).toBe(2000)
    expect(series[0].pasivos).toBe(200)
  })
  it('sin movimientos el patrimonio es el saldo inicial', () => {
    const series = netWorthSeries(accounts, [], 1, new Date(2026, 10, 15))
    expect(series[0].neto).toBe(1300)
  })
})

describe('savingsEvolution', () => {
  it('solo suma las cuentas de ahorro al cierre de cada mes', () => {
    const accounts: Account[] = [
      account({ id: 'a1', initial_balance: 1000 }),
      account({ id: 'a2', type: 'ahorro', name: 'Ahorro', initial_balance: 500 }),
    ]
    const txs: Tx[] = [
      tx({
        id: 't1',
        type: 'transferencia',
        amount: 200,
        dest_account_id: 'a2',
        occurred_at: '2026-11-05T12:00:00',
      }),
    ]
    const series = savingsEvolution(accounts, txs, 2, new Date(2026, 10, 15))
    expect(series.map((s) => [s.label, s.ahorro])).toEqual([
      ['oct 2026', 500],
      ['nov 2026', 700],
    ])
  })
})

describe('budgetVsActual', () => {
  it('compara límite contra gasto real del periodo', () => {
    const budgets: Budget[] = [
      {
        id: 'b1',
        user_id: 'u',
        category_id: 'c-comida',
        group_name: null,
        period: 'mensual',
        limit_amount: 1000,
        alert_threshold: 80,
        custom_start: null,
        custom_end: null,
        is_active: true,
        created_at: '',
      },
    ]
    const txs: Tx[] = [tx({ id: 't1', amount: 850 })]
    const rows = budgetVsActual(budgets, txs, [], CATS, new Date(2026, 10, 15))
    expect(rows).toHaveLength(1)
    expect(rows[0].label).toBe('Comida')
    expect(rows[0].spent).toBe(850)
    expect(rows[0].percent).toBe(85)
    expect(rows[0].remaining).toBe(150)
    expect(rows[0].alert).toBe(true)
  })
  it('ignora presupuestos inactivos', () => {
    const budgets: Budget[] = [
      {
        id: 'b1',
        user_id: 'u',
        category_id: 'c-comida',
        group_name: null,
        period: 'mensual',
        limit_amount: 1000,
        alert_threshold: 80,
        custom_start: null,
        custom_end: null,
        is_active: false,
        created_at: '',
      },
    ]
    expect(budgetVsActual(budgets, [], [], CATS)).toHaveLength(0)
  })
})

describe('comparePeriods y yearlyTotals', () => {
  const txs: Tx[] = [
    tx({ id: 't1', type: 'ingreso', amount: 1000, occurred_at: '2026-10-05T12:00:00' }),
    tx({ id: 't2', amount: 400, occurred_at: '2026-10-06T12:00:00' }),
    tx({ id: 't3', type: 'ingreso', amount: 1500, occurred_at: '2026-11-05T12:00:00' }),
    tx({ id: 't4', amount: 300, occurred_at: '2026-11-06T12:00:00' }),
  ]
  it('compara dos meses con deltas y variación %', () => {
    const c = comparePeriods(
      txs,
      new Date(2026, 9, 1),
      new Date(2026, 10, 1),
      new Date(2026, 10, 1),
      new Date(2026, 11, 1),
    )
    expect(c.a).toEqual({ ingresos: 1000, gastos: 400, balance: 600 })
    expect(c.b).toEqual({ ingresos: 1500, gastos: 300, balance: 1200 })
    expect(c.deltaIngresos).toBe(500)
    expect(c.deltaGastos).toBe(-100)
    expect(c.pctIngresos).toBe(50)
    expect(c.pctGastos).toBe(-25)
  })
  it('totales anuales', () => {
    const years = yearlyTotals(txs, [2025, 2026])
    expect(years).toEqual([
      { year: 2025, ingresos: 0, gastos: 0, balance: 0 },
      { year: 2026, ingresos: 2500, gastos: 700, balance: 1800 },
    ])
  })
})

describe('accountReport', () => {
  it('desglosa movimientos y saldos inicial y final por cuenta', () => {
    const accounts: Account[] = [
      account({ id: 'a1', initial_balance: 1000 }),
      account({ id: 'a2', type: 'ahorro', name: 'Ahorro', initial_balance: 0 }),
    ]
    const txs: Tx[] = [
      tx({ id: 't0', type: 'ingreso', amount: 200, occurred_at: '2026-10-20T12:00:00' }),
      tx({ id: 't1', type: 'ingreso', amount: 500 }),
      tx({ id: 't2', amount: 100 }),
      tx({
        id: 't3',
        type: 'transferencia',
        amount: 300,
        dest_account_id: 'a2',
        transfer_fee: 10,
      }),
    ]
    const rows = accountReport(accounts, txs, NOV.from, NOV.to)
    const banco = rows.find((r) => r.account.id === 'a1')
    expect(banco?.saldoInicial).toBe(1200)
    expect(banco?.ingresos).toBe(500)
    expect(banco?.gastos).toBe(100)
    expect(banco?.transferenciasSalida).toBe(300)
    expect(banco?.comisiones).toBe(10)
    expect(banco?.saldoFinal).toBe(1290)
    const ahorro = rows.find((r) => r.account.id === 'a2')
    expect(ahorro?.transferenciasEntrada).toBe(300)
    expect(ahorro?.saldoFinal).toBe(300)
  })
})

describe('tagReport', () => {
  it('suma por etiqueta y excluye movimientos sin etiqueta y pendientes', () => {
    const tags: Tag[] = [
      { id: 'g1', user_id: 'u', name: 'Casa', color: '#166534' },
      { id: 'g2', user_id: 'u', name: 'Trabajo', color: '#b45309' },
    ]
    const txTags: TxTag[] = [
      { transaction_id: 't1', tag_id: 'g1' },
      { transaction_id: 't2', tag_id: 'g1' },
      { transaction_id: 't2', tag_id: 'g2' },
      { transaction_id: 't3', tag_id: 'g2' },
    ]
    const txs: Tx[] = [
      tx({ id: 't1', amount: 100 }),
      tx({ id: 't2', type: 'ingreso', amount: 2000, category_id: 'c-sueldo' }),
      tx({ id: 't3', amount: 50, status: 'pendiente' }),
      tx({ id: 't4', amount: 999 }),
    ]
    const rows = tagReport(txs, tags, txTags, NOV.from, NOV.to)
    expect(rows.map((r) => [r.tag.name, r.gastos, r.ingresos, r.count])).toEqual([
      ['Casa', 100, 2000, 2],
      ['Trabajo', 0, 2000, 1],
    ])
  })
})

describe('payeeReport', () => {
  it('suma por beneficiario y agrupa los sin beneficiario', () => {
    const payees: Payee[] = [{ id: 'p1', user_id: 'u', name: 'Tienda', kind: 'comercio' }]
    const txs: Tx[] = [
      tx({ id: 't1', amount: 100, payee_id: 'p1' }),
      tx({ id: 't2', amount: 50, payee_id: 'p1' }),
      tx({ id: 't3', type: 'ingreso', amount: 500, payee_id: null }),
      tx({ id: 't4', amount: 999, payee_id: 'p1', status: 'pendiente' }),
    ]
    const rows = payeeReport(txs, payees, NOV.from, NOV.to)
    expect(rows.map((r) => [r.name, r.gastos, r.ingresos, r.count])).toEqual([
      ['Sin beneficiario', 0, 500, 1],
      ['Tienda', 150, 0, 2],
    ])
  })
})

describe('sin datos no hay cifras inventadas', () => {
  it('todo vacío devuelve ceros y listas vacías', () => {
    expect(expensesByCategory([], [], CATS, NOV.from, NOV.to)).toEqual([])
    expect(periodTotals([], NOV.from, NOV.to)).toEqual({ ingresos: 0, gastos: 0, balance: 0 })
    expect(cashFlowSeries([], 3, new Date(2026, 10, 15))).toHaveLength(3)
    expect(balanceSheet([], []).neto).toBe(0)
    expect(netWorthSeries([], [], 2)).toHaveLength(2)
    expect(tagReport([], [], [], NOV.from, NOV.to)).toEqual([])
    expect(payeeReport([], [], NOV.from, NOV.to)).toEqual([])
  })
})
