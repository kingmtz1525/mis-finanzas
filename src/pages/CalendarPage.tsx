import { useEffect, useMemo, useState } from 'react'
import { fetchDebts, fetchLoans } from '../lib/data'
import {
  fetchAccounts,
  fetchCreditCards,
  fetchRecurringRules,
  fetchTransactions,
} from '../lib/data2'
import { buildCalendarMonth, type CalendarDay, type CalendarEventType } from '../lib/calendar'
import { money } from '../lib/money'
import { Button } from '../ui/ui'

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

const EVENT_LABEL: Record<CalendarEventType, string> = {
  ingreso: 'Ingreso',
  gasto: 'Gasto',
  vencimiento: 'Vencimiento',
  recurrente: 'Recurrente',
}

export default function CalendarPage({ userId }: { userId: string }) {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [data, setData] = useState<Awaited<
    ReturnType<typeof loadAll>
  > | null>(null)

  async function loadAll() {
    const [accounts, txs, cards, debtsPay, debtsGet, loansOut, loansIn, rules] =
      await Promise.all([
        fetchAccounts(),
        fetchTransactions(),
        fetchCreditCards(userId),
        fetchDebts(userId, 'por_pagar'),
        fetchDebts(userId, 'por_cobrar'),
        fetchLoans(userId, 'otorgado'),
        fetchLoans(userId, 'obtenido'),
        fetchRecurringRules(userId),
      ])
    return {
      accounts,
      transactions: txs,
      creditCards: cards,
      debts: [...debtsPay, ...debtsGet],
      loans: [...loansOut, ...loansIn],
      recurringRules: rules,
    }
  }

  useEffect(() => {
    setLoading(true)
    setError(null)
    loadAll()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'No se pudo cargar'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  const calendar = useMemo(() => {
    if (!data) return null
    return buildCalendarMonth(year, month, data)
  }, [data, year, month])

  function shift(delta: number) {
    const d = new Date(year, month + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth())
    setSelectedDay(null)
  }

  const selected: CalendarDay | null =
    selectedDay !== null && calendar ? (calendar.days[selectedDay - 1] ?? null) : null

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Calendario</h1>
      </div>
      <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
        <Button variant="ghost" onClick={() => shift(-1)}>
          ‹ Anterior
        </Button>
        <strong style={{ textTransform: 'capitalize' }}>
          {calendar ? calendar.label : ''}
        </strong>
        <Button variant="ghost" onClick={() => shift(1)}>
          Siguiente ›
        </Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && calendar && (
        <div className="stack">
          <p className="muted small" style={{ margin: 0 }}>
            Saldo actual en cuentas: {money(calendar.saldoBase)}. El saldo proyectado de
            cada día suma los movimientos recurrentes y vencimientos futuros del mes.
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              gap: 4,
            }}
          >
            {WEEKDAYS.map((w) => (
              <div key={w} className="muted small" style={{ textAlign: 'center' }}>
                {w}
              </div>
            ))}
            {Array.from({ length: new Date(year, month, 1).getDay() }).map((_, i) => (
              <div key={`blank-${i}`} />
            ))}
            {calendar.days.map((day) => {
              const hasDue = day.eventos.some((e) => e.tipo === 'vencimiento')
              const hasEvents = day.eventos.length > 0
              return (
                <button
                  key={day.fecha}
                  type="button"
                  onClick={() => setSelectedDay(day.day)}
                  style={{
                    minHeight: 64,
                    padding: 4,
                    textAlign: 'left',
                    borderRadius: 8,
                    border:
                      selectedDay === day.day ? '2px solid var(--ok)' : '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  <strong>{day.day}</strong>
                  {hasDue && (
                    <div className="small" style={{ color: 'var(--warn)' }}>
                      ● Vence
                    </div>
                  )}
                  {hasEvents && (
                    <>
                      {day.ingresos > 0 && (
                        <div className="small amount-ok">
                          +{money(day.ingresos)}
                        </div>
                      )}
                      {day.gastos > 0 && (
                        <div className="small amount-err">
                          −{money(day.gastos)}
                        </div>
                      )}
                    </>
                  )}
                </button>
              )
            })}
          </div>
          {selected && (
            <div className="card">
              <h2 className="card-title" style={{ margin: 0 }}>
                {selected.day} de {calendar.label}
              </h2>
              <p className="muted small" style={{ margin: '4px 0' }}>
                Saldo proyectado al cierre del día: {money(selected.saldoProyectado)}
              </p>
              {selected.eventos.length === 0 ? (
                <p className="muted">Sin movimientos este día.</p>
              ) : (
                <div className="list">
                  {selected.eventos.map((ev, i) => (
                    <div key={i} className="list-row tx-row">
                      <span>
                        {ev.etiqueta}
                        <span className="muted small"> · {EVENT_LABEL[ev.tipo]}</span>
                      </span>
                      <span
                        className={
                          ev.tipo === 'ingreso'
                            ? 'amount-ok'
                            : ev.tipo === 'gasto'
                              ? 'amount-err'
                              : 'amount'
                        }
                      >
                        {money(ev.monto)}
                      </span>
                    </div>
                  ))}
                  <div className="list-row">
                    <span className="muted small">Ingresos del día</span>
                    <span className="amount-ok">{money(selected.ingresos)}</span>
                  </div>
                  <div className="list-row">
                    <span className="muted small">Gastos del día</span>
                    <span className="amount-err">{money(selected.gastos)}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
