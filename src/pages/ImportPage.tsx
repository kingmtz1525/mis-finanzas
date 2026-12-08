import { useEffect, useMemo, useState } from 'react'
import {
  csvRowsToCandidates,
  detectMapping,
  parseCsv,
  parseQif,
  validateCandidates,
  IMPORT_FIELD_LABELS,
  MAPPABLE_FIELDS,
  type ImportCandidate,
  type ImportField,
  type ValidatedRow,
} from '../lib/import'
import {
  createCategory,
  createTransaction,
  fetchAccounts,
  fetchCategories,
  fetchPayees,
  fetchTransactions,
  findOrCreatePayee,
} from '../lib/data2'
import { createImportBatch, fetchImportBatches, type ImportBatch } from '../lib/importData'
import type { Account, Category, Payee, Tx } from '../lib/finance2'
import { money } from '../lib/money'
import { Button, Field } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

const PREVIEW_ROWS = 8

const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso))

const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))

/** Lee el archivo como UTF-8 y, si no lo es, como Windows-1252 (típico de bancos). */
async function readTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('windows-1252').decode(buf)
  }
}

interface ImportSummary {
  imported: number
  skippedDuplicates: number
  errors: number
  errorMessages: string[]
  batchSaved: boolean
}

export default function ImportPage({ userId }: { userId: string }) {
  const readOnly = useReadOnly()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [payees, setPayees] = useState<Payee[]>([])
  const [existing, setExisting] = useState<Tx[]>([])
  const [history, setHistory] = useState<ImportBatch[]>([])
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Archivo cargado.
  const [fileName, setFileName] = useState('')
  const [kind, setKind] = useState<'csv' | 'qif' | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [rawRows, setRawRows] = useState<string[][]>([])
  const [mapping, setMapping] = useState<ImportField[]>([])
  const [qifCandidates, setQifCandidates] = useState<ImportCandidate[]>([])
  const [defaultAccountId, setDefaultAccountId] = useState('')
  const [omitDuplicates, setOmitDuplicates] = useState(true)
  const [importing, setImporting] = useState(false)
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const [fileKey, setFileKey] = useState(0)

  async function loadHistory() {
    try {
      setHistory(await fetchImportBatches(userId))
      setHistoryError(null)
    } catch {
      // La tabla finance_import_batches aún no existe hasta aplicar la 0003.
      setHistoryError(
        'El historial aún no está disponible: aplica la migración 0003_import_batches.sql en Supabase.',
      )
    }
  }

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [accs, cats, pays, txs] = await Promise.all([
        fetchAccounts(),
        fetchCategories(userId),
        fetchPayees(userId),
        fetchTransactions(),
      ])
      setAccounts(accs)
      setCategories(cats)
      setPayees(pays)
      setExisting(txs)
      await loadHistory()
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

  const candidates = useMemo<ImportCandidate[]>(() => {
    if (kind === 'qif') return qifCandidates
    if (kind === 'csv') return csvRowsToCandidates(rawRows, mapping)
    return []
  }, [kind, qifCandidates, rawRows, mapping])

  const validated = useMemo<ValidatedRow[]>(() => {
    if (candidates.length === 0) return []
    return validateCandidates(candidates, {
      accounts,
      categories,
      payees,
      existing,
      createMissingCategories: true,
      defaultAccountId: kind === 'qif' ? defaultAccountId || undefined : undefined,
      dateOrder: kind === 'qif' ? 'mdy' : 'dmy',
    })
  }, [candidates, accounts, categories, payees, existing, kind, defaultAccountId])

  const validRows = useMemo(
    () => validated.filter((v) => v.errors.length === 0 && v.parsed),
    [validated],
  )
  const errorRows = useMemo(
    () => validated.filter((v) => v.errors.length > 0),
    [validated],
  )
  const duplicateRows = useMemo(
    () => validated.filter((v) => v.errors.length === 0 && v.isDuplicate),
    [validated],
  )
  const toImport = useMemo(
    () => validRows.filter((v) => !v.isDuplicate || !omitDuplicates),
    [validRows, omitDuplicates],
  )

  async function onFile(file: File | undefined) {
    if (!file) return
    setError(null)
    setSummary(null)
    setFileName(file.name)
    try {
      const text = await readTextFile(file)
      if (/\.qif$/i.test(file.name)) {
        setKind('qif')
        setHeaders([])
        setRawRows([])
        setMapping([])
        setQifCandidates(parseQif(text))
        setDefaultAccountId(accounts[0]?.id ?? '')
      } else {
        const { headers: h, rows } = parseCsv(text)
        setKind('csv')
        setHeaders(h)
        setRawRows(rows)
        setMapping(detectMapping(h))
        setQifCandidates([])
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo')
    }
  }

  function clearFile() {
    setFileName('')
    setKind(null)
    setHeaders([])
    setRawRows([])
    setMapping([])
    setQifCandidates([])
    setSummary(null)
    setFileKey((k) => k + 1)
  }

  async function doImport() {
    if (toImport.length === 0) return
    setImporting(true)
    setError(null)
    let imported = 0
    let skipped = 0
    let errors = 0
    const errorMessages: string[] = []
    // Copia local de categorías para reutilizar las que se crean en este lote.
    const cats = categories.slice()
    try {
      for (const row of validated) {
        if (row.errors.length > 0 || !row.parsed) {
          errors++
          continue
        }
        if (row.isDuplicate && omitDuplicates) {
          skipped++
          continue
        }
        const p = row.parsed
        try {
          let categoryId: string | null = null
          if (p.type !== 'transferencia' && p.categoryName) {
            const kindCat = p.type === 'gasto' ? 'gasto' : 'ingreso'
            let found = cats.find(
              (c) => c.kind === kindCat && norm(c.name) === norm(p.categoryName),
            )
            if (!found) {
              found = await createCategory({
                userId,
                name: p.categoryName,
                groupName: 'Importado',
                kind: kindCat,
              })
              cats.push(found)
            }
            categoryId = found.id
          }
          const payee = p.payeeName ? await findOrCreatePayee(userId, p.payeeName) : null
          await createTransaction({
            userId,
            type: p.type,
            accountId: p.accountId,
            destAccountId: p.destAccountId,
            amount: p.amount,
            occurredAt: p.occurredAt,
            categoryId,
            note: p.note,
            payeeId: payee?.id ?? null,
            status: 'confirmado',
          })
          imported++
        } catch (e) {
          errors++
          errorMessages.push(
            `Fila ${row.candidate.rowNumber}: ${e instanceof Error ? e.message : 'No se pudo importar'}`,
          )
        }
      }
      setCategories(cats)
      setPayees(await fetchPayees(userId))
      setExisting(await fetchTransactions())
      let batchSaved = true
      try {
        await createImportBatch(userId, {
          filename: fileName,
          rowsTotal: validated.length,
          importedCount: imported,
          skippedDuplicates: skipped,
          errorsCount: errors,
        })
      } catch {
        batchSaved = false
      }
      setSummary({ imported, skippedDuplicates: skipped, errors, errorMessages, batchSaved })
      await loadHistory()
      clearFile()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo importar')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Importar</h1>
      </div>
      <p className="muted">
        Importa tus movimientos desde un archivo CSV de tu banco o un archivo QIF. La
        cuenta debe existir en la app; la categoría y el beneficiario se crean si no
        existen. Las transferencias entre tus cuentas nunca cuentan como gasto.
      </p>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}

      {!loading && !error && (
        <div className="stack">
          <div className="card">
            <div className="stack">
              <Field
                label="Archivo CSV o QIF"
                hint="CSV con encabezados (fecha, monto, descripción, categoría, cuenta…) o QIF de Quicken."
              >
                <input
                  key={fileKey}
                  type="file"
                  accept=".csv,.qif,text/csv"
                  onChange={(e) => void onFile(e.target.files?.[0])}
                />
              </Field>
              {fileName && (
                <p className="muted small">
                  {fileName} · {validated.length} filas
                  {kind === 'csv' && ` · ${headers.length} columnas`}
                  {kind === 'qif' && ' · formato QIF'}
                </p>
              )}
              {kind === 'qif' && (
                <Field
                  label="Cuenta por defecto"
                  hint="Las filas QIF sin cuenta (sin línea L) usan esta cuenta."
                >
                  <select
                    value={defaultAccountId}
                    onChange={(e) => setDefaultAccountId(e.target.value)}
                  >
                    <option value="">Elige una cuenta…</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
          </div>

          {kind === 'csv' && headers.length > 0 && (
            <div className="card">
              <h2 className="section-title">Vista previa y mapeo de columnas</h2>
              <p className="muted small">
                Revisa qué columna es cada dato; cambia el mapeo si algo no coincide.
              </p>
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      {headers.map((h, i) => (
                        <th key={i} style={{ minWidth: 130 }}>
                          <select
                            value={mapping[i] ?? 'ignorar'}
                            onChange={(e) => {
                              const next = mapping.slice()
                              next[i] = e.target.value as ImportField
                              setMapping(next)
                            }}
                            aria-label={`Columna ${h}`}
                          >
                            {MAPPABLE_FIELDS.map((f) => (
                              <option key={f} value={f}>
                                {IMPORT_FIELD_LABELS[f]}
                              </option>
                            ))}
                          </select>
                          <div className="muted small">{h}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rawRows.slice(0, PREVIEW_ROWS).map((row, i) => (
                      <tr key={i}>
                        {headers.map((_, j) => (
                          <td key={j} className="small">
                            {row[j] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rawRows.length > PREVIEW_ROWS && (
                <p className="muted small">
                  Mostrando las primeras {PREVIEW_ROWS} de {rawRows.length} filas.
                </p>
              )}
            </div>
          )}

          {kind === 'qif' && candidates.length > 0 && (
            <div className="card">
              <h2 className="section-title">Vista previa (QIF)</h2>
              <ul className="list">
                {candidates.slice(0, PREVIEW_ROWS).map((c) => (
                  <li key={c.rowNumber} className="list-row">
                    <span className="small">
                      {c.fecha} · {c.beneficiario || c.descripcion || 'Sin descripción'}
                      <span className="muted"> · {c.categoria || 'Sin categoría'}</span>
                    </span>
                    <strong className="amount">{money(parseFloat(c.monto) || 0)}</strong>
                  </li>
                ))}
              </ul>
              {candidates.length > PREVIEW_ROWS && (
                <p className="muted small">
                  Mostrando los primeros {PREVIEW_ROWS} de {candidates.length} registros.
                </p>
              )}
            </div>
          )}

          {validated.length > 0 && (
            <div className="card">
              <div className="stack">
                <div className="kv">
                  <span>Filas listas para importar</span>
                  <strong>{toImport.length}</strong>
                </div>
                <div className="kv">
                  <span>Filas con errores</span>
                  <strong className={errorRows.length > 0 ? 'amount-err' : 'amount'}>
                    {errorRows.length}
                  </strong>
                </div>
                <div className="kv">
                  <span>Posibles duplicados</span>
                  <strong>{duplicateRows.length}</strong>
                </div>
                {duplicateRows.length > 0 && (
                  <label className="field">
                    <span className="field-label">
                      <input
                        type="checkbox"
                        checked={omitDuplicates}
                        onChange={(e) => setOmitDuplicates(e.target.checked)}
                      />{' '}
                      Omitir posibles duplicados
                    </span>
                    <span className="field-hint">
                      Un duplicado es un movimiento con el mismo día, mismo monto y misma
                      cuenta que uno que ya tienes (se comparan tus últimos 1,000
                      movimientos).
                    </span>
                  </label>
                )}
                {errorRows.length > 0 && (
                  <div>
                    <h2 className="section-title">Errores por fila</h2>
                    <ul className="list">
                      {errorRows.map((v) => (
                        <li key={v.candidate.rowNumber} className="list-row">
                          <span className="small">
                            Fila {v.candidate.rowNumber}: {v.errors.join(' · ')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {duplicateRows.length > 0 && (
                  <div>
                    <h2 className="section-title">Posibles duplicados</h2>
                    <ul className="list">
                      {duplicateRows.map((v) => (
                        <li key={v.candidate.rowNumber} className="list-row">
                          <span className="small">
                            Fila {v.candidate.rowNumber}:{' '}
                            {v.parsed ? fmtDate(v.parsed.occurredAt) : ''} ·{' '}
                            {v.parsed ? money(v.parsed.amount) : ''} ·{' '}
                            {accounts.find((a) => a.id === v.parsed?.accountId)?.name ?? ''}
                          </span>
                          <span className="tag">
                            {omitDuplicates ? 'Se omite' : 'Se importa'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <Button className="btn-block" onClick={() => void doImport()} disabled={toImport.length === 0 || readOnly} busy={importing}>
                  Importar {toImport.length} movimiento{toImport.length === 1 ? '' : 's'}
                </Button>
                <Button variant="ghost" onClick={clearFile}>
                  Elegir otro archivo
                </Button>
              </div>
            </div>
          )}

          {summary && (
            <div className="card">
              <h2 className="section-title">Resumen de la importación</h2>
              <div className="kv">
                <span>Importados</span>
                <strong className="amount-ok">{summary.imported}</strong>
              </div>
              <div className="kv">
                <span>Omitidos por duplicado</span>
                <strong>{summary.skippedDuplicates}</strong>
              </div>
              <div className="kv">
                <span>Errores</span>
                <strong className={summary.errors > 0 ? 'amount-err' : 'amount'}>
                  {summary.errors}
                </strong>
              </div>
              {!summary.batchSaved && (
                <p className="bad small">
                  Los movimientos se importaron, pero el lote no quedó en el historial
                  (aplica la migración 0003).
                </p>
              )}
              {summary.errorMessages.length > 0 && (
                <ul className="list">
                  {summary.errorMessages.slice(0, 10).map((m, i) => (
                    <li key={i} className="list-row">
                      <span className="small bad">{m}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="card">
            <h2 className="section-title">Historial de importaciones</h2>
            {historyError && <p className="bad small">{historyError}</p>}
            {!historyError && history.length === 0 && (
              <p className="muted">Aún no hay importaciones.</p>
            )}
            {history.length > 0 && (
              <ul className="list">
                {history.map((b) => (
                  <li key={b.id} className="list-row">
                    <span>
                      {b.filename}
                      <span className="muted small"> · {fmtDateTime(b.imported_at)}</span>
                    </span>
                    <span className="row-end small">
                      <span>
                        {b.imported_count} importados · {b.skipped_duplicates} duplicados ·{' '}
                        {b.errors_count} errores
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
