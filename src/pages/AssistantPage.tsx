// Página "Asistente" (Fase 3): análisis del asistente financiero sobre los
// movimientos reales del usuario, calculados con assistant.ts. Nunca inventa
// datos: cada sección muestra sus números y, si no hay datos suficientes,
// dice claro que faltan datos. Las preguntas se responden calculando desde
// la base de datos, no con texto fijo.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Debt, Loan } from '../lib/finance'
import {
  type Account,
  type Budget,
  type Category,
  type CreditCard,
  type Payee,
  type RecurringRule,
  type Tx,
  type TxSplit,
} from '../lib/finance2'
import { fetchDebts, fetchLoans } from '../lib/data'
import {
  fetchAccounts,
  fetchAllSplits,
  fetchBudgets,
  fetchCategories,
  fetchCreditCards,
  fetchPayees,
  fetchRecurringRules,
  fetchTransactions,
} from '../lib/data2'
import { balanceSheet } from '../lib/reports'
import {
  SUGGESTED_QUESTIONS,
  answerQuestion,
  buildAlerts,
  compareWithAverage,
  detectAnomalies,
  detectRecurringCharges,
  projectBalance,
  savingsCapacity,
  spendingPatterns,
  type AssistantAnswer,
} from '../lib/assistant'
import { money } from '../lib/money'
import { Button } from '../ui/ui'

interface AssistantPageData {
  accounts: Account[]
  txs: Tx[]
  splits: TxSplit[]
  categories: Category[]
  budgets: Budget[]
  cards: (CreditCard & { account: Account })[]
  payees: Payee[]
  rules: RecurringRule[]
  debts: Debt[]
  loans: Loan[]
}

