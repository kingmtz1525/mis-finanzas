// Objetivos de ahorro de MIS FINANZAS (Fase 3).
// Acceso a datos sobre finance_savings_goals (migración 0004). Sigue el
// patrón de data2.ts: supabase.from(...).select/insert/update/delete y
// throw err(error). Los cálculos viven aquí solo como funciones puras
// sobre datos que ya existen; el progreso NUNCA se guarda en la base.
//
// REGLA DE PROGRESO (definición exacta):
// - Si el objetivo tiene una cuenta ligada (account_id), el progreso es el
//   SALDO ACTUAL de esa cuenta, calculado con accountBalance de finance2.ts
//   (saldo inicial + movimientos confirmados/conciliados; los pendientes no
//   cuentan; las transferencias mueven el saldo entre cuentas propias).
// - Si no tiene cuenta ligada, el progreso es 0 y la interfaz debe pedir
//   que se ligue una cuenta (o que se registren aportes como movimientos).
// - Un aporte es un movimiento real: una transferencia desde una cuenta
//   elegida hacia la cuenta ligada, creada con createTransaction de data2.ts.
//   Por eso el saldo de la cuenta —y el progreso— sube solo cuando el
//   dinero realmente se mueve; aquí no hay cifras sueltas de progreso.
import { supabase } from './supabase'
import { assertWritable } from './readOnly'
import { round2 } from './money'
import { accountBalance, type Account, type Tx } from './finance2'

function err(e: unknown): Error {
  return e instanceof Error ? e : new Error('Error de conexión')
}

/** Un objetivo de ahorro (tabla finance_savings_goals, migración 0004). */
export interface SavingsGoal {
  id: string
  user_id: string
  name: string
  target_amount: number
  target_date: string | null
  account_id: string | null
  is_active: boolean
  created_at: string
}

export interface GoalInput {
  name: string
  targetAmount: number
  targetDate?: string | null
  accountId?: string | null
}

/**
 * Valida los datos de un objetivo antes de guardarlo. Devuelve el mensaje
 * de error en español o null si todo es válido. Las mismas reglas que los
 * CHECK de la migración 0004 (nombre 1–80 caracteres, meta > 0).
 */
export function validateGoalInput(input: GoalInput): string | null {
  const name = input.name.trim()
  if (name.length === 0) return 'Escribe un nombre para el objetivo.'
  if (name.length > 80) return 'El nombre debe tener como máximo 80 caracteres.'
  if (!Number.isFinite(input.targetAmount) || input.targetAmount <= 0) {
    return 'La meta debe ser un monto mayor a 0.'
  }
  return null
}

/** Progreso real de un objetivo a partir de los saldos ya calculados. */
export interface GoalProgress {
  /** Saldo actual de la cuenta ligada (0 si no hay cuenta ligada). */
  balance: number
  /** Porcentaje de la meta (puede pasar de 100 si el saldo supera la meta). */
  percent: number
  /** Lo que falta para llegar a la meta (0 si ya se alcanzó). */
  remaining: number
  /** true cuando el objetivo tiene cuenta ligada. */
  hasAccount: boolean
  /** true cuando el saldo cubre la meta. */
  reached: boolean
}

export function goalProgress(
  goal: SavingsGoal,
  balances: Record<string, number>,
): GoalProgress {
  const target = Number(goal.target_amount)
  const balance = goal.account_id ? round2(balances[goal.account_id] ?? 0) : 0
  const percent = target > 0 ? round2((balance / target) * 100) : 0
  return {
    balance,
    percent,
    remaining: round2(Math.max(0, target - balance)),
    hasAccount: goal.account_id !== null,
    reached: balance >= target && target > 0,
  }
}

/** Progreso de un objetivo a partir de sus cuentas y movimientos reales. */
export function goalProgressFromData(
  goal: SavingsGoal,
  accounts: Account[],
  txs: Tx[],
): GoalProgress {
  const balances: Record<string, number> = {}
  for (const a of accounts) balances[a.id] = accountBalance(a, txs)
  return goalProgress(goal, balances)
}

/** true cuando el saldo cubre la meta (saldo >= meta). */
export function goalReached(goal: SavingsGoal, balance: number): boolean {
  return Number(goal.target_amount) > 0 && round2(balance) >= Number(goal.target_amount)
}

/** Porcentaje de la meta alcanzado con un saldo dado (puede pasar de 100). */
export function goalPercent(goal: SavingsGoal, balance: number): number {
  const target = Number(goal.target_amount)
  if (target <= 0) return 0
  return round2((round2(balance) / target) * 100)
}

// ------------------------------------------------------------------ datos ---

export async function fetchGoals(userId: string): Promise<SavingsGoal[]> {
  const { data, error } = await supabase
    .from('finance_savings_goals')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) throw err(error)
  return (data ?? []) as SavingsGoal[]
}

export async function createGoal(input: GoalInput & { userId: string }): Promise<SavingsGoal> {
  assertWritable()
  const validation = validateGoalInput(input)
  if (validation) throw new Error(validation)
  const { data, error } = await supabase
    .from('finance_savings_goals')
    .insert({
      user_id: input.userId,
      name: input.name.trim(),
      target_amount: round2(input.targetAmount),
      target_date: input.targetDate ?? null,
      account_id: input.accountId ?? null,
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as SavingsGoal
}

export async function updateGoal(id: string, patch: Partial<GoalInput>): Promise<void> {
  assertWritable()
  if (patch.name !== undefined || patch.targetAmount !== undefined) {
    // Validar con los valores nuevos; los que no cambian se toman como válidos.
    const validation = validateGoalInput({
      name: patch.name ?? 'x',
      targetAmount: patch.targetAmount ?? 1,
    })
    if (validation) throw new Error(validation)
  }
  const row: Record<string, unknown> = {}
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.targetAmount !== undefined) row.target_amount = round2(patch.targetAmount)
  if (patch.targetDate !== undefined) row.target_date = patch.targetDate
  if (patch.accountId !== undefined) row.account_id = patch.accountId
  if (Object.keys(row).length === 0) return
  const { error } = await supabase.from('finance_savings_goals').update(row).eq('id', id)
  if (error) throw err(error)
}

/** Desactiva un objetivo (deja de mostrarse como activo, no se borra). */
export async function deactivateGoal(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase
    .from('finance_savings_goals')
    .update({ is_active: false })
    .eq('id', id)
  if (error) throw err(error)
}

/** Reactiva un objetivo desactivado. */
export async function reactivateGoal(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase
    .from('finance_savings_goals')
    .update({ is_active: true })
    .eq('id', id)
  if (error) throw err(error)
}

/** Borra un objetivo para siempre. Los movimientos (aportes) que ya se
 *  registraron como transferencias no se tocan: siguen en Movimientos. */
export async function deleteGoal(id: string): Promise<void> {
  assertWritable()
  const { error } = await supabase.from('finance_savings_goals').delete().eq('id', id)
  if (error) throw err(error)
}
