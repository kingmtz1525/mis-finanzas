// Seguridad con PIN (Fase 3): lógica del PIN y acceso a la tabla
// finance_user_settings (migración 0004).
//
// Reglas:
// - El PIN es de 4 dígitos numéricos y NUNCA se guarda en texto claro:
//   solo su hash SHA-256 con sal aleatoria por usuario (pin_hash, pin_salt).
// - El hash se calcula con Web Crypto (crypto.subtle, asíncrono).
// - El desbloqueo de sesión vive en memoria de React (lo maneja App.tsx):
//   aquí no se persiste nada en localStorage.
// - El acceso a datos pasa por un SettingsStore inyectable para poder
//   probar la lógica sin tocar Supabase (ver pin.test.ts).
import { supabase } from './supabase'

function err(e: unknown): Error {
  return e instanceof Error ? e : new Error('Error de conexión')
}

// ------------------------------------------------------------ tipos ---

/** Fila de finance_user_settings. Si pin_hash y pin_salt son null, no hay PIN. */
export interface UserSettings {
  user_id: string
  pin_hash: string | null
  pin_salt: string | null
  lock_timeout_minutes: number
  /** Modo solo lectura (Fase 4): bloquea crear/editar/eliminar en la app. */
  read_only: boolean
  /** Tablero personalizable (Fase 4): tarjetas visibles y su orden; null = predeterminado. */
  dashboard_layout: DashboardLayout | null
}

/** Tarjetas del tablero visibles, en orden. Los ids los define el tablero. */
export interface DashboardLayout {
  visible: string[]
}

/** Acceso a datos mínimo que necesita la lógica del PIN. */
export interface SettingsStore {
  get(userId: string): Promise<UserSettings | null>
  upsert(
    userId: string,
    patch: Partial<
      Pick<
        UserSettings,
        'pin_hash' | 'pin_salt' | 'lock_timeout_minutes' | 'read_only' | 'dashboard_layout'
      >
    >,
  ): Promise<void>
}

// ------------------------------------------------- store real (Supabase) ---

export const supabaseSettingsStore: SettingsStore = {
  async get(userId: string): Promise<UserSettings | null> {
    const { data, error } = await supabase
      .from('finance_user_settings')
      .select('user_id, pin_hash, pin_salt, lock_timeout_minutes, read_only, dashboard_layout')
      .eq('user_id', userId)
      .maybeSingle()
    if (error) throw err(error)
    return data as UserSettings | null
  },

  async upsert(
    userId: string,
    patch: Partial<
      Pick<
        UserSettings,
        'pin_hash' | 'pin_salt' | 'lock_timeout_minutes' | 'read_only' | 'dashboard_layout'
      >
    >,
  ): Promise<void> {
    const { error } = await supabase
      .from('finance_user_settings')
      .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' })
    if (error) throw err(error)
  },
}

// ------------------------------------------------------------- validación ---

const PIN_RE = /^\d{4}$/

/** El PIN debe ser exactamente 4 dígitos numéricos. */
export function isValidPin(pin: string): boolean {
  return PIN_RE.test(pin)
}

/** El tiempo de bloqueo por inactividad: 0 = nunca, máximo 120 (migración 0004). */
export function isValidLockTimeout(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= 120
}

// ------------------------------------------------------------------- hash ---

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

/** Sal aleatoria de 16 bytes (32 caracteres hex), una por usuario y por PIN. */
export function generateSalt(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return toHex(bytes)
}

/** SHA-256(sal || PIN), en hex (64 caracteres). */
export async function hashPin(pin: string, saltHex: string): Promise<string> {
  if (!isValidPin(pin)) {
    throw new Error('El PIN debe tener 4 dígitos numéricos.')
  }
  const salt = fromHex(saltHex)
  const pinBytes = new TextEncoder().encode(pin)
  const input = new Uint8Array(salt.length + pinBytes.length)
  input.set(salt)
  input.set(pinBytes, salt.length)
  const digest = await crypto.subtle.digest('SHA-256', input)
  return toHex(new Uint8Array(digest))
}

/** Comparación en tiempo constante (evita filtrar por tiempo cuánto coincide). */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

// -------------------------------------------------------------- operaciones ---

/** Ajustes del usuario, o null si aún no tiene fila en finance_user_settings. */
export async function getSettings(
  userId: string,
  store: SettingsStore = supabaseSettingsStore,
): Promise<UserSettings | null> {
  return store.get(userId)
}

/** true si el usuario tiene un PIN configurado. */
export function hasPin(settings: UserSettings | null): boolean {
  return !!settings?.pin_hash && !!settings?.pin_salt
}

/** Crea o cambia el PIN (genera sal nueva cada vez). */
export async function setPin(
  userId: string,
  pin: string,
  store: SettingsStore = supabaseSettingsStore,
): Promise<void> {
  if (!isValidPin(pin)) {
    throw new Error('El PIN debe tener 4 dígitos numéricos.')
  }
  const salt = generateSalt()
  const hash = await hashPin(pin, salt)
  await store.upsert(userId, { pin_hash: hash, pin_salt: salt })
}

/** true solo si el PIN coincide con el guardado. Sin PIN configurado, false. */
export async function verifyPin(
  userId: string,
  pin: string,
  store: SettingsStore = supabaseSettingsStore,
): Promise<boolean> {
  if (!isValidPin(pin)) return false
  const settings = await store.get(userId)
  if (!settings?.pin_hash || !settings?.pin_salt) return false
  const hash = await hashPin(pin, settings.pin_salt)
  return constantTimeEqual(hash, settings.pin_hash)
}

/** Quita el PIN (deja pin_hash y pin_salt en null). No toca el tiempo de bloqueo. */
export async function clearPin(
  userId: string,
  store: SettingsStore = supabaseSettingsStore,
): Promise<void> {
  await store.upsert(userId, { pin_hash: null, pin_salt: null })
}

/** Tiempo de bloqueo por inactividad, en minutos (0 = nunca). */
export async function setLockTimeout(
  userId: string,
  minutes: number,
  store: SettingsStore = supabaseSettingsStore,
): Promise<void> {
  if (!isValidLockTimeout(minutes)) {
    throw new Error('El tiempo de bloqueo debe estar entre 0 y 120 minutos.')
  }
  await store.upsert(userId, { lock_timeout_minutes: minutes })
}

/** Activa o desactiva el modo solo lectura (Fase 4). */
export async function setReadOnly(
  userId: string,
  value: boolean,
  store: SettingsStore = supabaseSettingsStore,
): Promise<void> {
  await store.upsert(userId, { read_only: value })
}

/** Guarda el tablero personalizable (Fase 4): tarjetas visibles en orden. */
export async function setDashboardLayout(
  userId: string,
  layout: DashboardLayout,
  store: SettingsStore = supabaseSettingsStore,
): Promise<void> {
  if (!Array.isArray(layout.visible) || layout.visible.some((v) => typeof v !== 'string')) {
    throw new Error('El tablero debe ser una lista de tarjetas.')
  }
  await store.upsert(userId, { dashboard_layout: layout })
}
