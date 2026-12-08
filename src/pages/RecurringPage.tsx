import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ACCOUNT_TYPE_LABELS,
  type Account,
  type Category,
  type RecurringFrequency,
  type RecurringRule,
  type TxType,
} from '../lib/finance2'
import {
  createRecurringRule,
  createTransaction,
  deleteRecurringRule,
  fetchAccounts,
  fetchCategories,
  fetchRecurringRules,
  updateRecurringRule,
} from '../lib/data2'
import { generateDueTransactions, upcomingOccurrences } from '../lib/recurring'
import { money, parseMoney } from '../lib/money'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const FREQUENCY_LABEL: Record<RecurringFrequency, string> = {
  diario: 'Diario',
  semanal: 'Semanal',
  quincenal: 'Quincenal',
  mensual: 'Mensual',
  anual: 'Anual',
}

const FREQUENCIES: RecurringFrequency[] = ['diario', 'semanal', 'quincenal', 'mensual', 'anual']

const TYPE_LABEL: Record<TxType, string> = {
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  transferencia: 'Transferencia',
}

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso))


function freqText(r: RecurringRule): string {
  const base = FREQUENCY_LABEL[r.frequency]
  return r.interval > 1 ? `Cada ${r.interval} ${base.toLowerCase()}s` : base
}

