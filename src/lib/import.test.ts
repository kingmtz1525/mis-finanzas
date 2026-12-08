import { describe, expect, it } from 'vitest'
import {
  csvRowsToCandidates,
  dayKey,
  detectMapping,
  parseCsv,
  parseImportAmount,
  parseImportDate,
  parseQif,
  validateCandidates,
} from './import'
import { monthTotals, type Account, type Category, type Payee, type Tx } from './finance2'

function account(partial: Partial<Account>): Account {
  return {
    id: 'a1',
    user_id: 'u',
    type: 'banco',
    name: 'Banco',
    currency: 'MXN',
    initial_balance: 0,
    is_active: true,
    created_at: '',
    ...partial,
  }
}

function category(partial: Partial<Category>): Category {
  return {
    id: 'c1',
    user_id: 'u',
    name: 'Comida',
    group_name: 'Casa',
    kind: 'gasto',
    icon: '',
    color: '#166534',
    is_active: true,
    created_at: '',
    ...partial,
  }
}

function payee(partial: Partial<Payee>): Payee {
  return { id: 'p1', user_id: 'u', name: 'OXXO', kind: 'comercio', ...partial }
}

function tx(partial: Partial<Tx>): Tx {
  return {
    id: 't1',
    user_id: 'u',
    type: 'gasto',
    account_id: 'a1',
    dest_account_id: null,
    amount: 0,
    currency: 'MXN',
    exchange_rate: null,
    occurred_at: '2026-12-05T12:00:00',
    category_id: null,
    note: '',
    payee_id: null,
    status: 'confirmado',
    attachment_ref: null,
    is_recurring: false,
    recurring_rule_id: null,
    transfer_fee: 0,
    created_at: '',
    deleted_at: null,
    trip_id: null,
    ...partial,
  }
}

const ACCOUNTS = [
  account({ id: 'a1', name: 'Banco' }),
  account({ id: 'a2', type: 'efectivo', name: 'Efectivo' }),
]
const CATEGORIES = [
  category({ id: 'c1', name: 'Comida', kind: 'gasto' }),
  category({ id: 'c2', name: 'Sueldo', kind: 'ingreso' }),
]
const PAYEES = [payee({ id: 'p1', name: 'OXXO' })]

describe('parseCsv', () => {
  it('separa campos simples y encabezados', () => {
    const { headers, rows } = parseCsv('Fecha,Monto,Descripcion\n2026-12-05,250,Super\n')
    expect(headers).toEqual(['Fecha', 'Monto', 'Descripcion'])
    expect(rows).toEqual([['2026-12-05', '250', 'Super']])
  })

  it('maneja comas dentro de campo entre comillas', () => {
    const { rows } = parseCsv('Fecha,Descripcion\n2026-12-05,"Super, S.A. de C.V."\n')
    expect(rows).toEqual([['2026-12-05', 'Super, S.A. de C.V.']])
  })

  it('maneja saltos de línea dentro de un campo entre comillas', () => {
    const { rows } = parseCsv('Fecha,Nota\n2026-12-05,"primera línea\nsegunda línea"\n2026-12-06,simple\n')
    expect(rows).toEqual([
      ['2026-12-05', 'primera línea\nsegunda línea'],
      ['2026-12-06', 'simple'],
    ])
  })

  it('maneja comillas escapadas ("") y CRLF', () => {
    const { rows } = parseCsv('Fecha,Nota\r\n2026-12-05,"dijo ""hola"""\r\n')
    expect(rows).toEqual([['2026-12-05', 'dijo "hola"']])
  })

  it('descarta líneas vacías y acepta última línea sin salto', () => {
    const { headers, rows } = parseCsv('\nFecha,Monto\n\n2026-12-05,100')
    expect(headers).toEqual(['Fecha', 'Monto'])
    expect(rows).toEqual([['2026-12-05', '100']])
  })
})

