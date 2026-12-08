import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { buildSummary, monthLabel, pending, type Debt, type Loan, type Summary } from '../lib/finance'
import {
  accountBalances,
  budgetSpent,
  creditCardUsage,
  monthTotals,
  monthlySeries,
  netWorth,
  totalCash,
  upcomingCardPayments,
  type Account,
  type Budget,
  type Category,
  type CreditCard,
  type Installment,
  type RecurringRule,
  type Tx,
  type TxSplit,
} from '../lib/finance2'
import { buildReminders } from '../lib/reminders'
import { getSettings } from '../lib/pin'
import { DEFAULT_LAYOUT, normalizeLayout } from '../lib/dashboardLayout'
import DashboardCustomizer from '../ui/DashboardCustomizer'
import { Button } from '../ui/ui'
import { fetchDebts, fetchLoans, fetchManualEntries, fetchPosTotals } from '../lib/data'
import {
  fetchAccounts,
  fetchAllSplits,
  fetchBudgets,
  fetchCategories,
  fetchCreditCards,
  fetchInstallments,
  fetchRecurringRules,
  fetchTransactions,
} from '../lib/data2'
import { money } from '../lib/money'

interface NewData {
  accounts: Account[]
  txs: Tx[]
  splits: TxSplit[]
  categories: Category[]
  budgets: Budget[]
  cards: (CreditCard & { account: Account })[]
  installments: Installment[]
  rules: RecurringRule[]
}

const NOW = () => new Date()

/** Fecha corta unificada: "7 dic 2026" (día numérico + mes corto + año). */
const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).format(d)

