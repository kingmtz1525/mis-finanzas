// Ajustes de seguridad (Fase 3): crear/cambiar/quitar el PIN y el tiempo de
// bloqueo por inactividad. Todo con llamadas reales a Supabase
// (finance_user_settings, migración 0004).
import { useEffect, useState } from 'react'
import { PinPad } from '../ui/PinPad'
import {
  clearPin,
  getSettings,
  hasPin,
  setLockTimeout,
  setPin,
  setReadOnly,
  verifyPin,
  type UserSettings,
} from '../lib/pin'
import { setReadOnlyMode } from '../lib/readOnly'
import { Button } from '../ui/ui'

const TIMEOUT_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 1, label: '1 min' },
  { minutes: 2, label: '2 min' },
  { minutes: 5, label: '5 min' },
  { minutes: 10, label: '10 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 0, label: 'Nunca' },
]

type Mode = 'create' | 'change' | 'remove'
type Step = 'current' | 'new' | 'confirm'

function timeoutLabel(minutes: number): string {
  return minutes === 0 ? 'Nunca' : `${minutes} min`
}

export default function SecurityPage({ userId }: { userId: string }) {
  const [settings, setSettings] = useState<UserSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  const [step, setStep] = useState<Step>('new')
  const [pin, setPinValue] = useState('')
  const [newPin, setNewPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  // Modo solo lectura (Fase 4): su propio flujo de verificación de PIN,
  // separado del flujo de crear/cambiar/quitar PIN de arriba.
  const [roBusy, setRoBusy] = useState(false)
  const [roError, setRoError] = useState<string | null>(null)
  const [roVerifying, setRoVerifying] = useState(false)
  const [roPin, setRoPin] = useState('')

  async function load() {
    setLoading(true)
    setError(null)
    try {
      setSettings(await getSettings(userId))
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

  const pinActive = hasPin(settings)
  // Sin fila aún, la migración 0004 define 5 min como valor por defecto.
  const currentTimeout = settings?.lock_timeout_minutes ?? 5

  function openMode(m: Mode) {
    setMode(m)
    setStep(m === 'create' ? 'new' : 'current')
    setPinValue('')
    setNewPin('')
    setFormError(null)
    setSaved(null)
  }

  function closeMode() {
    setMode(null)
    setPinValue('')
    setNewPin('')
    setFormError(null)
  }

  /** Paso 1 (cambiar/quitar): verificar el PIN actual. */
  async function submitCurrent(value: string) {
    if (busy) return
    setBusy(true)
    setFormError(null)
    try {
      const ok = await verifyPin(userId, value)
      if (!ok) {
        setFormError('PIN actual incorrecto.')
        setPinValue('')
        return
      }
      if (mode === 'remove') {
        if (!window.confirm('¿Quitar el PIN? La app ya no pedirá desbloqueo.')) {
          closeMode()
          return
        }
        await clearPin(userId)
        setSaved('PIN quitado.')
        closeMode()
        await load()
      } else {
        setStep('new')
        setPinValue('')
      }
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo verificar el PIN.')
      setPinValue('')
    } finally {
      setBusy(false)
    }
  }

  /** Paso 2 (crear/cambiar): capturar el PIN nuevo y pedir confirmación. */
  function submitNew(value: string) {
    setNewPin(value)
    setStep('confirm')
    setPinValue('')
  }

  /** Paso 3 (crear/cambiar): confirmar el PIN nuevo y guardarlo. */
  async function submitConfirm(value: string) {
    if (busy) return
    if (value !== newPin) {
      setFormError('Los PIN no coinciden. Escríbelo de nuevo.')
      setStep('new')
      setNewPin('')
      setPinValue('')
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      await setPin(userId, value)
      setSaved(mode === 'change' ? 'PIN cambiado.' : 'PIN creado.')
      closeMode()
      await load()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo guardar el PIN.')
      setPinValue('')
    } finally {
      setBusy(false)
    }
  }

  async function changeTimeout(minutes: number) {
    if (busy || minutes === currentTimeout) return
    setBusy(true)
    setError(null)
    setSaved(null)
    try {
      await setLockTimeout(userId, minutes)
      setSaved(`Bloqueo por inactividad: ${timeoutLabel(minutes)}.`)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  /** Guarda el nuevo valor del modo solo lectura en la base y en memoria. */
  async function applyReadOnly(value: boolean) {
    setRoBusy(true)
    setRoError(null)
    setSaved(null)
    try {
      await setReadOnly(userId, value)
      setReadOnlyMode(value)
      setSaved(value ? 'Modo solo lectura activado.' : 'Modo solo lectura desactivado.')
      await load()
    } catch (e) {
      setRoError(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setRoBusy(false)
    }
  }

  /** Con PIN configurado pide el PIN actual antes de cambiar; sin PIN, directo. */
  async function toggleReadOnly() {
    if (roBusy) return
    if (hasPin(settings)) {
      setRoVerifying(true)
      setRoPin('')
      setRoError(null)
      return
    }
    await applyReadOnly(!settings?.read_only)
  }

  /** Verificación del PIN actual para el modo solo lectura. */
  async function submitRoPin(value: string) {
    if (roBusy) return
    setRoBusy(true)
    setRoError(null)
    try {
      const ok = await verifyPin(userId, value)
      if (!ok) {
        setRoError('PIN actual incorrecto.')
        setRoPin('')
        return
      }
      setRoVerifying(false)
      setRoPin('')
      await applyReadOnly(!settings?.read_only)
    } catch (e) {
      setRoError(e instanceof Error ? e.message : 'No se pudo verificar el PIN.')
      setRoPin('')
    } finally {
      setRoBusy(false)
    }
  }

  const stepTitle =
    step === 'current'
      ? 'Escribe tu PIN actual'
      : step === 'new'
        ? mode === 'change'
          ? 'Escribe el PIN nuevo'
          : 'Escribe un PIN de 4 dígitos'
        : 'Repite el PIN nuevo'

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Seguridad</h1>
      </div>
      {loading && <p className="muted">Cargando…</p>}
      {error && <p className="bad">{error}</p>}
      {saved && <p style={{ color: 'var(--ok)' }}>{saved}</p>}
      {!loading && !error && (
        <div className="stack">
          <div className="card">
            <h2 className="card-title" style={{ margin: 0 }}>Estado actual</h2>
            <p className="muted" style={{ margin: 0 }}>
              PIN: {pinActive ? 'Activado' : 'Desactivado'}
              {' · '}Bloqueo por inactividad: {timeoutLabel(currentTimeout)}
              {' · '}Modo solo lectura: {settings?.read_only ? 'Activado' : 'Desactivado'}
            </p>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ margin: 0 }}>PIN</h2>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {!pinActive && <Button onClick={() => openMode('create')}>Crear PIN</Button>}
              {pinActive && (
                <>
                  <Button onClick={() => openMode('change')}>Cambiar PIN</Button>
                  <Button variant="danger" onClick={() => openMode('remove')}>
                    Quitar PIN
                  </Button>
                </>
              )}
            </div>
            {mode && (
              <div className="stack" style={{ alignItems: 'center' }}>
                <p style={{ margin: 0 }}>{stepTitle}</p>
                <PinPad
                  value={pin}
                  onChange={setPinValue}
                  disabled={busy}
                  onComplete={
                    step === 'current'
                      ? submitCurrent
                      : step === 'new'
                        ? submitNew
                        : submitConfirm
                  }
                />
                {formError && <p className="bad">{formError}</p>}
                <Button variant="ghost" onClick={closeMode}>
                  Cancelar
                </Button>
              </div>
            )}
          </div>

          <div className="card">
            <h2 className="card-title" style={{ margin: 0 }}>Bloqueo por inactividad</h2>
            <p className="muted" style={{ margin: 0 }}>
              La app se bloquea sola después de este tiempo sin usarla.
              {pinActive
                ? ''
                : ' Sin PIN no hay bloqueo: crea un PIN para activarlo.'}
            </p>
            <div className="chips">
              {TIMEOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.minutes}
                  type="button"
                  className={`chip ${currentTimeout === opt.minutes ? 'active' : ''}`}
                  disabled={busy || !pinActive}
                  onClick={() => void changeTimeout(opt.minutes)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="card">
            <h2 className="card-title" style={{ margin: 0 }}>Modo solo lectura</h2>
            <p className="muted" style={{ margin: 0 }}>
              Cuando está activo no se puede crear, editar ni eliminar nada; todo sigue
              consultable. Para activarlo o desactivarlo con PIN configurado, pide el PIN
              actual.
            </p>
            <p style={{ margin: 0 }}>
              Estado: {settings?.read_only ? 'Activado' : 'Desactivado'}
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <Button onClick={() => void toggleReadOnly()} disabled={roBusy}>
                {settings?.read_only
                  ? 'Desactivar modo solo lectura'
                  : 'Activar modo solo lectura'}
              </Button>
            </div>
            {roVerifying && (
              <div className="stack" style={{ alignItems: 'center' }}>
                <p style={{ margin: 0 }}>Escribe tu PIN actual para cambiar el modo solo lectura</p>
                <PinPad
                  value={roPin}
                  onChange={setRoPin}
                  disabled={roBusy}
                  onComplete={submitRoPin}
                />
                <Button
                  variant="ghost"
                  onClick={() => {
                    setRoVerifying(false)
                    setRoPin('')
                    setRoError(null)
                  }}
                >
                  Cancelar
                </Button>
              </div>
            )}
            {roError && <p className="bad">{roError}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