describe('detectMapping', () => {
  it('detecta encabezados en español', () => {
    expect(detectMapping(['Fecha', 'Monto', 'Descripción', 'Categoría', 'Cuenta'])).toEqual([
      'fecha',
      'monto',
      'descripcion',
      'categoria',
      'cuenta',
    ])
  })

  it('detecta encabezados en inglés y compuestos', () => {
    expect(
      detectMapping(['Date', 'Amount', 'Description', 'Category', 'Account', 'Payee']),
    ).toEqual(['fecha', 'monto', 'descripcion', 'categoria', 'cuenta', 'beneficiario'])
  })

  it('prefiere cuenta destino sobre cuenta y no repite campos', () => {
    expect(detectMapping(['Cuenta destino', 'Cuenta origen', 'Importe'])).toEqual([
      'cuenta_destino',
      'cuenta',
      'monto',
    ])
    expect(detectMapping(['Monto', 'Total'])).toEqual(['monto', 'ignorar'])
  })

  it('detecta cargo y abono de estados de cuenta', () => {
    expect(detectMapping(['Fecha', 'Cargo', 'Abono', 'Concepto'])).toEqual([
      'fecha',
      'cargo',
      'abono',
      'descripcion',
    ])
  })

  it('ignora encabezados desconocidos', () => {
    expect(detectMapping(['Folio', 'Fecha'])).toEqual(['ignorar', 'fecha'])
  })
})

describe('parseImportAmount', () => {
  it('acepta formatos mexicanos y con símbolo de moneda', () => {
    expect(parseImportAmount('1250')).toBe(1250)
    expect(parseImportAmount('$1,250.50')).toBe(1250.5)
    expect(parseImportAmount('1250,50')).toBe(1250.5)
    expect(parseImportAmount('1.250,50')).toBe(1250.5)
    expect(parseImportAmount('1,250')).toBe(1250)
    expect(parseImportAmount('-50.25')).toBe(-50.25)
    expect(parseImportAmount('(100.00)')).toBe(-100)
  })

  it('devuelve null cuando no es numérico', () => {
    expect(parseImportAmount('')).toBeNull()
    expect(parseImportAmount('abc')).toBeNull()
    expect(parseImportAmount('12.34.56.78')).toBeNull()
    expect(parseImportAmount('$')).toBeNull()
  })
})

describe('parseImportDate', () => {
  it('acepta ISO y formato mexicano DD/MM/YYYY', () => {
    expect(parseImportDate('2026-12-05')?.slice(0, 10)).toBe('2026-12-05')
    expect(parseImportDate('05/12/2026')?.slice(0, 10)).toBe('2026-12-05')
    expect(parseImportDate('05-12-2026')?.slice(0, 10)).toBe('2026-12-05')
    expect(parseImportDate('05/12/26')?.slice(0, 10)).toBe('2026-12-05')
  })

  it('acepta MM/DD con dateOrder mdy (QIF)', () => {
    expect(parseImportDate('12/05/2026', 'mdy')?.slice(0, 10)).toBe('2026-12-05')
    expect(parseImportDate('12/5/26', 'mdy')?.slice(0, 10)).toBe('2026-12-05')
  })

  it('rechaza fechas que no existen', () => {
    expect(parseImportDate('31/02/2026')).toBeNull()
    expect(parseImportDate('2026-13-01')).toBeNull()
    expect(parseImportDate('ayer')).toBeNull()
    expect(parseImportDate('')).toBeNull()
  })
})

