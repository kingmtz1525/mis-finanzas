import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assertWritable,
  isReadOnlyMode,
  setReadOnlyMode,
  subscribeReadOnly,
  useReadOnly,
} from './readOnly'

beforeEach(() => {
  setReadOnlyMode(false)
})

describe('almacén de modo solo lectura', () => {
  it('empieza desactivado', () => {
    expect(isReadOnlyMode()).toBe(false)
  })

  it('set/get consistentes al activar y desactivar', () => {
    setReadOnlyMode(true)
    expect(isReadOnlyMode()).toBe(true)
    setReadOnlyMode(false)
    expect(isReadOnlyMode()).toBe(false)
  })

  it('avisa a los suscriptores solo cuando el valor cambia', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeReadOnly(listener)
    setReadOnlyMode(true)
    expect(listener).toHaveBeenCalledTimes(1)
    setReadOnlyMode(true)
    expect(listener).toHaveBeenCalledTimes(1)
    setReadOnlyMode(false)
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    setReadOnlyMode(true)
    expect(listener).toHaveBeenCalledTimes(2)
  })
})

describe('assertWritable', () => {
  it('pasa cuando el modo solo lectura está inactivo', () => {
    expect(() => assertWritable()).not.toThrow()
  })

  it('lanza cuando el modo solo lectura está activo', () => {
    setReadOnlyMode(true)
    expect(() => assertWritable()).toThrow('El modo solo lectura está activo')
  })
})

describe('useReadOnly', () => {
  function Probe() {
    const ro = useReadOnly()
    return createElement('span', null, ro ? 'solo-lectura' : 'editable')
  }

  it('refleja el valor actual del almacén', () => {
    expect(renderToString(createElement(Probe))).toContain('editable')
    setReadOnlyMode(true)
    expect(renderToString(createElement(Probe))).toContain('solo-lectura')
  })
})
