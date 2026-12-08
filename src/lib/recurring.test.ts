import { describe, expect, it, vi } from 'vitest'
import {
  dueRules,
  generateDueTransactions,
  isDue,
  nextOccurrenceAfter,
  occurrenceDates,
  upcomingOccurrences,
  type GenerateDeps,
} from './recurring'
import type { RecurringRule } from './finance2'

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
    next_date: '2026-12-01',
    end_date: null,
    is_active: true,
    note: '',
    transfer_fee: 0,
    ...partial,
  }
}

describe('occurrenceDates', () => {
  it('mensual: cada mes en el mismo día', () => {
    expect(
      occurrenceDates(rule({ next_date: '2026-01-15' }), '2026-04-15'),
    ).toEqual(['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15'])
  })

  it('mensual con día 31 se ajusta al último día del mes corto', () => {
    expect(
      occurrenceDates(rule({ next_date: '2026-01-31' }), '2026-03-31'),
    ).toEqual(['2026-01-31', '2026-02-28', '2026-03-28'])
  })

  it('semanal cada 2 semanas con interval 2', () => {
    expect(
      occurrenceDates(
        rule({ frequency: 'semanal', interval: 2, next_date: '2026-12-07' }),
        '2026-12-31',
      ),
    ).toEqual(['2026-12-07', '2026-12-21'])
  })

  it('diario', () => {
    expect(
      occurrenceDates(rule({ frequency: 'diario', next_date: '2026-12-01' }), '2026-12-03'),
    ).toEqual(['2026-12-01', '2026-12-02', '2026-12-03'])
  })

  it('quincenal cada 15 días', () => {
    expect(
      occurrenceDates(rule({ frequency: 'quincenal', next_date: '2026-12-01' }), '2026-12-31'),
    ).toEqual(['2026-12-01', '2026-12-16', '2026-12-31'])
  })

  it('anual', () => {
    expect(
      occurrenceDates(rule({ frequency: 'anual', next_date: '2026-03-10' }), '2028-03-10'),
    ).toEqual(['2026-03-10', '2027-03-10', '2028-03-10'])
  })

  it('respeta end_date', () => {
    expect(
      occurrenceDates(
        rule({ next_date: '2026-01-01', end_date: '2026-02-15' }),
        '2026-12-31',
      ),
    ).toEqual(['2026-01-01', '2026-02-01'])
  })

  it('una regla inactiva no tiene ocurrencias', () => {
    expect(occurrenceDates(rule({ is_active: false }), '2026-12-31')).toEqual([])
  })

  it('limita la cantidad de ocurrencias atrasadas', () => {
    const dates = occurrenceDates(
      rule({ frequency: 'diario', next_date: '2020-01-01' }),
      '2026-12-07',
    )
    expect(dates).toHaveLength(24)
    expect(dates[0]).toBe('2020-01-01')
  })
})

describe('nextOccurrenceAfter / upcomingOccurrences', () => {
  it('siguiente ocurrencia después de una fecha', () => {
    expect(nextOccurrenceAfter(rule({ next_date: '2026-12-01' }), '2026-12-01')).toBe(
      '2027-01-01',
    )
    expect(nextOccurrenceAfter(rule({ next_date: '2026-12-01' }), '2026-11-15')).toBe(
      '2026-12-01',
    )
  })

  it('devuelve null cuando la siguiente caería después de end_date', () => {
    expect(
      nextOccurrenceAfter(
        rule({ next_date: '2026-12-01', end_date: '2026-12-01' }),
        '2026-12-01',
      ),
    ).toBeNull()
  })

  it('próximas ocurrencias sin pasar end_date', () => {
    expect(
      upcomingOccurrences(rule({ next_date: '2026-12-01', end_date: '2027-02-01' }), 5),
    ).toEqual(['2026-12-01', '2027-01-01', '2027-02-01'])
  })
})

describe('isDue / dueRules', () => {
  const ref = '2026-12-07'
  it('toca cuando next_date es hoy o ya pasó', () => {
    expect(isDue(rule({ next_date: '2026-12-07' }), ref)).toBe(true)
    expect(isDue(rule({ next_date: '2026-12-01' }), ref)).toBe(true)
    expect(isDue(rule({ next_date: '2026-12-08' }), ref)).toBe(false)
  })

  it('las inactivas nunca tocan', () => {
    expect(isDue(rule({ next_date: '2026-12-01', is_active: false }), ref)).toBe(false)
  })

  it('dueRules filtra y ordena por próxima fecha', () => {
    const rules = [
      rule({ id: 'r3', next_date: '2026-12-05' }),
      rule({ id: 'r1', next_date: '2026-12-08' }),
      rule({ id: 'r2', next_date: '2026-12-01' }),
      rule({ id: 'r4', next_date: '2026-11-30', is_active: false }),
    ]
    expect(dueRules(rules, ref).map((r) => r.id)).toEqual(['r2', 'r3'])
  })
})

