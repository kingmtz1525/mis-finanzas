import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  accountBalances,
  ACCOUNT_TYPE_LABELS,
  ASSET_TYPES,
  isLiability,
  txEffectOnAccount,
  type Account,
  type AccountType,
} from '../lib/finance2'
import {
  createAccount,
  deleteAccount,
  fetchAccounts,
  fetchCategories,
  fetchPayees,
  fetchTransactions,
  updateAccount,
} from '../lib/data2'
import { money, parseMoney } from '../lib/money'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'
import { round2 } from '../lib/money'

const ACCOUNT_TYPE_ICON: Record<AccountType, string> = {
  efectivo: '$',
  banco: '▣',
  ahorro: '◉',
  debito: '▭',
  credito: '▭',
  inversion: '↗',
  activo: '▣',
  prestamo: '⇄',
  hipoteca: '⌂',
  deuda: '↓',
  por_cobrar: '↩',
}

const ALL_TYPES: AccountType[] = [
  'efectivo',
  'banco',
  'ahorro',
  'debito',
  'credito',
  'inversion',
  'activo',
  'prestamo',
  'hipoteca',
  'deuda',
  'por_cobrar',
]

const fmtDate = (iso: string) => {
  const d = new Date(iso)
  return new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}

export default function AccountsPage({ userId }: { userId: string }) {
  const readOnly = useReadOnly()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [txs, setTxs] = useState<Awaited<ReturnType<typeof fetchTransactions>>>([])
  const [catNames, setCatNames] = useState<Record<string, string>>({})
  const [payeeNames, setPayeeNames] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Account | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<AccountType>('banco')
  const [currency, setCurrency] = useState('MXN')
  const [initialBalance, setInitialBalance] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [accs, allTxs, cats, payees] = await Promise.all([
        fetchAccounts(),
        fetchTransactions(),
        fetchCategories(userId),
        fetchPayees(userId),
      ])
      setAccounts(accs)
      setTxs(allTxs)
      setCatNames(Object.fromEntries(cats.map((c) => [c.id, c.name])))
      setPayeeNames(Object.fromEntries(payees.map((p) => [p.id, p.name])))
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
  const assets = accounts.filter((a) => !isLiability(a.type))
  const liabilities = accounts.filter((a) => isLiability(a.type))
  const subtotal = (list: Account[]) =>
    round2(list.reduce((s, a) => s + (balances[a.id] ?? 0), 0))

  const selected = accounts.find((a) => a.id === selectedId) ?? null
  const history = useMemo(() => {
    if (!selected) return []
    const rows = txs
      .filter((t) => t.account_id === selected.id || t.dest_account_id === selected.id)
      .slice()
      .sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime())
    let running = Number(selected.initial_balance)
    return rows.map((t) => {
      const effect = txEffectOnAccount(t, selected)
      running = round2(running + effect)
      return { tx: t, effect, running }
    })
  }, [selected, txs])

  function openCreate() {
    setEditing(null)
    setName('')
    setType('banco')
    setCurrency('MXN')
    setInitialBalance('')
    setFormError(null)
    setShowForm(true)
  }

  function openEdit(a: Account) {
    setEditing(a)
    setName(a.name)
    setType(a.type)
    setCurrency(a.currency)
    setInitialBalance('')
    setFormError(null)
    setShowForm(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      setFormError('Escribe un nombre para la cuenta.')
      return
    }
    let initial = 0
    if (!editing) {
      const v = initialBalance.trim() === '' ? 0 : parseMoney(initialBalance)
      if (v === null || v < 0) {
        setFormError('Escribe un saldo inicial válido (0 o mayor).')
        return
      }
      initial = v
    }
    setFormError(null)
    setBusy(true)
    try {
      if (editing) {
        await updateAccount(editing.id, { name: name.trim(), currency: currency.trim() || 'MXN' })
      } else {
        await createAccount({
          userId,
          type,
          name: name.trim(),
          currency: currency.trim() || 'MXN',
          initialBalance: initial,
        })
      }
      setShowForm(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function toggleActive(a: Account) {
    try {
      await updateAccount(a.id, { is_active: !a.is_active })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo actualizar')
    }
  }

  async function remove(a: Account) {
    if (!window.confirm(`¿Borrar la cuenta "${a.name}"?`)) return
    try {
      await deleteAccount(a.id)
      if (selectedId === a.id) setSelectedId(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  function concept(txId: string) {
    const t = txs.find((x) => x.id === txId)
    if (!t) return ''
    return (
      (t.category_id ? catNames[t.category_id] : '') ||
      t.note ||
      (t.payee_id ? payeeNames[t.payee_id] : '') ||
      (t.type === 'transferencia' ? 'Transferencia' : t.type === 'gasto' ? 'Gasto' : 'Ingreso')
    )
  }

  function renderGroup(title: string, list: Account[], tone: 'activo' | 'pasivo') {
    if (list.length === 0) return null
    return (
      <div className="card">
        <h2 className="card-title">
          {title} · <span className="amount">{money(subtotal(list))}</span>
        </h2>
        <ul className="list">
          {list.map((a) => (
            <li key={a.id} className="list-row">
              <span>
                <span
                  className="tx-icon"
                  style={{
                    background: tone === 'activo' ? 'var(--accent-soft)' : 'var(--err-soft)',
                    color: tone === 'activo' ? 'var(--accent)' : 'var(--err)',
                  }}
                  aria-hidden="true"
                >
                  {ACCOUNT_TYPE_ICON[a.type]}
                </span>{' '}
              <button type="button" className="link" disabled={readOnly} onClick={() => setSelectedId(a.id)}>
                {a.name}
                <span className="muted small">
                  {' '}
                  · {ACCOUNT_TYPE_LABELS[a.type]} · {a.currency}
                  {!a.is_active ? ' · Inactiva' : ''}
                </span>
              </button>
              </span>
              <span className="row-end">
                <strong className="amount">{money(balances[a.id] ?? 0)}</strong>
                <button type="button" className="link" onClick={() => openEdit(a)}>
                  Editar
                </button>
                <button type="button" className="link" disabled={readOnly} onClick={() => void toggleActive(a)}>
                  {a.is_active ? 'Desactivar' : 'Reactivar'}
                </button>
                <button type="button" className="link danger" disabled={readOnly} onClick={() => void remove(a)}>
                  Borrar
                </button>
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Cuentas</h1>
        <Button onClick={openCreate} disabled={readOnly}>+ Cuenta</Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          {accounts.length === 0 ? (
            <p className="muted">Aún no hay cuentas. Crea la primera.</p>
          ) : (
            <>
              {renderGroup('Activos', assets, 'activo')}
              {renderGroup('Pasivos', liabilities, 'pasivo')}
              <div className="card">
                <span className="card-title">Patrimonio neto</span>
                <strong className="amount-hero">
                  {money(round2(subtotal(assets) - subtotal(liabilities)))}
                </strong>
              </div>
            </>
          )}
          {selected && (
            <div className="card">
              <h2 className="card-title">
                {selected.name} · {selected.currency}
                <span className="muted small">
                  {' '}
                  · Saldo actual: {money(balances[selected.id] ?? 0)}
                </span>
              </h2>
              <p className="muted small">
                Saldo inicial: {money(Number(selected.initial_balance))} · {ACCOUNT_TYPE_LABELS[selected.type]}
              </p>
              {history.length === 0 ? (
                <p className="muted">Aún no hay movimientos en esta cuenta.</p>
              ) : (
                <ul className="list">
                  {history
                    .slice()
                    .reverse()
                    .map(({ tx, effect, running }) => (
                      <li key={tx.id} className="list-row">
                        <span>
                          {concept(tx.id)}
                          <span className="muted small">
                            {' '}
                            · {fmtDate(tx.occurred_at)}
                            {tx.status === 'pendiente' ? ' · Pendiente' : ''}
                          </span>
                        </span>
                        <span className="row-end">
                          <strong
                            className={
                              effect > 0 ? 'amount amount-ok' : effect < 0 ? 'amount amount-err' : 'amount'
                            }
                          >
                            {effect > 0 ? '+' : ''}
                            {money(effect)}
                          </strong>
                          <span className="muted small">Saldo: {money(running)}</span>
                        </span>
                      </li>
                    ))}
                </ul>
              )}
              <Button variant="ghost" onClick={() => setSelectedId(null)}>
                Cerrar historial
              </Button>
            </div>
          )}
        </div>
      )}
      {showForm && (
        <Modal title={editing ? 'Editar cuenta' : 'Nueva cuenta'} onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Nombre">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. BBVA Nómina, Efectivo, Tarjeta Liverpool"
                maxLength={80}
                required
              />
            </Field>
            <Field label="Tipo">
              <select value={type} onChange={(e) => setType(e.target.value as AccountType)} disabled={!!editing}>
                {ALL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACCOUNT_TYPE_LABELS[t]}
                    {ASSET_TYPES.includes(t) ? ' (activo)' : ' (pasivo)'}
                  </option>
                ))}
              </select>
              {editing && <span className="field-hint">El tipo no se puede cambiar.</span>}
            </Field>
            <Field label="Moneda">
              <input
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                placeholder="MXN"
                maxLength={3}
                required
              />
            </Field>
            {!editing && (
              <Field label="Saldo inicial $">
                <input
                  inputMode="decimal"
                  value={initialBalance}
                  onChange={(e) => setInitialBalance(e.target.value)}
                  placeholder="0.00"
                />
              </Field>
            )}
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
