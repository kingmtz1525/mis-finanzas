// Panel familiar / Hogar (Fase 4): hogares, miembros e invitaciones por correo.
//
// Estructura en BD (migración 0005: supabase/migrations/0005_trash_trips_household.sql):
// - finance_households (id, name, owner_id, created_at)
// - finance_household_members (id, household_id, user_id, invited_email,
//   role 'ver'|'editar', status 'pendiente'|'activo', invited_by, created_at)
// - RPC finance_claim_household_invite(p_member_id): reclama una invitación
//   pendiente; solo quien tiene ese correo puede hacerlo.
// - RLS real: al unirse a un hogar se comparten CUENTAS, MOVIMIENTOS y
//   PRESUPUESTOS entre miembros activos (rol 'ver' solo lee, 'editar'
//   también escribe; el dueño gestiona todo). NO se comparten: PIN ni
//   ajustes, categorías, etiquetas, beneficiarios, recurrentes, tarjetas,
//   cuotas, objetivos, viajes ni importaciones.
//
// Qué gobierna la visibilidad: RLS en la base de datos. Este archivo solo
// valida en cliente (roles, correos, nombres) antes de llamar a Supabase;
// si RLS rechaza algo, Supabase devuelve el error y aquí se propaga.
//
// NOTA: la verificación real de RLS con dos cuentas queda pendiente: en
// vitest no se puede probar RLS (no hay sesión real ni dos usuarios). Hay
// que probarla a mano con dos cuentas: crear un hogar con la cuenta A,
// invitar a la cuenta B por correo, que B reclame la invitación y comprobar
// que B ve las cuentas/movimientos/presupuestos de A (y que con rol 'ver'
// no puede editarlos).
import { supabase } from './supabase'
import { assertWritable } from './readOnly'

function err(e: unknown): Error {
  return e instanceof Error ? e : new Error('Error de conexión')
}

// ------------------------------------------------------------ tipos ---

/** Rol de un miembro del hogar: 'ver' solo lee lo compartido, 'editar' también escribe. */
export type HouseholdRole = 'ver' | 'editar'

/** Estado de la membresía: 'pendiente' (invitación sin reclamar) o 'activo'. */
export type HouseholdMemberStatus = 'pendiente' | 'activo'

/** Fila de finance_households. */
export interface Household {
  id: string
  name: string
  owner_id: string
  created_at: string
}

/** Fila de finance_household_members. user_id es null mientras la invitación está pendiente. */
export interface HouseholdMember {
  id: string
  household_id: string
  user_id: string | null
  invited_email: string
  role: HouseholdRole
  status: HouseholdMemberStatus
  invited_by: string | null
  created_at: string
}

// ------------------------------------------------- validación (pura) ---

/** Correo normalizado: sin espacios y en minúsculas (así se guarda en invited_email). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/**
 * Correo válido para invitar: con @ y dominio, de 3 a 200 caracteres
 * (la migración 0005 exige length(invited_email) entre 3 y 200).
 */
export function isValidInviteEmail(email: string): boolean {
  const normalized = normalizeEmail(email)
  return normalized.length >= 3 && normalized.length <= 200 && EMAIL_RE.test(normalized)
}

/** Roles válidos de miembro (la migración 0005 solo admite 'ver' y 'editar'). */
export function isValidHouseholdRole(role: string): boolean {
  return role === 'ver' || role === 'editar'
}

/** Nombre de hogar válido: de 1 a 80 caracteres (check de la migración 0005). */
export function isValidHouseholdName(name: string): boolean {
  const trimmed = name.trim()
  return trimmed.length >= 1 && trimmed.length <= 80
}

/** Un miembro con este rol puede VER lo compartido (cuentas, movimientos y presupuestos). */
export function canView(role: HouseholdRole): boolean {
  return role === 'ver' || role === 'editar'
}

/** Un miembro con este rol puede EDITAR lo compartido (crear/modificar/borrar). */
export function canEdit(role: HouseholdRole): boolean {
  return role === 'editar'
}

// -------------------------------------------------------------- hogares ---

/**
 * Mis hogares: aquellos donde soy dueño o miembro activo. La visibilidad la
 * gobierna RLS (política finance_households_select); aquí no se filtra por
 * user_id. userId solo se valida para que la llamada tenga sentido.
 */
export async function fetchMyHouseholds(userId: string): Promise<Household[]> {
  if (!userId) {
    throw new Error('Falta el usuario.')
  }
  const { data, error } = await supabase
    .from('finance_households')
    .select('id, name, owner_id, created_at')
    .order('created_at', { ascending: true })
  if (error) throw err(error)
  return (data ?? []) as Household[]
}

/** Miembros de un hogar (activos y pendientes), del más antiguo al más reciente. */
export async function fetchMembers(householdId: string): Promise<HouseholdMember[]> {
  if (!householdId) {
    throw new Error('Falta el hogar.')
  }
  const { data, error } = await supabase
    .from('finance_household_members')
    .select('id, household_id, user_id, invited_email, role, status, invited_by, created_at')
    .eq('household_id', householdId)
    .order('created_at', { ascending: true })
  if (error) throw err(error)
  return (data ?? []) as HouseholdMember[]
}