export default function RecurringPage({ userId }: { userId: string }) {
  const readOnly = useReadOnly()
  const [rules, setRules] = useState<RecurringRule[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<RecurringRule | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<TxType>('gasto')
  const [accountId, setAccountId] = useState('')
  const [destAccountId, setDestAccountId] = useState('')
  const [amount, setAmount] = useState('')
  const [transferFee, setTransferFee] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [frequency, setFrequency] = useState<RecurringFrequency>('mensual')
  const [interval, setInterval] = useState('1')
  const [nextDate, setNextDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [note, setNote] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [genResult, setGenResult] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [rs, accs, cats] = await Promise.all([
        fetchRecurringRules(userId),
        fetchAccounts(),
        fetchCategories(userId),
      ])
      setRules(rs)
      setAccounts(accs)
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

  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts])
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  )
  const dueCount = useMemo(() => {
    const today = new Date()
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    return rules.filter(
      (r) => r.is_active && new Date(`${r.next_date}T00:00:00`).getTime() <= day.getTime(),
    ).length
  }, [rules])

  function accountLabel(id: string): string {
    const a = accountById.get(id)
    return a ? `${a.name} · ${ACCOUNT_TYPE_LABELS[a.type]}` : 'Cuenta'
  }

  function openCreate() {
    setEditing(null)
    setName('')
    setType('gasto')
    setAccountId(accounts[0]?.id ?? '')
    setDestAccountId('')
    setAmount('')
    setTransferFee('')
    setCategoryId('')
    setFrequency('mensual')
    setInterval('1')
    setNextDate('')
    setEndDate('')
    setNote('')
    setIsActive(true)
    setFormError(null)
    setShowForm(true)
  }

  function openEdit(r: RecurringRule) {
    setEditing(r)
    setName(r.name)
    setType(r.type)
    setAccountId(r.account_id)
    setDestAccountId(r.dest_account_id ?? '')
    setAmount(String(Number(r.amount)))
    setTransferFee(Number(r.transfer_fee ?? 0) > 0 ? String(Number(r.transfer_fee)) : '')
    setCategoryId(r.category_id ?? '')
    setFrequency(r.frequency)
    setInterval(String(r.interval))
    setNextDate(r.next_date)
    setEndDate(r.end_date ?? '')
    setNote(r.note)
    setIsActive(r.is_active)
    setFormError(null)
    setShowForm(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setFormError('Escribe un nombre para la regla.')
      return
    }
    if (!accountId) {
      setFormError('Elige una cuenta.')
      return
    }
    const value = parseMoney(amount)
    if (value === null || value <= 0) {
      setFormError('Escribe un monto válido mayor a 0.')
      return
    }
    if (type === 'transferencia') {
      if (!destAccountId) {
        setFormError('La transferencia necesita una cuenta destino.')
        return
      }
      if (destAccountId === accountId) {
        setFormError('La cuenta destino debe ser distinta de la cuenta origen.')
        return
      }
    }
    const feeValue =
      type === 'transferencia' && transferFee.trim() !== ''
        ? parseMoney(transferFee)
        : 0
    if (feeValue === null || feeValue < 0) {
      setFormError('La comisión debe ser 0 o mayor.')
      return
    }
    const n = Number(interval)
    if (!Number.isInteger(n) || n < 1) {
      setFormError('El intervalo debe ser un número entero mayor a 0.')
      return
    }
    if (!nextDate) {
      setFormError('Elige la próxima fecha.')
      return
    }
    if (endDate && endDate < nextDate) {
      setFormError('La fecha de fin debe ser igual o posterior a la próxima fecha.')
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      const input = {
        name: cleanName,
        type,
        accountId,
        destAccountId: type === 'transferencia' ? destAccountId : null,
        amount: value,
        transferFee: feeValue ?? 0,
        categoryId: categoryId || null,
        frequency,
        interval: n,
        nextDate,
        endDate: endDate || null,
        note: note.trim(),
      }
      if (editing) {
        await updateRecurringRule(editing.id, { ...input, is_active: isActive })
      } else {
        await createRecurringRule({ userId, ...input })
      }
      setShowForm(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function remove(r: RecurringRule) {
    if (!window.confirm(`¿Borrar la regla "${r.name}"?`)) return
    try {
      await deleteRecurringRule(r.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  async function generate() {
    setGenerating(true)
    setGenResult(null)
    try {
      const currencyByAccount: Record<string, string> = {}
      for (const a of accounts) currencyByAccount[a.id] = a.currency
      const result = await generateDueTransactions(rules, new Date(), {
        createTransaction,
        updateRecurringRule,
        currencyByAccount,
      })
      const parts: string[] = []
      if (result.total > 0) {
        parts.push(
          `Se generaron ${result.total} movimiento${result.total === 1 ? '' : 's'}: ` +
            result.generated.map((g) => `${g.ruleName} (${g.dates.length})`).join(', ') +
            '.',
        )
      } else {
        parts.push('No había movimientos que generar.')
      }
      for (const s of result.skipped) parts.push(`${s.ruleName}: ${s.reason}`)
      setGenResult(parts.join(' '))
      await load()
    } catch (e) {
      setGenResult(e instanceof Error ? e.message : 'No se pudieron generar los movimientos')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Recurrentes</h1>
        <Button onClick={openCreate} disabled={readOnly}>+ Regla</Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          <div className="card">
            <div className="stack">
              <p className="muted" style={{ margin: 0 }}>
                {dueCount === 0
                  ? 'Ninguna regla tiene movimientos pendientes hoy.'
                  : `${dueCount} regla${dueCount === 1 ? '' : 's'} con movimientos pendientes.`}
              </p>
              <Button onClick={() => void generate()} busy={generating} disabled={dueCount === 0 || readOnly}>
                Generar movimientos que tocan
              </Button>
              {genResult && <p className="muted small" style={{ margin: 0 }}>{genResult}</p>}
            </div>
          </div>
          {rules.length === 0 ? (
            <p className="muted">
              Aún no hay reglas recurrentes. Crea la primera: un gasto, ingreso o
              transferencia que se repite cada cierto tiempo.
            </p>
          ) : (
            rules.map((r) => {
              const next = upcomingOccurrences(r, 3)
              return (
                <div key={r.id} className="card">
                  <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
                    <span>
                      <strong>{r.name}</strong>
                      {!r.is_active && <span className="muted small"> · Inactiva</span>}
                      <span className="muted small">
                        {' '}
                        · {TYPE_LABEL[r.type]} ·{' '}
                        <span
                          className={
                            r.type === 'ingreso'
                              ? 'amount-ok'
                              : r.type === 'gasto'
                                ? 'amount-err'
                                : 'amount-transfer'
                          }
                        >
                          {money(Number(r.amount))}
                        </span>{' '}
                        · {freqText(r)}
                      </span>
                    </span>
                    <span className="row-end">
                      <button type="button" className="link" disabled={readOnly} onClick={() => openEdit(r)}>
                        Editar
                      </button>
                      <button type="button" className="link danger" disabled={readOnly} onClick={() => void remove(r)}>
                        Borrar
                      </button>
                    </span>
                  </div>
                  <p className="muted small" style={{ margin: 0 }}>
                    {accountLabel(r.account_id)}
                    {r.type === 'transferencia' && r.dest_account_id
                      ? ` → ${accountLabel(r.dest_account_id)}`
                      : ''}
                    {r.type === 'transferencia' && Number(r.transfer_fee ?? 0) > 0
                      ? ` · comisión ${money(Number(r.transfer_fee))}`
                      : ''}
                    {r.category_id
                      ? ` · ${categoryById.get(r.category_id)?.name ?? ''}`
                      : ''}
                    {r.end_date ? ` · hasta ${fmtDate(r.end_date)}` : ''}
                  </p>
                  <p className="muted small" style={{ margin: 0 }}>
                    Próximas: {next.length > 0 ? next.map(fmtDate).join(', ') : 'sin más ocurrencias'}
                  </p>
                  {r.note && <p className="muted small" style={{ margin: 0 }}>{r.note}</p>}
                </div>
              )
            })
          )}
        </div>
      )}
      {showForm && (
        <Modal title={editing ? 'Editar regla' : 'Nueva regla recurrente'} onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Nombre">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Renta, Sueldo, Ahorro"
                required
              />
            </Field>
            <Field label="Tipo">
              <select value={type} onChange={(e) => setType(e.target.value as TxType)}>
                {(Object.keys(TYPE_LABEL) as TxType[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid-2">
              <Field label="Cuenta">
                <select value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
                  <option value="">Elige una cuenta…</option>
                  {accounts
                    .filter((a) => a.is_active)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {ACCOUNT_TYPE_LABELS[a.type]} ({a.currency})
                      </option>
                    ))}
                </select>
              </Field>
              {type === 'transferencia' && (
                <Field label="Cuenta destino">
                  <select
                    value={destAccountId}
                    onChange={(e) => setDestAccountId(e.target.value)}
                    required
                  >
                    <option value="">Elige una cuenta…</option>
                    {accounts
                      .filter((a) => a.is_active && a.id !== accountId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} · {ACCOUNT_TYPE_LABELS[a.type]} ({a.currency})
                        </option>
                      ))}
                  </select>
                </Field>
              )}
            </div>
            {type === 'transferencia' && (
              <Field label="Comisión $ (opcional)">
                <input
                  inputMode="decimal"
                  value={transferFee}
                  onChange={(e) => setTransferFee(e.target.value)}
                  placeholder="0.00"
                />
              </Field>
            )}
            <div className="grid-2">
              <Field label="Monto $">
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </Field>
              <Field label="Categoría (opcional)">
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Sin categoría</option>
                  {categories
                    .filter((c) => (type === 'ingreso' ? c.kind === 'ingreso' : c.kind === 'gasto'))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.group_name ? ` · ${c.group_name}` : ''}
                      </option>
                    ))}
                </select>
              </Field>
            </div>
            <div className="grid-2">
              <Field label="Frecuencia">
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                >
                  {FREQUENCIES.map((f) => (
                    <option key={f} value={f}>
                      {FREQUENCY_LABEL[f]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Cada (intervalo)" hint="1 = cada periodo; 2 = cada 2 periodos.">
                <input
                  inputMode="numeric"
                  value={interval}
                  onChange={(e) => setInterval(e.target.value)}
                  placeholder="1"
                  required
                />
              </Field>
            </div>
            <div className="grid-2">
              <Field label="Próxima fecha">
                <input
                  type="date"
                  value={nextDate}
                  onChange={(e) => setNextDate(e.target.value)}
                  required
                />
              </Field>
              <Field label="Fecha de fin (opcional)">
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Nota (opcional)">
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            {editing && (
              <Field label="Activa">
                <select value={isActive ? 'si' : 'no'} onChange={(e) => setIsActive(e.target.value === 'si')}>
                  <option value="si">Sí</option>
                  <option value="no">No (pausada)</option>
                </select>
              </Field>
            )}
            {formError && <p className="bad">{formError}</p>}
            <Button type="submit" busy={busy} className="btn-block">
              Guardar
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
