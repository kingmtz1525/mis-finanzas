import { useEffect, useState, type FormEvent } from 'react'
import { isSettled, pending, type Debt, type DebtDirection } from '../lib/finance'
import { addDebt, addDebtPayment, fetchDebts } from '../lib/data'
import { money, parseMoney } from '../lib/money'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso))

export default function DebtsPage({
  userId,
  direction,
}: {
  userId: string
  direction: DebtDirection
}) {
  const readOnly = useReadOnly()
  const title = direction === 'por_pagar' ? 'Deudas por pagar' : 'Deudas por cobrar'
  const [debts, setDebts] = useState<Debt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [person, setPerson] = useState('')
  const [total, setTotal] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [paying, setPaying] = useState<Debt | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payNote, setPayNote] = useState('')
  const [payBusy, setPayBusy] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      setDebts(await fetchDebts(userId, direction))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, direction])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = parseMoney(total)
    if (!person.trim()) {
      setFormError('Escribe a quién se le debe o quién debe.')
      return
    }
    if (value === null || value <= 0) {
      setFormError('Escribe un monto válido mayor a 0.')
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      await addDebt({
        userId,
        direction,
        person: person.trim(),
        total: value,
        dueDate: dueDate || null,
        note: note.trim(),
      })
      setShowForm(false)
      setPerson('')
      setTotal('')
      setDueDate('')
      setNote('')
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function submitPay(e: FormEvent) {
    e.preventDefault()
    if (!paying) return
    const value = parseMoney(payAmount)
    const left = pending(paying.total, paying.paid)
    if (value === null || value <= 0) {
      setPayError('Escribe un monto válido mayor a 0.')
      return
    }
    if (value > left) {
      setPayError(`El abono no puede pasar de ${money(left)}.`)
      return
    }
    setPayError(null)
    setPayBusy(true)
    try {
      await addDebtPayment(paying.id, value, payNote.trim())
      setPaying(null)
      setPayAmount('')
      setPayNote('')
      await load()
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'No se pudo guardar el abono')
    } finally {
      setPayBusy(false)
    }
  }

  // Restante en vivo mientras se captura el abono (solo si el monto es válido).
  function remainingAfterLine() {
    if (!paying) return null
    const value = parseMoney(payAmount)
    const left = pending(paying.total, paying.paid)
    if (value === null || value <= 0 || value > left) return null
    const after = pending(paying.total, paying.paid + value)
    const pct =
      Number(paying.total) > 0 ? Math.round((after / Number(paying.total)) * 100) : 0
    return (
      <p className="muted small" style={{ margin: 0 }}>
        Después de este abono quedarán <strong>{money(after)}</strong> ({pct}% del total).
      </p>
    )
  }

  const totalPending = debts.reduce((s, d) => s + pending(d.total, d.paid), 0)

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{title}</h1>
        <Button onClick={() => setShowForm(true)} disabled={readOnly}>+ Registrar</Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          <div className="card">
            <span className="muted">Pendiente por {direction === 'por_pagar' ? 'pagar' : 'cobrar'}</span>
            <strong
              className={`amount-hero ${direction === 'por_pagar' ? 'amount-err' : 'amount-ok'}`}
            >
              {money(totalPending)}
            </strong>
          </div>
          {debts.length === 0 ? (
            <p className="muted">Aún no hay deudas registradas.</p>
          ) : (
            <ul className="list card-list">
              {debts.map((d) => {
                const left = pending(d.total, d.paid)
                const settled = isSettled(d.total, d.paid)
                const totalNum = Number(d.total)
                const paidPct =
                  totalNum > 0
                    ? Math.min(100, Math.max(0, Math.round((Number(d.paid) / totalNum) * 100)))
                    : 0
                const leftPct = 100 - paidPct
                return (
                  <li key={d.id} className="card">
                    <div className="tx-row" style={{ borderBottom: 'none', padding: 0 }}>
                      <span className="tx-icon" aria-hidden="true">
                        {d.person.charAt(0).toUpperCase()}
                      </span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <strong>{d.person}</strong>
                        <span className="muted small">
                          {' · '}Total {money(Number(d.total))} · Abonado{' '}
                          {money(Number(d.paid))}
                          {d.due_date ? ` · Vence ${fmtDate(d.due_date)}` : ''}
                          {d.note ? ` · ${d.note}` : ''}
                        </span>
                      </span>
                      <span className="row-end" style={{ marginLeft: 'auto' }}>
                        {settled ? (
                          <span className="tag tag-ok">Saldada</span>
                        ) : (
                          <span className="tag">Pendiente {money(left)}</span>
                        )}
                        {!settled && (
                          <Button variant="ghost" disabled={readOnly} onClick={() => setPaying(d)}>
                            Abonar
                          </Button>
                        )}
                      </span>
                    </div>
                    <div className="bar-track" style={{ marginTop: 12 }}>
                      <div className="bar-fill bar-fill-accent" style={{ width: `${paidPct}%` }} />
                    </div>
                    <p className="muted small" style={{ margin: '6px 0 0' }}>
                      {settled
                        ? 'Pagado 100% · Saldada'
                        : `Pagado ${paidPct}% · Queda ${leftPct}% (${money(left)})`}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
      {showForm && (
        <Modal title={`Registrar deuda ${direction === 'por_pagar' ? 'por pagar' : 'por cobrar'}`} onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label={direction === 'por_pagar' ? '¿A quién se le debe?' : '¿Quién debe?'}>
              <input
                value={person}
                onChange={(e) => setPerson(e.target.value)}
                placeholder="Nombre de la persona"
                maxLength={80}
                required
              />
            </Field>
            <Field label="Monto total $">
              <input
                inputMode="decimal"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <Field label="Fecha límite (opcional)">
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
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
      {paying && (
        <Modal title={`Abonar a ${paying.person}`} onClose={() => setPaying(null)}>
          <form className="stack" onSubmit={submitPay}>
            <p className="muted">
              Pendiente: <strong>{money(pending(paying.total, paying.paid))}</strong> de{' '}
              {money(Number(paying.total))}.
            </p>
            <Field label="Monto del abono $">
              <input
                inputMode="decimal"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            {remainingAfterLine()}
            <Field label="Nota (opcional)">
              <input
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Detalle corto"
                maxLength={200}
              />
            </Field>
            {payError && <p className="bad">{payError}</p>}
            <Button type="submit" busy={payBusy} className="btn-block">
              Guardar abono
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
