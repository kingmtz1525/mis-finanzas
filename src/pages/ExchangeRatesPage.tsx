import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { ExchangeRate } from '../lib/finance2'
import { fetchExchangeRates, upsertExchangeRate } from '../lib/data2'
import { currentRate, currenciesWithRates, latestRateDate } from '../lib/fx'
import { money } from '../lib/money'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const KNOWN_CURRENCIES = ['USD', 'EUR', 'CAD', 'GBP']

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso))


export default function ExchangeRatesPage() {
  const readOnly = useReadOnly()
  const [rates, setRates] = useState<ExchangeRate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [currency, setCurrency] = useState('USD')
  const [currencyOther, setCurrencyOther] = useState('')
  const [rate, setRate] = useState('')
  const [rateDate, setRateDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [source, setSource] = useState('manual')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      setRates(await fetchExchangeRates())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const today = useMemo(() => new Date(), [])
  const currencies = useMemo(() => currenciesWithRates(rates), [rates])
  const byCurrency = useMemo(() => {
    const map = new Map<string, ExchangeRate[]>()
    for (const r of rates) {
      const code = r.currency.toUpperCase()
      const list = map.get(code) ?? []
      list.push(r)
      map.set(code, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => b.rate_date.localeCompare(a.rate_date))
    }
    return map
  }, [rates])

  function openForm(code?: string) {
    setCurrency(code && KNOWN_CURRENCIES.includes(code) ? code : 'USD')
    setCurrencyOther(code && !KNOWN_CURRENCIES.includes(code) ? code : '')
    setRate('')
    setRateDate(new Date().toISOString().slice(0, 10))
    setSource('manual')
    setFormError(null)
    setSaved(null)
    setShowForm(true)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const code = (currency === 'otra' ? currencyOther : currency).trim().toUpperCase()
    if (!/^[A-Z]{3}$/.test(code)) {
      setFormError('La moneda debe ser un código de 3 letras, ej. USD.')
      return
    }
    if (code === 'MXN') {
      setFormError('MXN es la moneda base y siempre vale 1; no necesita tipo de cambio.')
      return
    }
    const value = Number(rate.replace(',', '.'))
    if (!Number.isFinite(value) || value <= 0) {
      setFormError('Escribe un tipo de cambio válido mayor a 0.')
      return
    }
    if (!rateDate) {
      setFormError('Elige la fecha del tipo de cambio.')
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      await upsertExchangeRate({
        currency: code,
        rate: value,
        rateDate,
        source: source.trim() || 'manual',
      })
      setShowForm(false)
      setSaved(`Tipo de cambio guardado: 1 ${code} = ${money(value)} MXN (${fmtDate(rateDate)}).`)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Tipos de cambio</h1>
        <Button onClick={() => openForm()} disabled={readOnly}>+ Tipo de cambio</Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {saved && <p className="muted">{saved}</p>}
      {!loading && !error && (
        <div className="stack">
          <p className="muted small" style={{ margin: 0 }}>
            Los tipos de cambio se capturan a mano: 1 unidad de la moneda en pesos
            mexicanos. La app usa el tipo vigente en la fecha de cada movimiento; si
            no hay uno anterior, usa el más antiguo registrado. MXN siempre vale 1.
          </p>
          {currencies.length === 0 ? (
            <p className="muted">
              Aún no hay tipos de cambio. Captura el primero para convertir cuentas
              y movimientos en otras monedas a pesos.
            </p>
          ) : (
            currencies.map((code) => {
              const list = byCurrency.get(code) ?? []
              const vigente = currentRate(rates, code, today)
              const vigenteFecha = latestRateDate(rates, code)
              return (
                <div key={code} className="card">
                  <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
                    <span>
                      <strong>1 {code}</strong>
                      <span className="muted small">
                        {' '}
                        = {vigente !== null ? money(vigente) : '—'} MXN
                        {vigenteFecha ? ` · vigente desde ${fmtDate(vigenteFecha)}` : ''}
                      </span>
                    </span>
                    <span className="row-end">
                      <button type="button" className="link" disabled={readOnly} onClick={() => openForm(code)}>
                        Capturar
                      </button>
                    </span>
                  </div>
                  <ul className="list">
                    {list.slice(0, 5).map((r) => (
                      <li key={r.id} className="list-row">
                        <span>
                          {fmtDate(r.rate_date)}
                          <span className="muted small">
                            {' '}
                            · {r.source ? `${r.source}` : 'manual'}
                          </span>
                        </span>
                        <strong className="amount">{money(Number(r.rate))}</strong>
                      </li>
                    ))}
                  </ul>
                  {list.length > 5 && (
                    <p className="muted small">
                      + {list.length - 5} registro{list.length - 5 === 1 ? '' : 's'} más.
                    </p>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}
      {showForm && (
        <Modal title="Capturar tipo de cambio" onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Moneda">
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {KNOWN_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="otra">Otra…</option>
              </select>
            </Field>
            {currency === 'otra' && (
              <Field label="Código de moneda (3 letras)">
                <input
                  value={currencyOther}
                  onChange={(e) => setCurrencyOther(e.target.value.toUpperCase())}
                  placeholder="Ej. BRL"
                  maxLength={3}
                  required
                />
              </Field>
            )}
            <Field label="Pesos MXN por 1 unidad" hint="Ej. si 1 USD = $17.50 MXN, escribe 17.50.">
              <input
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <Field label="Fecha">
              <input
                type="date"
                value={rateDate}
                onChange={(e) => setRateDate(e.target.value)}
                required
              />
            </Field>
            <Field label="Fuente" hint="De dónde sacaste el tipo (opcional).">
              <input
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="manual"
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
