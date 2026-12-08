// Lógica pura de importación CSV/QIF para MIS FINANZAS (Fase 2).
// Sin Supabase aquí, para poder probarse sin base de datos.
//
// REGLAS:
// - Dinero con precisión decimal: los montos se redondean a centavos con
//   round2; nunca se usa float sin redondear para comparar ni guardar.
// - El tipo de cada fila se deduce así: columna "tipo" si la hay
//   (gasto/ingreso/transferencia); si no, una cuenta destino presente
//   significa transferencia; si no, el signo del monto (negativo = gasto,
//   positivo = ingreso). El monto guardado siempre es positivo.
// - Las transferencias entre cuentas propias NUNCA cuentan como ingreso ni
//   gasto: se crean con type 'transferencia', y finance2.monthTotals ya las
//   excluye de ingresos/gastos (solo su comisión contaría, y la importación
//   no trae comisión, así que es 0).
// - La cuenta DEBE existir (se busca por nombre, sin acentos ni mayúsculas);
//   si no existe, la fila es un error y no se importa. La categoría y el
//   beneficiario, en cambio, se crean si no existen (eso lo hace la página
//   con createCategory/findOrCreatePayee); aquí solo se marca si son nuevos.
// - Un posible duplicado es un movimiento YA EXISTENTE con mismo día
//   (fecha calendario local), mismo monto (a centavos) y misma cuenta.
//   También se detectan duplicados dentro del propio archivo.
// - El parser CSV es propio (sin librería): comillas, comas dentro del
//   campo, comillas escapadas ("") y saltos de línea dentro de un campo
//   entre comillas.
//
// DECISIÓN QIF: SÍ implementado (parseQif). Es viable sin complicar porque
// el formato es solo líneas "letra + valor" separadas por ^. OJO: el QIF
// real usa C para el estado de conciliación y L para categoría/cuenta; aquí
// se sigue la especificación del proyecto (C = categoría, L = cuenta) y se
// ignoran los valores de C de un solo carácter ('*', 'X', 'R', 'c') que en
// un QIF real son estado de conciliación, no categoría. Una L con forma
// [Cuenta] se lee como cuenta destino (transferencia).
import { round2 } from './money'
import type { Account, Category, Payee, Tx, TxType } from './finance2'

export type ImportField =
  | 'fecha'
  | 'monto'
  | 'cargo'
  | 'abono'
  | 'descripcion'
  | 'categoria'
  | 'beneficiario'
  | 'cuenta'
  | 'cuenta_destino'
  | 'tipo'
  | 'ignorar'

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  fecha: 'Fecha',
  monto: 'Monto',
  cargo: 'Cargo (sale)',
  abono: 'Abono (entra)',
  descripcion: 'Descripción',
  categoria: 'Categoría',
  beneficiario: 'Beneficiario',
  cuenta: 'Cuenta',
  cuenta_destino: 'Cuenta destino',
  tipo: 'Tipo',
  ignorar: 'Ignorar',
}

export const MAPPABLE_FIELDS: ImportField[] = [
  'fecha',
  'monto',
  'cargo',
  'abono',
  'descripcion',
  'categoria',
  'beneficiario',
  'cuenta',
  'cuenta_destino',
  'tipo',
  'ignorar',
]

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()

// ------------------------------------------------------------------- CSV ---

/**
 * Parser CSV propio. Maneja: campos entre comillas, comas dentro del campo,
 * comillas escapadas (""), saltos de línea dentro de un campo entre comillas
 * y terminaciones CRLF o LF. Las líneas vacías se descartan. La primera fila
 * es el encabezado.
 */
export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const clean = text.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let fieldHasContent = false
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') {
      // Comilla al inicio del campo: abre campo entre comillas. En medio de
      // un campo sin comillas se trata como carácter normal.
      if (field === '' && !fieldHasContent) inQuotes = true
      else field += ch
      continue
    }
    if (ch === ',') {
      row.push(field)
      field = ''
      fieldHasContent = false
      continue
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++
      row.push(field)
      field = ''
      fieldHasContent = false
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
      continue
    }
    field += ch
    fieldHasContent = true
  }
  // Última línea sin salto final.
  if (field !== '' || fieldHasContent || row.length > 0) {
    row.push(field)
    if (row.some((c) => c.trim() !== '')) rows.push(row)
  }
  if (rows.length === 0) return { headers: [], rows: [] }
  const [headers, ...data] = rows
  return { headers, rows: data }
}

