import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { monthLabel } from '../lib/finance'
import {
  monthTotals,
  validateSplits,
  type Account,
  type Category,
  type Tx,
  type TxStatus,
  type TxType,
} from '../lib/finance2'
import {
  createTransaction,
  deleteTransaction,
  duplicateTransaction,
  fetchAccounts,
  fetchCategories,
  fetchPayees,
  fetchSplits,
  fetchTransactions,
  findOrCreatePayee,
  updateTransaction,
  type SplitInput,
} from '../lib/data2'
import { money, parseMoney } from '../lib/money'
import { fetchTrips, type Trip } from '../lib/trips'
import { useReadOnly } from '../lib/readOnly'
import { Button, Field, Modal } from '../ui/ui'

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

const TYPE_LABEL: Record<TxType, string> = {
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  transferencia: 'Transferencia',
}

const STATUS_LABEL: Record<TxStatus, string> = {
  pendiente: 'Pendiente',
  confirmado: 'Confirmado',
  conciliado: 'Conciliado',
}

const NEXT_STATUS: Partial<Record<TxStatus, TxStatus>> = {
  pendiente: 'confirmado',
  confirmado: 'conciliado',
}

const fmtDate = (iso: string) => {
  const d = new Date(iso)
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
}

const fmtDay = (iso: string) => {
  const d = new Date(iso)
  return new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}

