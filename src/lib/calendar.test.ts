import { describe, expect, it } from 'vitest'
import { buildCalendarMonth, type CalendarInput } from './calendar'
import type { Account, CreditCard, RecurringRule, Tx } from './finance2'
import type { Debt, Loan } from './finance'

function account(partial: Partial<Account>): Account {
  return {
    id: 'a1',
    user_id: 'u',
    type: 'banco',
    name: 'Banco',
    currency: 'MXN',
    initial_balance: 0,
    is_active: true,
    created_at: '2026-12-01T00:00:00.000Z',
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
    occurred_at: '2026-12-10T12:00:00.000Z',
    category_id: null,
    note: '',
    payee_id: null,
    status: 'confirmado',
    attachment_ref: null,
    is_recurring: false,
    recurring_rule_id: null,
    transfer_fee: 0,
    created_at: '2026-12-10T12:00:00.000Z',
    deleted_at: null,
    trip_id: null,
    ...partial,
  }
}

function input(partial: Partial<CalendarInput> = {}): CalendarInput {
  return {
    accounts: [account({})],
    transactions: [],
    creditCards: [],
    debts: [],
    loans: [],
    recurringRules: [],
    ...partial,
  }
}

// Diciembre 2026, con "hoy" = 10 de diciembre.
const REF = new Date(2026, 11, 10)

