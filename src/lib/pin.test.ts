import { describe, expect, it } from 'vitest'
import {
  clearPin,
  constantTimeEqual,
  generateSalt,
  getSettings,
  hashPin,
  hasPin,
  isValidLockTimeout,
  isValidPin,
  setLockTimeout,
  setPin,
  verifyPin,
  type SettingsStore,
  type UserSettings,
} from './pin'

const USER = 'user-test-1'

/** Store en memoria: imita finance_user_settings sin tocar Supabase. */
function memoryStore(): SettingsStore {
  const rows = new Map<string, UserSettings>()
  return {
    async get(userId: string): Promise<UserSettings | null> {
      return rows.get(userId) ?? null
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
      const prev = rows.get(userId)
      rows.set(userId, {
        user_id: userId,
        pin_hash: prev?.pin_hash ?? null,
        pin_salt: prev?.pin_salt ?? null,
        lock_timeout_minutes: prev?.lock_timeout_minutes ?? 5,
        read_only: prev?.read_only ?? false,
        dashboard_layout: prev?.dashboard_layout ?? null,
        ...patch,
      })
    },
  }
}

describe('isValidPin', () => {
  it('acepta 4 dígitos', () => {
    expect(isValidPin('1234')).toBe(true)
    expect(isValidPin('0000')).toBe(true)
  })

  it('rechaza menos o más de 4 dígitos y letras', () => {
    expect(isValidPin('123')).toBe(false)
    expect(isValidPin('12345')).toBe(false)
    expect(isValidPin('12a4')).toBe(false)
    expect(isValidPin('abcd')).toBe(false)
    expect(isValidPin('')).toBe(false)
    expect(isValidPin('12 4')).toBe(false)
  })
})

describe('hashPin', () => {
  it('el mismo PIN con sal distinta da hash distinto', async () => {
    const a = await hashPin('1234', generateSalt())
    const b = await hashPin('1234', generateSalt())
    expect(a).not.toBe(b)
  })

  it('el mismo PIN con la misma sal da el mismo hash', async () => {
    const salt = generateSalt()
    expect(await hashPin('1234', salt)).toBe(await hashPin('1234', salt))
  })

  it('devuelve 64 caracteres hex', async () => {
    expect(await hashPin('1234', generateSalt())).toMatch(/^[0-9a-f]{64}$/)
  })

  it('rechaza un PIN con formato inválido', async () => {
    await expect(hashPin('123', generateSalt())).rejects.toThrow('4 dígitos')
  })
})

describe('constantTimeEqual', () => {
  it('compara sin importar el contenido', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true)
    expect(constantTimeEqual('abc', 'abd')).toBe(false)
    expect(constantTimeEqual('abc', 'ab')).toBe(false)
  })
})

describe('setPin / verifyPin / clearPin', () => {
  it('verifyPin acepta el PIN correcto y rechaza otros', async () => {
    const store = memoryStore()
    await setPin(USER, '1234', store)
    expect(await verifyPin(USER, '1234', store)).toBe(true)
    expect(await verifyPin(USER, '0000', store)).toBe(false)
    expect(await verifyPin(USER, '4321', store)).toBe(false)
  })

  it('verifyPin es false sin PIN configurado', async () => {
    const store = memoryStore()
    expect(await verifyPin(USER, '1234', store)).toBe(false)
  })

  it('verifyPin es false con formato inválido (no tira error)', async () => {
    const store = memoryStore()
    await setPin(USER, '1234', store)
    expect(await verifyPin(USER, '123', store)).toBe(false)
    expect(await verifyPin(USER, 'abcd', store)).toBe(false)
  })

  it('setPin rechaza un PIN con formato inválido', async () => {
    const store = memoryStore()
    await expect(setPin(USER, '123', store)).rejects.toThrow('4 dígitos')
    await expect(setPin(USER, 'abcd', store)).rejects.toThrow('4 dígitos')
    expect(await getSettings(USER, store)).toBeNull()
  })

  it('cambiar el PIN invalida el anterior', async () => {
    const store = memoryStore()
    await setPin(USER, '1111', store)
    await setPin(USER, '2222', store)
    expect(await verifyPin(USER, '1111', store)).toBe(false)
    expect(await verifyPin(USER, '2222', store)).toBe(true)
  })

  it('clearPin quita el PIN y hasPin pasa a false', async () => {
    const store = memoryStore()
    await setPin(USER, '1234', store)
    expect(hasPin(await getSettings(USER, store))).toBe(true)
    await clearPin(USER, store)
    expect(await verifyPin(USER, '1234', store)).toBe(false)
    expect(hasPin(await getSettings(USER, store))).toBe(false)
    const settings = await getSettings(USER, store)
    expect(settings?.pin_hash).toBeNull()
    expect(settings?.pin_salt).toBeNull()
  })

  it('el PIN nunca se guarda en texto claro', async () => {
    const store = memoryStore()
    await setPin(USER, '1234', store)
    const settings = await getSettings(USER, store)
    expect(settings?.pin_hash).not.toBe('1234')
    expect(settings?.pin_salt).not.toBe('1234')
    expect(settings?.pin_hash).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('setLockTimeout', () => {
  it('guarda tiempos válidos, incluido 0 (nunca)', async () => {
    const store = memoryStore()
    await setLockTimeout(USER, 0, store)
    expect((await getSettings(USER, store))?.lock_timeout_minutes).toBe(0)
    await setLockTimeout(USER, 30, store)
    expect((await getSettings(USER, store))?.lock_timeout_minutes).toBe(30)
    await setLockTimeout(USER, 120, store)
    expect((await getSettings(USER, store))?.lock_timeout_minutes).toBe(120)
  })

  it('rechaza tiempos fuera de 0–120', async () => {
    const store = memoryStore()
    await expect(setLockTimeout(USER, -1, store)).rejects.toThrow('0 y 120')
    await expect(setLockTimeout(USER, 121, store)).rejects.toThrow('0 y 120')
    await expect(setLockTimeout(USER, 1.5, store)).rejects.toThrow('0 y 120')
    expect(isValidLockTimeout(5)).toBe(true)
    expect(isValidLockTimeout(0)).toBe(true)
    expect(isValidLockTimeout(121)).toBe(false)
  })
})
