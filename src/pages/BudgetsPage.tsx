import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  budgetSpent,
  type Budget,
  type BudgetPeriod,
  type Category,
} from '../lib/finance2'
import {
  createBudget,
  deleteBudget,
  fetchAllSplits,
  fetchBudgets,
  fetchCategories,
  fetchTransactions,
  updateBudget,
} from '../lib/data2'
import { money, parseMoney } from '../lib/money'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const PERIOD_LABEL: Record<BudgetPeriod, string> = {
  diario: 'Diario',
  semanal: 'Semanal',
  mensual: 'Mensual',
  trimestral: 'Trimestral',
  anual: 'Anual',
  personalizado: 'Personalizado',
}

const PERIODS: BudgetPeriod[] = ['diario', 'semanal', 'mensual', 'trimestral', 'anual', 'personalizado']

/** Fecha corta unificada: "7 dic 2026". Recibe ISO AAAA-MM-DD (fecha local). */
const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(`${iso}T00:00:00`),
  )

export default function BudgetsPage({ userId }: { userId: string }) {
  const readOnly = useReadOnly()
  const [budgets, setBudgets] = useState<Budget[]>([])
  const [txs, setTxs] = useState<Awaited<ReturnType<typeof fetchTransactions>>>([])
  const [splits, setSplits] = useState<Awaited<ReturnType<typeof fetchAllSplits>>>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Budget | null>(null)
  const [scopeTab, setScopeTab] = useState<'categoria' | 'grupo'>('categoria')
  const [categoryId, setCategoryId] = useState('')
  const [groupName, setGroupName] = useState('')
  const [period, setPeriod] = useState<BudgetPeriod>('mensual')
  const [limitAmount, setLimitAmount] = useState('')
  const [alertThreshold, setAlertThreshold] = useState('80')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [bs, allTxs, allSplits, cats] = await Promise.all([
        fetchBudgets(),
        fetchTransactions(),
        fetchAllSplits(),
        fetchCategories(userId),
      ])
      setBudgets(bs)
      setTxs(allTxs)
      setSplits(allSplits)
      setCategories(cats)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  )
  const groups = useMemo(
    () => [...new Set(categories.map((c) => c.group_name).filter((g) => g !== ''))].sort(),
    [categories],
  )
  const active = budgets.filter((b) => b.is_active)

  function budgetName(b: Budget): string {
    if (b.category_id) return categoryById.get(b.category_id)?.name ?? 'Categoría'
    return b.group_name ?? 'Grupo'
  }

  function openCreate() {
    setEditing(null)
    setScopeTab('categoria')
    setCategoryId('')
    setGroupName('')
    setPeriod('mensual')
    setLimitAmount('')
    setAlertThreshold('80')
    setCustomStart('')
    setCustomEnd('')
    setFormError(null)
    setShowForm(true)
  }

  function openEdit(b: Budget) {
    setEditing(b)
    setScopeTab(b.category_id ? 'categoria' : 'grupo')
    setCategoryId(b.category_id ?? '')
    setGroupName(b.group_name ?? '')
    setPeriod(b.period)
    setLimitAmount(String(Number(b.limit_amount)))
    setAlertThreshold(String(Number(b.alert_threshold)))
    setCustomStart(b.custom_start ?? '')
    setCustomEnd(b.custom_end ?? '')
    setFormError(null)
    setShowForm(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const limit = parseMoney(limitAmount)
    if (limit === null || limit <= 0) {
      setFormError('Escribe un límite válido mayor a 0.')
      return
    }
    const threshold = Number(alertThreshold)
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
      setFormError('El umbral de alerta debe estar entre 0 y 100.')
      return
    }
    if (scopeTab === 'categoria' && !categoryId) {
      setFormError('Elige una categoría.')
      return
    }
    if (scopeTab === 'grupo' && !groupName) {
      setFormError('Elige un grupo.')
      return
    }
    if (period === 'personalizado') {
      if (!customStart || !customEnd) {
        setFormError('El periodo personalizado necesita fecha de inicio y de fin.')
        return
      }
      if (customEnd < customStart) {
        setFormError('La fecha de fin debe ser igual o posterior a la de inicio.')
        return
      }
    }
    setFormError(null)
    setBusy(true)
    try {
      const input = {
        categoryId: scopeTab === 'categoria' ? categoryId : null,
        groupName: scopeTab === 'grupo' ? groupName : null,
        period,
        limitAmount: limit,
        alertThreshold: threshold,
        customStart: period === 'personalizado' ? customStart : null,
        customEnd: period === 'personalizado' ? customEnd : null,
      }
      if (editing) {
        await updateBudget(editing.id, input)
      } else {
        await createBudget({ userId, ...input })
      }
      setShowForm(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function remove(b: Budget) {
    if (!window.confirm(`¿Borrar el presupuesto de "${budgetName(b)}"?`)) return
    try {
      await deleteBudget(b.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Presupuestos</h1>
        <Button onClick={openCreate} disabled={readOnly}>+ Presupuesto</Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          {active.length === 0 ? (
            <p className="muted">Aún no hay presupuestos.</p>
          ) : (
            active.map((b) => {
              const result = budgetSpent(b, txs, splits, categories)
              const pct = Math.min(100, result.percent)
              // Marcador de "hoy" sobre la barra, solo en periodo personalizado
              // (es el único con inicio/fin disponibles en el componente).
              const todayPos =
                b.period === 'personalizado' && b.custom_start && b.custom_end
                  ? (() => {
                      const start = new Date(`${b.custom_start}T00:00:00`).getTime()
                      const end = new Date(`${b.custom_end}T00:00:00`).getTime()
                      const today = new Date()
                      today.setHours(0, 0, 0, 0)
                      const t = today.getTime()
                      if (end <= start || t < start || t > end) return null
                      return ((t - start) / (end - start)) * 100
                    })()
                  : null
              return (
                <div key={b.id} className="card">
                  <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
                    <span>
                      <strong>{budgetName(b)}</strong>
                      <span className="muted small">
                        {' '}
                        · {PERIOD_LABEL[b.period]}
                        {b.period === 'personalizado' && b.custom_start && b.custom_end
                          ? ` · ${fmtDate(b.custom_start)} a ${fmtDate(b.custom_end)}`
                          : ''}
                      </span>
                      {result.alert && (
                        <span className="bad small"> ¡Alerta!</span>
                      )}
                    </span>
                    <span className="row-end">
                      <button type="button" className="link" disabled={readOnly} onClick={() => openEdit(b)}>
                        Editar
                      </button>
                      <button type="button" className="link danger" disabled={readOnly} onClick={() => void remove(b)}>
                        Borrar
                      </button>
                    </span>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <div className="bar-track">
                      <div
                        className={`bar-fill ${result.percent >= 100 ? 'bar-fill-err' : result.percent >= 80 ? 'bar-fill-warn' : 'bar-fill-ok'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {todayPos !== null && (
                      <span
                        aria-hidden="true"
                        title="Hoy"
                        style={{
                          position: 'absolute',
                          left: `${todayPos}%`,
                          top: 0,
                          bottom: 0,
                          width: 2,
                          transform: 'translateX(-50%)',
                          background: 'var(--text)',
                        }}
                      />
                    )}
                  </div>
                  <p className="muted small" style={{ margin: 0 }}>
                    Gastado {money(result.spent)} de {money(Number(b.limit_amount))} (
                    <strong>{result.percent}%</strong>) · Restante {money(result.remaining)}
                  </p>
                </div>
              )
            })
          )}
        </div>
      )}
      {showForm && (
        <Modal title={editing ? 'Editar presupuesto' : 'Nuevo presupuesto'} onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <div className="chips">
              <button
                type="button"
                className={`chip ${scopeTab === 'categoria' ? 'active' : ''}`}
                onClick={() => setScopeTab('categoria')}
              >
                Por categoría
              </button>
              <button
                type="button"
                className={`chip ${scopeTab === 'grupo' ? 'active' : ''}`}
                onClick={() => setScopeTab('grupo')}
              >
                Por grupo
              </button>
            </div>
            {scopeTab === 'categoria' ? (
              <Field label="Categoría">
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
                  <option value="">Elige una categoría…</option>
                  {categories
                    .filter((c) => c.kind === 'gasto')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.group_name ? ` · ${c.group_name}` : ''}
                      </option>
                    ))}
                </select>
              </Field>
            ) : (
              <Field label="Grupo">
                <select value={groupName} onChange={(e) => setGroupName(e.target.value)} required>
                  <option value="">Elige un grupo…</option>
                  {groups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Periodo">
              <select value={period} onChange={(e) => setPeriod(e.target.value as BudgetPeriod)}>
                {PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {PERIOD_LABEL[p]}
                  </option>
                ))}
              </select>
            </Field>
            {period === 'personalizado' && (
              <div className="grid-2">
                <Field label="Inicio">
                  <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} required />
                </Field>
                <Field label="Fin">
                  <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} required />
                </Field>
              </div>
            )}
            <Field label="Límite $">
              <input
                inputMode="decimal"
                value={limitAmount}
                onChange={(e) => setLimitAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <Field label="Umbral de alerta (%)" hint="Avisa cuando el gasto alcance este porcentaje del límite.">
              <input
                inputMode="decimal"
                value={alertThreshold}
                onChange={(e) => setAlertThreshold(e.target.value)}
                placeholder="80"
                required
              />
            </Field>
            {formError && <p className="bad">{formError}</p>}
            <Button type="submit" busy={busy}>
              Guardar
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