describe('buildCalendarMonth', () => {
  it('mes sin datos: días vacíos y saldo proyectado igual a la base', () => {
    const cal = buildCalendarMonth(
      2026,
      11,
      input({ accounts: [account({ initial_balance: 5000 })] }),
      REF,
    )
    expect(cal.days).toHaveLength(31)
    expect(cal.saldoBase).toBe(5000)
    expect(cal.label).toMatch(/diciembre/)
    for (const d of cal.days) {
      expect(d.eventos).toEqual([])
      expect(d.ingresos).toBe(0)
      expect(d.gastos).toBe(0)
      expect(d.saldoProyectado).toBe(5000)
    }
  })

  it('los movimientos reales caen en su día con tipo y monto correctos', () => {
    const cal = buildCalendarMonth(
      2026,
      11,
      input({
        transactions: [
          tx({ id: 't1', type: 'ingreso', amount: 3000, note: 'Sueldo', occurred_at: '2026-12-05T09:00:00.000Z' }),
          tx({ id: 't2', type: 'gasto', amount: 450, note: 'Súper', occurred_at: '2026-12-05T18:00:00.000Z' }),
          // Un pendiente no aparece: no mueve saldos.
          tx({ id: 't3', type: 'gasto', amount: 999, note: 'Pendiente', status: 'pendiente', occurred_at: '2026-12-05T19:00:00.000Z' }),
          // Fuera del mes no aparece.
          tx({ id: 't4', type: 'gasto', amount: 100, note: 'Noviembre', occurred_at: '2026-11-30T12:00:00.000Z' }),
        ],
      }),
      REF,
    )
    const day5 = cal.days[4]
    expect(day5.eventos).toHaveLength(2)
    expect(day5.eventos.find((e) => e.tipo === 'ingreso')?.monto).toBe(3000)
    expect(day5.eventos.find((e) => e.tipo === 'ingreso')?.etiqueta).toBe('Sueldo')
    expect(day5.eventos.find((e) => e.tipo === 'gasto')?.monto).toBe(450)
    expect(day5.ingresos).toBe(3000)
    expect(day5.gastos).toBe(450)
    // Los movimientos reales ya están en el saldo base: no se vuelven a sumar.
    expect(day5.saldoProyectado).toBe(cal.saldoBase)
  })

  it('el vencimiento de tarjeta cae en el día payment_due_day con lo que se debe', () => {
    const cardAccount = account({ id: 'tc1', type: 'credito', name: 'BBVA', initial_balance: 0 })
    const card: CreditCard = {
      id: 'c1',
      user_id: 'u',
      account_id: 'tc1',
      credit_limit: 20000,
      closing_day: 5,
      payment_due_day: 20,
      billing_cycle: 'mensual',
      created_at: '2026-12-01T00:00:00.000Z',
    }
    const cal = buildCalendarMonth(
      2026,
      11,
      input({
        accounts: [account({ initial_balance: 10000 }), cardAccount],
        transactions: [
          tx({ id: 't1', type: 'gasto', account_id: 'tc1', amount: 2500, occurred_at: '2026-12-02T12:00:00.000Z' }),
        ],
        creditCards: [card],
      }),
      REF,
    )
    const day20 = cal.days[19]
    expect(day20.eventos).toHaveLength(1)
    expect(day20.eventos[0].tipo).toBe('vencimiento')
    expect(day20.eventos[0].etiqueta).toContain('BBVA')
    expect(day20.eventos[0].monto).toBe(2500)
    expect(day20.gastos).toBe(2500)
    // Base 10000 − 2500 del pago proyectado desde el día 20.
    expect(cal.days[18].saldoProyectado).toBe(10000)
    expect(day20.saldoProyectado).toBe(7500)
    expect(cal.days[30].saldoProyectado).toBe(7500)
  })

  it('saldo proyectado suma los netos futuros del mes (recurrentes)', () => {
    const rule: RecurringRule = {
      id: 'r1',
      user_id: 'u',
      name: 'Renta',
      type: 'gasto',
      account_id: 'a1',
      dest_account_id: null,
      amount: 4000,
      category_id: null,
      payee_id: null,
      frequency: 'mensual',
      interval: 1,
      next_date: '2026-12-15',
      end_date: null,
      is_active: true,
      note: '',
      transfer_fee: 0,
    }
    const cal = buildCalendarMonth(
      2026,
      11,
      input({
        accounts: [account({ initial_balance: 10000 })],
        recurringRules: [rule],
      }),
      REF,
    )
    expect(cal.days[13].saldoProyectado).toBe(10000)
    expect(cal.days[14].eventos[0].tipo).toBe('recurrente')
    expect(cal.days[14].eventos[0].etiqueta).toBe('Renta')
    expect(cal.days[14].saldoProyectado).toBe(6000)
    expect(cal.days[30].saldoProyectado).toBe(6000)
  })

  it('una regla semanal genera una ocurrencia por semana dentro del mes', () => {
    const rule: RecurringRule = {
      id: 'r1',
      user_id: 'u',
      name: 'Clases',
      type: 'gasto',
      account_id: 'a1',
      dest_account_id: null,
      amount: 200,
      category_id: null,
      payee_id: null,
      frequency: 'semanal',
      interval: 1,
      next_date: '2026-12-12',
      end_date: null,
      is_active: true,
      note: '',
      transfer_fee: 0,
    }
    const cal = buildCalendarMonth(2026, 11, input({ recurringRules: [rule] }), REF)
    const withEvent = cal.days.filter((d) => d.eventos.some((e) => e.etiqueta === 'Clases'))
    expect(withEvent.map((d) => d.day)).toEqual([12, 19, 26])
  })

  it('las deudas con due_date en el mes aparecen como vencimiento; sin due_date no', () => {
    const debt: Debt = {
      id: 'd1',
      user_id: 'u',
      direction: 'por_pagar',
      person: 'Juan',
      total: 1500,
      paid: 500,
      due_date: '2026-12-18',
      note: '',
      created_at: '2026-12-01T00:00:00.000Z',
    }
    const noDue: Debt = { ...debt, id: 'd2', person: 'Ana', due_date: null }
    const settled: Debt = { ...debt, id: 'd3', person: 'Luis', paid: 1500, due_date: '2026-12-19' }
    const loan: Loan = {
      id: 'l1',
      user_id: 'u',
      direction: 'otorgado',
      person: 'María',
      total: 800,
      paid: 0,
      due_date: '2026-12-22',
      note: '',
      created_at: '2026-12-01T00:00:00.000Z',
    }
    const cal = buildCalendarMonth(2026, 11, input({ debts: [debt, noDue, settled], loans: [loan] }), REF)
    const day18 = cal.days[17]
    expect(day18.eventos).toHaveLength(1)
    expect(day18.eventos[0].tipo).toBe('vencimiento')
    expect(day18.eventos[0].monto).toBe(1000) // pendiente: 1500 − 500
    expect(day18.eventos[0].etiqueta).toContain('Juan')
    // Préstamo otorgado que vence: entrada proyectada.
    expect(cal.days[21].eventos[0].monto).toBe(800)
    expect(cal.days[21].ingresos).toBe(800)
    expect(cal.days.filter((d) => d.eventos.some((e) => e.etiqueta.includes('Ana')))).toHaveLength(0)
    expect(cal.days.filter((d) => d.eventos.some((e) => e.etiqueta.includes('Luis')))).toHaveLength(0)
  })
})
