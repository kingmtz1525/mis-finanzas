// Historial de importaciones de MIS FINANZAS (Fase 2): lotes en
// finance_import_batches (migración 0003). Sigue el patrón de data2.ts:
// supabase.from(...).select/insert y throw err(error).
import { supabase } from './supabase'
import { assertWritable } from './readOnly'

function err(e: unknown): Error {
  return e instanceof Error ? e : new Error('Error de conexión')
}

export interface ImportBatch {
  id: string
  user_id: string
  filename: string
  imported_at: string
  rows_total: number
  imported_count: number
  skipped_duplicates: number
  errors_count: number
}

export async function createImportBatch(
  userId: string,
  input: {
    filename: string
    rowsTotal: number
    importedCount: number
    skippedDuplicates: number
    errorsCount: number
  },
): Promise<ImportBatch> {
  assertWritable()
  const { data, error } = await supabase
    .from('finance_import_batches')
    .insert({
      user_id: userId,
      filename: input.filename,
      rows_total: input.rowsTotal,
      imported_count: input.importedCount,
      skipped_duplicates: input.skippedDuplicates,
      errors_count: input.errorsCount,
    })
    .select()
    .single()
  if (error) throw err(error)
  return data as ImportBatch
}

export async function fetchImportBatches(userId: string): Promise<ImportBatch[]> {
  const { data, error } = await supabase
    .from('finance_import_batches')
    .select('*')
    .eq('user_id', userId)
    .order('imported_at', { ascending: false })
    .limit(100)
  if (error) throw err(error)
  return (data ?? []) as ImportBatch[]
}
