import { describe, expect, it } from 'vitest'
import {
  ALL_CARDS,
  DEFAULT_LAYOUT,
  moveCard,
  normalizeLayout,
  toggleCard,
} from './dashboardLayout'

describe('normalizeLayout', () => {
  it('null devuelve el predeterminado (todas las tarjetas, en orden)', () => {
    expect(normalizeLayout(null)).toEqual(DEFAULT_LAYOUT)
    expect(DEFAULT_LAYOUT).toEqual([
      'saldo',
      'mes',
      'accesos',
      'grafica',
      'comparacion',
      'presupuestos',
      'proximos',
      'recordatorios',
      'tarjetas',
      'deudas',
      'negocio',
    ])
  })

  it('respeta el orden guardado y quita ids desconocidos y duplicados', () => {
    expect(
      normalizeLayout({ visible: ['negocio', 'saldo', 'inexistente', 'saldo', 'mes'] }),
    ).toEqual([
      'negocio',
      'saldo',
      'mes',
      'accesos',
      'grafica',
      'comparacion',
      'presupuestos',
      'proximos',
      'recordatorios',
      'tarjetas',
      'deudas',
    ])
  })

  it('agrega al final las tarjetas que falten, en orden predeterminado', () => {
    expect(normalizeLayout({ visible: ['mes'] })).toEqual([
      'mes',
      'saldo',
      'accesos',
      'grafica',
      'comparacion',
      'presupuestos',
      'proximos',
      'recordatorios',
      'tarjetas',
      'deudas',
      'negocio',
    ])
  })

  it('la lista vacía recupera todas las tarjetas', () => {
    expect(normalizeLayout({ visible: [] })).toEqual(DEFAULT_LAYOUT)
  })

  it('cada id de ALL_CARDS tiene etiqueta en español', () => {
    expect(ALL_CARDS.length).toBe(11)
    for (const c of ALL_CARDS) {
      expect(c.label.length).toBeGreaterThan(0)
    }
  })
})

describe('toggleCard', () => {
  it('oculta una tarjeta visible y la quita de la lista', () => {
    expect(toggleCard(['saldo', 'mes', 'negocio'], 'mes')).toEqual(['saldo', 'negocio'])
  })

  it('muestra una tarjeta oculta agregándola al final', () => {
    expect(toggleCard(['saldo'], 'negocio')).toEqual(['saldo', 'negocio'])
  })

  it('ignora ids desconocidos sin cambiar la lista', () => {
    expect(toggleCard(['saldo'], 'inexistente')).toEqual(['saldo'])
  })
})

describe('moveCard', () => {
  it('sube y baja una tarjeta un lugar', () => {
    expect(moveCard(['saldo', 'mes', 'negocio'], 'mes', 'up')).toEqual([
      'mes',
      'saldo',
      'negocio',
    ])
    expect(moveCard(['saldo', 'mes', 'negocio'], 'mes', 'down')).toEqual([
      'saldo',
      'negocio',
      'mes',
    ])
  })

  it('en los bordes no hace nada', () => {
    expect(moveCard(['saldo', 'mes'], 'saldo', 'up')).toEqual(['saldo', 'mes'])
    expect(moveCard(['saldo', 'mes'], 'mes', 'down')).toEqual(['saldo', 'mes'])
  })

  it('si la tarjeta no está visible no hace nada y no muta la lista', () => {
    const visible = ['saldo', 'mes']
    expect(moveCard(visible, 'negocio', 'up')).toEqual(['saldo', 'mes'])
    expect(visible).toEqual(['saldo', 'mes'])
  })
})
