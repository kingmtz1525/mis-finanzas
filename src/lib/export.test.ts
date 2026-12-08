// Tests de exportación (Fase 2): CSV, Excel y PDF.
import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import {
  buildReportPdf,
  buildReportWorkbook,
  downloadCsv,
  escapeCsvCell,
  pdfToArrayBuffer,
  toCsv,
  transactionRows,
  workbookToArrayBuffer,
} from './export'
import type { Tx } from './finance2'

describe('escapeCsvCell y toCsv', () => {
  it('escapa comas, comillas y saltos de línea', () => {
    expect(escapeCsvCell('a,b')).toBe('"a,b"')
    expect(escapeCsvCell('dijo "hola"')).toBe('"dijo ""hola"""')
    expect(escapeCsvCell('línea 1\nlínea 2')).toBe('"línea 1\nlínea 2"')
    expect(escapeCsvCell('simple')).toBe('simple')
    expect(escapeCsvCell(null)).toBe('')
    expect(escapeCsvCell(42)).toBe('42')
  })
  it('genera CSV con encabezados y filas, con BOM UTF-8', () => {
    const csv = toCsv([
      ['Categoría', 'Total (MXN)'],
      ['Comida, "la de siempre"', 123.5],
      ['Nota\ncon salto', 0],
    ])
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('Categoría,Total (MXN)')
    expect(csv).toContain('"Comida, ""la de siempre""",123.5')
    expect(csv).toContain('"Nota\ncon salto",0')
  })
})

describe('transactionRows', () => {
  it('encabezados en español y una fila por movimiento', () => {
    const txs: Tx[] = [
      {
        id: 't1',
        user_id: 'u',
        type: 'gasto',
        account_id: 'a1',
        dest_account_id: null,
        amount: 100,
        currency: 'MXN',
        exchange_rate: null,
        occurred_at: '2026-11-10T12:00:00',
        category_id: 'c1',
        note: 'Súper, "con comillas"',
        payee_id: null,
        status: 'confirmado',
        attachment_ref: null,
        is_recurring: false,
        recurring_rule_id: null,
        transfer_fee: 0,
        created_at: '',
        deleted_at: null,
        trip_id: null,
      },
    ]
    const rows = transactionRows(txs, {
      accountName: () => 'Banco',
      categoryName: () => 'Comida',
      payeeName: () => '',
    })
    expect(rows[0][0]).toBe('Fecha')
    expect(rows[1][1]).toBe('Gasto')
    expect(rows[1][2]).toBe('Banco')
    expect(rows[1][4]).toBe('Comida')
    expect(rows[1][6]).toBe('Súper, "con comillas"')
    // La nota con coma y comillas se escapa al pasar a CSV.
    expect(toCsv(rows)).toContain('"Súper, ""con comillas"""')
  })
})

