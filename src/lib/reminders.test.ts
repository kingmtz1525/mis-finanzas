import { describe, expect, it } from 'vitest'
import { buildReminders, type BuildRemindersInput } from './reminders'
import type { Account, Budget, Category, CreditCard, RecurringRule, Tx } from './finance2'
import type { Debt, Loan } from './finance'

const REF = new Date(2026, 11, 7) // 7 dic 2026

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

function rule(partial: Partial<RecurringRule>): RecurringRule {
  return {
    id: 'r1',
    user_id: 'u',
    name: 'Renta',
    type: 'gasto',
    account_id: 'a1',
    dest_account_id: null,
    amount: 5000,
    category_id: null,
    payee_id: null,
    frequency: 'mensual',
    interval: 1,
    next_date: '2026-12-09',
    end_date: null,
    is_active: true,
    note: '',
    transfer_fee: 0,
    ...partial,
  }
}

function base(partial: Partial<BuildRemindersInput> = {}): BuildRemindersInput {
  return {
    cards: [],
    accounts: [],
    txs: [],
    rules: [],
    budgets: [],
    splits: [],
    categories: [],
    debts: [],
    loans: [],
    ref: REF,
    ...partial,
  }
}

describe('tarjetas', () => {
  const cardAccount = account({
    id: 'cc1',
    type: 'credito',
    name: 'Banamex',
    initial_balance: 1200,
  })
  const card: CreditCard & { account: Account } = {
    id: 'c1',
    user_id: 'u',
    account_id: 'cc1',
    credit_limit: 10000,
    closing_day: 8,
    payment_due_day: 10,
    billing_cycle: 'mensual',
    created_at: '',
    account: cardAccount,
  }

  it('avisa 7 días antes de la fecha límite de pago', () => {
    // Corte 8 dic, vence 10 dic: a 3 días del 7 dic.
    const out = buildReminders(base({ cards: [card], accounts: [cardAccount] }))
    expect(out).toHaveLength(1)
    expect(out[0].kind).toBe('tarjeta')
    expect(out[0].label).toContain('Banamex')
    expect(out[0].due).toEqual(new Date(2026, 11, 10))
    expect(out[0].amount).toBe(1200)
    expect(out[0].severity).toBe('media')
  })

  it('a 2 días o menos la severidad es alta', () => {
    const soon = { ...card, payment_due_day: 9 } // vence 9 dic: 2 días
    const out = buildReminders(base({ cards: [soon], accounts: [cardAccount] }))
    expect(out[0].severity).toBe('alta')
  })

  it('no avisa si el vencimiento está a más de 7 días', () => {
    const far = { ...card, closing_day: 20, payment_due_day: 25 }
    expect(buildReminders(base({ cards: [far], accounts: [cardAccount] }))).toEqual([])
  })

  it('no avisa si la tarjeta no tiene saldo por pagar', () => {
    const zero = { ...card, account: { ...cardAccount, initial_balance: 0 } }
    expect(buildReminders(base({ cards: [zero], accounts: [zero.account] }))).toEqual([])
  })
})

describe('recurrentes', () => {
  it('avisa un pago recurrente en los próximos 7 días', () => {
    const out = buildReminders(base({ rules: [rule({ next_date: '2026-12-09' })] }))
    expect(out).toHaveLength(1)
    expect(out[0].kind).toBe('recurrente')
    expect(out[0].label).toContain('Renta')
    expect(out[0].amount).toBe(5000)
    expect(out[0].severity).toBe('alta') // 2 días
  })

  it('no avisa reglas inactivas ni con próxima fecha lejana', () => {
    const out = buildReminders(
      base({
        rules: [
          rule({ id: 'r1', next_date: '2026-12-20' }),
          rule({ id: 'r2', next_date: '2026-12-08', is_active: false }),
        ],
      }),
    )
    expect(out).toEqual([])
  })

  it('avisa un recurrente ya vencido como alta', () => {
    const out = buildReminders(base({ rules: [rule({ next_date: '2026-12-05' })] }))
    expect(out).toHaveLength(1)
    expect(out[0].severity).toBe('alta')
  })
})

