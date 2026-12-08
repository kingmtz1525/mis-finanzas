// Personalizador del tablero (MIS FINANZAS, Fase 4).
//
// Panel para elegir qué tarjetas se ven en el tablero y en qué orden.
// El coordinador lo cablea dentro de Home.tsx con un botón
// "Personalizar tablero" (ver props abajo). Al guardar, escribe el tablero
// con setDashboardLayout de pin.ts (finance_user_settings.dashboard_layout).
import { useState } from 'react'
import {
  ALL_CARDS,
  DEFAULT_LAYOUT,
  moveCard,
  normalizeLayout,
  toggleCard,
} from '../lib/dashboardLayout'
import { setDashboardLayout } from '../lib/pin'
import { Button, Modal } from './ui'

export interface DashboardCustomizerProps {
  /** Id del usuario (auth.uid): el tablero se guarda en sus ajustes. */
  userId: string
  /** Tarjetas visibles en orden, YA normalizado con normalizeLayout(). */
  layout: string[]
  /** Cierra el panel (también se llama después de guardar). */
  onClose: () => void
}

export default function DashboardCustomizer({
  userId,
  layout,
  onClose,
}: DashboardCustomizerProps) {
  const [visible, setVisible] = useState<string[]>(() =>
    normalizeLayout({ visible: layout }),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await setDashboardLayout(userId, { visible: normalizeLayout({ visible }) })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el tablero')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Personalizar tablero" onClose={onClose}>
      <p className="muted small" style={{ marginTop: 0 }}>
        Marca las tarjetas que quieres ver y ordénalas con las flechas. Los
        cambios se guardan solo para ti.
      </p>
      <ul className="list">
        {ALL_CARDS.map((card) => {
          const shown = visible.includes(card.id)
          const index = visible.indexOf(card.id)
          return (
            <li key={card.id} className="list-row">
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={shown}
                  onChange={() => setVisible((v) => toggleCard(v, card.id))}
                />
                <span>{card.label}</span>
              </label>
              <span className="row-end">
                <button
                  type="button"
                  className="link"
                  disabled={!shown || index <= 0}
                  onClick={() => setVisible((v) => moveCard(v, card.id, 'up'))}
                  aria-label={`Subir ${card.label}`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="link"
                  disabled={!shown || index === -1 || index >= visible.length - 1}
                  onClick={() => setVisible((v) => moveCard(v, card.id, 'down'))}
                  aria-label={`Bajar ${card.label}`}
                >
                  ↓
                </button>
              </span>
            </li>
          )
        })}
      </ul>
      {error && <p className="bad">{error}</p>}
      <div className="row-end" style={{ display: 'flex', gap: 8 }}>
        <Button variant="ghost" onClick={() => setVisible([...DEFAULT_LAYOUT])}>
          Restablecer
        </Button>
        <Button onClick={() => void save()} busy={busy}>
          Guardar
        </Button>
      </div>
    </Modal>
  )
}
