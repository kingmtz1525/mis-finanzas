// Modo solo lectura (Fase 4): almacén en memoria + hook de React.
//
// El flag persistente vive en finance_user_settings.read_only y lo
// lee/escribe pin.ts (setReadOnly / getSettings). Este módulo solo guarda
// el valor en memoria para que toda la app lo consulte sin ir a la base
// en cada render y para que el cambio aplique de inmediato al
// activarlo/desactivarlo desde Seguridad. Sin Supabase aquí: lógica pura
// y testeable (ver readOnly.test.ts).
import { useSyncExternalStore } from 'react'

let readOnly = false
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((l) => l())
}

/** Fija el modo solo lectura en memoria y avisa a los suscriptores. */
export function setReadOnlyMode(v: boolean): void {
  if (v === readOnly) return
  readOnly = v
  emit()
}

/** Valor actual del modo solo lectura en memoria. */
export function isReadOnlyMode(): boolean {
  return readOnly
}

/** Suscripción al almacén (para useSyncExternalStore). */
export function subscribeReadOnly(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Guardia para la capa de datos: lanza si el modo solo lectura está
 * activo. Las funciones que crean, editan o eliminan deben llamarla
 * antes de escribir.
 */
export function assertWritable(): void {
  if (readOnly) {
    throw new Error(
      'El modo solo lectura está activo: no se puede crear, editar ni eliminar nada.',
    )
  }
}

/** Hook de React: estado actual del modo solo lectura (se actualiza solo). */
export function useReadOnly(): boolean {
  return useSyncExternalStore(subscribeReadOnly, isReadOnlyMode, isReadOnlyMode)
}
