import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  accountBalances,
  creditCardUsage,
  installmentRemaining,
  isLiability,
  nextClosingDate,
  nextDueDate,
  type CreditCard,
  type Installment,
} from '../lib/finance2'
import {
  createCreditCard,
  createTransaction,
  deleteCreditCard,
  fetchAccounts,
  fetchCreditCards,
  fetchInstallments,
  fetchTransactions,
  updateInstallmentMonthsPaid,
} from '../lib/data2'
import { money, parseMoney } from '../lib/money'
import { Button, Field, Modal } from '../ui/ui'
import { useReadOnly } from '../lib/readOnly'

const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }).format(d)

type CardWithAccount = CreditCard & { account: { id: string; name: string } }

export default function CreditCardsPage({ userId }: { userId: string }) {
  const readOnly = useReadOnly()
  const [cards, setCards] = useState<CardWithAccount[]>([])
  const [assets, setAssets] = useState<Awaited<ReturnType<typeof fetchAccounts>>>([])
  const [balances, setBalances] = useState<Record<string, number>>({})
  const [installments, setInstallments] = useState<Installment[]>([])
  // transaction_id -> { account_id, label } para ubicar cada plan en su tarjeta.
  const [txInfo, setTxInfo] = useState<Record<string, { accountId: string; label: string }>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [creditLimit, setCreditLimit] = useState('')
  const [closingDay, setClosingDay] = useState('1')
  const [paymentDueDay, setPaymentDueDay] = useState('20')
  const [initialBalance, setInitialBalance] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [payCard, setPayCard] = useState<CardWithAccount | null>(null)
  const [payAccountId, setPayAccountId] = useState('')
  const [payAmount, setPayAmount] = useState('')
  const [payBusy, setPayBusy] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const [allCards, accs, txs, insts] = await Promise.all([
        fetchCreditCards(userId),
        fetchAccounts(),
        fetchTransactions(),
        fetchInstallments(userId),
      ])
      setCards(allCards)
      setAssets(accs.filter((a) => !isLiability(a.type)))
      setBalances(accountBalances(accs, txs))
      setInstallments(insts)
      setTxInfo(
        Object.fromEntries(
          txs.map((t) => [
            t.id,
            {
              accountId: t.account_id,
              label: t.note || (t.type === 'gasto' ? 'Gasto' : t.type === 'ingreso' ? 'Ingreso' : 'Transferencia'),
            },
          ]),
        ),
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
  }, [userId])

  const plansByCard = useMemo(() => {
    const map = new Map<string, Installment[]>()
    for (const inst of installments) {
      const info = txInfo[inst.transaction_id]
      if (!info) continue
      const list = map.get(info.accountId) ?? []
      list.push(inst)
      map.set(info.accountId, list)
    }
    return map
  }, [installments, txInfo])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      setFormError('Escribe un nombre para la tarjeta.')
      return
    }
    const limit = parseMoney(creditLimit)
    if (limit === null || limit <= 0) {
      setFormError('Escribe un límite válido mayor a 0.')
      return
    }
    const closing = Number(closingDay)
    const due = Number(paymentDueDay)
    if (!Number.isInteger(closing) || closing < 1 || closing > 31) {
      setFormError('El día de corte debe ser un día del 1 al 31.')
      return
    }
    if (!Number.isInteger(due) || due < 1 || due > 31) {
      setFormError('El día de pago debe ser un día del 1 al 31.')
      return
    }
    const initial = initialBalance.trim() === '' ? 0 : parseMoney(initialBalance)
    if (initial === null || initial < 0) {
      setFormError('Escribe un saldo actual válido (0 o mayor).')
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      await createCreditCard({
        userId,
        name: name.trim(),
        creditLimit: limit,
        closingDay: closing,
        paymentDueDay: due,
        initialBalance: initial,
      })
      setShowForm(false)
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  function openCreate() {
    setName('')
    setCreditLimit('')
    setClosingDay('1')
    setPaymentDueDay('20')
    setInitialBalance('')
    setFormError(null)
    setShowForm(true)
  }

  function openPay(card: CardWithAccount) {
    setPayCard(card)
    setPayAccountId(assets[0]?.id ?? '')
    setPayAmount('')
    setPayError(null)
  }

  async function submitPay(e: FormEvent) {
    e.preventDefault()
    if (!payCard) return
    const value = parseMoney(payAmount)
    if (value === null || value <= 0) {
      setPayError('Escribe un monto válido mayor a 0.')
      return
    }
    if (!payAccountId) {
      setPayError('Elige la cuenta de origen.')
      return
    }
    setPayError(null)
    setPayBusy(true)
    try {
      await createTransaction({
        userId,
        type: 'transferencia',
        accountId: payAccountId,
        destAccountId: payCard.account.id,
        amount: value,
        occurredAt: new Date().toISOString(),
        note: `Pago a ${payCard.account.name}`,
        status: 'confirmado',
      })
      setPayCard(null)
      await load()
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'No se pudo registrar el pago')
    } finally {
      setPayBusy(false)
    }
  }

  async function remove(card: CardWithAccount) {
    if (!window.confirm(`¿Borrar la tarjeta "${card.account.name}"?`)) return
    try {
      await deleteCreditCard(card.id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  async function changeMonthsPaid(inst: Installment, delta: number) {
    const next = Math.min(inst.months_total, Math.max(0, inst.months_paid + delta))
    if (next === inst.months_paid) return
    try {
      await updateInstallmentMonthsPaid(inst.id, next)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo actualizar el plan')
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Tarjetas de crédito</h1>
        <Button onClick={openCreate} disabled={readOnly}>+ Tarjeta</Button>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {!loading && !error && (
        <div className="stack">
          {cards.length === 0 ? (
            <p className="muted">Aún no tienes tarjetas de crédito registradas.</p>
          ) : (
            cards.map((card) => {
              const usage = creditCardUsage(card, balances[card.account.id] ?? 0)
              const plans = plansByCard.get(card.account.id) ?? []
              return (
                <div key={card.id} className="card">
                  <div className="list-row" style={{ borderBottom: 'none', padding: 0 }}>
                    <span>
                      <strong>{card.account.name}</strong>
                      <span className="muted small">
                        {' '}
                        · Límite {money(Number(card.credit_limit))}
                      </span>
                    </span>
                    <span className="row-end">
                      <Button variant="ghost" disabled={readOnly} onClick={() => openPay(card)}>
                        Registrar pago
                      </Button>
                      <button type="button" className="link danger" disabled={readOnly} onClick={() => void remove(card)}>
                        Borrar
                      </button>
                    </span>
                  </div>
                  <div
                    style={{
                      height: 10,
                      borderRadius: 5,
                      background: '#e5e7eb',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, usage.percent)}%`,
                        height: '100%',
                        background:
                          usage.percent >= 100 ? '#b91c1c' : usage.percent >= 80 ? '#b45309' : '#166534',
                      }}
                    />
                  </div>
                  <p className="muted small" style={{ margin: 0 }}>
                    Utilizado {money(usage.used)} · Disponible {money(usage.available)} (
                    {usage.percent}%)
                  </p>
                  <p className="muted small" style={{ margin: 0 }}>
                    Próximo corte: {fmtDate(nextClosingDate(card))} · Fecha límite de pago:{' '}
                    {fmtDate(nextDueDate(card))}
                  </p>
                  {plans.length > 0 && (
                    <div className="stack">
                      <h3 style={{ margin: 0 }}>Planes a meses</h3>
                      <ul className="list">
                        {plans.map((inst) => {
                          const left = installmentRemaining(inst)
                          return (
                            <li key={inst.id} className="list-row">
                              <span>
                                {txInfo[inst.transaction_id]?.label ?? 'Compra a meses'}
                                <span className="muted small">
                                  {' '}
                                  · {inst.months_paid} de {inst.months_total} cuotas · Restan{' '}
                                  {left.monthsLeft} · {money(left.amountLeft)}
                                </span>
                              </span>
                              <span className="row-end">
                                <button
                                  type="button"
                                  className="link"
                                  onClick={() => void changeMonthsPaid(inst, -1)}
                                  disabled={readOnly || inst.months_paid <= 0}
                                >
                                  −
                                </button>
                                <button
                                  type="button"
                                  className="link"
                                  onClick={() => void changeMonthsPaid(inst, 1)}
                                  disabled={readOnly || inst.months_paid >= inst.months_total}
                                >
                                  +
                                </button>
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}
      {showForm && (
        <Modal title="Nueva tarjeta" onClose={() => setShowForm(false)}>
          <form className="stack" onSubmit={submit}>
            <Field label="Nombre">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. BBVA Azul, Liverpool"
                maxLength={80}
                required
              />
            </Field>
            <Field label="Límite de crédito $">
              <input
                inputMode="decimal"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <div className="grid-2">
              <Field label="Día de corte (1–31)">
                <input
                  inputMode="numeric"
                  value={closingDay}
                  onChange={(e) => setClosingDay(e.target.value)}
                  required
                />
              </Field>
              <Field label="Día de pago (1–31)">
                <input
                  inputMode="numeric"
                  value={paymentDueDay}
                  onChange={(e) => setPaymentDueDay(e.target.value)}
                  required
                />
              </Field>
            </div>
            <Field label="Saldo actual que se debe $">
              <input
                inputMode="decimal"
                value={initialBalance}
                onChange={(e) => setInitialBalance(e.target.value)}
                placeholder="0.00"
              />
            </Field>
            {formError && <p className="bad">{formError}</p>}
            <Button type="submit" busy={busy}>
              Guardar
            </Button>
          </form>
        </Modal>
      )}
      {payCard && (
        <Modal title={`Registrar pago a ${payCard.account.name}`} onClose={() => setPayCard(null)}>
          <form className="stack" onSubmit={submitPay}>
            <Field label="Cuenta origen (solo activos)">
              <select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} required>
                <option value="">Elige una cuenta…</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {money(balances[a.id] ?? 0)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Monto $">
              <input
                inputMode="decimal"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            {payError && <p className="bad">{payError}</p>}
            <Button type="submit" busy={payBusy}>
              Registrar pago
            </Button>
          </form>
        </Modal>
      )}
    </div>
  )
}
