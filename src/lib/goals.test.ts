import { describe, expect, it } from 'vitest'
import {
  goalPercent,
  goalProgress,
  goalProgressFromData,
  goalReached,
  validateGoalInput,
  type SavingsGoal,
} from './goals'
import type { Account, Tx } from './finance2'

function goal(partial: Partial<SavingsGoal>): SavingsGoal {
  return {
    id: 'g1',
    user_id: 'u',
    name: 'Viaje',
    target_amount: 10000,
    target_date: null,
    account_id: null,
    is_active: true,
    created_at: '2026-12-01T00:00:00.000Z',
    ...partial,
  }
}

function account(partial: Partial<Account>): Account {
  return {
    id: 'a1',
    user_id: 'u',
    type: 'ahorro',
    name: 'Ahorro',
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
    type: 'transferencia',
    account_id: 'a0',
    dest_account_id: 'a1',
    amount: 0,
    currency: 'MXN',
    exchange_rate: null,
    occurred_at: '2026-12-05T12:00:00.000Z',
    category_id: null,
    note: '',
    payee_id: null,
    status: 'confirmado',
    attachment_ref: null,
    is_recurring: false,
    recurring_rule_id: null,
    transfer_fee: 0,
    created_at: '2026-12-05T12:00:00.000Z',
    deleted_at: null,
    trip_id: null,
    ...partial,
  }
}

describe('goalProgress', () => {
  it('con cuenta ligada, el progreso es el saldo actual de esa cuenta', () => {
    const g = goal({ account_id: 'a1', target_amount: 10000 })
    const p = goalProgress(g, { a1: 2500, a2: 99999 })
    expect(p.balance).toBe(2500)
    expect(p.percent).toBe(25)
    expect(p.remaining).toBe(7500)
    expect(p.hasAccount).toBe(true)
    expect(p.reached).toBe(false)
  })

  it('sin cuenta ligada, el progreso es 0 aunque haya saldos en otras cuentas', () => {
    const g = goal({ account_id: null, target_amount: 10000 })
    const p = goalProgress(g, { a1: 5000 })
    expect(p.balance).toBe(0)
    expect(p.percent).toBe(0)
    expect(p.remaining).toBe(10000)
    expect(p.hasAccount).toBe(false)
    expect(p.reached).toBe(false)
  })

  it('meta alcanzada cuando el saldo cubre o supera la meta', () => {
    const g = goal({ account_id: 'a1', target_amount: 10000 })
    expect(goalProgress(g, { a1: 10000 }).reached).toBe(true)
    expect(goalProgress(g, { a1: 10000 }).percent).toBe(100)
    const over = goalProgress(g, { a1: 12500 })
    expect(over.reached).toBe(true)
    expect(over.percent).toBe(125)
    expect(over.remaining).toBe(0)
  })

  it('el progreso se calcula desde cuentas y movimientos reales', () => {
    const acc = account({ id: 'a1', initial_balance: 1000 })
    const g = goal({ account_id: 'a1', target_amount: 5000 })
    const txs = [
      tx({ id: 't1', account_id: 'a0', dest_account_id: 'a1', amount: 2000 }),
      // Un movimiento pendiente no mueve el saldo ni el progreso.
      tx({ id: 't2', account_id: 'a0', dest_account_id: 'a1', amount: 9000, status: 'pendiente' }),
    ]
    const p = goalProgressFromData(g, [acc], txs)
    expect(p.balance).toBe(3000)
    expect(p.percent).toBe(60)
  })
})

describe('goalReached y goalPercent', () => {
  it('goalReached es true solo con saldo >= meta', () => {
    const g = goal({ target_amount: 5000 })
    expect(goalReached(g, 4999.99)).toBe(false)
    expect(goalReached(g, 5000)).toBe(true)
    expect(goalReached(g, 8000)).toBe(true)
  })

  it('goalPercent puede pasar de 100', () => {
    const g = goal({ target_amount: 4000 })
    expect(goalPercent(g, 1000)).toBe(25)
    expect(goalPercent(g, 5000)).toBe(125)
  })
})

describe('validateGoalInput', () => {
  it('acepta un objetivo válido', () => {
    expect(validateGoalInput({ name: 'Viaje', targetAmount: 1000 })).toBeNull()
  })

  it('rechaza el nombre vacío o solo espacios', () => {
    expect(validateGoalInput({ name: '', targetAmount: 1000 })).not.toBeNull()
    expect(validateGoalInput({ name: '   ', targetAmount: 1000 })).not.toBeNull()
  })

  it('rechaza el nombre de más de 80 caracteres', () => {
    expect(validateGoalInput({ name: 'x'.repeat(81), targetAmount: 1000 })).not.toBeNull()
    expect(validateGoalInput({ name: 'x'.repeat(80), targetAmount: 1000 })).toBeNull()
  })

  it('rechaza la meta en 0 o negativa', () => {
    expect(validateGoalInput({ name: 'Viaje', targetAmount: 0 })).not.toBeNull()
    expect(validateGoalInput({ name: 'Viaje', targetAmount: -50 })).not.toBeNull()
    expect(validateGoalInput({ name: 'Viaje', targetAmount: NaN })).not.toBeNull()
  })
})
