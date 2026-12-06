import { useEffect, useState } from 'react'
import { buildSummary, monthLabel, type Summary } from '../lib/finance'
import { fetchDebts, fetchLoans, fetchManualEntries, fetchPosTotals } from '../lib/data'
import { money } from '../lib/money'

export default function Home({ userId }: { userId: string }) {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const [manual, debtsPagar, debtsCobrar, loansOtorgados, loansObtenidos, pos] =
          await Promise.all([
            fetchManualEntries(userId),
            fetchDebts(userId, 'por_pagar'),
            fetchDebts(userId, 'por_cobrar'),
            fetchLoans(userId, 'otorgado'),
            fetchLoans(userId, 'obtenido'),
            fetchPosTotals(),
          ])
        if (!alive) return
        setSummary(
          buildSummary({
            manual,
            posSalesAll: pos.salesAll,
            posSalesMonth: pos.salesMonth,
            posPurchasesAll: pos.purchasesAll,
            posPurchasesMonth: pos.purchasesMonth,
            debts: [...debtsPagar, ...debtsCobrar],
            loans: [...loansOtorgados, ...loansObtenidos],
          }),
        )
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'No se pudo cargar el resumen')
      } finally {
        if (alive) setLoading(false)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [userId])

  return (
    <div className="page">
      <h1 className="page-title">Resumen</h1>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {summary && (
        <div className="stack">
          <div className="card hero-card">
            <span className="muted">Saldo total</span>
            <strong className="hero-amount">{money(summary.saldo)}</strong>
            <span className="muted">
              Ingresos {money(summary.ingresos)} · Egresos {money(summary.egresos)}
            </span>
          </div>
          <div className="grid-2">
            <div className="card stat-card">
              <span className="muted">Te deben</span>
              <strong>{money(summary.teDeben)}</strong>
              <span className="muted small">Deudas por cobrar y préstamos otorgados</span>
            </div>
            <div className="card stat-card">
              <span className="muted">Debes</span>
              <strong>{money(summary.debes)}</strong>
              <span className="muted small">Deudas por pagar y préstamos obtenidos</span>
            </div>
          </div>
          <div className="card">
            <h2>Negocio · {monthLabel()}</h2>
            <div className="kv">
              <span>Ingresos del mes</span>
              <strong>{money(summary.negocioMesIngresos)}</strong>
            </div>
            <div className="kv">
              <span>Egresos del mes</span>
              <strong>{money(summary.negocioMesEgresos)}</strong>
            </div>
            <p className="muted small">
              Las ventas y compras del POS entran en automático; lo que registres a mano
              como negocio se suma aquí también.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
