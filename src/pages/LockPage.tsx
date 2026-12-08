// Pantalla de desbloqueo (Fase 3): teclado numérico de 4 dígitos.
// Verifica con verifyPin y llama onUnlock solo si el PIN es correcto.
// El estado de desbloqueo vive en memoria de React (App.tsx); aquí no se
// guarda nada persistente.
import { useState } from 'react'
import { PinPad } from '../ui/PinPad'
import { verifyPin } from '../lib/pin'

export default function LockPage({
  userId,
  onUnlock,
}: {
  userId: string
  onUnlock: () => void
}) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(value: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const ok = await verifyPin(userId, value)
      if (ok) {
        onUnlock()
      } else {
        setError('PIN incorrecto. Inténtalo de nuevo.')
        setPin('')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo verificar el PIN.')
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page" style={{ alignItems: 'center', paddingTop: '4rem' }}>
      <h1 className="page-title">Desbloquear</h1>
      <PinPad value={pin} onChange={setPin} disabled={busy} onComplete={submit} />
      {busy && <p className="muted">Verificando…</p>}
      {error && <p className="bad">{error}</p>}
    </div>
  )
}
