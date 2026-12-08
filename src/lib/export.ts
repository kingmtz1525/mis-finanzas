// Exportación de informes de MIS FINANZAS (Fase 2): CSV, Excel (.xlsx) y PDF.
// Todo en español y en MXN. Sin datos ficticios: las funciones exportan
// exactamente las filas que se les pasan.
import * as XLSX from 'xlsx'
import { jsPDF } from 'jspdf'
import { money } from './money'
import type {
  AccountRow,
  BalanceSheet,
  BudgetRow,
  CashFlowPoint,
  CategoryRow,
  NetWorthPoint,
  PayeeRow,
  PeriodTotals,
  TagRow,
  YearTotals,
} from './reports'
import type { Tx } from './finance2'

export type CsvCell = string | number | null | undefined
export type CsvRows = CsvCell[][]

/** Escapa una celda CSV: comillas dobles si contiene coma, comilla o salto. */
export function escapeCsvCell(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  const s = String(value)
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

/** Convierte filas a texto CSV (con BOM para que Excel lo abra en UTF-8). */
export function toCsv(rows: CsvRows): string {
  const body = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
  return `\uFEFF${body}\r\n`
}

// ------------------------------------------------------------- descarga ---

/** Dispara la descarga de un archivo en el navegador. */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function downloadCsv(filename: string, csv: string): void {
  downloadBlob(filename, new Blob([csv], { type: 'text/csv;charset=utf-8' }))
}

export function downloadXlsx(filename: string, wb: XLSX.WorkBook): void {
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  downloadBlob(
    filename,
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
}

export function downloadPdf(filename: string, doc: jsPDF): void {
  doc.save(filename)
}

// -------------------------------------------------- filas de movimientos ---

const TX_TYPE_LABELS: Record<Tx['type'], string> = {
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  transferencia: 'Transferencia',
}

const TX_STATUS_LABELS: Record<Tx['status'], string> = {
  pendiente: 'Pendiente',
  confirmado: 'Confirmado',
  conciliado: 'Conciliado',
}

/** Filas de movimientos para CSV/Excel: encabezados en español, montos en MXN. */
export function transactionRows(
  txs: Tx[],
  opts: {
    accountName?: (id: string) => string
    categoryName?: (id: string | null) => string
    payeeName?: (id: string | null) => string
  } = {},
): CsvRows {
  const rows: CsvRows = [
    ['Fecha', 'Tipo', 'Cuenta', 'Cuenta destino', 'Categoría', 'Beneficiario', 'Nota', 'Monto (MXN)', 'Moneda', 'Estado'],
  ]
  for (const tx of txs) {
    rows.push([
      new Date(tx.occurred_at).toLocaleDateString('es-MX'),
      TX_TYPE_LABELS[tx.type],
      opts.accountName?.(tx.account_id) ?? tx.account_id,
      tx.dest_account_id ? (opts.accountName?.(tx.dest_account_id) ?? tx.dest_account_id) : '',
      opts.categoryName?.(tx.category_id) ?? tx.category_id ?? '',
      opts.payeeName?.(tx.payee_id) ?? tx.payee_id ?? '',
      tx.note ?? '',
      tx.amount,
      tx.currency,
      TX_STATUS_LABELS[tx.status],
    ])
  }
  return rows
}

// ---------------------------------------------------------------- Excel ---

export interface ReportWorkbookInput {
  title: string
  totals: PeriodTotals
  expenses: CategoryRow[]
  income: CategoryRow[]
  cashFlow: CashFlowPoint[]
  netWorth: NetWorthPoint[]
  budgets: BudgetRow[]
  accounts: AccountRow[]
  tags: TagRow[]
  payees: PayeeRow[]
  years: YearTotals[]
  transactions: CsvRows
  balance: BalanceSheet
}

/** Libro de Excel con una hoja por informe. Los montos van como números para
 *  poder sumarlos en Excel; los encabezados están en español. */
export function buildReportWorkbook(input: ReportWorkbookInput): XLSX.WorkBook {
  const wb = XLSX.utils.book_new()
  const add = (name: string, rows: (string | number)[][]) => {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name)
  }

  add('Resumen', [
    [input.title],
    [],
    ['Ingresos', input.totals.ingresos],
    ['Gastos', input.totals.gastos],
    ['Balance', input.totals.balance],
    [],
    ['Activos', input.balance.activos],
    ['Pasivos', input.balance.pasivos],
    ['Patrimonio neto', input.balance.neto],
  ])

  add('Gastos por categoría', [
    ['Categoría', 'Grupo', 'Movimientos', 'Total (MXN)', '% del total'],
    ...input.expenses.map((r) => [r.name, r.groupName, r.count, r.total, r.percent]),
  ])
  add('Ingresos por categoría', [
    ['Categoría', 'Grupo', 'Movimientos', 'Total (MXN)', '% del total'],
    ...input.income.map((r) => [r.name, r.groupName, r.count, r.total, r.percent]),
  ])
  add('Flujo mensual', [
    ['Mes', 'Ingresos (MXN)', 'Gastos (MXN)', 'Balance (MXN)'],
    ...input.cashFlow.map((p) => [p.label, p.ingresos, p.gastos, p.balance]),
  ])
  add('Patrimonio neto', [
    ['Mes', 'Activos (MXN)', 'Pasivos (MXN)', 'Patrimonio neto (MXN)'],
    ...input.netWorth.map((p) => [p.label, p.activos, p.pasivos, p.neto]),
  ])
  add('Presupuestos', [
    ['Presupuesto', 'Límite (MXN)', 'Gastado (MXN)', 'Restante (MXN)', '% usado'],
    ...input.budgets.map((r) => [r.label, r.limit, r.spent, r.remaining, r.percent]),
  ])
  add('Cuentas', [
    ['Cuenta', 'Saldo inicial (MXN)', 'Ingresos (MXN)', 'Gastos (MXN)', 'Entradas por transferencia (MXN)', 'Salidas por transferencia (MXN)', 'Comisiones (MXN)', 'Saldo final (MXN)'],
    ...input.accounts.map((r) => [
      r.account.name,
      r.saldoInicial,
      r.ingresos,
      r.gastos,
      r.transferenciasEntrada,
      r.transferenciasSalida,
      r.comisiones,
      r.saldoFinal,
    ]),
  ])
  add('Etiquetas', [
    ['Etiqueta', 'Gastos (MXN)', 'Ingresos (MXN)', 'Movimientos'],
    ...input.tags.map((r) => [r.tag.name, r.gastos, r.ingresos, r.count]),
  ])
  add('Beneficiarios', [
    ['Beneficiario', 'Gastos (MXN)', 'Ingresos (MXN)', 'Movimientos'],
    ...input.payees.map((r) => [r.name, r.gastos, r.ingresos, r.count]),
  ])
  add('Comparativa anual', [
    ['Año', 'Ingresos (MXN)', 'Gastos (MXN)', 'Balance (MXN)'],
    ...input.years.map((y) => [y.year, y.ingresos, y.gastos, y.balance]),
  ])
  add('Movimientos', input.transactions as (string | number)[][])

  return wb
}

/** El libro como ArrayBuffer listo para guardar o descargar. */
export function workbookToArrayBuffer(wb: XLSX.WorkBook): ArrayBuffer {
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
}

// ------------------------------------------------------------------- PDF ---

export interface PdfSection {
  heading: string
  head: string[]
  rows: (string | number)[][]
}

/** Construye un PDF con jsPDF: título, totales y tablas simples con texto.
 *  Devuelve el documento; quien llama decide si lo descarga o lo guarda. */
export function buildReportPdf(title: string, totals: PeriodTotals, sections: PdfSection[]): jsPDF {
  const doc = new jsPDF()
  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 14
  const lineHeight = 7
  let y = 18

  const ensureSpace = (needed: number) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 14) {
      doc.addPage()
      y = 18
    }
  }

  doc.setFontSize(16)
  doc.text(title, margin, y)
  y += 10
  doc.setFontSize(11)
  doc.text(`Ingresos: ${money(totals.ingresos)}`, margin, y)
  y += lineHeight
  doc.text(`Gastos: ${money(totals.gastos)}`, margin, y)
  y += lineHeight
  doc.text(`Balance: ${money(totals.balance)}`, margin, y)
  y += 10

  for (const section of sections) {
    if (section.rows.length === 0) continue
    ensureSpace(lineHeight * 3)
    doc.setFontSize(13)
    doc.text(section.heading, margin, y)
    y += lineHeight + 1
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.text(section.head.map((h) => String(h)).join('  |  '), margin, y)
    y += lineHeight
    doc.setFont('helvetica', 'normal')
    for (const row of section.rows) {
      ensureSpace(lineHeight)
      const line = row.map((c) => String(c)).join('  |  ')
      // Recorta líneas demasiado largas para que no se salgan de la página.
      const maxChars = Math.floor((pageWidth - margin * 2) / 2.1)
      doc.text(line.length > maxChars ? `${line.slice(0, maxChars - 1)}…` : line, margin, y)
      y += lineHeight
    }
    y += 4
  }
  return doc
}

/** El PDF como ArrayBuffer (para tests y para guardarlo sin descargar). */
export function pdfToArrayBuffer(doc: jsPDF): ArrayBuffer {
  return doc.output('arraybuffer') as ArrayBuffer
}
