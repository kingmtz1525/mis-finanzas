// Bloqueo automático por inactividad (Fase 3).
// Reinicia el temporizador con la actividad del usuario (pointerdown/keydown)
// y llama onLock al cumplirse el tiempo. No bloquea si no hay tiempo
// configurado (timeoutMinutes <= 0) o si la app ya está bloqueada.
import { useEffect, useRef } from 'react'

export function useAutoLock(
  timeoutMinutes: number,
  locked: boolean,
  onLock: () => void,
): void {
  const onLockRef = useRef(onLock)

  useEffect(() => {
    onLockRef.current = onLock
  })

  useEffect(() => {
    if (locked || !timeoutMinutes || timeoutMinutes <= 0) return
    let timer: number | undefined
    const reset = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => onLockRef.current(), timeoutMinutes * 60_000)
    }
    reset()
    window.addEventListener('pointerdown', reset)
    window.addEventListener('keydown', reset)
    // Al volver a la pestaña, la inactividad acumulada no debe bloquear de
    // inmediato: se reinicia el temporizador.
    const onVisible = () => {
      if (document.visibilityState === 'visible') reset()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointerdown', reset)
      window.removeEventListener('keydown', reset)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [timeoutMinutes, locked])
}