const dateFmt = new Intl.DateTimeFormat('es-MX', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const FREQUENCY_LABEL: Record<string, string> = {
  semanal: 'cada semana',
  quincenal: 'cada quincena',
  mensual: 'cada mes',
  anual: 'cada año',
  irregular: 'sin frecuencia clara',
}

function NoData({ children }: { children: React.ReactNode }) {
  return <p className="muted">{children}</p>
}

export default function AssistantPage({ userId }: { userId: string }) {
  const [data, setData] = useState<AssistantPageData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null)
  const now = useMemo(() => new Date(), [])

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const [
          accounts,
          txs,
          splits,
          categories,
          budgets,
          cards,
          payees,
          rules,
          debtsPagar,
          debtsCobrar,
          loansOtorgados,
          loansObtenidos,
        ] = await Promise.all([
          fetchAccounts(),
          fetchTransactions(),
          fetchAllSplits(),
          fetchCategories(userId),
          fetchBudgets(),
          fetchCreditCards(userId),
          fetchPayees(userId),
          fetchRecurringRules(userId),
          fetchDebts(userId, 'por_pagar'),
          fetchDebts(userId, 'por_cobrar'),
          fetchLoans(userId, 'otorgado'),
          fetchLoans(userId, 'obtenido'),
        ])
        if (!alive) return
        setData({
          accounts,
          txs,
          splits,
          categories,
          budgets,
          cards,
          payees,
          rules,
          debts: [...debtsPagar, ...debtsCobrar],
          loans: [...loansOtorgados, ...loansObtenidos],
        })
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

  const recurring = useMemo(
    () => (data ? detectRecurringCharges(data.txs, data.payees) : []),
    [data],
  )
  const patterns = useMemo(
    () => (data ? spendingPatterns(data.txs, data.splits, data.categories) : null),
    [data],
  )
  const comparison = useMemo(
    () =>
      data
        ? compareWithAverage(data.txs, { year: now.getFullYear(), month: now.getMonth() })
        : null,
    [data, now],
  )
  const anomalies = useMemo(
    () => (data ? detectAnomalies(data.txs, data.splits, data.categories) : []),
    [data],
  )
  const capacity = useMemo(
    () => (data ? savingsCapacity(data.txs, 6, now) : null),
    [data, now],
  )
  const sheet = useMemo(
    () => (data ? balanceSheet(data.accounts, data.txs) : null),
    [data],
  )
  const projection = useMemo(() => {
    if (!data || !sheet || !capacity || capacity.monthsWithData === 0) return null
    return projectBalance(sheet.activos, capacity.capacity)
  }, [data, sheet, capacity])
  const alerts = useMemo(
    () =>
      data
        ? buildAlerts({
            cards: data.cards,
            accounts: data.accounts,
            txs: data.txs,
            rules: data.rules,
            budgets: data.budgets,
            splits: data.splits,
            categories: data.categories,
            debts: data.debts,
            loans: data.loans,
            ref: now,
          })
        : [],
    [data, now],
  )

  const hasData = data && (data.accounts.length > 0 || data.txs.length > 0)

  const ask = (q: string) => {
    const clean = q.trim()
    if (!clean || !data) return
    setQuestion(clean)
    setAnswer(
      answerQuestion(clean, {
        txs: data.txs,
        splits: data.splits,
        categories: data.categories,
        accounts: data.accounts,
        debts: data.debts,
        loans: data.loans,
        cards: data.cards,
        ref: now,
      }),
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Asistente</h1>
      </div>

      <div className="card">
        <p className="muted small">
          Todo lo que ves aquí se calcula desde tus movimientos reales. Solo
          cuentan los movimientos confirmados o conciliados; las transferencias
          entre cuentas propias no cuentan como ingreso ni gasto (solo su
          comisión). Montos en MXN. Cuando no hay suficientes datos, el
          asistente lo dice en vez de inventar.
        </p>
      </div>

      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}

      {!loading && !error && data && !hasData && (
        <div className="card">
          <strong>Sin datos todavía</strong>
          <p className="muted">
            Aún no hay cuentas ni movimientos registrados, así que el asistente
            no tiene nada que analizar.{' '}
            <Link to="/movimientos">Registra tu primer movimiento</Link> y vuelve
            aquí.
          </p>
        </div>
      )}

      {data && hasData && (
        <div className="stack">
          <div className="card">
            <h2>Pregúntame</h2>
            <p className="muted small">
              Respondo calculando desde tus datos: gasto por categoría este
              mes, cuánto ganaste, cuánto debes en total o cuánto puedes
              ahorrar. Si no puedo responder algo con tus datos, te lo diré.
            </p>
            <div className="chips">
              {SUGGESTED_QUESTIONS.map((q) => (
                <Button key={q} variant="ghost" onClick={() => ask(q)}>
                  {q}
                </Button>
              ))}
            </div>
            <div className="grid-2" style={{ marginTop: '0.75rem' }}>
              <label className="field">
                <span className="field-label">Tu pregunta</span>
                <input
                  type="text"
                  value={question}
                  placeholder="Ej. ¿Cuánto gasté en transporte este mes?"
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') ask(question)
                  }}
                />
              </label>
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <Button onClick={() => ask(question)} disabled={!question.trim()}>
                  Preguntar
                </Button>
              </div>
            </div>
            {answer && (
              <p style={{ marginTop: '0.75rem' }}>
                <strong>Respuesta:</strong> {answer.answer}
              </p>
            )}
          </div>

          <div className="card">
            <h2>Alertas</h2>
            {alerts.length === 0 ? (
              <NoData>
                Sin alertas por ahora: ningún presupuesto cerca de su límite,
                ninguna tarjeta por vencer en los próximos 7 días, ningún pago
                recurrente próximo ni deuda o préstamo por vencer.
              </NoData>
            ) : (
              <ul className="list">
                {alerts.map((a, i) => (
                  <li key={`${a.kind}-${i}`} className="list-row">
                    <span>
                      {a.label}
                      <span className="muted small">
                        {' '}
                        · vence {dateFmt.format(a.due)}
                        {a.severity === 'alta' ? ' · ¡urgente!' : ''}
                      </span>
                    </span>
                    {a.amount !== undefined && (
                      <strong className="amount">{money(a.amount)}</strong>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <h2>Posibles suscripciones</h2>
            <p className="muted small">
              Cargos del mismo beneficiario al menos 3 veces en meses distintos,
              con montos similares (±10% de la mediana). No es una confirmación:
              revísalos y decide si son suscripciones.
            </p>
            {recurring.length === 0 ? (
              <NoData>
                Aún no se detectaron cargos que se repitan. Se necesitan al
                menos 3 gastos del mismo beneficiario en meses distintos.
              </NoData>
            ) : (
              <ul className="list">
                {recurring.map((r) => (
                  <li key={r.payeeId ?? r.name} className="list-row">
                    <span>
                      {r.name}
                      <span className="muted small">
                        {' '}
                        · {FREQUENCY_LABEL[r.frequency]} · {r.occurrences} cargos en{' '}
                        {r.months} meses · última vez {dateFmt.format(new Date(r.lastDate))}
                      </span>
                    </span>
                    <span className="row-end">
                      <span className="muted small">{money(r.amount)} c/u</span>
                      <strong className="amount">{money(r.total)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <h2>Patrones de gasto</h2>
            {!patterns || patterns.count === 0 ? (
              <NoData>
                Aún no hay gastos registrados para mostrar patrones por
                categoría ni por día de semana.
              </NoData>
            ) : (
              <div className="stack">
                <p className="muted small">
                  Gasto total analizado: {money(patterns.totalExpenses)} en{' '}
                  {patterns.count} {patterns.count === 1 ? 'movimiento' : 'movimientos'}.
                  Son promedios, no juicios.
                </p>
                <h3 className="section-title">Por categoría</h3>
                <div className="stack">
                  {patterns.byCategory.map((r) => (
                    <div key={r.categoryId ?? 'sin-categoria'}>
                      <div className="kv">
                        <span>
                          {r.name} · {r.count} {r.count === 1 ? 'movimiento' : 'movimientos'} ·
                          promedio {money(r.average)}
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
                <h3 className="section-title">Por día de semana</h3>
                <ul className="list">
                  {patterns.byWeekday
                    .filter((d) => d.count > 0)
                    .sort((a, b) => b.total - a.total)
                    .map((d) => (
                      <li key={d.weekday} className="list-row">
                        <span>
                          {d.name}
                          <span className="muted small">
                            {' '}
                            · {d.count} {d.count === 1 ? 'movimiento' : 'movimientos'} ·
                            promedio {money(d.average)}
                          </span>
                        </span>
                        <strong>{money(d.total)}</strong>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>

          <div className="card">
            <h2>Este mes contra tu promedio</h2>
            {!comparison || comparison.previousMonths === 0 ? (
              <NoData>
                Aún no hay meses anteriores con movimientos para comparar. Se
                necesita al menos un mes anterior con ingresos o gastos.
              </NoData>
            ) : (
              <div className="stack">
                <p className="muted small">
                  {comparison.current.label} contra el promedio de tus{' '}
                  {comparison.previousMonths}{' '}
                  {comparison.previousMonths === 1 ? 'mes anterior' : 'meses anteriores'} con
                  movimientos.
                </p>
                <div className="kv">
                  <span>
                    Ingresos · promedio {money(comparison.average.ingresos)}
                  </span>
                  <strong>
                    {money(comparison.current.ingresos)} (
                    {comparison.diffIngresos >= 0 ? '+' : ''}
                    {money(comparison.diffIngresos)}
                    {comparison.pctIngresos !== null ? `, ${comparison.pctIngresos}%` : ''})
                  </strong>
                </div>
                <div className="kv">
                  <span>Gastos · promedio {money(comparison.average.gastos)}</span>
                  <strong>
                    {money(comparison.current.gastos)} (
                    {comparison.diffGastos >= 0 ? '+' : ''}
                    {money(comparison.diffGastos)}
                    {comparison.pctGastos !== null ? `, ${comparison.pctGastos}%` : ''})
                  </strong>
                </div>
                <div className="kv">
                  <span>Balance · promedio {money(comparison.average.balance)}</span>
                  <strong>
                    {money(comparison.current.balance)} (
                    {comparison.diffBalance >= 0 ? '+' : ''}
                    {money(comparison.diffBalance)})
                  </strong>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <h2>Gastos inusuales</h2>
            <p className="muted small">
              Un gasto es inusual si supera 2 veces el promedio de los otros
              gastos de su categoría y es de al menos $500. Un gasto alto en una
              categoría donde todo es alto no es inusual: es su nivel normal.
            </p>
            {!data.txs.some((t) => t.type === 'gasto' && t.status !== 'pendiente') ? (
              <NoData>
                Aún no hay gastos registrados para buscar gastos inusuales.
              </NoData>
            ) : anomalies.length === 0 ? (
              <NoData>
                No se detectaron gastos inusuales: ningún gasto supera 2 veces
                el promedio de su categoría con al menos $500.
              </NoData>
            ) : (
              <ul className="list">
                {anomalies.map((a) => (
                  <li key={a.tx.id} className="list-row">
                    <span>
                      {a.tx.note?.trim() || a.categoryName}
                      <span className="muted small">
                        {' '}
                        · {a.categoryName} · promedio de la categoría{' '}
                        {money(a.categoryAverage)} · {dateFmt.format(new Date(a.tx.occurred_at))}
                      </span>
                    </span>
                    <span className="row-end">
                      <span className="muted small">{a.ratio}x el promedio</span>
                      <strong>{money(a.amount)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <h2>Capacidad de ahorro</h2>
            {!capacity || capacity.monthsWithData === 0 ? (
              <NoData>
                Aún no hay suficientes movimientos para calcular cuánto puedes
                ahorrar. Se necesita al menos un mes con ingresos o gastos.
              </NoData>
            ) : (
              <div className="stack">
                <p className="muted small">
                  Promedios de los últimos {capacity.monthsWithData}{' '}
                  {capacity.monthsWithData === 1 ? 'mes' : 'meses'} con movimientos
                  (de los últimos {capacity.months} meses).
                </p>
                <div className="kv">
                  <span>Ingresos promedio al mes</span>
                  <strong>{money(capacity.avgIngresos)}</strong>
                </div>
                <div className="kv">
                  <span>Gastos promedio al mes</span>
                  <strong>{money(capacity.avgGastos)}</strong>
                </div>
                <div className="kv">
                  <span>Podrías ahorrar al mes</span>
                  <strong>{money(capacity.capacity)}</strong>
                </div>
                {capacity.capacity < 0 && (
                  <p className="bad small">
                    En promedio gastas más de lo que ganas en estos meses. No es
                    un juicio: es lo que dicen tus movimientos.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="card">
            <h2>Proyección de saldo</h2>
            {!projection || !sheet ? (
              <NoData>
                Aún no hay suficientes datos para proyectar tu saldo. Se
                necesita al menos un mes con movimientos para estimar tu ritmo
                mensual.
              </NoData>
            ) : (
              <div className="stack">
                <p className="muted small">{projection.assumption}</p>
                <div className="kv">
                  <span>Saldo actual en cuentas (activos)</span>
                  <strong>{money(sheet.activos)}</strong>
                </div>
                <div className="kv">
                  <span>Neto mensual promedio</span>
                  <strong>{money(capacity?.capacity ?? 0)}</strong>
                </div>
                <ul className="list">
                  {projection.projections.map((p) => (
                    <li key={p.months} className="list-row">
                      <span>En {p.months} meses</span>
                      <strong>{money(p.projected)}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