describe('buildReportWorkbook', () => {
  it('genera un .xlsx no vacío con las hojas esperadas', () => {
    const wb = buildReportWorkbook({
      title: 'Informe noviembre 2026',
      totals: { ingresos: 5000, gastos: 1200, balance: 3800 },
      expenses: [
        { categoryId: 'c1', name: 'Comida', groupName: 'Casa', color: '#166534', total: 800, count: 4, percent: 66.67 },
        { categoryId: 'c2', name: 'Transporte', groupName: '', color: '#166534', total: 400, count: 2, percent: 33.33 },
      ],
      income: [
        { categoryId: 'c3', name: 'Sueldo', groupName: 'Trabajo', color: '#166534', total: 5000, count: 1, percent: 100 },
      ],
      cashFlow: [{ year: 2026, month: 10, label: 'nov 2026', ingresos: 5000, gastos: 1200, balance: 3800 }],
      netWorth: [{ year: 2026, month: 10, label: 'nov 2026', activos: 10000, pasivos: 2000, neto: 8000 }],
      budgets: [
        {
          budget: {
            id: 'b1', user_id: 'u', category_id: 'c1', group_name: null, period: 'mensual',
            limit_amount: 1000, alert_threshold: 80, custom_start: null, custom_end: null,
            is_active: true, created_at: '',
          },
          label: 'Comida', limit: 1000, spent: 800, percent: 80, remaining: 200, alert: true,
        },
      ],
      accounts: [
        {
          account: {
            id: 'a1', user_id: 'u', type: 'banco', name: 'Banco', currency: 'MXN',
            initial_balance: 0, is_active: true, created_at: '',
          },
          saldoInicial: 0, ingresos: 5000, gastos: 1200, transferenciasEntrada: 0,
          transferenciasSalida: 0, comisiones: 0, saldoFinal: 3800,
        },
      ],
      tags: [{ tag: { id: 'g1', user_id: 'u', name: 'Casa', color: '#166534' }, gastos: 800, ingresos: 0, count: 4 }],
      payees: [{ payeeId: 'p1', name: 'Tienda', gastos: 800, ingresos: 0, count: 4 }],
      years: [{ year: 2026, ingresos: 5000, gastos: 1200, balance: 3800 }],
      transactions: [['Fecha', 'Tipo'], ['10/11/2026', 'Gasto']],
      balance: { activos: 10000, pasivos: 2000, neto: 8000, accounts: [] },
    })
    expect(wb.SheetNames).toEqual([
      'Resumen',
      'Gastos por categoría',
      'Ingresos por categoría',
      'Flujo mensual',
      'Patrimonio neto',
      'Presupuestos',
      'Cuentas',
      'Etiquetas',
      'Beneficiarios',
      'Comparativa anual',
      'Movimientos',
    ])
    const buf = workbookToArrayBuffer(wb)
    expect(buf.byteLength).toBeGreaterThan(1000)
    // Se puede volver a leer: el archivo es un .xlsx válido.
    const readBack = XLSX.read(buf, { type: 'array' })
    expect(readBack.SheetNames).toContain('Gastos por categoría')
    const sheet = readBack.Sheets['Gastos por categoría']
    const rows = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1 })
    expect(rows[0][0]).toBe('Categoría')
    expect(rows[1]).toEqual(['Comida', 'Casa', 4, 800, 66.67])
  })
})

describe('buildReportPdf', () => {
  it('genera un PDF no vacío con título y secciones', () => {
    const doc = buildReportPdf(
      'Informe noviembre 2026',
      { ingresos: 5000, gastos: 1200, balance: 3800 },
      [
        {
          heading: 'Gastos por categoría',
          head: ['Categoría', 'Total'],
          rows: [['Comida', '$800.00'], ['Transporte', '$400.00']],
        },
        { heading: 'Sección vacía', head: ['A'], rows: [] },
      ],
    )
    const buf = pdfToArrayBuffer(doc)
    expect(buf.byteLength).toBeGreaterThan(500)
    const text = new TextDecoder('latin1').decode(buf)
    expect(text).toContain('Informe noviembre 2026')
    expect(text).toContain('Comida')
  })
  it('muchas filas no rompen el PDF (salta de página)', () => {
    const rows = Array.from({ length: 120 }, (_, i) => [`Categoría ${i}`, `$${i}.00`])
    const doc = buildReportPdf(
      'Informe largo',
      { ingresos: 0, gastos: 0, balance: 0 },
      [{ heading: 'Muchas filas', head: ['Categoría', 'Total'], rows }],
    )
    expect(doc.getNumberOfPages()).toBeGreaterThan(1)
    expect(pdfToArrayBuffer(doc).byteLength).toBeGreaterThan(1000)
  })
})

describe('downloadCsv', () => {
  it('dispara una descarga con un enlace temporal', () => {
    // Vitest corre en node (sin DOM): se simulan document y URL con lo mínimo
    // que usa downloadBlob. No se instala jsdom: solo xlsx y jspdf son
    // dependencias nuevas permitidas.
    const clicks: string[] = []
    const fakeAnchor = {
      href: '',
      download: '',
      click: () => clicks.push(fakeAnchor.download),
      remove: () => {},
    }
    const g = globalThis as unknown as Record<string, unknown>
    const origDoc = g.document
    const origURL = g.URL
    g.document = {
      createElement: () => fakeAnchor,
      body: { appendChild: () => {} },
    }
    g.URL = { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }
    try {
      downloadCsv('prueba.csv', 'a,b\r\n1,2\r\n')
      expect(clicks).toEqual(['prueba.csv'])
    } finally {
      if (origDoc === undefined) delete g.document
      else g.document = origDoc
      g.URL = origURL
    }
  })
})