describe('validateCandidates', () => {
  const baseCtx = {
    accounts: ACCOUNTS,
    categories: CATEGORIES,
    payees: PAYEES,
    existing: [] as Tx[],
    createMissingCategories: true,
  }

  function candidatesFromCsv(text: string) {
    const { headers, rows } = parseCsv(text)
    return csvRowsToCandidates(rows, detectMapping(headers))
  }

  it('valida una fila correcta: gasto por signo negativo', () => {
    const [row] = validateCandidates(
      candidatesFromCsv('Fecha,Monto,Descripción,Categoría,Cuenta\n2026-12-05,-250,Super,Comida,Banco\n'),
      baseCtx,
    )
    expect(row.errors).toEqual([])
    expect(row.isDuplicate).toBe(false)
    expect(row.parsed).toMatchObject({
      amount: 250,
      type: 'gasto',
      accountId: 'a1',
      categoryName: 'Comida',
      note: 'Super',
    })
  })

  it('infiere ingreso por signo positivo y marca beneficiario nuevo', () => {
    const [row] = validateCandidates(
      candidatesFromCsv('Fecha,Monto,Beneficiario,Cuenta\n2026-12-05,15000,Nómina,Banco\n'),
      baseCtx,
    )
    expect(row.errors).toEqual([])
    expect(row.parsed?.type).toBe('ingreso')
    expect(row.newPayee).toBe(true)
    expect(row.newCategory).toBe(false)
  })

  it('marca categoría nueva cuando no existe y no es error', () => {
    const [row] = validateCandidates(
      candidatesFromCsv('Fecha,Monto,Categoría,Cuenta\n2026-12-05,-100,Gasolina,Banco\n'),
      baseCtx,
    )
    expect(row.errors).toEqual([])
    expect(row.newCategory).toBe(true)
    expect(row.parsed?.categoryName).toBe('Gasolina')
  })

  it('reporta el motivo de cada error por fila', () => {
    const rows = validateCandidates(
      candidatesFromCsv(
        'Fecha,Monto,Categoría,Cuenta\n' +
          '31/02/2026,-100,Comida,Banco\n' +
          '2026-12-05,abc,Comida,Banco\n' +
          '2026-12-05,-100,Comida,Tarjeta que no existe\n' +
          '2026-12-05,0,Comida,Banco\n',
      ),
      baseCtx,
    )
    expect(rows[0].errors).toEqual(['Fecha inválida: 31/02/2026'])
    expect(rows[1].errors).toEqual(['Monto no numérico: abc'])
    expect(rows[2].errors).toEqual(['Cuenta inexistente: Tarjeta que no existe'])
    expect(rows[3].errors).toEqual(['El monto debe ser distinto de 0'])
    expect(rows.every((r) => r.parsed === null)).toBe(true)
  })

  it('con createMissingCategories en false, la categoría inexistente es error', () => {
    const [row] = validateCandidates(
      candidatesFromCsv('Fecha,Monto,Categoría,Cuenta\n2026-12-05,-100,Gasolina,Banco\n'),
      { ...baseCtx, createMissingCategories: false },
    )
    expect(row.errors).toEqual(['Categoría inexistente: Gasolina'])
  })

  it('detecta duplicados contra movimientos existentes (mismo día, monto y cuenta)', () => {
    const existing = [
      tx({ occurred_at: '2026-12-05T15:00:00', amount: 250, account_id: 'a1' }),
    ]
    const [row] = validateCandidates(
      candidatesFromCsv('Fecha,Monto,Categoría,Cuenta\n2026-12-05,-250,Comida,Banco\n'),
      { ...baseCtx, existing },
    )
    expect(row.errors).toEqual([])
    expect(row.isDuplicate).toBe(true)
  })

  it('no marca duplicado si cambia el día, el monto o la cuenta', () => {
    const existing = [
      tx({ occurred_at: '2026-12-05T15:00:00', amount: 250, account_id: 'a1' }),
    ]
    const rows = validateCandidates(
      candidatesFromCsv(
        'Fecha,Monto,Categoría,Cuenta\n' +
          '2026-12-06,-250,Comida,Banco\n' +
          '2026-12-05,-251,Comida,Banco\n' +
          '2026-12-05,-250,Comida,Efectivo\n',
      ),
      { ...baseCtx, existing },
    )
    expect(rows.every((r) => !r.isDuplicate)).toBe(true)
  })

  it('detecta duplicados dentro del propio archivo', () => {
    const rows = validateCandidates(
      candidatesFromCsv(
        'Fecha,Monto,Categoría,Cuenta\n2026-12-05,-250,Comida,Banco\n2026-12-05,-250,Comida,Banco\n',
      ),
      baseCtx,
    )
    expect(rows[0].isDuplicate).toBe(false)
    expect(rows[1].isDuplicate).toBe(true)
  })

  it('resuelve cargo/abono y rechaza transferencia sin destino o a la misma cuenta', () => {
    const rows = validateCandidates(
      candidatesFromCsv(
        'Fecha,Cargo,Abono,Cuenta,Cuenta destino,Tipo\n' +
          '2026-12-05,300,,Banco,,\n' +
          '2026-12-05,,500,Banco,,\n' +
          '2026-12-05,1000,,Banco,Efectivo,Transferencia\n' +
          '2026-12-05,1000,,Banco,Banco,Transferencia\n',
      ),
      baseCtx,
    )
    expect(rows[0].parsed).toMatchObject({ amount: 300, type: 'gasto' })
    expect(rows[1].parsed).toMatchObject({ amount: 500, type: 'ingreso' })
    expect(rows[2].parsed).toMatchObject({
      amount: 1000,
      type: 'transferencia',
      accountId: 'a1',
      destAccountId: 'a2',
    })
    expect(rows[3].errors).toEqual([
      'La cuenta destino debe ser distinta de la cuenta origen',
    ])
  })

  it('una transferencia importada no se cuenta como gasto en los totales', () => {
    const [row] = validateCandidates(
      candidatesFromCsv(
        'Fecha,Monto,Cuenta,Cuenta destino,Tipo\n2026-12-05,1000,Banco,Efectivo,Transferencia\n',
      ),
      baseCtx,
    )
    expect(row.parsed?.type).toBe('transferencia')
    const imported = tx({
      id: 'imp1',
      type: row.parsed?.type as Tx['type'],
      account_id: row.parsed?.accountId ?? '',
      dest_account_id: row.parsed?.destAccountId ?? null,
      amount: row.parsed?.amount ?? 0,
      occurred_at: row.parsed?.occurredAt ?? '',
    })
    const totals = monthTotals([imported], 2026, 11)
    expect(totals.gastos).toBe(0)
    expect(totals.ingresos).toBe(0)
    // Y un gasto normal del mismo monto sí contaría.
    const asExpense = monthTotals([{ ...imported, type: 'gasto' }], 2026, 11)
    expect(asExpense.gastos).toBe(1000)
  })

  it('dayKey agrupa por día calendario local', () => {
    expect(dayKey('2026-12-05T00:30:00')).toBe('2026-12-05')
    expect(dayKey('2026-12-05T23:59:00')).toBe('2026-12-05')
  })
})