// ------------------------------------------------- detección de columnas ---

// Se revisa en este orden: 'cuenta destino' antes que 'cuenta', y
// 'cargo'/'abono' antes que 'monto', para que un encabezado compuesto no
// caiga en el campo genérico.
const FIELD_KEYWORDS: { field: ImportField; keys: string[] }[] = [
  { field: 'fecha', keys: ['fecha', 'date', 'dia'] },
  {
    field: 'cuenta_destino',
    keys: ['cuenta destino', 'cuenta_destino', 'destino', 'to account', 'destination'],
  },
  { field: 'cuenta', keys: ['cuenta', 'account', 'origen'] },
  { field: 'cargo', keys: ['cargo', 'retiro', 'egreso'] },
  { field: 'abono', keys: ['abono', 'deposito', 'ingreso'] },
  { field: 'monto', keys: ['monto', 'amount', 'importe', 'total', 'cantidad', 'valor'] },
  {
    field: 'descripcion',
    keys: ['descripcion', 'description', 'detalle', 'concepto', 'nota', 'memo', 'referencia'],
  },
  { field: 'categoria', keys: ['categoria', 'category', 'clasificacion', 'rubro'] },
  {
    field: 'beneficiario',
    keys: ['beneficiario', 'payee', 'comercio', 'destinatario', 'nombre'],
  },
  { field: 'tipo', keys: ['tipo', 'type', 'movimiento'] },
]

function detectOneHeader(header: string): ImportField {
  const h = norm(header)
  if (!h) return 'ignorar'
  for (const { field, keys } of FIELD_KEYWORDS) {
    if (keys.some((k) => h.includes(k))) return field
  }
  return 'ignorar'
}

/** Detecta el mapeo de columnas por encabezado. Cada campo se asigna una sola vez. */
export function detectMapping(headers: string[]): ImportField[] {
  const used = new Set<ImportField>()
  return headers.map((h) => {
    const field = detectOneHeader(h)
    if (field === 'ignorar' || used.has(field)) return 'ignorar'
    used.add(field)
    return field
  })
}

// ------------------------------------------------------------- montos ---

/**
 * Acepta "$1,250.50", "1.250,50", "1250,50", "1,250", "-50.25" y "(100.00)"
 * (paréntesis = negativo, como en estados de cuenta). Reglas de separadores:
 * si hay punto y coma, el último es el decimal; si solo hay coma, es decimal
 * cuando va seguida de 1-2 dígitos, y miles en los demás casos; si solo hay
 * punto, es decimal (formato es-MX). Devuelve null si no es numérico.
 */
export function parseImportAmount(raw: string): number | null {
  let s = raw.trim()
  if (!s) return null
  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1).trim()
  }
  s = s.replace(/[$€£¥\s\u00a0]/g, '')
  if (s.startsWith('-')) {
    negative = true
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  }
  if (!/^[\d.,]+$/.test(s)) return null
  // Miles válidos: primer grupo de 1-3 dígitos y los demás de exactamente 3.
  const validThousands = (value: string, sep: string) => {
    const groups = value.split(sep)
    return (
      groups.length > 1 &&
      /^\d{1,3}$/.test(groups[0]) &&
      groups.slice(1).every((g) => /^\d{3}$/.test(g))
    )
  }
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) {
      if (!validThousands(s.slice(0, lastComma), '.')) return null
      s = s.replace(/\./g, '').replace(',', '.')
    } else {
      if (!validThousands(s.slice(0, lastDot), ',')) return null
      s = s.replace(/,/g, '')
    }
  } else if (lastComma !== -1) {
    const after = s.slice(lastComma + 1)
    const commas = (s.match(/,/g) ?? []).length
    if (commas === 1 && /^\d{1,2}$/.test(after)) s = s.replace(',', '.')
    else if (validThousands(s, ',')) s = s.replace(/,/g, '')
    else return null
  } else if ((s.match(/\./g) ?? []).length > 1) {
    if (!validThousands(s, '.')) return null
    const parts = s.split('.')
    const dec = parts.pop() as string
    s = `${parts.join('')}.${dec}`
  }
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return round2(negative ? -n : n)
}

