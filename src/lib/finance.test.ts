import { describe, expect, it } from 'vitest'
import {
  buildSummary,
  isSettled,
  monthBounds,
  pending,
  sumEntries,
  type Debt,
  type Loan,
  type ManualEntry,
} from './finance'

function entry(partial: Partial<ManualEntry>): ManualEntry {
  return {
    id: 'x',
    user_id: 'u',
    scope: 'personal',
    kind: 'ingreso',
    amount: 0,
    category: '',
    note: '',
    entry_date: '2026-12-05',
    created_at: '2026-12-05T00:00:00Z',
    ...partial,
  }
}

describe('pending', () => {
  it('resta lo abonado del total', () => {
    expect(pending(1000, 400)).toBe(600)
  })
  it('nunca es negativo', () => {
    expect(pending(500, 700)).toBe(0)
  })
  it('redondea a centavos', () => {
    expect(pending(100.555, 0.005)).toBe(100.55)
  })
})

describe('isSettled', () => {
  it('saldada cuando lo abonado cubre el total', () => {
    expect(isSettled(1000, 1000)).toBe(true)
    expect(isSettled(1000, 1200)).toBe(true)
    expect(isSettled(1000, 999)).toBe(false)
  })
})

describe('sumEntries', () => {
  const entries = [
    entry({ kind: 'ingreso', scope: 'personal', amount: 500, entry_date: '2026-12-03' }),
    entry({ kind: 'ingreso', scope: 'negocio', amount: 250, entry_date: '2026-12-10' }),
    entry({ kind: 'egreso', scope: 'personal', amount: 100, entry_date: '2026-11-20' }),
  ]
  it('suma por tipo', () => {
    expect(sumEntries(entries, 'ingreso')).toBe(750)
    expect(sumEntries(entries, 'egreso')).toBe(100)
  })
  it('filtra por ámbito', () => {
    expect(sumEntries(entries, 'ingreso', 'personal')).toBe(500)
    expect(sumEntries(entries, 'ingreso', 'negocio')).toBe(250)
  })
  it('filtra por mes', () => {
    const { start, end } = monthBounds(new Date(2026, 11, 5))
    expect(sumEntries(entries, 'ingreso', undefined, start, end)).toBe(750)
    expect(sumEntries(entries, 'egreso', undefined, start, end)).toBe(0)
  })
})

describe('buildSummary', () => {
  const debts: Debt[] = [
    {
      id: 'd1',
      user_id: 'u',
      direction: 'por_cobrar',
      person: 'Juan',
      total: 1000,
      paid: 300,
      due_date: null,
      note: '',
      created_at: '',
    },
    {
      id: 'd2',
      user_id: 'u',
      direction: 'por_pagar',
      person: 'Pedro',
      total: 500,
      paid: 500,
      due_date: null,
      note: '',
      created_at: '',
    },
  ]
  const loans: Loan[] = [
    {
      id: 'l1',
      user_id: 'u',
      direction: 'otorgado',
      person: 'María',
      total: 2000,
      paid: 0,
      due_date: null,
      note: '',
      created_at: '',
    },
    {
      id: 'l2',
      user_id: 'u',
      direction: 'obtenido',
      person: 'Banco',
      total: 800,
      paid: 200,
      due_date: null,
      note: '',
      created_at: '',
    },
  ]
  it('suma lo que te deben y lo que debes solo con pendientes', () => {
    const s = buildSummary({
      manual: [],
      posSalesAll: 0,
      posSalesMonth: 0,
      posPurchasesAll: 0,
      posPurchasesMonth: 0,
      debts,
      loans,
    })
    // Te deben: 700 (Juan) + 2000 (María) = 2700. Debes: 0 (Pedro saldado) + 600 = 600.
    expect(s.teDeben).toBe(2700)
    expect(s.debes).toBe(600)
  })
  it('el saldo junta lo manual y lo automático del POS', () => {
    const s = buildSummary({
      manual: [entry({ kind: 'ingreso', scope: 'personal', amount: 1000 })],
      posSalesAll: 5000,
      posSalesMonth: 5000,
      posPurchasesAll: 1200,
      posPurchasesMonth: 1200,
      debts: [],
      loans: [],
    })
    expect(s.ingresos).toBe(6000)
    expect(s.egresos).toBe(1200)
    expect(s.saldo).toBe(4800)
    expect(s.negocioMesIngresos).toBe(5000)
    expect(s.negocioMesEgresos).toBe(1200)
  })
})
