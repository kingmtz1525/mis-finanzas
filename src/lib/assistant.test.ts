// Tests del asistente financiero (Fase 3). Datos de ejemplo solo dentro del test.
import { describe, expect, it } from 'vitest'
import {
  answerQuestion,
  buildAlerts,
  compareWithAverage,
  detectAnomalies,
  detectRecurringCharges,
  projectBalance,
  savingsCapacity,
  spendingPatterns,
  type AssistantData,
} from './assistant'
import { pending, type Debt, type Loan } from './finance'
import type {
  Account,
  Budget,
  Category,
  CreditCard,
  Payee,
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
    occurred_at: '2026-12-10T12:00:00',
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

function payee(partial: Partial<Payee>): Payee {
  return { id: 'p1', user_id: 'u', name: 'Netflix', kind: 'comercio', ...partial }
}

function debt(partial: Partial<Debt>): Debt {
  return {
    id: 'd1',
    user_id: 'u',
    direction: 'por_pagar',
    person: 'Juan',
    total: 5000,
    paid: 2000,
    due_date: null,
    note: '',
    created_at: '',
    ...partial,
  }
}

function loan(partial: Partial<Loan>): Loan {
  return {
    id: 'l1',
    user_id: 'u',
    direction: 'obtenido',
    person: 'Banco',
    total: 1000,
    paid: 0,
    due_date: null,
    note: '',
    created_at: '',
    ...partial,
  }
}

function card(partial: Partial<CreditCard & { account: Account }>): CreditCard & { account: Account } {
  return {
    id: 'cc1',
    user_id: 'u',
    account_id: 'a-credito',
    credit_limit: 10000,
    closing_day: 10,
    payment_due_day: 20,
    billing_cycle: 'mensual',
    created_at: '',
    account: account({ id: 'a-credito', type: 'credito', name: 'Tarjeta', initial_balance: 500 }),
    ...partial,
  }
}

// ------------------------------------------------------- cargos recurrentes ---

describe('detectRecurringCharges', () => {
  it('detecta un cargo repetido 3 veces en meses distintos con monto similar', () => {
    const txs = [
      tx({ id: 'n1', payee_id: 'p1', amount: 179, occurred_at: '2026-10-05T12:00:00' }),
      tx({ id: 'n2', payee_id: 'p1', amount: 179, occurred_at: '2026-11-05T12:00:00' }),
      tx({ id: 'n3', payee_id: 'p1', amount: 185, occurred_at: '2026-12-05T12:00:00' }),
    ]
    const found = detectRecurringCharges(txs, [payee({})])
    expect(found).toHaveLength(1)
    expect(found[0].name).toBe('Netflix')
    expect(found[0].amount).toBe(179)
    expect(found[0].occurrences).toBe(3)
    expect(found[0].months).toBe(3)
    expect(found[0].frequency).toBe('mensual')
    expect(found[0].total).toBe(543)
  })

  it('no detecta cargos con solo 2 ocurrencias ni montos distintos', () => {
    const txs = [
      tx({ id: 'a', payee_id: 'p1', amount: 179, occurred_at: '2026-10-05T12:00:00' }),
      tx({ id: 'b', payee_id: 'p1', amount: 179, occurred_at: '2026-11-05T12:00:00' }),
      tx({ id: 'c', payee_id: 'p2', amount: 100, occurred_at: '2026-10-06T12:00:00' }),
      tx({ id: 'd', payee_id: 'p2', amount: 100, occurred_at: '2026-11-06T12:00:00' }),
      tx({ id: 'e', payee_id: 'p2', amount: 500, occurred_at: '2026-12-06T12:00:00' }),
    ]
    expect(detectRecurringCharges(txs, [payee({})])).toHaveLength(0)
  })

  it('ignora movimientos pendientes', () => {
    const txs = [
      tx({ id: 'a', payee_id: 'p1', amount: 179, occurred_at: '2026-10-05T12:00:00' }),
      tx({ id: 'b', payee_id: 'p1', amount: 179, occurred_at: '2026-11-05T12:00:00' }),
      tx({ id: 'c', payee_id: 'p1', amount: 179, occurred_at: '2026-12-05T12:00:00', status: 'pendiente' }),
    ]
    expect(detectRecurringCharges(txs, [payee({})])).toHaveLength(0)
  })
})

// --------------------------------------------------------- patrones de gasto ---

describe('spendingPatterns', () => {
  it('agrupa por categoría y por día de semana con promedios', () => {
    // 2026-12-07 es lunes, 2026-12-08 es martes.
    const txs = [
      tx({ id: 'a', amount: 200, occurred_at: '2026-12-07T12:00:00', category_id: 'c-comida' }),
      tx({ id: 'b', amount: 100, occurred_at: '2026-12-07T13:00:00', category_id: 'c-comida' }),
      tx({ id: 'c', amount: 300, occurred_at: '2026-12-08T12:00:00', category_id: 'c-transporte' }),
    ]
    const cats = [
      category({}),
      category({ id: 'c-transporte', name: 'Transporte', group_name: 'Transporte' }),
    ]
    const p = spendingPatterns(txs, [], cats)
    expect(p.totalExpenses).toBe(600)
    expect(p.count).toBe(3)
    expect(p.byCategory[0].name).toBe('Comida')
    expect(p.byCategory[0].total).toBe(300)
    expect(p.byCategory[0].average).toBe(150)
    expect(p.byCategory[1].name).toBe('Transporte')
    expect(p.byCategory[1].total).toBe(300)
    const monday = p.byWeekday.find((d) => d.name === 'lunes')
    expect(monday?.total).toBe(300)
    expect(monday?.count).toBe(2)
    expect(monday?.average).toBe(150)
    const tuesday = p.byWeekday.find((d) => d.name === 'martes')
    expect(tuesday?.total).toBe(300)
    expect(tuesday?.count).toBe(1)
  })

  it('sin movimientos devuelve totales en cero', () => {
    const p = spendingPatterns([], [], [])
    expect(p.totalExpenses).toBe(0)
    expect(p.byCategory).toHaveLength(0)
    expect(p.byWeekday.every((d) => d.total === 0)).toBe(true)
  })
})

// ------------------------------------------------------- comparativa mensual ---

describe('compareWithAverage', () => {
  it('compara el mes actual con el promedio de los meses anteriores', () => {
    const txs = [
      tx({ id: 'd1', type: 'ingreso', amount: 10000, occurred_at: '2026-12-05T12:00:00', category_id: 'c-sueldo' }),
      tx({ id: 'd2', type: 'gasto', amount: 6000, occurred_at: '2026-12-06T12:00:00' }),
      tx({ id: 'n1', type: 'ingreso', amount: 8000, occurred_at: '2026-11-05T12:00:00', category_id: 'c-sueldo' }),
      tx({ id: 'n2', type: 'gasto', amount: 5000, occurred_at: '2026-11-06T12:00:00' }),
      tx({ id: 'o1', type: 'ingreso', amount: 9000, occurred_at: '2026-10-05T12:00:00', category_id: 'c-sueldo' }),
      tx({ id: 'o2', type: 'gasto', amount: 4500, occurred_at: '2026-10-06T12:00:00' }),
    ]
    const c = compareWithAverage(txs, { year: 2026, month: 11 })
    expect(c.previousMonths).toBe(2)
    expect(c.current.ingresos).toBe(10000)
    expect(c.current.gastos).toBe(6000)
    expect(c.average.ingresos).toBe(8500)
    expect(c.average.gastos).toBe(4750)
    expect(c.diffIngresos).toBe(1500)
    expect(c.diffGastos).toBe(1250)
    expect(c.pctIngresos).toBeCloseTo(17.65, 2)
    expect(c.pctGastos).toBeCloseTo(26.32, 2)
  })

  it('sin meses anteriores no hay con qué comparar', () => {
    const txs = [tx({ id: 'd1', type: 'ingreso', amount: 10000, occurred_at: '2026-12-05T12:00:00' })]
    const c = compareWithAverage(txs, { year: 2026, month: 11 })
    expect(c.previousMonths).toBe(0)
    expect(c.average.ingresos).toBe(0)
    expect(c.pctIngresos).toBeNull()
  })
})

// ----------------------------------------------------------------- anomalías ---

describe('detectAnomalies', () => {
  const cats = [category({})]
  it('detecta un gasto que supera 2x el promedio de su categoría y el mínimo', () => {
    const txs = [
      tx({ id: 'a', amount: 200, occurred_at: '2026-12-01T12:00:00' }),
      tx({ id: 'b', amount: 250, occurred_at: '2026-12-02T12:00:00' }),
      tx({ id: 'c', amount: 300, occurred_at: '2026-12-03T12:00:00' }),
      tx({ id: 'd', amount: 800, occurred_at: '2026-12-04T12:00:00', note: 'Cena especial' }),
    ]
    const found = detectAnomalies(txs, [], cats)
    expect(found).toHaveLength(1)
    expect(found[0].amount).toBe(800)
    expect(found[0].categoryName).toBe('Comida')
    expect(found[0].categoryAverage).toBe(250)
    expect(found[0].ratio).toBeCloseTo(3.2, 2)
  })

  it('no marca un gasto alto si no supera 2x el promedio', () => {
    const txs = [
      tx({ id: 'a', amount: 200, occurred_at: '2026-12-01T12:00:00' }),
      tx({ id: 'b', amount: 250, occurred_at: '2026-12-02T12:00:00' }),
      tx({ id: 'c', amount: 300, occurred_at: '2026-12-03T12:00:00' }),
      tx({ id: 'd', amount: 400, occurred_at: '2026-12-04T12:00:00' }),
    ]
    expect(detectAnomalies(txs, [], cats)).toHaveLength(0)
  })

  it('no marca un gasto mayor a 2x si está por debajo del mínimo de $500', () => {
    const txs = [
      tx({ id: 'a', amount: 100, occurred_at: '2026-12-01T12:00:00' }),
      tx({ id: 'b', amount: 100, occurred_at: '2026-12-02T12:00:00' }),
      tx({ id: 'c', amount: 300, occurred_at: '2026-12-03T12:00:00' }),
    ]
    expect(detectAnomalies(txs, [], cats)).toHaveLength(0)
  })

  it('necesita al menos 2 otros gastos en la categoría para evaluar', () => {
    const txs = [
      tx({ id: 'a', amount: 100, occurred_at: '2026-12-01T12:00:00' }),
      tx({ id: 'b', amount: 5000, occurred_at: '2026-12-02T12:00:00' }),
    ]
    expect(detectAnomalies(txs, [], cats)).toHaveLength(0)
  })
})

// -------------------------------------------------------- capacidad de ahorro ---

describe('savingsCapacity', () => {
  it('calcula ingresos promedio menos gastos promedio de los últimos 6 meses', () => {
    const txs: Tx[] = []
    for (let m = 0; m < 6; m++) {
      const month = 6 + m // junio a noviembre de 2026
      txs.push(
        tx({ id: `i${m}`, type: 'ingreso', amount: 10000, occurred_at: `2026-${String(month + 1).padStart(2, '0')}-05T12:00:00`, category_id: 'c-sueldo' }),
        tx({ id: `g${m}`, type: 'gasto', amount: 6000, occurred_at: `2026-${String(month + 1).padStart(2, '0')}-06T12:00:00` }),
      )
    }
    const cap = savingsCapacity(txs, 6, new Date(2026, 11, 15))
    expect(cap.monthsWithData).toBe(6)
    expect(cap.avgIngresos).toBe(10000)
    expect(cap.avgGastos).toBe(6000)
    expect(cap.capacity).toBe(4000)
  })

  it('sin datos no hay capacidad que calcular', () => {
    const cap = savingsCapacity([], 6, new Date(2026, 11, 15))
    expect(cap.monthsWithData).toBe(0)
    expect(cap.capacity).toBe(0)
  })
})

// -------------------------------------------------------------- proyección ---

describe('projectBalance', () => {
  it('proyecta saldo actual más neto mensual por n meses', () => {
    const p = projectBalance(10000, 2000)
    expect(p.projections).toHaveLength(2)
    expect(p.projections[0]).toEqual({ months: 3, projected: 16000 })
    expect(p.projections[1]).toEqual({ months: 6, projected: 22000 })
    expect(p.assumption).toMatch(/constante/)
  })

  it('con neto negativo el saldo proyectado baja', () => {
    const p = projectBalance(10000, -500, [3])
    expect(p.projections[0].projected).toBe(8500)
  })
})

// ------------------------------------------------------------------- alertas ---

describe('buildAlerts', () => {
  it('avisa de un presupuesto rebasado reutilizando reminders.ts', () => {
    const budget: Budget = {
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
    }
    const txs = [tx({ id: 'g1', amount: 1200, occurred_at: '2026-12-05T12:00:00' })]
    const alerts = buildAlerts({
      cards: [],
      accounts: [account({})],
      txs,
      rules: [],
      budgets: [budget],
      splits: [],
      categories: [category({})],
      debts: [],
      loans: [],
      ref: new Date(2026, 11, 15),
    })
    expect(alerts).toHaveLength(1)
    expect(alerts[0].kind).toBe('presupuesto')
    expect(alerts[0].severity).toBe('alta')
  })

  it('sin nada que avisar devuelve lista vacía', () => {
    const alerts = buildAlerts({
      cards: [],
      accounts: [account({})],
      txs: [],
      rules: [],
      budgets: [],
      splits: [],
      categories: [],
      debts: [],
      loans: [],
      ref: new Date(2026, 11, 15),
    })
    expect(alerts).toHaveLength(0)
  })
})

// ----------------------------------------------------------------- preguntas ---

describe('answerQuestion', () => {
  const ref = new Date(2026, 11, 15) // diciembre 2026
  const data: AssistantData = {
    txs: [
      tx({ id: 'g1', type: 'gasto', amount: 350, occurred_at: '2026-12-05T12:00:00', category_id: 'c-comida' }),
      tx({ id: 'g2', type: 'gasto', amount: 150, occurred_at: '2026-12-08T12:00:00', category_id: 'c-comida' }),
      tx({ id: 'i1', type: 'ingreso', amount: 8000, occurred_at: '2026-12-01T12:00:00', category_id: 'c-sueldo' }),
    ],
    splits: [] as TxSplit[],
    categories: [
      category({}),
      category({ id: 'c-sueldo', name: 'Sueldo', group_name: 'Trabajo', kind: 'ingreso' }),
    ],
    accounts: [
      account({}),
      account({ id: 'a-credito', type: 'credito', name: 'Tarjeta', initial_balance: 500 }),
    ],
    debts: [debt({})],
    loans: [loan({})],
    cards: [card({})],
    ref,
  }

  it('responde cuánto se gastó en una categoría este mes, con números', () => {
    const a = answerQuestion('¿Cuánto gasté en comida este mes?', data)
    expect(a.matched).toBe(true)
    expect(a.kind).toBe('gasto_categoria')
    expect(a.values?.total).toBe(500)
    expect(a.values?.count).toBe(2)
    expect(a.answer).toContain('500')
  })

  it('responde cuánto se debe en total sumando deudas, préstamos y tarjetas', () => {
    const a = answerQuestion('¿Cuánto debo en total?', data)
    expect(a.matched).toBe(true)
    expect(a.kind).toBe('deuda_total')
    // Deuda por pagar: 5000 − 2000 = 3000; préstamo obtenido: 1000; tarjeta: 500.
    expect(pending(5000, 2000)).toBe(3000)
    expect(a.values?.total).toBe(4500)
    expect(a.answer).toContain('4,500')
  })

  it('responde cuánto se ganó este mes', () => {
    const a = answerQuestion('¿Cuánto gané este mes?', data)
    expect(a.matched).toBe(true)
    expect(a.kind).toBe('ingreso_mes')
    expect(a.values?.ingresos).toBe(8000)
    expect(a.answer).toContain('8,000')
  })

  it('responde cuánto se puede ahorrar desde los promedios reales', () => {
    const a = answerQuestion('¿Cuánto puedo ahorrar?', data)
    expect(a.matched).toBe(true)
    expect(a.kind).toBe('ahorro')
    // Solo diciembre tiene datos: ingresos 8000, gastos 500 → capacidad 7500.
    expect(a.values?.capacity).toBe(7500)
  })

  it('una pregunta sin plantilla responde honestamente que no puede', () => {
    const a = answerQuestion('¿Qué va a pasar mañana con el dólar?', data)
    expect(a.matched).toBe(false)
    expect(a.kind).toBeNull()
    expect(a.answer).toMatch(/No puedo responder/)
  })
})