// ------------------------------------------------------------- fechas ---

export type DateOrder = 'dmy' | 'mdy'

function toIsoLocal(
  year: number,
  month: number,
  day: number,
  hour = 12,
  minute = 0,
): string | null {
  const dt = new Date(year, month - 1, day, hour, minute, 0)
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null
  }
  return dt.toISOString()
}

function fullYear(y: number): number {
  if (y < 100) return y >= 70 ? 1900 + y : 2000 + y
  return y
}

/**
 * Acepta YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY, DD-MM-YYYY y DD/MM/YY (o
 * MM/DD/... con dateOrder 'mdy'), con hora opcional "HH:mm". Para fechas
 * ambiguas (los dos primeros números ≤ 12) manda dateOrder: 'dmy' es el
 * formato mexicano y el defecto; 'mdy' es el de QIF/Quicken. Devuelve ISO
 * (mediodía local, para que el día calendario no se mueva por zona horaria)
 * o null si la fecha no existe.
 */
export function parseImportDate(raw: string, dateOrder: DateOrder = 'dmy'): string | null {
  const s = raw.trim()
  if (!s) return null
  const m = s.match(
    /^(\d{1,4})[-/](\d{1,2})[-/](\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  )
  if (!m) return null
  const [, a, b, c, hh, mm] = m
  const hour = hh !== undefined ? Number(hh) : 12
  const minute = mm !== undefined ? Number(mm) : 0
  if (hour > 23 || minute > 59) return null
  if (a.length === 4) {
    // Año primero: YYYY-MM-DD.
    return toIsoLocal(Number(a), Number(b), Number(c), hour, minute)
  }
  if (c.length === 4 || Number(c) > 31) {
    // Año al final con 4 dígitos (o número imposible como día).
    const year = fullYear(Number(c))
    const first = Number(a)
    const second = Number(b)
    return dateOrder === 'dmy'
      ? toIsoLocal(year, second, first, hour, minute)
      : toIsoLocal(year, first, second, hour, minute)
  }
  // Año de 2 dígitos al final.
  const year = fullYear(Number(c))
  const first = Number(a)
  const second = Number(b)
  return dateOrder === 'dmy'
    ? toIsoLocal(year, second, first, hour, minute)
    : toIsoLocal(year, first, second, hour, minute)
}

// ------------------------------------------------------------ candidatos ---

/** Una fila del archivo ya mapeada a campos, antes de validar. */
export interface ImportCandidate {
  rowNumber: number
  fecha: string
  monto: string
  cargo: string
  abono: string
  descripcion: string
  categoria: string
  beneficiario: string
  cuenta: string
  cuentaDestino: string
  tipo: string
}

function emptyCandidate(rowNumber: number): ImportCandidate {
  return {
    rowNumber,
    fecha: '',
    monto: '',
    cargo: '',
    abono: '',
    descripcion: '',
    categoria: '',
    beneficiario: '',
    cuenta: '',
    cuentaDestino: '',
    tipo: '',
  }
}

export function csvRowsToCandidates(
  rows: string[][],
  mapping: ImportField[],
): ImportCandidate[] {
  return rows.map((cells, i) => {
    const c = emptyCandidate(i + 2) // +2: fila 1 es el encabezado
    cells.forEach((value, col) => {
      const field = mapping[col]
      if (!field || field === 'ignorar') return
      if (field === 'fecha') c.fecha = value
      else if (field === 'monto') c.monto = value
      else if (field === 'cargo') c.cargo = value
      else if (field === 'abono') c.abono = value
      else if (field === 'descripcion') c.descripcion = value
      else if (field === 'categoria') c.categoria = value
      else if (field === 'beneficiario') c.beneficiario = value
      else if (field === 'cuenta') c.cuenta = value
      else if (field === 'cuenta_destino') c.cuentaDestino = value
      else if (field === 'tipo') c.tipo = value
    })
    return c
  })
}

// ------------------------------------------------------------------ QIF ---

/**
 * Parser QIF básico. Registros separados por una línea con ^; por registro:
 * D fecha, T monto, P beneficiario, C categoría, L cuenta (o [Cuenta destino]
 * para transferencia), M nota. Las fechas QIF son MM/DD/AA (Quicken).
 */
export function parseQif(text: string): ImportCandidate[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const out: ImportCandidate[] = []
  let current = emptyCandidate(1)
  let hasContent = false
  let recordIndex = 0
  const flush = () => {
    if (!hasContent) return
    recordIndex++
    current.rowNumber = recordIndex
    out.push(current)
    current = emptyCandidate(recordIndex + 1)
    hasContent = false
  }
  for (const line of clean.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const code = trimmed[0]
    const value = trimmed.slice(1).trim()
    if (code === '^') {
      flush()
      continue
    }
    hasContent = true
    if (code === 'D') current.fecha = value
    else if (code === 'T') current.monto = value
    else if (code === 'P') current.beneficiario = value
    else if (code === 'M') current.descripcion = current.descripcion
      ? `${current.descripcion} ${value}`
      : value
    else if (code === 'C') {
      // En QIF real C es el estado de conciliación ('*', 'X', 'R', 'c');
      // eso no es una categoría y se ignora.
      if (value.length > 1) current.categoria = value
    } else if (code === 'L') {
      const dest = value.match(/^\[(.+)\]$/)
      if (dest) current.cuentaDestino = dest[1].trim()
      else if (value) current.cuenta = value
    }
  }
  flush()
  return out
}

// ---------------------------------------------------------- validación ---

export interface ParsedImport {
  occurredAt: string
  /** Siempre positivo; el signo lo da `type`. */
  amount: number
  type: TxType
  accountId: string
  destAccountId: string | null
  categoryName: string
  payeeName: string
  note: string
}

export interface ValidatedRow {
  candidate: ImportCandidate
  /** Motivos de error; con al menos uno la fila no se importa. */
  errors: string[]
  /** Posible duplicado de un movimiento ya existente o del propio archivo. */
  isDuplicate: boolean
  /** La categoría no existe y se crearía al importar (no es error). */
  newCategory: boolean
  /** El beneficiario no existe y se crearía al importar (no es error). */
  newPayee: boolean
  parsed: ParsedImport | null
}

export interface ValidateContext {
  accounts: Account[]
  categories: Category[]
  payees: Payee[]
  existing: Tx[]
  /**
   * Si es true, una categoría inexistente se marca como nueva (se creará al
   * importar) en vez de ser error. La página Importar lo usa en true.
   */
  createMissingCategories?: boolean
  /** Cuenta por defecto cuando la fila no trae cuenta (p. ej. QIF sin L). */
  defaultAccountId?: string
  /** Orden de fecha para fechas ambiguas; 'dmy' (MX, defecto) o 'mdy' (QIF). */
  dateOrder?: DateOrder
}

const TYPE_WORDS: { type: TxType; words: string[] }[] = [
  { type: 'gasto', words: ['gasto', 'egreso', 'retiro', 'cargo', 'debit', 'debito', 'expense', 'compra'] },
  { type: 'ingreso', words: ['ingreso', 'abono', 'deposito', 'credit', 'credito', 'income', 'venta'] },
  { type: 'transferencia', words: ['transferencia', 'transfer', 'traspaso'] },
]

function typeFromWord(raw: string): TxType | null {
  const w = norm(raw)
  if (!w) return null
  for (const { type, words } of TYPE_WORDS) {
    if (words.some((k) => w === k || w.includes(k))) return type
  }
  return null
}

/** Día calendario local (YYYY-MM-DD) de un ISO, para comparar duplicados. */
export function dayKey(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function validateCandidates(
  candidates: ImportCandidate[],
  ctx: ValidateContext,
): ValidatedRow[] {
  const accountByName = new Map(ctx.accounts.map((a) => [norm(a.name), a]))
  const defaultAccount = ctx.defaultAccountId
    ? ctx.accounts.find((a) => a.id === ctx.defaultAccountId)
    : undefined
  const existingKeys = new Set(
    ctx.existing.map(
      (t) => `${dayKey(t.occurred_at)}|${round2(Number(t.amount))}|${t.account_id}`,
    ),
  )
  const seenKeys = new Set<string>()
  const createCategories = ctx.createMissingCategories ?? false

  return candidates.map((c) => {
    const errors: string[] = []
    let parsed: ParsedImport | null = null
    let isDuplicate = false
    let newCategory = false
    let newPayee = false

    // Fecha.
    const occurredAt = parseImportDate(c.fecha, ctx.dateOrder ?? 'dmy')
    if (!c.fecha.trim()) errors.push('Falta la fecha')
    else if (!occurredAt) errors.push(`Fecha inválida: ${c.fecha.trim()}`)

    // Monto: columna monto, o cargo/abono (estados de cuenta con dos columnas).
    let signedAmount: number | null = null
    if (c.monto.trim() !== '') {
      signedAmount = parseImportAmount(c.monto)
      if (signedAmount === null) errors.push(`Monto no numérico: ${c.monto.trim()}`)
    } else if (c.cargo.trim() !== '' || c.abono.trim() !== '') {
      const cargo = c.cargo.trim() === '' ? 0 : parseImportAmount(c.cargo)
      const abono = c.abono.trim() === '' ? 0 : parseImportAmount(c.abono)
      if (cargo === null) errors.push(`Cargo no numérico: ${c.cargo.trim()}`)
      else if (abono === null) errors.push(`Abono no numérico: ${c.abono.trim()}`)
      else signedAmount = round2(abono - cargo)
    } else {
      errors.push('Falta el monto')
    }
    if (signedAmount !== null && signedAmount === 0) {
      errors.push('El monto debe ser distinto de 0')
    }

    // Tipo.
    let type: TxType | null = typeFromWord(c.tipo)
    if (!type && c.cuentaDestino.trim() !== '') type = 'transferencia'
    if (!type && signedAmount !== null) type = signedAmount < 0 ? 'gasto' : 'ingreso'

    // Cuenta (obligatoria) y cuenta destino.
    const account = c.cuenta.trim()
      ? accountByName.get(norm(c.cuenta))
      : defaultAccount
    if (!c.cuenta.trim() && !defaultAccount) errors.push('Falta la cuenta')
    else if (c.cuenta.trim() && !account) errors.push(`Cuenta inexistente: ${c.cuenta.trim()}`)
    const destAccount = c.cuentaDestino.trim()
      ? accountByName.get(norm(c.cuentaDestino))
      : undefined
    if (c.cuentaDestino.trim() && !destAccount) {
      errors.push(`Cuenta destino inexistente: ${c.cuentaDestino.trim()}`)
    }
    if (type === 'transferencia' && account && destAccount && account.id === destAccount.id) {
      errors.push('La cuenta destino debe ser distinta de la cuenta origen')
    }
    if (type === 'transferencia' && !c.cuentaDestino.trim()) {
      errors.push('La transferencia necesita una cuenta destino')
    }

    // Categoría: solo para gasto/ingreso. Si no existe, se crea al importar
    // (o es error si createMissingCategories es false).
    const categoryName = c.categoria.trim()
    if (type && type !== 'transferencia' && categoryName) {
      const kind = type === 'gasto' ? 'gasto' : 'ingreso'
      const found = ctx.categories.some(
        (cat) => cat.kind === kind && norm(cat.name) === norm(categoryName),
      )
      if (!found) {
        if (createCategories) newCategory = true
        else errors.push(`Categoría inexistente: ${categoryName}`)
      }
    }

    // Beneficiario: si no existe, se crea al importar (nunca es error).
    const payeeName = c.beneficiario.trim()
    if (payeeName) {
      newPayee = !ctx.payees.some((p) => norm(p.name) === norm(payeeName))
    }

    if (errors.length === 0 && occurredAt && signedAmount !== null && type && account) {
      parsed = {
        occurredAt,
        amount: Math.abs(signedAmount),
        type,
        accountId: account.id,
        destAccountId: type === 'transferencia' ? destAccount?.id ?? null : null,
        categoryName: type === 'transferencia' ? '' : categoryName,
        payeeName,
        note: c.descripcion.trim().slice(0, 300),
      }
      const key = `${dayKey(occurredAt)}|${round2(parsed.amount)}|${account.id}`
      if (existingKeys.has(key) || seenKeys.has(key)) isDuplicate = true
      seenKeys.add(key)
    }

    return { candidate: c, errors, isDuplicate, newCategory, newPayee, parsed }
  })
}