/**
 * Crea un hogar y registra a su dueño como miembro activo con rol 'editar'.
 * Si falla el registro del dueño, se borra el hogar para no dejarlo huérfano.
 */
export async function createHousehold(
  userId: string,
  ownerEmail: string,
  name: string,
): Promise<Household> {
  assertWritable()
  if (!userId) {
    throw new Error('Falta el usuario.')
  }
  if (!isValidInviteEmail(ownerEmail)) {
    throw new Error('El correo del dueño no es válido.')
  }
  if (!isValidHouseholdName(name)) {
    throw new Error('El nombre del hogar debe tener entre 1 y 80 caracteres.')
  }
  const { data, error } = await supabase
    .from('finance_households')
    .insert({ name: name.trim(), owner_id: userId })
    .select('id, name, owner_id, created_at')
    .single()
  if (error) throw err(error)
  const household = data as Household
  const { error: memberError } = await supabase
    .from('finance_household_members')
    .insert({
      household_id: household.id,
      user_id: userId,
      invited_email: normalizeEmail(ownerEmail),
      role: 'editar',
      status: 'activo',
      invited_by: userId,
    })
  if (memberError) {
    // No dejar el hogar huérfano sin su dueño como miembro.
    await supabase.from('finance_households').delete().eq('id', household.id)
    throw err(memberError)
  }
  return household
}

// ------------------------------------------------------------ miembros ---

/**
 * Invita a alguien al hogar por correo. Crea la invitación pendiente
 * (user_id null, status 'pendiente'); el invitado la reclama al entrar
 * con ese correo (ver claimPendingInvites). Solo el dueño puede invitar
 * (lo hace cumplir RLS: finance_household_members_insert).
 */
export async function inviteMember(
  householdId: string,
  invitedBy: string,
  email: string,
  role: HouseholdRole,
): Promise<HouseholdMember> {
  assertWritable()
  if (!householdId) {
    throw new Error('Falta el hogar.')
  }
  if (!invitedBy) {
    throw new Error('Falta quien invita.')
  }
  if (!isValidInviteEmail(email)) {
    throw new Error('Escribe un correo válido para invitar.')
  }
  if (!isValidHouseholdRole(role)) {
    throw new Error('El rol debe ser "ver" o "editar".')
  }
  const { data, error } = await supabase
    .from('finance_household_members')
    .insert({
      household_id: householdId,
      invited_email: normalizeEmail(email),
      role,
      status: 'pendiente',
      invited_by: invitedBy,
    })
    .select('id, household_id, user_id, invited_email, role, status, invited_by, created_at')
    .single()
  if (error) throw err(error)
  return data as HouseholdMember
}

/** Invitaciones pendientes dirigidas a mi correo (aún sin reclamar). */
export async function fetchPendingInvites(email: string): Promise<HouseholdMember[]> {
  if (!isValidInviteEmail(email)) {
    throw new Error('El correo no es válido.')
  }
  const { data, error } = await supabase
    .from('finance_household_members')
    .select('id, household_id, user_id, invited_email, role, status, invited_by, created_at')
    .eq('invited_email', normalizeEmail(email))
    .eq('status', 'pendiente')
    .order('created_at', { ascending: true })
  if (error) throw err(error)
  return (data ?? []) as HouseholdMember[]
}

/**
 * Reclama mis invitaciones pendientes: por cada una llama al RPC
 * finance_claim_household_invite(p_member_id), que solo deja reclamar a
 * quien tiene ese correo. Devuelve cuántas se reclamaron.
 */
export async function claimPendingInvites(email: string): Promise<number> {
  assertWritable()
  const pending = await fetchPendingInvites(email)
  let claimed = 0
  for (const invite of pending) {
    const { data, error } = await supabase.rpc('finance_claim_household_invite', {
      p_member_id: invite.id,
    })
    if (error) throw err(error)
    if (data === true) claimed++
  }
  return claimed
}

/**
 * Cambia el rol de un miembro ('ver' o 'editar'). Solo el dueño puede
 * hacerlo (lo hace cumplir RLS: finance_household_members_update).
 */
export async function changeMemberRole(
  householdId: string,
  memberId: string,
  role: HouseholdRole,
): Promise<void> {
  assertWritable()
  if (!householdId || !memberId) {
    throw new Error('Falta el hogar o el miembro.')
  }
  if (!isValidHouseholdRole(role)) {
    throw new Error('El rol debe ser "ver" o "editar".')
  }
  const { error } = await supabase
    .from('finance_household_members')
    .update({ role })
    .eq('id', memberId)
    .eq('household_id', householdId)
  if (error) throw err(error)
}

/**
 * Quita a un miembro del hogar. El dueño puede quitar a cualquiera; un
 * miembro puede quitarse a sí mismo para salir (lo hace cumplir RLS:
 * finance_household_members_delete).
 */
export async function removeMember(householdId: string, memberId: string): Promise<void> {
  assertWritable()
  if (!householdId || !memberId) {
    throw new Error('Falta el hogar o el miembro.')
  }
  const { error } = await supabase
    .from('finance_household_members')
    .delete()
    .eq('id', memberId)
    .eq('household_id', householdId)
  if (error) throw err(error)
}