/** Gráfica de barras (SVG hecho a mano): ingresos vs gastos de los últimos 6 meses. */
function CashChart({ series }: { series: { label: string; ingresos: number; gastos: number }[] }) {
  const max = Math.max(1, ...series.flatMap((s) => [s.ingresos, s.gastos]))
  const W = 600
  const H = 200
  const base = 170
  const slot = W / series.length
  const barW = Math.min(34, (slot - 16) / 2)
  if (series.every((s) => s.ingresos === 0 && s.gastos === 0)) {
    return <p className="muted">Sin movimientos en los últimos 6 meses.</p>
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

export default function Home({ userId }: { userId: string }) {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<NewData | null>(null)
  const [dataError, setDataError] = useState<string | null>(null)
  const [debtsLoans, setDebtsLoans] = useState<{ debts: Debt[]; loans: Loan[] }>({
    debts: [],
    loans: [],
  })
  // Tablero personalizable (Fase 4): tarjetas visibles en el orden guardado
  // por el usuario en finance_user_settings.dashboard_layout.
  const [layout, setLayout] = useState<string[]>(DEFAULT_LAYOUT)
  const [customizing, setCustomizing] = useState(false)

  useEffect(() => {
    let alive = true
    getSettings(userId)
      .then((s) => {
        if (alive) setLayout(normalizeLayout(s?.dashboard_layout ?? null))
      })
      .catch(() => {
        /* sin ajustes: tablero por defecto */
      })
    return () => {
      alive = false
    }
  }, [userId])

  useEffect(() => {
    let alive = true
    async function load() {
      // Resumen del v0 (manual + POS automático + deudas/préstamos): no depende
      // de las tablas nuevas, así que se carga aunque la migración 0002 falte.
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
        const debts = [...debtsPagar, ...debtsCobrar]
        const loans = [...loansOtorgados, ...loansObtenidos]
        setDebtsLoans({ debts, loans })
        setSummary(
          buildSummary({
            manual,
            posSalesAll: pos.salesAll,
            posSalesMonth: pos.salesMonth,
            posPurchasesAll: pos.purchasesAll,
            posPurchasesMonth: pos.purchasesMonth,
            debts,
            loans,
          }),
        )
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'No se pudo cargar el resumen')
      }
      // Datos nuevos (cuentas, movimientos, presupuestos, tarjetas). Si las
      // tablas de la migración 0002 aún no existen, se muestra un aviso y el
      // resto del tablero sigue funcionando.
      try {
        const [accounts, txs, splits, categories, budgets, cards, installments, rules] =
          await Promise.all([
            fetchAccounts(),
            fetchTransactions(),
            fetchAllSplits(),
            fetchCategories(userId),
            fetchBudgets(),
            fetchCreditCards(userId),
            fetchInstallments(userId),
            fetchRecurringRules(userId),
          ])
        if (!alive) return
        setData({ accounts, txs, splits, categories, budgets, cards, installments, rules })
      } catch (e) {
        if (alive) {
          setDataError(e instanceof Error ? e.message : 'No se pudieron cargar las cuentas')
        }
      } finally {
        if (alive) setLoading(false)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [userId])

  const [now] = useState(() => NOW())
  const month = useMemo(
    () => (data ? monthTotals(data.txs, now.getFullYear(), now.getMonth()) : null),
    [data, now],
  )
  const series = useMemo(() => (data ? monthlySeries(data.txs, 6, now) : []), [data, now])
  const worth = useMemo(() => (data ? netWorth(data.accounts, data.txs) : null), [data])
  const cash = useMemo(() => (data ? totalCash(data.accounts, data.txs) : 0), [data])
  const balances = useMemo(
    () => (data ? accountBalances(data.accounts, data.txs) : {}),
    [data],
  )

  const budgetRows = useMemo(() => {
    if (!data) return []
    return data.budgets
      .filter((b) => b.is_active)
      .map((b) => ({ budget: b, spent: budgetSpent(b, data.txs, data.splits, data.categories, now) }))
      .sort((a, b) => b.spent.percent - a.spent.percent)
      .slice(0, 4)
  }, [data, now])

  const upcoming = useMemo(() => {
    if (!data) return []
    const items: { label: string; due: Date; amount: number }[] = []
    for (const d of debtsLoans.debts) {
      const left = pending(d.total, d.paid)
      if (left > 0 && d.due_date) {
        items.push({
          label: `Deuda · ${d.person}`,
          due: new Date(`${d.due_date}T00:00:00`),
          amount: left,
        })
      }
    }
    for (const l of debtsLoans.loans) {
      const left = pending(l.total, l.paid)
      if (left > 0 && l.due_date) {
        items.push({
          label: `Préstamo · ${l.person}`,
          due: new Date(`${l.due_date}T00:00:00`),
          amount: left,
        })
      }
    }
    for (const p of upcomingCardPayments(data.cards, data.accounts, data.txs, now)) {
      const card = data.cards.find((c) => c.id === p.cardId)
      if (card && p.amount > 0) {
        items.push({ label: `Tarjeta · ${card.account.name}`, due: p.dueDate, amount: p.amount })
      }
    }
    const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30)
    return items
      .filter((i) => i.due <= limit)
      .sort((a, b) => a.due.getTime() - b.due.getTime())
      .slice(0, 5)
  }, [data, debtsLoans, now])

  const cardRows = useMemo(() => {
    if (!data) return []
    return data.cards.map((card) => ({
      card,
      usage: creditCardUsage(card, balances[card.account_id] ?? 0),
    }))
  }, [data, balances])

  const reminders = useMemo(() => {
    if (!data) return []
    return buildReminders({
      cards: data.cards,
      accounts: data.accounts,
      txs: data.txs,
      rules: data.rules,
      budgets: data.budgets,
      splits: data.splits,
      categories: data.categories,
      debts: debtsLoans.debts,
      loans: debtsLoans.loans,
      ref: now,
    })
  }, [data, debtsLoans, now])

  const budgetName = (b: Budget) => {
    if (b.category_id) {
      return data?.categories.find((c) => c.id === b.category_id)?.name ?? 'Categoría'
    }
    return b.group_name ? `Grupo ${b.group_name}` : 'Presupuesto'
  }

  // Tarjetas del tablero por id (Fase 4). `saldo`…`tarjetas` necesitan los datos
  // de la Fase 1/2; `tarjetas` solo aparece si hay tarjetas; `deudas` y
  // `negocio` solo cuando hay resumen del negocio (v0).
  const cards: Record<string, ReactNode> = {
    saldo: data ? (
      <div className="card">
        <span className="card-title">Saldo total de cuentas</span>
        <strong className="amount-hero">{money(cash)}</strong>
        <span className="muted">
          Patrimonio neto {money(worth?.neto ?? 0)} · Activos {money(worth?.activos ?? 0)} ·
          Pasivos {money(worth?.pasivos ?? 0)}
        </span>
      </div>
    ) : null,
    mes: data ? (
      <div className="grid-2">
        <div className="card stat-card">
          <span className="muted">Ingresos del mes</span>
          <strong className="amount amount-ok">{money(month?.ingresos ?? 0)}</strong>
        </div>
        <div className="card stat-card">
          <span className="muted">Gastos del mes</span>
          <strong className="amount amount-err">{money(month?.gastos ?? 0)}</strong>
          <span className="muted small">
            Balance <span className="amount">{money(month?.balance ?? 0)}</span>
          </span>
        </div>
      </div>
    ) : null,
    accesos: data ? (
      <div className="quick-grid">
        <Link className="quick-btn" to="/movimientos">
          <span aria-hidden="true">⇄</span> Registrar movimiento
          <small>Gasto, ingreso o transferencia</small>
        </Link>
        <Link className="quick-btn" to="/cuentas">
          <span aria-hidden="true">▣</span> Cuentas
          <small>{data.accounts.filter((a) => a.is_active).length} activas</small>
        </Link>
        <Link className="quick-btn" to="/presupuestos">
          <span aria-hidden="true">▦</span> Presupuestos
          <small>{data.budgets.filter((b) => b.is_active).length} activos</small>
        </Link>
        <Link className="quick-btn" to="/tarjetas">
          <span aria-hidden="true">▭</span> Tarjetas
          <small>{data.cards.length} registradas</small>
        </Link>
      </div>
    ) : null,
    grafica: data ? (
      <div className="card">
        <h2 className="card-title">Ingresos y gastos · últimos 6 meses</h2>
        <p className="muted small">
          <span style={{ color: 'var(--ok)' }}>■</span> Ingresos{' '}
          <span style={{ color: 'var(--err)' }}>■</span> Gastos · las transferencias no
          cuentan
        </p>
        <CashChart series={series} />
      </div>
    ) : null,
    comparacion: data ? (
      <div className="card">
        <h2 className="card-title">Comparación con meses anteriores</h2>
        {series.length === 0 ? (
          <p className="muted">Sin datos todavía.</p>
        ) : (
          <ul className="list">
            {[...series].reverse().map((s) => (
              <li key={s.label} className="list-row">
                <span>{s.label}</span>
                <span className="row-end">
                  <span className="amount-ok small">+{money(s.ingresos)}</span>
                  <span className="amount-err small">−{money(s.gastos)}</span>
                  <strong className="amount">{money(s.ingresos - s.gastos)}</strong>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    ) : null,
    presupuestos: data ? (
      <div className="card">
        <h2 className="card-title">Presupuestos</h2>
        {budgetRows.length === 0 ? (
          <p className="muted">
            Aún no hay presupuestos. <Link to="/presupuestos">Crea el primero</Link>.
          </p>
        ) : (
          <div className="stack">
            {budgetRows.map(({ budget, spent }) => (
              <div key={budget.id}>
                <div className="kv">
                  <span>
                    {budgetName(budget)} · {money(spent.spent)} de {money(budget.limit_amount)}
                  </span>
                  <strong>{spent.percent}%</strong>
                </div>
                <div className="bar-track">
                  <div
                    className={`bar-fill ${spent.percent >= 100 ? 'bar-fill-err' : spent.percent >= 80 ? 'bar-fill-warn' : 'bar-fill-ok'}`}
                    style={{ width: `${Math.min(100, spent.percent)}%` }}
                  />
                </div>
                {spent.alert && <p className="bad small">¡Alerta! Ya pasaste el umbral.</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    ) : null,
    proximos: data ? (
      <div className="card">
        <h2 className="card-title">Próximos pagos · 30 días</h2>
        {upcoming.length === 0 ? (
          <p className="muted">Nada por vencer en los próximos 30 días.</p>
        ) : (
          <ul className="list">
            {upcoming.map((u) => (
              <li key={`${u.label}-${u.due.toISOString()}`} className="list-row">
                <span>
                  {u.label}
                  <span className="muted small">
                    {' '}
                    · vence {fmtDate(u.due)}
                  </span>
                </span>
                <strong className="amount">{money(u.amount)}</strong>
              </li>
            ))}
          </ul>
        )}
      </div>
    ) : null,
    recordatorios: data ? (
      <div className="card">
        <h2 className="card-title">Recordatorios · próximos 7 días</h2>
        {reminders.length === 0 ? (
          <p className="muted">Sin vencimientos ni avisos próximos.</p>
        ) : (
          <ul className="list">
            {reminders.map((r) => (
              <li
                key={`${r.kind}-${r.label}-${r.due.toISOString()}`}
                className="list-row"
              >
                <span>
                  {r.label}
                  <span className="muted small">
                    {' '}
                    · vence {fmtDate(r.due)}
                  </span>
                  {r.severity === 'alta' && (
                    <span className="bad small"> ¡Urgente!</span>
                  )}
                </span>
                {r.amount !== undefined && <strong className="amount">{money(r.amount)}</strong>}
              </li>
            ))}
          </ul>
        )}
      </div>
    ) : null,
    tarjetas:
      data && cardRows.length > 0 ? (
        <div className="card">
          <h2 className="card-title">Tarjetas de crédito</h2>
          <div className="stack">
            {cardRows.map(({ card, usage }) => (
              <div key={card.id}>
                <div className="kv">
                  <span>
                    {card.account.name} · usado {money(usage.used)}
                  </span>
                  <strong className="amount">Disponible {money(usage.available)}</strong>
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
      ) : null,
    deudas: summary ? (
      <div className="grid-2">
        <div className="card stat-card">
          <span className="muted">Te deben</span>
          <strong className="amount amount-ok">{money(summary.teDeben)}</strong>
          <span className="muted small">Deudas por cobrar y préstamos otorgados</span>
        </div>
        <div className="card stat-card">
          <span className="muted">Debes</span>
          <strong className="amount amount-err">{money(summary.debes)}</strong>
          <span className="muted small">Deudas por pagar y préstamos obtenidos</span>
        </div>
      </div>
    ) : null,
    negocio: summary ? (
      <div className="card">
        <h2 className="card-title">Negocio · {monthLabel()}</h2>
        <div className="kv">
          <span>Ingresos del mes</span>
          <strong className="amount amount-ok">{money(summary.negocioMesIngresos)}</strong>
        </div>
        <div className="kv">
          <span>Egresos del mes</span>
          <strong className="amount amount-err">{money(summary.negocioMesEgresos)}</strong>
        </div>
        <p className="muted small">
          Las ventas y compras del POS entran en automático; lo que registres a mano como
          negocio se suma aquí también.
        </p>
      </div>
    ) : null,
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Resumen</h1>
        <Button variant="ghost" onClick={() => setCustomizing(true)}>
          Personalizar tablero
        </Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}

      {dataError && (
        <div className="card">
          <strong className="card-title">Cuentas y movimientos aún no disponibles</strong>
          <p className="muted small">
            Faltan las tablas de la migración 0002 en la base de datos. Cuando se apliquen,
            aquí verás tus cuentas, movimientos, presupuestos y tarjetas.
          </p>
        </div>
      )}

      {(data || summary) && (
        <div className="stack">
          {layout.map((id) =>
            cards[id] ? <Fragment key={id}>{cards[id]}</Fragment> : null,
          )}
        </div>
      )}

      {customizing && (
        <DashboardCustomizer
          userId={userId}
          layout={layout}
          onClose={() => {
            setCustomizing(false)
            void getSettings(userId)
              .then((s) => setLayout(normalizeLayout(s?.dashboard_layout ?? null)))
              .catch(() => {
                /* se queda el tablero anterior */
              })
          }}
        />
      )}
    </div>
  )
}
