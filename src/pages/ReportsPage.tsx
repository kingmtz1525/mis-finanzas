// Página "Informes" (Fase 2): informes y exportación de MIS FINANZAS.
// Carga los datos con los fetchers de data2.ts y calcula todo con reports.ts.
// Cada botón de exportar descarga un archivo real (CSV, Excel o PDF).
// Sin datos, muestra estado vacío: nunca ceros inventados ni ejemplos.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { creditCardUsage } from '../lib/finance2'
import type { Account, Budget, Category, CreditCard, Payee, Tag, Tx, TxSplit } from '../lib/finance2'
import {
  fetchAccounts,
  fetchAllSplits,
  fetchAllTransactionTags,
  fetchBudgets,
  fetchCategories,
  fetchCreditCards,
  fetchPayees,
  fetchTags,
  fetchTransactions,
  type TxTag,
} from '../lib/data2'
import {
  accountReport,
  balanceSheet,
  budgetVsActual,
  cashFlowSeries,
  expensesByCategory,
  incomeByCategory,
  monthEnd,
  monthStart,
  netWorthSeries,
  payeeReport,
  periodTotals,
  savingsEvolution,
  tagReport,
  yearlyTotals,
} from '../lib/reports'
import {
  buildReportPdf,
  buildReportWorkbook,
  downloadCsv,
  downloadPdf,
  downloadXlsx,
  toCsv,
  transactionRows,
} from '../lib/export'
import { money } from '../lib/money'
import { Button } from '../ui/ui'

interface ReportData {
  accounts: Account[]
  txs: Tx[]
  splits: TxSplit[]
  categories: Category[]
  budgets: Budget[]
  cards: (CreditCard & { account: Account })[]
  tags: Tag[]
  payees: Payee[]
  txTags: TxTag[]
}