describe('presupuestos', () => {
  const category: Category = {
    id: 'cat1',
    user_id: 'u',
    name: 'Comida',
    group_name: 'Casa',
    kind: 'gasto',
    icon: '',
    color: '#166534',
    is_active: true,
    created_at: '',
  }
  const budget: Budget = {
    id: 'b1',
    user_id: 'u',
    category_id: 'cat1',
    group_name: null,
    period: 'mensual',
    limit_amount: 1000,
    alert_threshold: 80,
    custom_start: null,
    custom_end: null,
    is_active: true,
    created_at: '',
  }

  it('avisa cuando el gasto alcanza el umbral de alerta', () => {
    const out = buildReminders(
      base({
        budgets: [budget],
        categories: [category],
        txs: [tx({ amount: 850, category_id: 'cat1' })],
      }),
    )
    expect(out).toHaveLength(1)
    expect(out[0].kind).toBe('presupuesto')
    expect(out[0].label).toContain('Comida')
    expect(out[0].amount).toBe(850)
    expect(out[0].severity).toBe('media')
  })

  it('severidad alta cuando el presupuesto ya se pasó del 100%', () => {
    const out = buildReminders(
      base({
        budgets: [budget],
        categories: [category],
        txs: [tx({ amount: 1200, category_id: 'cat1' })],
      }),
    )
    expect(out[0].severity).toBe('alta')
  })

  it('no avisa por debajo del umbral ni presupuestos inactivos', () => {
    const out = buildReminders(
      base({
        budgets: [budget, { ...budget, id: 'b2', is_active: false }],
        categories: [category],
        txs: [tx({ amount: 100, category_id: 'cat1' })],
      }),
    )
    expect(out).toEqual([])
  })
})

describe('deudas y préstamos', () => {
  const debt: Debt = {
    id: 'd1',
    user_id: 'u',
    direction: 'por_pagar',
    person: 'Juan',
    total: 500,
    paid: 100,
    due_date: '2026-12-10',
    note: '',
    created_at: '',
  }
  const loan: Loan = {
    id: 'l1',
    user_id: 'u',
    direction: 'obtenido',
    person: 'María',
    total: 1000,
    paid: 0,
    due_date: '2026-12-20',
    note: '',
    created_at: '',
  }

  it('avisa deudas y préstamos con vencimiento próximo y saldo pendiente', () => {
    const out = buildReminders(base({ debts: [debt], loans: [loan] }))
    expect(out).toHaveLength(1)
    expect(out[0].kind).toBe('deuda')
    expect(out[0].label).toContain('Juan')
    expect(out[0].amount).toBe(400)
  })

  it('no avisa sin fecha de vencimiento, saldados ni vencimiento lejano', () => {
    const out = buildReminders(
      base({
        debts: [
          { ...debt, id: 'd2', due_date: null },
          { ...debt, id: 'd3', paid: 500 },
        ],
        loans: [loan],
      }),
    )
    expect(out).toEqual([])
  })
})

describe('orden', () => {
  it('ordena por fecha de vencimiento, la más cercana primero', () => {
    const category: Category = {
      id: 'cat1',
      user_id: 'u',
      name: 'Comida',
      group_name: 'Casa',
      kind: 'gasto',
      icon: '',
      color: '#166534',
      is_active: true,
      created_at: '',
    }
    const budget: Budget = {
      id: 'b1',
      user_id: 'u',
      category_id: 'cat1',
      group_name: null,
      period: 'mensual',
      limit_amount: 1000,
      alert_threshold: 80,
      custom_start: null,
      custom_end: null,
      is_active: true,
      created_at: '',
    }
    const out = buildReminders(
      base({
        rules: [rule({ next_date: '2026-12-09' })],
        budgets: [budget],
        categories: [category],
        txs: [tx({ amount: 900, category_id: 'cat1' })],
        debts: [
          {
            id: 'd1',
            user_id: 'u',
            direction: 'por_pagar',
            person: 'Juan',
            total: 500,
            paid: 0,
            due_date: '2026-12-12',
            note: '',
            created_at: '',
          },
        ],
      }),
    )
    // Presupuesto (hoy, 7 dic) < recurrente (9 dic) < deuda (12 dic).
    expect(out.map((r) => r.kind)).toEqual(['presupuesto', 'recurrente', 'deuda'])
    expect(out[0].due).toEqual(new Date(2026, 11, 7))
    expect(out[1].due).toEqual(new Date(2026, 11, 9))
    expect(out[2].due).toEqual(new Date(2026, 11, 12))
  })
})
