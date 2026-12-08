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
      <div
        className="card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '1rem',
        }}
      >
        <h1 className="page-title" style={{ margin: 0 }}>
          Desbloquear
        </h1>
        <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>
          Escribe tu PIN de 4 dígitos para entrar.
        </p>
        <PinPad value={pin} onChange={setPin} disabled={busy} onComplete={submit} />
        {busy && (
          <p className="muted" style={{ margin: 0 }}>
            Verificando…
          </p>
        )}
        {error && (
          <p className="bad" style={{ margin: 0 }}>
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
