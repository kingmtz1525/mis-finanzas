// Teclado numérico para el PIN de 4 dígitos (compartido por la pantalla de
// desbloqueo y los ajustes de seguridad). Sin texto decorativo.
import type { CSSProperties } from 'react'

const KEY_STYLE: CSSProperties = {
  height: 64,
  fontSize: '1.5rem',
  borderRadius: 12,
  border: '1px solid var(--border, #d1d5db)',
  background: 'var(--surface, #fff)',
  color: 'inherit',
  cursor: 'pointer',
}

export function PinPad({
  value,
  onChange,
  disabled,
  onComplete,
}: {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  onComplete?: (value: string) => void
}) {
  function press(digit: string) {
    if (disabled || value.length >= 4) return
    const next = value + digit
    onChange(next)
    if (next.length === 4) onComplete?.(next)
  }

  function backspace() {
    if (disabled) return
    onChange(value.slice(0, -1))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', alignItems: 'center' }}>
      <div
        style={{ display: 'flex', gap: '0.9rem' }}
        role="status"
        aria-label={`${value.length} de 4 dígitos`}
      >
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            style={{
              width: 16,
              height: 16,
              borderRadius: '50%',
              border: '2px solid var(--accent, #166534)',
              background: i < value.length ? 'var(--accent, #166534)' : 'transparent',
            }}
          />
        ))}
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 84px)',
          gap: '0.6rem',
        }}
      >
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" style={KEY_STYLE} disabled={disabled} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <span />
        <button type="button" style={KEY_STYLE} disabled={disabled} onClick={() => press('0')}>
          0
        </button>
        <button
          type="button"
          style={KEY_STYLE}
          disabled={disabled || value.length === 0}
          onClick={backspace}
          aria-label="Borrar"
        >
          ⌫
        </button>
      </div>
    </div>
  )
}