/** Gráfica de barras (SVG hecho a mano, estilo del CashChart de Home). */
function BarsChart({ series }: { series: { label: string; ingresos: number; gastos: number }[] }) {
  const max = Math.max(1, ...series.flatMap((s) => [s.ingresos, s.gastos]))
  const W = 600
  const H = 200
  const base = 170
  const slot = W / series.length
  const barW = Math.min(34, (slot - 16) / 2)
  if (series.every((s) => s.ingresos === 0 && s.gastos === 0)) {
    return <p className="muted">Sin movimientos en este periodo.</p>
  }
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ingresos y gastos por mes">
      <line x1="0" y1={base} x2={W} y2={base} stroke="var(--line)" strokeWidth="1" />
      {series.map((s, i) => {
        const cx = slot * i + slot / 2
        const hI = (s.ingresos / max) * 130
        const hG = (s.gastos / max) * 130
        return (
          <g key={s.label}>
            <rect x={cx - barW - 2} y={base - hI} width={barW} height={hI} rx="3" fill="var(--ok)" />
            <rect x={cx + 2} y={base - hG} width={barW} height={hG} rx="3" fill="var(--err)" />
            {s.ingresos > 0 && (
              <text x={cx - barW / 2 - 2} y={base - hI - 5} textAnchor="middle" className="chart-value">
                {Math.round(s.ingresos)}
              </text>
            )}
            {s.gastos > 0 && (
              <text x={cx + barW / 2 + 2} y={base - hG - 5} textAnchor="middle" className="chart-value">
                {Math.round(s.gastos)}
              </text>
            )}
            <text x={cx} y={base + 16} textAnchor="middle" className="chart-label">
              {s.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/** Gráfica de líneas (SVG hecho a mano) para la evolución del patrimonio. */
function LineChart({ points }: { points: { label: string; value: number }[] }) {
  const W = 600
  const H = 200
  const pad = 24
  const base = H - 30
  if (points.every((p) => p.value === 0)) {
    return <p className="muted">Sin patrimonio registrado en este periodo.</p>
  }
  const min = Math.min(0, ...points.map((p) => p.value))
  const max = Math.max(1, ...points.map((p) => p.value))
  const span = max - min || 1
  const x = (i: number) => pad + (i * (W - pad * 2)) / Math.max(1, points.length - 1)
  const y = (v: number) => base - ((v - min) / span) * (base - 20)
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.value)}`).join(' ')
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Evolución del patrimonio neto">
      <line x1={pad} y1={y(0)} x2={W - pad} y2={y(0)} stroke="var(--line)" strokeWidth="1" />
      <path d={line} fill="none" stroke="var(--ok)" strokeWidth="2" />
      {points.map((p, i) => (
        <g key={p.label}>
          <circle cx={x(i)} cy={y(p.value)} r="4" fill="var(--ok)" />
          <text x={x(i)} y={y(p.value) - 8} textAnchor="middle" className="chart-value">
            {Math.round(p.value)}
          </text>
          <text x={x(i)} y={base + 16} textAnchor="middle" className="chart-label">
            {p.label}
          </text>
        </g>
      ))}
    </svg>
  )
}

const monthInputValue = (year: number, month: number) =>
  `${year}-${String(month + 1).padStart(2, '0')}`

export default function ReportsPage({ userId }: { userId: string }) {
  const [data, setData] = useState<ReportData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const now = useMemo(() => new Date(), [])
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [rangeMonths, setRangeMonths] = useState(6)

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const [accounts, txs, splits, categories, budgets, cards, tags, payees, txTags] =
          await Promise.all([
            fetchAccounts(),
            fetchTransactions(),
            fetchAllSplits(),
            fetchCategories(userId),
            fetchBudgets(),
            fetchCreditCards(userId),
            fetchTags(userId),
            fetchPayees(userId),
            fetchAllTransactionTags(),
          ])
        if (!alive) return
        setData({ accounts, txs, splits, categories, budgets, cards, tags, payees, txTags })
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'No se pudieron cargar los datos')
      } finally {
        if (alive) setLoading(false)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [userId])

  const from = useMemo(() => monthStart(year, month), [year, month])
  const to = useMemo(() => monthEnd(year, month), [year, month])
  const ref = useMemo(() => new Date(year, month, 1), [year, month])
  const monthLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(ref),
    [ref],
  )

  const totals = useMemo(
    () => (data ? periodTotals(data.txs, from, to) : null),
    [data, from, to],
  )
  const expenses = useMemo(
    () => (data ? expensesByCategory(data.txs, data.splits, data.categories, from, to) : []),
    [data, from, to],
  )
  const income = useMemo(
    () => (data ? incomeByCategory(data.txs, data.splits, data.categories, from, to) : []),
    [data, from, to],
  )
  const flow = useMemo(
    () => (data ? cashFlowSeries(data.txs, rangeMonths, ref) : []),
    [data, rangeMonths, ref],
  )
  const worth = useMemo(
    () => (data ? netWorthSeries(data.accounts, data.txs, rangeMonths, ref) : []),
    [data, rangeMonths, ref],
  )
  const balance = useMemo(
    () => (data ? balanceSheet(data.accounts, data.txs, to) : null),
    [data, to],
  )
  const savings = useMemo(
    () => (data ? savingsEvolution(data.accounts, data.txs, rangeMonths, ref) : []),
    [data, rangeMonths, ref],
  )
  const budgets = useMemo(
    () =>
      data
        ? budgetVsActual(data.budgets, data.txs, data.splits, data.categories, new Date(year, month, 15))
        : [],
    [data, year, month],
  )
  const accounts = useMemo(
    () => (data ? accountReport(data.accounts, data.txs, from, to) : []),
    [data, from, to],
  )
  const payees = useMemo(
    () => (data ? payeeReport(data.txs, data.payees, from, to) : []),
    [data, from, to],
  )
  const tags = useMemo(
    () => (data ? tagReport(data.txs, data.tags, data.txTags, from, to) : []),
    [data, from, to],
  )
  const years = useMemo(
    () => (data ? yearlyTotals(data.txs, [year - 2, year - 1, year]) : []),
    [data, year],
  )
  const cardRows = useMemo(() => {
    if (!data || !balance) return []
    const byId = new Map(balance.accounts.map((r) => [r.account.id, r.balance]))
    return data.cards.map((card) => ({
      card,
      usage: creditCardUsage(card, byId.get(card.account_id) ?? 0),
    }))
  }, [data, balance])

  const hasData = data && (data.accounts.length > 0 || data.txs.length > 0)
  const monthTxs = useMemo(
    () => (data ? data.txs.filter((t) => new Date(t.occurred_at) >= from && new Date(t.occurred_at) < to) : []),
    [data, from, to],
  )

  const exportCsv = () => {
    if (!data) return
    const accountName = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? id
    const categoryName = (id: string | null) =>
      id ? (data.categories.find((c) => c.id === id)?.name ?? '') : ''
    const payeeName = (id: string | null) =>
      id ? (data.payees.find((p) => p.id === id)?.name ?? '') : ''
    const csv = toCsv(transactionRows(monthTxs, { accountName, categoryName, payeeName }))
    downloadCsv(`informe-movimientos-${monthInputValue(year, month)}.csv`, csv)
  }

  const exportXlsx = () => {
    if (!data || !totals || !balance) return
    const wb = buildReportWorkbook({
      title: `Informe ${monthLabel}`,
      totals,
      expenses,
      income,
      cashFlow: flow,
      netWorth: worth,
      budgets,
      accounts,
      tags,
      payees,
      years,
      transactions: transactionRows(monthTxs, {
        accountName: (id) => data.accounts.find((a) => a.id === id)?.name ?? id,
        categoryName: (id) => (id ? (data.categories.find((c) => c.id === id)?.name ?? '') : ''),
        payeeName: (id) => (id ? (data.payees.find((p) => p.id === id)?.name ?? '') : ''),
      }),
      balance,
    })
    downloadXlsx(`informe-${monthInputValue(year, month)}.xlsx`, wb)
  }

  const exportPdf = () => {
    if (!totals) return
    const doc = buildReportPdf(`Informe ${monthLabel}`, totals, [
      {
        heading: 'Gastos por categoría',
        head: ['Categoría', 'Total'],
        rows: expenses.map((r) => [r.name, money(r.total)]),
      },
      {
        heading: 'Ingresos por categoría',
        head: ['Categoría', 'Total'],
        rows: income.map((r) => [r.name, money(r.total)]),
      },
      {
        heading: 'Presupuestos',
        head: ['Presupuesto', 'Gastado', 'Límite'],
        rows: budgets.map((r) => [r.label, money(r.spent), money(r.limit)]),
      },
      {
        heading: 'Cuentas',
        head: ['Cuenta', 'Saldo final'],
        rows: accounts.map((r) => [r.account.name, money(r.saldoFinal)]),
      },
    ])
    downloadPdf(`informe-${monthInputValue(year, month)}.pdf`, doc)
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Informes</h1>
      </div>

      <div className="card">
        <div className="grid-2">
          <label className="field">
            <span className="field-label">Mes</span>
            <input
              type="month"
              value={monthInputValue(year, month)}
              onChange={(e) => {
                const [y, m] = e.target.value.split('-').map(Number)
                if (y && m) {
                  setYear(y)
                  setMonth(m - 1)
                }
              }}
            />
          </label>
          <label className="field">
            <span className="field-label">Rango de gráficas</span>
            <select
              value={rangeMonths}
              onChange={(e) => setRangeMonths(Number(e.target.value))}
            >
              <option value={6}>Últimos 6 meses</option>
              <option value={12}>Últimos 12 meses</option>
            </select>
          </label>
        </div>
        <p className="muted small">
          Solo cuentan los movimientos confirmados o conciliados. Las transferencias
          entre cuentas propias no cuentan como ingreso ni gasto (solo su comisión).
          Montos en MXN; los movimientos en otra moneda se convierten con su tipo de
          cambio histórico.
        </p>
      </div>

      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}

      {!loading && !error && data && !hasData && (
        <div className="card">
          <strong>Sin datos todavía</strong>
          <p className="muted">
            Aún no hay cuentas ni movimientos registrados, así que no hay nada que
            informar. <Link to="/movimientos">Registra tu primer movimiento</Link> y
            vuelve aquí para ver tus informes.
          </p>
        </div>
      )}

      {data && hasData && totals && balance && (
        <div className="stack">
          <div className="card">
            <h2>Exportar · {monthLabel}</h2>
            <p className="muted small">
              Los archivos incluyen los datos del mes seleccionado y las series del
              rango elegido.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <Button onClick={exportCsv}>
                Descargar CSV · {monthTxs.length} movimientos
              </Button>
              <Button variant="ghost" onClick={exportXlsx}>
                Descargar Excel (.xlsx)
              </Button>
              <Button variant="ghost" onClick={exportPdf}>
                Descargar PDF
              </Button>
            </div>
          </div>

          <div className="card hero-card">
            <span className="muted">Balance del mes · {monthLabel}</span>
            <strong
              className={`amount-hero ${totals.balance >= 0 ? 'amount-ok' : 'amount-err'}`}
            >
              {money(totals.balance)}
            </strong>
            <span className="muted">
              Ingresos <span className="amount-ok">{money(totals.ingresos)}</span> · Gastos{' '}
              <span className="amount-err">{money(totals.gastos)}</span>
            </span>
          </div>

          <div className="card">
            <h2>Flujo de efectivo · últimos {rangeMonths} meses</h2>
            <p className="muted small">
              <span style={{ color: 'var(--ok)' }}>■</span> Ingresos{' '}
              <span style={{ color: 'var(--err)' }}>■</span> Gastos · las transferencias no
              cuentan
            </p>
            <BarsChart series={flow} />
          </div>

          <div className="card">
            <h2>Patrimonio neto · últimos {rangeMonths} meses</h2>
            <LineChart points={worth.map((p) => ({ label: p.label, value: p.neto }))} />
            <div className="kv">
              <span>Activos</span>
              <strong className="amount">{money(balance.activos)}</strong>
            </div>
            <div className="kv">
              <span>Pasivos</span>
              <strong className="amount">{money(balance.pasivos)}</strong>
            </div>
            <div className="kv">
              <span>Patrimonio neto</span>
              <strong className="amount">{money(balance.neto)}</strong>
            </div>
          </div>

          {savings.some((s) => s.ahorro !== 0) && (
            <div className="card">
              <h2>Evolución de ahorros</h2>
              <ul className="list">
                {savings.map((s) => (
                  <li key={s.label} className="list-row">
                    <span>{s.label}</span>
                    <strong className="amount">{money(s.ahorro)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="card">
            <h2>Gastos por categoría · {monthLabel}</h2>
            {expenses.length === 0 ? (
              <p className="muted">Sin gastos en este mes.</p>
            ) : (
              <div className="stack">
                {expenses.map((r) => (
                  <div key={r.categoryId ?? 'sin-categoria'}>
                    <div className="kv">
                      <span>
                        {r.name} · {r.count} {r.count === 1 ? 'movimiento' : 'movimientos'}
                      </span>
                      <strong>
                        {money(r.total)} · {r.percent}%
                      </strong>
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar-fill bar-fill-err"
                        style={{ width: `${Math.min(100, r.percent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h2>Ingresos por categoría · {monthLabel}</h2>
            {income.length === 0 ? (
              <p className="muted">Sin ingresos en este mes.</p>
            ) : (
              <div className="stack">
                {income.map((r) => (
                  <div key={r.categoryId ?? 'sin-categoria'}>
                    <div className="kv">
                      <span>
                        {r.name} · {r.count} {r.count === 1 ? 'movimiento' : 'movimientos'}
                      </span>
                      <strong>
                        {money(r.total)} · {r.percent}%
                      </strong>
                    </div>
                    <div className="bar-track">
                      <div
                        className="bar-fill bar-fill-ok"
                        style={{ width: `${Math.min(100, r.percent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h2>Presupuestos contra gasto real</h2>
            {budgets.length === 0 ? (
              <p className="muted">
                Aún no hay presupuestos. <Link to="/presupuestos">Crea el primero</Link>.
              </p>
            ) : (
              <div className="stack">
                {budgets.map((r) => (
                  <div key={r.budget.id}>
                    <div className="kv">
                      <span>
                        {r.label} · {money(r.spent)} de {money(r.limit)}
                      </span>
                      <strong>{r.percent}%</strong>
                    </div>
                    <div className="bar-track">
                      <div
                        className={`bar-fill ${r.percent >= 100 ? 'bar-fill-err' : r.percent >= 80 ? 'bar-fill-warn' : 'bar-fill-ok'}`}
                        style={{ width: `${Math.min(100, r.percent)}%` }}
                      />
                    </div>
                    {r.alert && <p className="bad small">¡Alerta! Ya pasaste el umbral.</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h2>Comparativa anual</h2>
            <ul className="list">
              {years.map((y) => (
                <li key={y.year} className="list-row">
                  <span>{y.year}</span>
                  <span className="row-end">
                    <span className="small amount-ok">+{money(y.ingresos)}</span>
                    <span className="small amount-err">−{money(y.gastos)}</span>
                    <strong className="amount">{money(y.balance)}</strong>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="card">
            <h2>Por cuenta · {monthLabel}</h2>
            <ul className="list">
              {accounts.map((r) => (
                <li key={r.account.id} className="list-row">
                  <span>
                    {r.account.name}
                    <span className="muted small">
                      {' '}
                      · inicial {money(r.saldoInicial)}
                      {r.comisiones > 0 && ` · comisiones ${money(r.comisiones)}`}
                    </span>
                  </span>
                  <strong className="amount">{money(r.saldoFinal)}</strong>
                </li>
              ))}
            </ul>
          </div>

          <div className="card">
            <h2>Por beneficiario · {monthLabel}</h2>
            {payees.length === 0 ? (
              <p className="muted">Sin movimientos con beneficiario en este mes.</p>
            ) : (
              <ul className="list">
                {payees.slice(0, 10).map((r) => (
                  <li key={r.payeeId ?? 'sin-beneficiario'} className="list-row">
                    <span>
                      {r.name}
                      <span className="muted small"> · {r.count} movimientos</span>
                    </span>
                    <span className="row-end">
                      {r.ingresos > 0 && <span className="small amount-ok">+{money(r.ingresos)}</span>}
                      {r.gastos > 0 && <span className="small amount-err">−{money(r.gastos)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <h2>Por etiqueta · {monthLabel}</h2>
            {tags.length === 0 ? (
              <p className="muted">Sin movimientos con etiqueta en este mes.</p>
            ) : (
              <ul className="list">
                {tags.map((r) => (
                  <li key={r.tag.id} className="list-row">
                    <span>
                      {r.tag.name}
                      <span className="muted small"> · {r.count} movimientos</span>
                    </span>
                    <span className="row-end">
                      {r.ingresos > 0 && <span className="small amount-ok">+{money(r.ingresos)}</span>}
                      {r.gastos > 0 && <span className="small amount-err">−{money(r.gastos)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {cardRows.length > 0 && (
            <div className="card">
              <h2>Tarjetas de crédito</h2>
              <div className="stack">
                {cardRows.map(({ card, usage }) => (
                  <div key={card.id}>
                    <div className="kv">
                      <span>
                        {card.account.name} · usado {money(usage.used)}
                      </span>
                      <strong>Disponible {money(usage.available)}</strong>
                    </div>
                    <div className="bar-track">
                      <div
                        className={`bar-fill ${usage.percent >= 90 ? 'bar-fill-err' : usage.percent >= 70 ? 'bar-fill-warn' : 'bar-fill-ok'}`}
                        style={{ width: `${Math.min(100, usage.percent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