const toLocalInput = (iso: string) => {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const nowLocalInput = () => toLocalInput(new Date().toISOString())

interface SplitRow {
  categoryId: string
  amount: string
}

export default function TransactionsPage({ userId }: { userId: string }) {
  const [txs, setTxs] = useState<Tx[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [trips, setTrips] = useState<Trip[]>([])
  const [payeeNames, setPayeeNames] = useState<Record<string, string>>({})
  const readOnly = useReadOnly()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Filtros
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'todo' | TxType>('todo')
  const [accountFilter, setAccountFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'todo' | TxStatus>('todo')
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())

  // Formulario
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Tx | null>(null)
  const [formType, setFormType] = useState<TxType>('gasto')
  const [accountId, setAccountId] = useState('')
  const [destAccountId, setDestAccountId] = useState('')
  const [amount, setAmount] = useState('')
  const [fee, setFee] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [useSplits, setUseSplits] = useState(false)
  const [splits, setSplits] = useState<SplitRow[]>([])
  const [occurredAt, setOccurredAt] = useState(nowLocalInput)
  const [payeeName, setPayeeName] = useState('')
  const [note, setNote] = useState('')
  const [status, setStatus] = useState<TxStatus>('confirmado')
  const [tripId, setTripId] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [allTxs, accs, cats, payees, allTrips] = await Promise.all([
        fetchTransactions(),
        fetchAccounts(),
        fetchCategories(userId),
        fetchPayees(userId),
        fetchTrips(userId),
      ])
      setTxs(allTxs)
      setAccounts(accs)
      setCategories(cats)
      setTrips(allTrips)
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

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  )
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  )

  const monthTxs = useMemo(
    () =>
      txs.filter((t) => {
        const d = new Date(t.occurred_at)
        return d.getFullYear() === year && d.getMonth() === month
      }),
    [txs, year, month],
  )

  const totals = useMemo(() => monthTotals(monthTxs, year, month), [monthTxs, year, month])

  const visible = useMemo(() => {
    const needle = norm(search.trim())
    return monthTxs.filter((t) => {
      if (typeFilter !== 'todo' && t.type !== typeFilter) return false
      if (statusFilter !== 'todo' && t.status !== statusFilter) return false
      if (accountFilter && t.account_id !== accountFilter && t.dest_account_id !== accountFilter) return false
      if (categoryFilter && t.category_id !== categoryFilter) return false
      if (needle && !norm(t.note ?? '').includes(needle)) return false
      return true
    })
  }, [monthTxs, typeFilter, statusFilter, accountFilter, categoryFilter, search])

  // Lista agrupada por día (más reciente primero, como ya venía ordenada).
  const grouped = useMemo(() => {
    const groups: { key: string; label: string; items: Tx[] }[] = []
    const byKey = new Map<string, { key: string; label: string; items: Tx[] }>()
    for (const t of visible) {
      const d = new Date(t.occurred_at)
      const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
      let g = byKey.get(key)
      if (!g) {
        g = { key, label: fmtDay(t.occurred_at), items: [] }
        byKey.set(key, g)
        groups.push(g)
      }
      g.items.push(t)
    }
    return groups
  }, [visible])

  function shiftMonth(delta: number) {
    const d = new Date(year, month + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth())
  }

  function goThisMonth() {
    const d = new Date()
    setYear(d.getFullYear())
    setMonth(d.getMonth())
  }

  function resetForm() {
    setEditing(null)
    setFormType('gasto')
    setAccountId(accounts[0]?.id ?? '')
    setDestAccountId('')
    setAmount('')
    setFee('')
    setCategoryId('')
    setUseSplits(false)
    setSplits([])
    setOccurredAt(nowLocalInput())
    setPayeeName('')
    setNote('')
    setStatus('confirmado')
    setTripId('')
    setFormError(null)
  }

  function openCreate() {
    resetForm()
    setShowForm(true)
  }

  async function openEdit(t: Tx) {
    setEditing(t)
    setFormType(t.type)
    setAccountId(t.account_id)
    setDestAccountId(t.dest_account_id ?? '')
    setAmount(String(Number(t.amount)))
    setFee(String(Number(t.transfer_fee ?? 0) || ''))
    setCategoryId(t.category_id ?? '')
    setOccurredAt(toLocalInput(t.occurred_at))
    setPayeeName(t.payee_id ? payeeNames[t.payee_id] ?? '' : '')
    setNote(t.note ?? '')
    setStatus(t.status)
    setTripId(t.trip_id ?? '')
    setFormError(null)
    const existing = await fetchSplits(t.id)
    if (existing.length > 0) {
      setUseSplits(true)
      setSplits(existing.map((s) => ({ categoryId: s.category_id, amount: String(Number(s.amount)) })))
    } else {
      setUseSplits(false)
      setSplits([])
    }
    setShowForm(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseMoney(amount)
    if (value === null || value <= 0) {
      setFormError('Escribe un monto válido mayor a 0.')
      return
    }
    if (!accountId) {
      setFormError('Elige una cuenta.')
      return
    }
    if (formType === 'transferencia') {
      if (!destAccountId) {
        setFormError('Elige la cuenta destino.')
        return
      }
      if (destAccountId === accountId) {
        setFormError('La cuenta destino debe ser distinta de la cuenta origen.')
        return
      }
    }
    const feeValue = fee.trim() === '' ? 0 : parseMoney(fee)
    if (feeValue === null || feeValue < 0) {
      setFormError('Escribe una comisión válida (0 o mayor).')
      return
    }
    if (!occurredAt) {
      setFormError('Elige fecha y hora.')
      return
    }
    let splitInputs: SplitInput[] | undefined
    if (formType !== 'transferencia' && useSplits) {
      const parsed: SplitInput[] = []
      for (const row of splits) {
        if (!row.categoryId) {
          setFormError('Cada desglose necesita una categoría.')
          return
        }
        const v = parseMoney(row.amount)
        if (v === null || v <= 0) {
          setFormError('Cada desglose necesita un monto válido mayor a 0.')
          return
        }
        parsed.push({ categoryId: row.categoryId, amount: v })
      }
      if (!validateSplits(value, parsed)) {
        setFormError('Los desgloses deben sumar el monto total.')
        return
      }
      splitInputs = parsed
    }
    setFormError(null)
    setBusy(true)
    try {
      const payee = await findOrCreatePayee(userId, payeeName)
      const occurredIso = new Date(occurredAt).toISOString()
      if (editing) {
        await updateTransaction(
          editing.id,
          {
            type: formType,
            accountId,
            destAccountId: formType === 'transferencia' ? destAccountId : null,
            amount: value,
            occurredAt: occurredIso,
            categoryId:
              formType === 'transferencia' || useSplits ? null : categoryId || null,
            note: note.trim(),
            payeeId: payee?.id ?? null,
            status,
            tripId: tripId || null,
            transferFee: formType === 'transferencia' ? feeValue : 0,
          },
          formType === 'transferencia' ? null : useSplits ? splitInputs ?? [] : [],
        )
      } else {
        await createTransaction(
          {
            userId,
            type: formType,
            accountId,
            destAccountId: formType === 'transferencia' ? destAccountId : null,
            amount: value,
            occurredAt: occurredIso,
            categoryId:
              formType === 'transferencia' || useSplits ? null : categoryId || null,
            note: note.trim(),
            payeeId: payee?.id ?? null,
            status,
            tripId: tripId || null,
            transferFee: formType === 'transferencia' ? feeValue : 0,
          },
          splitInputs,
        )
      }
      setShowForm(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function advanceStatus(t: Tx) {
    const next = NEXT_STATUS[t.status]
    if (!next) return
    try {
      await updateTransaction(t.id, { status: next })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo actualizar el estado')
    }
  }

  async function duplicate(t: Tx) {
    try {
      await duplicateTransaction(t.id, userId)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo duplicar')
    }
  }

  async function remove(t: Tx) {
    if (!window.confirm('¿Mover este movimiento a la papelera? Puedes restaurarlo después.'))
      return
    try {
      await deleteTransaction(t.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  function concept(t: Tx) {
    return (
      (t.category_id ? categoryById.get(t.category_id)?.name : '') ||
      t.note ||
      (t.payee_id ? payeeNames[t.payee_id] : '') ||
      TYPE_LABEL[t.type]
    )
  }

  const categoriesForType = categories.filter((c) =>
    formType === 'gasto' ? c.kind === 'gasto' : c.kind === 'ingreso',
  )

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Movimientos</h1>
        <Button onClick={openCreate} disabled={readOnly}>
          + Movimiento
        </Button>
      </div>
      <div className="chips">
        <button type="button" className="chip" onClick={() => shiftMonth(-1)}>
          ‹ Anterior
        </button>
        <button type="button" className="chip" onClick={goThisMonth}>
          Este mes
        </button>
        <button type="button" className="chip" onClick={() => shiftMonth(1)}>
          Siguiente ›
        </button>
        <span className="muted" style={{ alignSelf: 'center' }}>
          {monthLabel(new Date(year, month, 1))}
        </span>
      </div>
      <div className="stack">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nota…"
        />
        <div className="chips">
          {(['todo', 'gasto', 'ingreso', 'transferencia'] as const).map((t) => (
            <button
              key={t}
              type="button"
              className={`chip ${typeFilter === t ? 'active' : ''}`}
              onClick={() => setTypeFilter(t)}
            >
              {t === 'todo' ? 'Todos' : TYPE_LABEL[t]}
            </button>
          ))}
        </div>
        <div className="grid-2">
          <Field label="Cuenta">
            <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}>
              <option value="">Todas</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Categoría">
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">Todas</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Estado">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'todo' | TxStatus)}
            >
              <option value="todo">Todos</option>
              <option value="pendiente">Pendiente</option>
              <option value="confirmado">Confirmado</option>
              <option value="conciliado">Conciliado</option>
            </select>
          </Field>
        </div>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          <div className="card">
            <div className="grid-2">
              <div className="stat-card">
                <span className="muted">Ingresos del mes</span>
                <strong className="amount amount-ok">{money(totals.ingresos)}</strong>
              </div>
              <div className="stat-card">
                <span className="muted">Gastos del mes</span>
                <strong className="amount amount-err">{money(totals.gastos)}</strong>
              </div>
              <div className="stat-card">
                <span className="muted">Balance del mes</span>
                <strong className="amount">{money(totals.balance)}</strong>
              </div>
            </div>
          </div>
          <div className="card">
            {visible.length === 0 ? (
              <p className="muted">Aún no hay movimientos en este mes con estos filtros.</p>
            ) : (
              <>
                {grouped.map((g) => (
                <section key={g.key}>
                  <h3 className="tx-group-date">{g.label}</h3>
                  <ul className="list">
                    {g.items.map((t) => {
                      const dest = t.dest_account_id ? accountById.get(t.dest_account_id) : undefined
                      const next = NEXT_STATUS[t.status]
                      const cat = t.category_id ? categoryById.get(t.category_id) : undefined
                      const icon =
                        cat?.icon ||
                        (t.type === 'ingreso' ? '+' : t.type === 'gasto' ? '−' : '⇄')
                      const iconBg =
                        cat?.color || (t.type === 'transferencia' ? 'var(--transfer)' : undefined)
                      return (
                        <li key={t.id} className="tx-row">
                          <span
                            className="tx-icon"
                            style={iconBg ? { background: iconBg } : undefined}
                            aria-hidden="true"
                          >
                            {icon}
                          </span>
                      <span>
                        {concept(t)}
                        <span className="muted small">
                          {' '}
                          · {fmtDate(t.occurred_at)} · {accountById.get(t.account_id)?.name ?? ''}
                          {t.type === 'transferencia' && dest ? ` → ${dest.name}` : ''}
                          {Number(t.transfer_fee ?? 0) > 0
                            ? ` · Comisión ${money(Number(t.transfer_fee))}`
                            : ''}
                        </span>
                      </span>
                      <span className="row-end">
                        <strong
                          className={
                            t.type === 'ingreso'
                              ? 'amount amount-ok'
                              : t.type === 'gasto'
                                ? 'amount amount-err'
                                : 'amount amount-transfer'
                          }
                        >
                          {t.type === 'ingreso' ? '+' : t.type === 'gasto' ? '−' : ''}
                          {money(Number(t.amount))}
                        </strong>
                        {next ? (
                          <button
                            type="button"
                            className="link"
                            disabled={readOnly}
                            onClick={() => void advanceStatus(t)}
                          >
                            {STATUS_LABEL[t.status]} →
                          </button>
                        ) : (
                          <span className="tag tag-ok">{STATUS_LABEL[t.status]}</span>
                        )}
                        <button
                          type="button"
                          className="link"
                          disabled={readOnly}
                          onClick={() => void openEdit(t)}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="link"
                          disabled={readOnly}
                          onClick={() => void duplicate(t)}
                        >
                          Duplicar
                        </button>
                        <button
                          type="button"
                          className="link danger"
                          disabled={readOnly}
                          onClick={() => void remove(t)}
                        >
                          Borrar
                        </button>
                      </span>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
              </>
            )}
          </div>
        </div>
      )}
      {showForm && (
        <Modal title={editing ? 'Editar movimiento' : 'Nuevo movimiento'} onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <div className="chips">
              {(['gasto', 'ingreso', 'transferencia'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`chip ${formType === t ? 'active' : ''}`}
                  onClick={() => setFormType(t)}
                >
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
            <Field label={formType === 'transferencia' ? 'Cuenta origen' : 'Cuenta'}>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
                <option value="">Elige una cuenta…</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            {formType === 'transferencia' && (
              <Field label="Cuenta destino">
                <select value={destAccountId} onChange={(e) => setDestAccountId(e.target.value)} required>
                  <option value="">Elige una cuenta…</option>
                  {accounts
                    .filter((a) => a.id !== accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            <Field label="Monto $">
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            {formType === 'transferencia' && (
              <Field label="Comisión (opcional) $">
                <input
                  inputMode="decimal"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  placeholder="0.00"
                />
              </Field>
            )}
            {formType !== 'transferencia' && (
              <>
                <Field label="Categoría">
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    disabled={useSplits}
                  >
                    <option value="">Sin categoría</option>
                    {categoriesForType.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.group_name ? ` · ${c.group_name}` : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="field">
                  <span className="field-label">
                    <input
                      type="checkbox"
                      checked={useSplits}
                      onChange={(e) => {
                        setUseSplits(e.target.checked)
                        if (e.target.checked && splits.length === 0) {
                          setSplits([{ categoryId: '', amount: '' }])
                        }
                      }}
                    />{' '}
                    Desglosar por varias categorías
                  </span>
                </label>
                {useSplits && (
                  <div className="stack">
                    {splits.map((row, i) => (
                      <div key={i} className="grid-2">
                        <select
                          value={row.categoryId}
                          onChange={(e) => {
                            const next = splits.slice()
                            next[i] = { ...next[i], categoryId: e.target.value }
                            setSplits(next)
                          }}
                        >
                          <option value="">Categoría…</option>
                          {categoriesForType.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <span className="row-end">
                          <input
                            inputMode="decimal"
                            value={row.amount}
                            onChange={(e) => {
                              const next = splits.slice()
                              next[i] = { ...next[i], amount: e.target.value }
                              setSplits(next)
                            }}
                            placeholder="0.00"
                          />
                          <button
                            type="button"
                            className="link danger"
                            onClick={() => setSplits(splits.filter((_, j) => j !== i))}
                          >
                            Quitar
                          </button>
                        </span>
                      </div>
                    ))}
                    <Button
                      variant="ghost"
                      onClick={() => setSplits([...splits, { categoryId: '', amount: '' }])}
                    >
                      + Agregar desglose
                    </Button>
                    <p className="muted small">
                      Los desgloses deben sumar el monto total (
                      {money(
                        splits.reduce((s, r) => s + (parseMoney(r.amount) ?? 0), 0),
                      )}
                      ).
                    </p>
                  </div>
                )}
              </>
            )}
            <Field label="Fecha y hora">
              <input
                type="datetime-local"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                required
              />
            </Field>
            {formType !== 'transferencia' && (
              <Field label="Beneficiario (opcional)">
                <input
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="Ej. OXXO, Nómina, Cliente"
                  maxLength={80}
                />
              </Field>
            )}
            <Field label="Nota (opcional)">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Detalle corto"
                maxLength={300}
              />
            </Field>
            <Field label="Viaje (opcional)">
              <select value={tripId} onChange={(e) => setTripId(e.target.value)}>
                <option value="">Sin viaje</option>
                {trips
                  .filter((tr) => tr.is_active)
                  .map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Estado">
              <select value={status} onChange={(e) => setStatus(e.target.value as TxStatus)}>
                <option value="pendiente">Pendiente</option>
                <option value="confirmado">Confirmado</option>
                <option value="conciliado">Conciliado</option>
              </select>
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
