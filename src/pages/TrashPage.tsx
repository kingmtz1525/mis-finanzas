// Papelera (Fase 4): movimientos borrados (borrado suave, deleted_at).
// Restaurar vuelve a poner el movimiento en su sitio; eliminar definitivo
// borra la fila para siempre. Lo borrado no mueve saldos ni totales
// (finance2.ts lo ignora). Con el modo solo lectura activo los botones
// de restaurar y eliminar están deshabilitados.
import { useEffect, useMemo, useState } from 'react'
import { fetchAccounts, fetchDeletedTransactions, purgeTransaction, restoreTransaction } from '../lib/data2'
import { type Account, type Tx, type TxType } from '../lib/finance2'
import { money } from '../lib/money'
import { useReadOnly } from '../lib/readOnly'
import { Button } from '../ui/ui'

const TYPE_LABEL: Record<TxType, string> = {
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  transferencia: 'Transferencia',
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

export default function TrashPage({ userId }: { userId: string }) {
  const readOnly = useReadOnly()
  const [txs, setTxs] = useState<Tx[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [deleted, accs] = await Promise.all([
        fetchDeletedTransactions(userId),
        fetchAccounts(),
      ])
      setTxs(deleted)
      setAccounts(accs)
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

  function concept(t: Tx) {
    return t.note || TYPE_LABEL[t.type]
  }

  async function restore(t: Tx) {
    if (readOnly || busy) return
    setBusy(true)
    setError(null)
    try {
      await restoreTransaction(t.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo restaurar')
    } finally {
      setBusy(false)
    }
  }

  async function purge(t: Tx) {
    if (readOnly || busy) return
    if (
      !window.confirm(
        `¿Eliminar definitivamente "${concept(t)}" (${money(Number(t.amount))})? Esta acción no se puede deshacer.`,
      )
    ) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      await purgeTransaction(t.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo eliminar')
    } finally {
      setBusy(false)
    }
  }

  async function emptyTrash() {
    if (readOnly || busy || txs.length === 0) return
    if (
      !window.confirm(
        `¿Vaciar la papelera? Se eliminarán definitivamente ${txs.length} movimiento${txs.length === 1 ? '' : 's'}. Esta acción no se puede deshacer.`,
      )
    ) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      for (const t of txs) {
        await purgeTransaction(t.id)
      }
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo vaciar la papelera')
      await load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Papelera</h1>
        {txs.length > 0 && (
          <Button variant="danger" onClick={() => void emptyTrash()} disabled={readOnly || busy}>
            Vaciar papelera
          </Button>
        )}
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Los movimientos borrados no cuentan en saldos, totales ni presupuestos.
        Puedes restaurarlos o eliminarlos para siempre.
      </p>
      {readOnly && (
        <p className="muted">
          El modo solo lectura está activo: no se puede restaurar ni eliminar nada.
        </p>
      )}
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="card">
          {txs.length === 0 ? (
            <p className="muted">La papelera está vacía.</p>
          ) : (
            <ul className="list">
              {txs.map((t) => {
                const dest = t.dest_account_id
                  ? accountById.get(t.dest_account_id)
                  : undefined
                return (
                  <li key={t.id} className="list-row tx-row">
                    <span className="tx-icon" aria-hidden="true">
                      {t.type === 'ingreso' ? '+' : t.type === 'gasto' ? '−' : '⇄'}
                    </span>
                    <span>
                      {concept(t)}
                      <span className="muted small">
                        {' '}
                        · {fmtDate(t.occurred_at)} · {accountById.get(t.account_id)?.name ?? ''}
                        {t.type === 'transferencia' && dest ? ` → ${dest.name}` : ''}
                        {t.deleted_at ? ` · Borrado el ${fmtDate(t.deleted_at)}` : ''}
                      </span>
                    </span>
                    <span className="row-end">
                      <strong
                        className={
                          t.type === 'ingreso'
                            ? 'amount-ok'
                            : t.type === 'gasto'
                              ? 'amount-err'
                              : 'amount-transfer'
                        }
                      >
                        {t.type === 'ingreso' ? '+' : t.type === 'gasto' ? '−' : ''}
                        {money(Number(t.amount))}
                      </strong>
                      <button
                        type="button"
                        className="link"
                        disabled={readOnly || busy}
                        onClick={() => void restore(t)}
                      >
                        Restaurar
                      </button>
                      <button
                        type="button"
                        className="link danger"
                        disabled={readOnly || busy}
                        onClick={() => void purge(t)}
                      >
                        Eliminar definitivo
                      </button>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