describe('generateDueTransactions', () => {
  function deps(): GenerateDeps & {
    created: Parameters<GenerateDeps['createTransaction']>[0][]
    updated: { id: string; patch: Parameters<GenerateDeps['updateRecurringRule']>[1] }[]
  } {
    const created: Parameters<GenerateDeps['createTransaction']>[0][] = []
    const updated: { id: string; patch: Parameters<GenerateDeps['updateRecurringRule']>[1] }[] = []
    return {
      created,
      updated,
      createTransaction: vi.fn(async (input) => {
        created.push(input)
        return {}
      }),
      updateRecurringRule: vi.fn(async (id, patch) => {
        updated.push({ id, patch })
      }),
    }
  }

  it('genera los movimientos pendientes y avanza next_date', async () => {
    const d = deps()
    const rules = [rule({ id: 'r1', next_date: '2026-12-01' })]
    const res = await generateDueTransactions(rules, '2026-12-07', d)
    expect(res.total).toBe(1)
    expect(res.generated).toEqual([
      { ruleId: 'r1', ruleName: 'Renta', dates: ['2026-12-01'] },
    ])
    expect(d.created).toHaveLength(1)
    expect(d.created[0].amount).toBe(5000)
    expect(d.created[0].occurredAt.slice(0, 10)).toBe('2026-12-01')
    expect(d.created[0].status).toBe('confirmado')
    expect(d.updated).toEqual([{ id: 'r1', patch: { nextDate: '2027-01-01' } }])
  })

  it('marca el movimiento generado como recurrente con su regla', async () => {
    const d = deps()
    const rules = [rule({ id: 'r1', next_date: '2026-12-01' })]
    await generateDueTransactions(rules, '2026-12-07', d)
    expect(d.created).toHaveLength(1)
    expect(d.created[0].isRecurring).toBe(true)
    expect(d.created[0].recurringRuleId).toBe('r1')
  })

  it('la transferencia recurrente lleva la comisión de la regla', async () => {
    const d = deps()
    const rules = [
      rule({
        id: 'r1',
        type: 'transferencia',
        account_id: 'a1',
        dest_account_id: 'a2',
        next_date: '2026-12-01',
        transfer_fee: 15,
      }),
    ]
    const res = await generateDueTransactions(rules, '2026-12-07', d)
    expect(res.total).toBe(1)
    expect(d.created).toHaveLength(1)
    expect(d.created[0].transferFee).toBe(15)
  })

  it('la transferencia recurrente sin comisión genera con comisión 0', async () => {
    const d = deps()
    const rules = [
      rule({
        id: 'r1',
        type: 'transferencia',
        account_id: 'a1',
        dest_account_id: 'a2',
        next_date: '2026-12-01',
      }),
    ]
    await generateDueTransactions(rules, '2026-12-07', d)
    expect(d.created).toHaveLength(1)
    expect(d.created[0].transferFee).toBe(0)
  })

  it('no duplica: una segunda generación el mismo día no crea nada', async () => {
    const d = deps()
    const rules = [rule({ id: 'r1', next_date: '2026-12-01' })]
    await generateDueTransactions(rules, '2026-12-07', d)
    // La app recargaría la regla con next_date ya avanzado a 2027-01-01.
    const advanced = [rule({ id: 'r1', next_date: '2027-01-01' })]
    const res = await generateDueTransactions(advanced, '2026-12-07', d)
    expect(res.total).toBe(0)
    expect(d.created).toHaveLength(1)
  })

  it('genera varias ocurrencias atrasadas de una regla diaria', async () => {
    const d = deps()
    const rules = [
      rule({ id: 'r1', frequency: 'diario', next_date: '2026-12-05', amount: 100 }),
    ]
    const res = await generateDueTransactions(rules, '2026-12-07', d)
    expect(res.total).toBe(3)
    expect(d.created.map((c) => c.occurredAt.slice(0, 10))).toEqual([
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
    ])
    expect(d.updated).toEqual([{ id: 'r1', patch: { nextDate: '2026-12-08' } }])
  })

  it('no genera reglas que no tocan ni inactivas', async () => {
    const d = deps()
    const rules = [
      rule({ id: 'r1', next_date: '2026-12-08' }),
      rule({ id: 'r2', next_date: '2026-12-01', is_active: false }),
    ]
    const res = await generateDueTransactions(rules, '2026-12-07', d)
    expect(res.total).toBe(0)
    expect(d.created).toHaveLength(0)
    expect(d.updated).toHaveLength(0)
  })

  it('salta la transferencia sin destino o con destino igual al origen', async () => {
    const d = deps()
    const rules = [
      rule({ id: 'r1', type: 'transferencia', next_date: '2026-12-01' }),
      rule({
        id: 'r2',
        type: 'transferencia',
        account_id: 'a1',
        dest_account_id: 'a1',
        next_date: '2026-12-01',
      }),
      rule({
        id: 'r3',
        type: 'transferencia',
        account_id: 'a1',
        dest_account_id: 'a2',
        next_date: '2026-12-01',
      }),
    ]
    const res = await generateDueTransactions(rules, '2026-12-07', d)
    expect(res.total).toBe(1)
    expect(res.skipped.map((s) => s.ruleId)).toEqual(['r1', 'r2'])
    expect(d.created[0].type).toBe('transferencia')
    expect(d.created[0].destAccountId).toBe('a2')
    expect(d.created[0].transferFee).toBe(0)
  })

  it('desactiva la regla cuando llega a su fecha de fin', async () => {
    const d = deps()
    const rules = [rule({ id: 'r1', next_date: '2026-12-01', end_date: '2026-12-01' })]
    const res = await generateDueTransactions(rules, '2026-12-07', d)
    expect(res.total).toBe(1)
    expect(d.updated).toEqual([{ id: 'r1', patch: { is_active: false } }])
    expect(res.generated[0].dates).toEqual(['2026-12-01'])
  })

  it('usa la moneda de la cuenta origen', async () => {
    const d = deps()
    d.currencyByAccount = { a1: 'USD' }
    const rules = [rule({ id: 'r1', next_date: '2026-12-01' })]
    await generateDueTransactions(rules, '2026-12-07', d)
    expect(d.created[0].currency).toBe('USD')
  })
})
