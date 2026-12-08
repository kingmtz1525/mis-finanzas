import { useEffect, useState, type FormEvent } from 'react'
import { monthLabel, type EntryKind, type ManualEntry, type Scope } from '../lib/finance'
import {
  addManualEntry,
  deleteManualEntry,
  fetchManualEntries,
  fetchPosTotals,
} from '../lib/data'
import { money, parseMoney } from '../lib/money'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const SCOPE_LABEL: Record<Scope, string> = { personal: 'Personal', negocio: 'Negocio' }

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso))


export default function EntriesPage({ userId, kind }: { userId: string; kind: EntryKind }) {
  const readOnly = useReadOnly()
  const title = kind === 'ingreso' ? 'Ingresos' : 'Egresos'
  const [entries, setEntries] = useState<ManualEntry[]>([])
  const [posRows, setPosRows] = useState<{ id: string; label: string; total: number; date: string }[]>([])
  const [scope, setScope] = useState<'todo' | Scope>('todo')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [note, setNote] = useState('')
  const [entryScope, setEntryScope] = useState<Scope>('personal')
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [manual, pos] = await Promise.all([fetchManualEntries(userId), fetchPosTotals()])
      setEntries(manual.filter((e) => e.kind === kind))
      setPosRows(
        kind === 'ingreso'
          ? pos.salesMonthRows.map((r) => ({
              id: r.id,
              label: 'Venta del POS',
              total: r.total,
              date: r.created_at.slice(0, 10),
            }))
          : pos.purchasesMonthRows.map((r) => ({
              id: r.id,
              label: 'Compra del POS',
              total: r.total,
              date: r.purchase_date,
            })),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, kind])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseMoney(amount)
    if (value === null || value <= 0) {
      setFormError('Escribe un monto válido mayor a 0.')
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      await addManualEntry({
        userId,
        scope: entryScope,
        kind,
        amount: value,
        category: category.trim(),
        note: note.trim(),
        entryDate,
      })
      setShowForm(false)
      setAmount('')
      setCategory('')
      setNote('')
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    if (!window.confirm('¿Borrar este registro manual?')) return
    await deleteManualEntry(id)
    await load()
  }

  const visible = scope === 'todo' ? entries : entries.filter((e) => e.scope === scope)
  const totalManual = visible.reduce((s, e) => s + Number(e.amount), 0)

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{title}</h1>
        <Button onClick={() => setShowForm(true)} disabled={readOnly}>+ Registrar</Button>
      </div>
      <div className="chips">
        {(['todo', 'personal', 'negocio'] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={`chip ${scope === s ? 'active' : ''}`}
            onClick={() => setScope(s)}
          >
            {s === 'todo' ? 'Todo' : SCOPE_LABEL[s]}
          </button>
        ))}
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          <div className="card">
            <h2>Automático del POS · {monthLabel()}</h2>
            {posRows.length === 0 ? (
              <p className="muted">Sin {kind === 'ingreso' ? 'ventas' : 'compras'} del POS este mes.</p>
            ) : (
              <ul className="list">
                {posRows.map((r) => (
                  <li key={r.id} className="list-row">
                    <span>
                      {r.label} <span className="tag">POS · Automático</span>
                      <span className="muted small"> · {fmtDate(r.date)}</span>
                    </span>
                    <strong className={kind === 'ingreso' ? 'amount-ok' : 'amount-err'}>
                      {money(r.total)}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <h2>Registrados a mano</h2>
            {visible.length === 0 ? (
              <p className="muted">Aún no hay {title.toLowerCase()} manuales.</p>
            ) : (
              <ul className="list">
                {visible.map((e) => (
                  <li key={e.id} className="list-row">
                    <span>
                      {e.category || (kind === 'ingreso' ? 'Ingreso' : 'Egreso')}
                      <span className="muted small">
                        {' '}
                        · {SCOPE_LABEL[e.scope]} · {fmtDate(e.entry_date)}
                        {e.note ? ` · ${e.note}` : ''}
                      </span>
                    </span>
                    <span className="row-end">
                      <strong className={kind === 'ingreso' ? 'amount-ok' : 'amount-err'}>
                        {money(Number(e.amount))}
                      </strong>
                      <button type="button" className="link danger" disabled={readOnly} onClick={() => void remove(e.id)}>
                        Borrar
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted">
              Total manual: <strong className="amount">{money(totalManual)}</strong>
            </p>
          </div>
        </div>
      )}
      {showForm && (
        <Modal title={`Registrar ${kind}`} onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Monto $">
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <Field label="Ámbito">
              <div className="chips">
                {(['personal', 'negocio'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`chip ${entryScope === s ? 'active' : ''}`}
                    onClick={() => setEntryScope(s)}
                  >
                    {SCOPE_LABEL[s]}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Categoría">
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Ej. Venta, Sueldo, Renta, Comida"
                maxLength={60}
              />
            </Field>
            <Field label="Fecha">
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Nota (opcional)">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Detalle corto"
                maxLength={200}
              />
            </Field>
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
