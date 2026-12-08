import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  accountBalances,
  isLiability,
  type Account,
  type Tx,
} from '../lib/finance2'
import {
  createTransaction,
  fetchAccounts,
  fetchTransactions,
} from '../lib/data2'
import {
  createGoal,
  deactivateGoal,
  deleteGoal,
  fetchGoals,
  goalProgress,
  reactivateGoal,
  updateGoal,
  validateGoalInput,
  type SavingsGoal,
} from '../lib/goals'
import { money, parseMoney } from '../lib/money'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso))

export default function GoalsPage({ userId }: { userId: string }) {
  const readOnly = useReadOnly()
  const [goals, setGoals] = useState<SavingsGoal[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [txs, setTxs] = useState<Tx[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<SavingsGoal | null>(null)
  const [name, setName] = useState('')
  const [targetAmount, setTargetAmount] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [accountId, setAccountId] = useState('')
  const [contributing, setContributing] = useState<SavingsGoal | null>(null)
  const [contribAccountId, setContribAccountId] = useState('')
  const [contribAmount, setContribAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [gs, accs, allTxs] = await Promise.all([
        fetchGoals(userId),
        fetchAccounts(),
        fetchTransactions(),
      ])
      setGoals(gs)
      setAccounts(accs)
      setTxs(allTxs)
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

  const balances = useMemo(() => accountBalances(accounts, txs), [accounts, txs])
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts])
  // Para ligar a un objetivo solo sirven las cuentas de activo (el progreso
  // es su saldo). Las de ahorro van primero.
  const linkable = useMemo(
    () =>
      accounts
        .filter((a) => a.is_active && !isLiability(a.type))
        .sort((a, b) => (a.type === 'ahorro' ? 0 : 1) - (b.type === 'ahorro' ? 0 : 1)),
    [accounts],
  )
  const active = goals.filter((g) => g.is_active)
  const inactive = goals.filter((g) => !g.is_active)

  function openCreate() {
    setEditing(null)
    setName('')
    setTargetAmount('')
    setTargetDate('')
    setAccountId('')
    setFormError(null)
    setShowForm(true)
  }

  function openEdit(g: SavingsGoal) {
    setEditing(g)
    setName(g.name)
    setTargetAmount(String(Number(g.target_amount)))
    setTargetDate(g.target_date ?? '')
    setAccountId(g.account_id ?? '')
    setFormError(null)
    setShowForm(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const target = parseMoney(targetAmount)
    const validation = validateGoalInput({
      name,
      targetAmount: target ?? 0,
    })
    if (validation) {
      setFormError(validation)
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      const input = {
        name: name.trim(),
        targetAmount: target as number,
        targetDate: targetDate === '' ? null : targetDate,
        accountId: accountId === '' ? null : accountId,
      }
      if (editing) await updateGoal(editing.id, input)
      else await createGoal({ userId, ...input })
      setShowForm(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function remove(g: SavingsGoal) {
    if (!window.confirm(`¿Borrar el objetivo "${g.name}"? Los aportes ya registrados como movimientos no se borran.`)) return
    try {
      await deleteGoal(g.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  async function toggleActive(g: SavingsGoal) {
    try {
      if (g.is_active) await deactivateGoal(g.id)
      else await reactivateGoal(g.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar')
    }
  }

  function openContribute(g: SavingsGoal) {
    setContributing(g)
    setContribAccountId('')
    setContribAmount('')
    setFormError(null)
  }

  async function submitContribute(e: FormEvent) {
    e.preventDefault()
    if (!contributing || !contributing.account_id) return
    const amount = parseMoney(contribAmount)
    if (amount === null || amount <= 0) {
      setFormError('Escribe un aporte válido mayor a 0.')
      return
    }
    if (!contribAccountId) {
      setFormError('Elige la cuenta de donde sale el aporte.')
      return
    }
    if (contribAccountId === contributing.account_id) {
      setFormError('La cuenta de origen debe ser distinta de la cuenta del objetivo.')
      return
    }
    const origin = accountById.get(contribAccountId)
    if (origin && (balances[origin.id] ?? 0) < amount) {
      setFormError(`La cuenta ${origin.name} solo tiene ${money(balances[origin.id] ?? 0)} disponibles.`)
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      // El aporte es un movimiento real: transferencia a la cuenta ligada.
      // El progreso sube porque sube el saldo de esa cuenta, no por un
      // número guardado aparte.
      await createTransaction({
        userId,
        type: 'transferencia',
        accountId: contribAccountId,
        destAccountId: contributing.account_id,
        amount,
        occurredAt: new Date().toISOString(),
        note: `Aporte a ${contributing.name}`,
        status: 'confirmado',
      })
      setContributing(null)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo registrar el aporte')
    } finally {
      setBusy(false)
    }
  }

  function goalCard(g: SavingsGoal) {
    const progress = goalProgress(g, balances)
    const pct = Math.min(100, progress.percent)
    const linked = g.account_id ? accountById.get(g.account_id) : undefined
    return (
      <div key={g.id} className="card">
        <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
          <span>
            <strong>{g.name}</strong>
            {g.target_date && (
              <span className="muted small"> · para el {fmtDate(g.target_date)}</span>
            )}
            {progress.reached && g.is_active && (
              <span className="tag tag-ok" style={{ marginLeft: 8 }}>
                ¡Meta alcanzada!
              </span>
            )}
          </span>
          <span className="row-end">
            <button type="button" className="link" disabled={readOnly} onClick={() => openEdit(g)}>
              Editar
            </button>
            <button type="button" className="link" disabled={readOnly} onClick={() => void toggleActive(g)}>
              {g.is_active ? 'Desactivar' : 'Reactivar'}
            </button>
            <button type="button" className="link danger" disabled={readOnly} onClick={() => void remove(g)}>
              Borrar
            </button>
          </span>
        </div>
        <div className="bar-track">
          <div
            className={`bar-fill ${progress.percent >= 100 ? 'bar-fill-err' : progress.percent >= 80 ? 'bar-fill-warn' : 'bar-fill-ok'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {progress.hasAccount ? (
            <>
              {money(progress.balance)} de {money(Number(g.target_amount))} ({progress.percent}%)
              {' · '}Cuenta: {linked?.name ?? 'cuenta ligada'}
              {progress.reached
                ? ' · ¡Meta alcanzada!'
                : ` · Faltan ${money(progress.remaining)}`}
            </>
          ) : (
            <>
              Sin cuenta ligada: liga una cuenta de ahorro para ver tu progreso real.
              {' '}
              <button type="button" className="link" disabled={readOnly} onClick={() => openEdit(g)}>
                Ligar cuenta
              </button>
            </>
          )}
        </p>
        {g.is_active && (
          <div style={{ marginTop: 8 }}>
            <Button
              variant="ghost"
              disabled={!progress.hasAccount || readOnly}
              onClick={() => openContribute(g)}
            >
              Aportar
            </Button>
            {!progress.hasAccount && (
              <span className="muted small" style={{ marginLeft: 8 }}>
                Primero liga una cuenta al objetivo para poder aportar.
              </span>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Objetivos de ahorro</h1>
        <Button onClick={openCreate} disabled={readOnly}>+ Objetivo</Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          {active.length === 0 && inactive.length === 0 ? (
            <p className="muted">
              Aún no hay objetivos. Crea uno con su meta y liga una cuenta de ahorro: el
              progreso es el saldo real de esa cuenta.
            </p>
          ) : (
            active.map(goalCard)
          )}
          {inactive.length > 0 && (
            <>
              <h2 className="section-title">Inactivos</h2>
              {inactive.map(goalCard)}
            </>
          )}
        </div>
      )}
      {showForm && (
        <Modal title={editing ? 'Editar objetivo' : 'Nuevo objetivo'} onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Nombre">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vacaciones, enganche…" required />
            </Field>
            <Field label="Meta $">
              <input
                inputMode="decimal"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <Field label="Fecha objetivo (opcional)">
              <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
            </Field>
            <Field
              label="Cuenta ligada (opcional)"
              hint="El progreso es el saldo real de esta cuenta. Sin cuenta, el progreso es 0."
            >
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Sin cuenta (ligar después)…</option>
                {linkable.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {money(balances[a.id] ?? 0)}
                  </option>
                ))}
              </select>
            </Field>
            {formError && <p className="bad">{formError}</p>}
            <Button type="submit" busy={busy} className="btn-block">
              Guardar
            </Button>
          </form>
        </Modal>
      )}
      {contributing && contributing.account_id && (
        <Modal title={`Aportar a ${contributing.name}`} onClose={() => setContributing(null)}>
          <form className="stack" onSubmit={submitContribute}>
            <p className="muted small" style={{ margin: 0 }}>
              El aporte es una transferencia real a{' '}
              {accountById.get(contributing.account_id)?.name ?? 'la cuenta ligada'}.
              Se registra como movimiento y el progreso sube con el saldo de esa cuenta.
            </p>
            <Field label="Desde la cuenta">
              <select value={contribAccountId} onChange={(e) => setContribAccountId(e.target.value)} required>
                <option value="">Elige una cuenta…</option>
                {linkable
                  .filter((a) => a.id !== contributing.account_id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {money(balances[a.id] ?? 0)}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Monto del aporte $">
              <input
                inputMode="decimal"
                value={contribAmount}
                onChange={(e) => setContribAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            {formError && <p className="bad">{formError}</p>}
            <Button type="submit" busy={busy} className="btn-block">
              Registrar aporte
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
