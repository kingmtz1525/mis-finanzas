import { describe, expect, it } from 'vitest'
import {
  accountBalance,
  budgetPeriodBounds,
  budgetSpent,
  creditCardUsage,
  installmentRemaining,
  monthTotals,
  monthlySeries,
  netWorth,
  nextClosingDate,
  nextDueDate,
  totalCash,
  upcomingCardPayments,
  validateSplits,
  type Account,
  type Budget,
  type Category,
  type CreditCard,
  type Installment,
  type Tx,
  type TxSplit,
} from './finance2'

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

function category(partial: Partial<Category>): Category {
  return {
    id: 'c1',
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

describe('accountBalance', () => {
  it('gasto e ingreso mueven una cuenta de activo', () => {
    const a = account({ initial_balance: 1000 })
    const txs = [
      tx({ id: 't1', type: 'ingreso', amount: 500 }),
      tx({ id: 't2', type: 'gasto', amount: 200 }),
    ]
    expect(accountBalance(a, txs)).toBe(1300)
  })
  it('un gasto con tarjeta de crédito aumenta lo que se debe', () => {
    const card = account({ id: 'cc', type: 'credito', initial_balance: 0 })
    const txs = [tx({ id: 't1', account_id: 'cc', type: 'gasto', amount: 800 })]
    expect(accountBalance(card, txs)).toBe(800)
  })
  it('transferencia entre activos: sale de una y entra a la otra', () => {
    const origen = account({ id: 'a1', initial_balance: 1000 })
    const destino = account({ id: 'a2', initial_balance: 100 })
    const txs = [
      tx({ id: 't1', type: 'transferencia', account_id: 'a1', dest_account_id: 'a2', amount: 300 }),
    ]
    expect(accountBalance(origen, txs)).toBe(700)
    expect(accountBalance(destino, txs)).toBe(400)
  })
  it('pagar la tarjeta es una transferencia que reduce lo que se debe', () => {
    const banco = account({ id: 'a1', initial_balance: 2000 })
    const tarjeta = account({ id: 'cc', type: 'credito', initial_balance: 900 })
    const txs = [
      tx({ id: 't1', type: 'transferencia', account_id: 'a1', dest_account_id: 'cc', amount: 500 }),
    ]
    expect(accountBalance(banco, txs)).toBe(1500)
    expect(accountBalance(tarjeta, txs)).toBe(400)
  })
  it('la comisión de transferencia sale de la cuenta origen', () => {
    const origen = account({ id: 'a1', initial_balance: 1000 })
    const destino = account({ id: 'a2', initial_balance: 0 })
    const txs = [
      tx({
        id: 't1',
        type: 'transferencia',
        account_id: 'a1',
        dest_account_id: 'a2',
        amount: 300,
        transfer_fee: 15,
      }),
    ]
    expect(accountBalance(origen, txs)).toBe(685)
    expect(accountBalance(destino, txs)).toBe(300)
  })
  it('un movimiento pendiente no mueve el saldo', () => {
    const a = account({ initial_balance: 1000 })
    const txs = [tx({ id: 't1', type: 'gasto', amount: 400, status: 'pendiente' })]
    expect(accountBalance(a, txs)).toBe(1000)
  })
  it('una disposición de la tarjeta aumenta la deuda y el efectivo', () => {
    const tarjeta = account({ id: 'cc', type: 'credito', initial_balance: 0 })
    const efectivo = account({ id: 'a2', type: 'efectivo', initial_balance: 0 })
    const txs = [
      tx({ id: 't1', type: 'transferencia', account_id: 'cc', dest_account_id: 'a2', amount: 1000 }),
    ]
    expect(accountBalance(tarjeta, txs)).toBe(1000)
    expect(accountBalance(efectivo, txs)).toBe(1000)
  })
})

describe('netWorth y totalCash', () => {
  it('patrimonio neto = activos − pasivos', () => {
    const accounts = [
      account({ id: 'a1', initial_balance: 5000 }),
      account({ id: 'a2', type: 'ahorro', initial_balance: 2000 }),
      account({ id: 'cc', type: 'credito', initial_balance: 1500 }),
      account({ id: 'd', type: 'deuda', initial_balance: 500 }),
    ]
    const w = netWorth(accounts, [])
    expect(w.activos).toBe(7000)
    expect(w.pasivos).toBe(2000)
    expect(w.neto).toBe(5000)
    expect(totalCash(accounts, [])).toBe(7000)
  })
  it('las cuentas inactivas no cuentan', () => {
    const accounts = [
      account({ id: 'a1', initial_balance: 1000 }),
      account({ id: 'a2', initial_balance: 900, is_active: false }),
    ]
    expect(netWorth(accounts, []).activos).toBe(1000)
  })
})

describe('monthTotals', () => {
  const txs = [
    tx({ id: 't1', type: 'ingreso', amount: 10000, occurred_at: '2026-12-01T09:00:00' }),
    tx({ id: 't2', type: 'gasto', amount: 3000, occurred_at: '2026-12-10T09:00:00' }),
    tx({
      id: 't3',
      type: 'transferencia',
      account_id: 'a1',
      dest_account_id: 'a2',
      amount: 5000,
      transfer_fee: 25,
      occurred_at: '2026-12-12T09:00:00',
    }),
    tx({ id: 't4', type: 'ingreso', amount: 9999, occurred_at: '2026-11-30T09:00:00' }),
    tx({ id: 't5', type: 'gasto', amount: 777, status: 'pendiente', occurred_at: '2026-12-15T09:00:00' }),
  ]
  it('las transferencias no alteran ingresos ni gastos; solo su comisión es gasto', () => {
    const m = monthTotals(txs, 2026, 11) // diciembre (mes 11 = diciembre)
    expect(m.ingresos).toBe(10000)
    expect(m.gastos).toBe(3025)
    expect(m.balance).toBe(6975)
  })
  it('no mezcla meses', () => {
    const m = monthTotals(txs, 2026, 10)
    expect(m.ingresos).toBe(9999)
    expect(m.gastos).toBe(0)
  })
})

describe('papelera: lo borrado no cuenta en ningún lado', () => {
  const deletedAt = '2026-12-07T19:00:00'
  it('un movimiento borrado no mueve el saldo de su cuenta', () => {
    const a = account({ initial_balance: 1000 })
    const txs = [
      tx({ id: 't1', type: 'ingreso', amount: 500 }),
      tx({ id: 't2', type: 'gasto', amount: 200, deleted_at: deletedAt }),
    ]
    expect(accountBalance(a, txs)).toBe(1500)
  })
  it('un gasto borrado con tarjeta no aumenta la deuda ni el patrimonio', () => {
    const card = account({ id: 'cc', type: 'credito', initial_balance: 0 })
    const txs = [tx({ id: 't1', account_id: 'cc', type: 'gasto', amount: 800, deleted_at: deletedAt })]
    expect(accountBalance(card, txs)).toBe(0)
    expect(netWorth([card], txs).pasivos).toBe(0)
  })
  it('lo borrado no entra en los totales del mes', () => {
    const txs = [
      tx({ id: 't1', type: 'ingreso', amount: 10000, occurred_at: '2026-12-01T09:00:00' }),
      tx({ id: 't2', type: 'gasto', amount: 3000, occurred_at: '2026-12-10T09:00:00' }),
      tx({ id: 't3', type: 'gasto', amount: 9000, occurred_at: '2026-12-11T09:00:00', deleted_at: deletedAt }),
      tx({ id: 't4', type: 'ingreso', amount: 5000, occurred_at: '2026-12-12T09:00:00', deleted_at: deletedAt }),
    ]
    const m = monthTotals(txs, 2026, 11)
    expect(m.ingresos).toBe(10000)
    expect(m.gastos).toBe(3000)
    expect(m.balance).toBe(7000)
  })
  it('lo borrado no gasta presupuesto', () => {
    const cats = [category({ id: 'c1', name: 'Comida', group_name: 'Casa' })]
    const budget: Budget = {
      id: 'b1',
      user_id: 'u',
      category_id: 'c1',
      group_name: null,
      period: 'mensual',
      limit_amount: 2000,
      alert_threshold: 80,
      custom_start: null,
      custom_end: null,
      is_active: true,
      created_at: '',
    }
    const txs = [
      tx({ id: 't1', type: 'gasto', amount: 500, category_id: 'c1', occurred_at: '2026-12-02T09:00:00' }),
      tx({ id: 't2', type: 'gasto', amount: 900, category_id: 'c1', occurred_at: '2026-12-03T09:00:00', deleted_at: deletedAt }),
    ]
    const r = budgetSpent(budget, txs, [], cats, new Date(2026, 11, 7))
    expect(r.spent).toBe(500)
    expect(r.percent).toBe(25)
  })
})

describe('monthlySeries', () => {
  it('devuelve los últimos 6 meses con ingresos y gastos', () => {
    const txs = [
      tx({ id: 't1', type: 'ingreso', amount: 100, occurred_at: '2026-12-03T09:00:00' }),
      tx({ id: 't2', type: 'gasto', amount: 40, occurred_at: '2026-10-03T09:00:00' }),
    ]
    const s = monthlySeries(txs, 6, new Date(2026, 11, 7))
    expect(s).toHaveLength(6)
    expect(s[5].ingresos).toBe(100) // diciembre
    expect(s[3].gastos).toBe(40) // octubre
    expect(s[0].ingresos).toBe(0) // julio
    expect(s[5].label).toMatch(/dic/i)
  })
})

describe('validateSplits', () => {
  it('la suma de los splits debe ser el total exacto', () => {
    expect(validateSplits(1000, [{ amount: 600 }, { amount: 400 }])).toBe(true)
    expect(validateSplits(1000, [{ amount: 600 }, { amount: 300 }])).toBe(false)
    expect(validateSplits(1000, [])).toBe(false)
    expect(validateSplits(1000, [{ amount: 1000.01 }])).toBe(false)
    expect(validateSplits(100.1, [{ amount: 50.05 }, { amount: 50.05 }])).toBe(true)
    expect(validateSplits(100, [{ amount: 0 }, { amount: 100 }])).toBe(false)
  })
})

describe('budgetSpent', () => {
  const cats = [
    category({ id: 'c1', name: 'Comida', group_name: 'Casa' }),
    category({ id: 'c2', name: 'Luz', group_name: 'Casa' }),
    category({ id: 'c3', name: 'Cine', group_name: 'Diversión' }),
  ]
  const budget: Budget = {
    id: 'b1',
    user_id: 'u',
    category_id: 'c1',
    group_name: null,
    period: 'mensual',
    limit_amount: 2000,
    alert_threshold: 80,
    custom_start: null,
    custom_end: null,
    is_active: true,
    created_at: '',
  }
  it('suma el gasto de la categoría en el mes', () => {
    const txs = [
      tx({ id: 't1', type: 'gasto', amount: 500, category_id: 'c1', occurred_at: '2026-12-02T09:00:00' }),
      tx({ id: 't2', type: 'gasto', amount: 300, category_id: 'c2', occurred_at: '2026-12-03T09:00:00' }),
      tx({ id: 't3', type: 'gasto', amount: 999, category_id: 'c1', occurred_at: '2026-11-02T09:00:00' }),
    ]
    const r = budgetSpent(budget, txs, [], cats, new Date(2026, 11, 7))
    expect(r.spent).toBe(500)
    expect(r.percent).toBe(25)
    expect(r.remaining).toBe(1500)
    expect(r.alert).toBe(false)
  })
  it('con splits cuenta el split, no el total del movimiento', () => {
    const txs = [
      tx({ id: 't1', type: 'gasto', amount: 1000, category_id: null, occurred_at: '2026-12-02T09:00:00' }),
    ]
    const splits: TxSplit[] = [
      { id: 's1', transaction_id: 't1', category_id: 'c1', amount: 700 },
      { id: 's2', transaction_id: 't1', category_id: 'c3', amount: 300 },
    ]
    const r = budgetSpent(budget, txs, splits, cats, new Date(2026, 11, 7))
    expect(r.spent).toBe(700)
  })
  it('un presupuesto por grupo suma todas sus categorías', () => {
    const groupBudget: Budget = { ...budget, category_id: null, group_name: 'Casa' }
    const txs = [
      tx({ id: 't1', type: 'gasto', amount: 500, category_id: 'c1', occurred_at: '2026-12-02T09:00:00' }),
      tx({ id: 't2', type: 'gasto', amount: 300, category_id: 'c2', occurred_at: '2026-12-03T09:00:00' }),
      tx({ id: 't3', type: 'gasto', amount: 200, category_id: 'c3', occurred_at: '2026-12-04T09:00:00' }),
    ]
    const r = budgetSpent(groupBudget, txs, [], cats, new Date(2026, 11, 7))
    expect(r.spent).toBe(800)
  })
  it('alerta cuando se alcanza el umbral', () => {
    const txs = [
      tx({ id: 't1', type: 'gasto', amount: 1700, category_id: 'c1', occurred_at: '2026-12-02T09:00:00' }),
    ]
    const r = budgetSpent(budget, txs, [], cats, new Date(2026, 11, 7))
    expect(r.percent).toBe(85)
    expect(r.alert).toBe(true)
    expect(r.remaining).toBe(300)
  })
  it('las transferencias y los ingresos no gastan presupuesto', () => {
    const txs = [
      tx({ id: 't1', type: 'transferencia', account_id: 'a1', dest_account_id: 'a2', amount: 5000, occurred_at: '2026-12-02T09:00:00' }),
      tx({ id: 't2', type: 'ingreso', amount: 5000, category_id: 'c1', occurred_at: '2026-12-02T09:00:00' }),
    ]
    const r = budgetSpent(budget, txs, [], cats, new Date(2026, 11, 7))
    expect(r.spent).toBe(0)
  })
})

describe('budgetPeriodBounds', () => {
  const base: Budget = {
    id: 'b1',
    user_id: 'u',
    category_id: 'c1',
    group_name: null,
    period: 'mensual',
    limit_amount: 100,
    alert_threshold: 80,
    custom_start: null,
    custom_end: null,
    is_active: true,
    created_at: '',
  }
  it('mensual cubre el mes', () => {
    const { start, end } = budgetPeriodBounds(base, new Date(2026, 11, 7))
    expect(start).toEqual(new Date(2026, 11, 1))
    expect(end).toEqual(new Date(2027, 0, 1))
  })
  it('semanal va de lunes a domingo', () => {
    const { start, end } = budgetPeriodBounds({ ...base, period: 'semanal' }, new Date(2026, 11, 9))
    expect(start.getDay()).toBe(1)
    expect(end.getTime() - start.getTime()).toBe(7 * 24 * 60 * 60 * 1000)
  })
  it('trimestral cubre el trimestre', () => {
    const { start, end } = budgetPeriodBounds({ ...base, period: 'trimestral' }, new Date(2026, 11, 7))
    expect(start).toEqual(new Date(2026, 9, 1))
    expect(end).toEqual(new Date(2027, 0, 1))
  })
  it('personalizado respeta sus fechas', () => {
    const { start, end } = budgetPeriodBounds(
      { ...base, period: 'personalizado', custom_start: '2026-12-01', custom_end: '2026-12-15' },
      new Date(2026, 11, 7),
    )
    expect(start).toEqual(new Date(2026, 11, 1))
    expect(end).toEqual(new Date(2026, 11, 16))
  })
})

describe('creditCardUsage', () => {
  const card: CreditCard = {
    id: 'cc1',
    user_id: 'u',
    account_id: 'cc',
    credit_limit: 10000,
    closing_day: 15,
    payment_due_day: 5,
    billing_cycle: 'mensual',
    created_at: '',
  }
  it('disponible = límite − utilizado', () => {
    const u = creditCardUsage(card, 3500)
    expect(u.used).toBe(3500)
    expect(u.available).toBe(6500)
    expect(u.percent).toBe(35)
  })
  it('nunca disponible negativo', () => {
    expect(creditCardUsage(card, 12000).available).toBe(0)
  })
})

describe('installmentRemaining', () => {
  it('cuotas y monto restantes', () => {
    const inst: Installment = {
      id: 'i1',
      user_id: 'u',
      transaction_id: 't1',
      months_total: 12,
      months_paid: 4,
      monthly_amount: 500,
      interest_rate: 0,
      start_date: '2026-09-01',
    }
    expect(installmentRemaining(inst)).toEqual({ monthsLeft: 8, amountLeft: 4000 })
    expect(installmentRemaining({ ...inst, months_paid: 12 }).amountLeft).toBe(0)
  })
})

describe('nextClosingDate y nextDueDate', () => {
  const card: CreditCard = {
    id: 'cc1',
    user_id: 'u',
    account_id: 'cc',
    credit_limit: 10000,
    closing_day: 15,
    payment_due_day: 5,
    billing_cycle: 'mensual',
    created_at: '',
  }
  it('corte de este mes si aún no llega', () => {
    expect(nextClosingDate(card, new Date(2026, 11, 5))).toEqual(new Date(2026, 11, 15))
  })
  it('corte del mes siguiente si ya pasó', () => {
    expect(nextClosingDate(card, new Date(2026, 11, 20))).toEqual(new Date(2027, 0, 15))
  })
  it('la fecha límite es posterior al corte', () => {
    expect(nextDueDate(card, new Date(2026, 11, 5))).toEqual(new Date(2027, 0, 5))
  })
  it('el día 31 se ajusta al último día del mes', () => {
    const c31 = { ...card, closing_day: 31 }
    expect(nextClosingDate(c31, new Date(2026, 1, 10))).toEqual(new Date(2026, 1, 28))
  })
})

describe('upcomingCardPayments', () => {
  it('ordena por fecha límite con el saldo por pagar', () => {
    const cards: CreditCard[] = [
      { id: 'cc1', user_id: 'u', account_id: 'a-cc1', credit_limit: 10000, closing_day: 15, payment_due_day: 20, billing_cycle: 'mensual', created_at: '' },
      { id: 'cc2', user_id: 'u', account_id: 'a-cc2', credit_limit: 5000, closing_day: 10, payment_due_day: 3, billing_cycle: 'mensual', created_at: '' },
    ]
    const accounts = [
      account({ id: 'a-cc1', type: 'credito', initial_balance: 2500 }),
      account({ id: 'a-cc2', type: 'credito', initial_balance: 1000 }),
    ]
    const list = upcomingCardPayments(cards, accounts, [], new Date(2026, 11, 7))
    expect(list).toHaveLength(2)
    // cc2: corte 10 dic → límite 3 ene. cc1: corte 15 dic → límite 20 dic. Gana cc1 (20 dic).
    expect(list[0].cardId).toBe('cc1')
    expect(list[0].amount).toBe(2500)
    expect(list[1].cardId).toBe('cc2')
  })
})
