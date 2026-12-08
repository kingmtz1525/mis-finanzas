// Página "Viajes" (modo viaje, MIS FINANZAS Fase 4).
//
// Lista de viajes con gastado vs presupuesto, crear/editar/desactivar/
// borrar, y detalle de un viaje con sus movimientos y totales. Los
// movimientos se leen con fetchTransactions() de data2.ts (sin userId:
// devuelve los movimientos visibles) y se filtran en cliente por trip_id.
// Para asignar un movimiento a un viaje se edita en Movimientos (el campo
// es tripId de createTransaction/updateTransaction); esta página solo
// muestra los ya asignados.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { fetchExchangeRates, fetchTransactions } from '../lib/data2'
import type { ExchangeRate, Tx } from '../lib/finance2'
import { parseMoney } from '../lib/money'
import {
  createTrip,
  deactivateTrip,
  deleteTrip,
  fetchTrips,
  moneyIn,
  reactivateTrip,
  tripTotals,
  updateTrip,
  type Trip,
} from '../lib/trips'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const TYPE_LABEL: Record<Tx['type'], string> = {
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  transferencia: 'Transferencia',
}

function fmtDate(iso: string): string {
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso))
}

export default function TripsPage({ userId }: { userId: string }) {
  const readOnly = useReadOnly()
  const [trips, setTrips] = useState<Trip[]>([])
  const [txs, setTxs] = useState<Tx[]>([])
  const [rates, setRates] = useState<ExchangeRate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Trip | null>(null)
  const [name, setName] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [currency, setCurrency] = useState('MXN')
  const [budget, setBudget] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [ts, allTxs, rs] = await Promise.all([
        fetchTrips(userId),
        fetchTransactions(),
        fetchExchangeRates(),
      ])
      setTrips(ts)
      setTxs(allTxs)
      setRates(rs)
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

  const totalsByTrip = useMemo(() => {
    const map = new Map<string, ReturnType<typeof tripTotals>>()
    for (const t of trips) map.set(t.id, tripTotals(t, txs, rates))
    return map
  }, [trips, txs, rates])

  const active = trips.filter((t) => t.is_active)
  const inactive = trips.filter((t) => !t.is_active)
  const selected = trips.find((t) => t.id === selectedId) ?? null
  const selectedTotals = selected ? totalsByTrip.get(selected.id) : undefined
  const selectedTxs = useMemo(
    () =>
      selected
        ? txs
            .filter((x) => x.trip_id === selected.id && !x.deleted_at)
            .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
        : [],
    [selected, txs],
  )

  function openCreate() {
    setEditing(null)
    setName('')
    setStartDate('')
    setEndDate('')
    setCurrency('MXN')
    setBudget('')
    setNote('')
    setFormError(null)
    setShowForm(true)
  }

  function openEdit(t: Trip) {
    setEditing(t)
    setName(t.name)
    setStartDate(t.start_date)
    setEndDate(t.end_date ?? '')
    setCurrency(t.currency)
    setBudget(String(Number(t.budget_amount)))
    setNote(t.note)
    setFormError(null)
    setShowForm(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const budgetAmount = parseMoney(budget)
    if (budgetAmount === null) {
      setFormError('Escribe un presupuesto válido (0 o más).')
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      const input = {
        name: name.trim(),
        startDate,
        endDate: endDate === '' ? null : endDate,
        currency: currency.trim().toUpperCase(),
        budgetAmount,
        note: note.trim(),
      }
      if (editing) await updateTrip(editing.id, input)
      else await createTrip({ userId, ...input })
      setShowForm(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  async function toggleActive(t: Trip) {
    try {
      if (t.is_active) await deactivateTrip(t.id)
      else await reactivateTrip(t.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar')
    }
  }

  async function remove(t: Trip) {
    if (
      !window.confirm(
        `¿Borrar el viaje "${t.name}"? Sus movimientos no se borran: quedan sin viaje.`,
      )
    ) {
      return
    }
    try {
      if (selectedId === t.id) setSelectedId(null)
      await deleteTrip(t.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  function tripCard(t: Trip) {
    const totals = totalsByTrip.get(t.id)
    const pct = totals ? Math.min(100, totals.percent) : 0
    return (
      <div key={t.id} className="card">
        <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
          <span>
            <strong>{t.name}</strong>
            <span className="muted small">
              {' '}
              · {fmtDate(t.start_date)}
              {t.end_date ? ` al ${fmtDate(t.end_date)}` : ''} · {t.currency}
            </span>
            {!t.is_active && (
              <span className="tag" style={{ marginLeft: 8 }}>
                Inactivo
              </span>
            )}
          </span>
          <span className="row-end">
            <button type="button" className="link" disabled={readOnly} onClick={() => setSelectedId(t.id)}>
              Ver detalle
            </button>
            <button type="button" className="link" onClick={() => openEdit(t)}>
              Editar
            </button>
            <button type="button" className="link" disabled={readOnly} onClick={() => void toggleActive(t)}>
              {t.is_active ? 'Desactivar' : 'Reactivar'}
            </button>
            <button type="button" className="link danger" disabled={readOnly} onClick={() => void remove(t)}>
              Borrar
            </button>
          </span>
        </div>
        {totals && (
          <>
            <div className="bar-track">
              <div
                className={`bar-fill ${totals.percent >= 100 ? 'bar-fill-err' : totals.percent >= 80 ? 'bar-fill-warn' : 'bar-fill-ok'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Gastado {moneyIn(totals.spent, t.currency)} de{' '}
              {moneyIn(Number(t.budget_amount), t.currency)} ({totals.percent}%)
              {totals.spentMxn !== null && t.currency !== 'MXN' && (
                <> · {moneyIn(totals.spentMxn, 'MXN')} en pesos</>
              )}
              {totals.missingRate && (
                <> · falta tipo de cambio para algunos movimientos</>
              )}
              {totals.income > 0 && (
                <> · Ingresos {moneyIn(totals.income, t.currency)}</>
              )}
            </p>
          </>
        )}
        {t.note && <p className="muted small" style={{ margin: 0 }}>{t.note}</p>}
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Viajes</h1>
        <Button onClick={openCreate} disabled={readOnly}>+ Viaje</Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          {trips.length === 0 ? (
            <p className="muted">
              Aún no hay viajes. Crea uno con sus fechas, su moneda y su
              presupuesto: después asigna movimientos al viaje desde
              Movimientos y aquí verás cuánto llevas gastado.
            </p>
          ) : (
            <>
              {active.map(tripCard)}
              {inactive.length > 0 && (
                <>
                  <h2 className="section-title">Inactivos</h2>
                  {inactive.map(tripCard)}
                </>
              )}
            </>
          )}

          {selected && selectedTotals && (
            <div className="card">
              <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
                <h2 style={{ margin: 0 }}>{selected.name}</h2>
                <button
                  type="button"
                  className="link"
                  onClick={() => setSelectedId(null)}
                >
                  Cerrar detalle
                </button>
              </div>
              <p className="muted small">
                {fmtDate(selected.start_date)}
                {selected.end_date ? ` al ${fmtDate(selected.end_date)}` : ''} ·{' '}
                {selected.currency} · Presupuesto{' '}
                {moneyIn(Number(selected.budget_amount), selected.currency)}
              </p>
              <div className="kv">
                <span>Gastado</span>
                <strong>{moneyIn(selectedTotals.spent, selected.currency)}</strong>
              </div>
              <div className="kv">
                <span>Ingresos del viaje</span>
                <strong>{moneyIn(selectedTotals.income, selected.currency)}</strong>
              </div>
              <div className="kv">
                <span>Restante</span>
                <strong>{moneyIn(selectedTotals.remaining, selected.currency)}</strong>
              </div>
              <div className="kv">
                <span>Presupuesto consumido</span>
                <strong>{selectedTotals.percent}%</strong>
              </div>
              {selected.currency !== 'MXN' && (
                <p className="muted small">
                  Equivalente en pesos:{' '}
                  {selectedTotals.spentMxn !== null
                    ? `gastado ${moneyIn(selectedTotals.spentMxn, 'MXN')}`
                    : 'sin tipo de cambio para convertir a MXN'}
                  {selectedTotals.incomeMxn !== null
                    ? ` · ingresos ${moneyIn(selectedTotals.incomeMxn, 'MXN')}`
                    : ''}
                </p>
              )}
              {selectedTotals.missingRate && (
                <p className="bad small">
                  Algunos movimientos no tienen tipo de cambio registrado y no
                  entraron en los totales. Regístralo en Tipos de cambio.
                </p>
              )}
              <h3 className="section-title">Movimientos del viaje ({selectedTotals.txCount})</h3>
              {selectedTxs.length === 0 ? (
                <p className="muted">
                  Este viaje aún no tiene movimientos. Para asignar uno, edítalo
                  en Movimientos y elige este viaje.
                </p>
              ) : (
                <ul className="list">
                  {selectedTxs.map((x) => (
                    <li key={x.id} className="list-row">
                      <span>
                        {TYPE_LABEL[x.type]}
                        {x.note ? ` · ${x.note}` : ''}
                        <span className="muted small">
                          {' '}
                          · {fmtDate(x.occurred_at)}
                          {x.status === 'pendiente' ? ' · pendiente (no cuenta)' : ''}
                        </span>
                      </span>
                      <strong
                        className={
                          x.type === 'ingreso'
                            ? 'amount-ok'
                            : x.type === 'gasto'
                              ? 'amount-err'
                              : 'amount'
                        }
                      >
                        {x.type === 'transferencia'
                          ? x.transfer_fee > 0
                            ? `Comisión ${moneyIn(Number(x.transfer_fee), x.currency)}`
                            : 'Sin comisión'
                          : `${x.type === 'ingreso' ? '+' : '−'}${moneyIn(Number(x.amount), x.currency)}`}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
      {showForm && (
        <Modal title={editing ? 'Editar viaje' : 'Nuevo viaje'} onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Nombre">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Playa, CDMX…"
                maxLength={80}
                required
              />
            </Field>
            <Field label="Fecha de inicio">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Fecha de fin (opcional)">
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
            <Field label="Moneda" hint="Código de 3 letras: MXN, USD, EUR…">
              <input
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
                placeholder="MXN"
                required
              />
            </Field>
            <Field label="Presupuesto">
              <input
                inputMode="decimal"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <Field label="Nota (opcional)">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                placeholder="Qué incluye el viaje…"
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