describe('parseQif', () => {
  it('parsea registros separados por ^ con D, T, P, C, L y M', () => {
    const candidates = parseQif(
      '!Type:Bank\n' +
        'D12/05/2026\n' +
        'T-250.00\n' +
        'PSuper\n' +
        'CComida\n' +
        'LBanco\n' +
        'MCompra semanal\n' +
        '^\n' +
        'D12/06/2026\n' +
        'T15000.00\n' +
        'PNómina\n' +
        'CSueldo\n' +
        'LBanco\n' +
        '^\n',
    )
    expect(candidates).toHaveLength(2)
    expect(candidates[0]).toMatchObject({
      fecha: '12/05/2026',
      monto: '-250.00',
      beneficiario: 'Super',
      categoria: 'Comida',
      cuenta: 'Banco',
      descripcion: 'Compra semanal',
    })
    const [r1, r2] = validateCandidates(candidates, {
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      payees: PAYEES,
      existing: [],
      createMissingCategories: true,
      dateOrder: 'mdy',
    })
    expect(r1.errors).toEqual([])
    expect(r1.parsed).toMatchObject({ amount: 250, type: 'gasto' })
    expect(r1.parsed?.occurredAt.slice(0, 10)).toBe('2026-12-05')
    expect(r2.parsed).toMatchObject({ amount: 15000, type: 'ingreso' })
  })

  it('lee L [Cuenta] como transferencia a la cuenta destino', () => {
    const [candidate] = parseQif('D12/05/2026\nT-1000.00\nL[Efectivo]\n^\n')
    expect(candidate.cuentaDestino).toBe('Efectivo')
    const [row] = validateCandidates(
      [{ ...candidate, cuenta: 'Banco' }],
      {
        accounts: ACCOUNTS,
        categories: CATEGORIES,
        payees: PAYEES,
        existing: [],
        createMissingCategories: true,
        dateOrder: 'mdy',
      },
    )
    expect(row.errors).toEqual([])
    expect(row.parsed?.type).toBe('transferencia')
    expect(row.parsed?.destAccountId).toBe('a2')
  })

  it('ignora el estado de conciliación en C (un solo carácter)', () => {
    const [candidate] = parseQif('D12/05/2026\nT-50.00\nC*\n^\n')
    expect(candidate.categoria).toBe('')
  })
})
