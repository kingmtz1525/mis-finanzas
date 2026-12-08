import { describe, expect, it } from 'vitest'
import {
  canEdit,
  canView,
  isValidHouseholdName,
  isValidHouseholdRole,
  isValidInviteEmail,
  normalizeEmail,
} from './household'

// Solo helpers puros: en vitest no se puede probar RLS ni las llamadas a
// Supabase (no hay sesión real ni dos usuarios). Eso se verifica a mano.

describe('canView / canEdit', () => {
  it('ver solo puede ver', () => {
    expect(canView('ver')).toBe(true)
    expect(canEdit('ver')).toBe(false)
  })

  it('editar puede ver y editar', () => {
    expect(canView('editar')).toBe(true)
    expect(canEdit('editar')).toBe(true)
  })
})

describe('normalizeEmail', () => {
  it('quita espacios y pasa a minúsculas', () => {
    expect(normalizeEmail('  Cesar@Ejemplo.COM ')).toBe('cesar@ejemplo.com')
  })

  it('deja igual un correo ya normalizado', () => {
    expect(normalizeEmail('cesar.1525.mtz@gmail.com')).toBe('cesar.1525.mtz@gmail.com')
  })
})

describe('isValidInviteEmail', () => {
  it('acepta correos normales, con mayúsculas y espacios alrededor', () => {
    expect(isValidInviteEmail('cesar.1525.mtz@gmail.com')).toBe(true)
    expect(isValidInviteEmail('  SOPHIE@Ejemplo.com ')).toBe(true)
  })

  it('rechaza correos sin @, sin dominio o sin punto', () => {
    expect(isValidInviteEmail('')).toBe(false)
    expect(isValidInviteEmail('cesar')).toBe(false)
    expect(isValidInviteEmail('cesar@')).toBe(false)
    expect(isValidInviteEmail('cesar@ejemplo')).toBe(false)
    expect(isValidInviteEmail('@ejemplo.com')).toBe(false)
    expect(isValidInviteEmail('cesar @ejemplo.com')).toBe(false)
  })

  it('rechaza correos demasiado cortos o demasiado largos', () => {
    expect(isValidInviteEmail('a@b')).toBe(false)
    expect(isValidInviteEmail(`${'a'.repeat(195)}@x.com`)).toBe(false)
  })
})

describe('isValidHouseholdRole', () => {
  it('solo admite ver y editar', () => {
    expect(isValidHouseholdRole('ver')).toBe(true)
    expect(isValidHouseholdRole('editar')).toBe(true)
    expect(isValidHouseholdRole('dueño')).toBe(false)
    expect(isValidHouseholdRole('admin')).toBe(false)
    expect(isValidHouseholdRole('')).toBe(false)
  })
})

describe('isValidHouseholdName', () => {
  it('acepta nombres de 1 a 80 caracteres', () => {
    expect(isValidHouseholdName('Mi hogar')).toBe(true)
    expect(isValidHouseholdName('H')).toBe(true)
    expect(isValidHouseholdName('  Casa  ')).toBe(true)
    expect(isValidHouseholdName('a'.repeat(80))).toBe(true)
  })

  it('rechaza nombres vacíos o de más de 80 caracteres', () => {
    expect(isValidHouseholdName('')).toBe(false)
    expect(isValidHouseholdName('   ')).toBe(false)
    expect(isValidHouseholdName('a'.repeat(81))).toBe(false)
  })
})
