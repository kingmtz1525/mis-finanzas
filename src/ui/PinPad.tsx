// Teclado numérico para el PIN de 4 dígitos (compartido por la pantalla de
// desbloqueo y los ajustes de seguridad). Sin texto decorativo.
// Estilos en index.css (.pinpad*), con las variables del sistema de diseño,
// para que el teclado se adapte al tema claro, oscuro y AMOLED.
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
    <div className="pinpad">
      <div
        className="pinpad-dots"
        role="status"
        aria-label={`${value.length} de 4 dígitos`}
      >
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={i < value.length ? 'pinpad-dot pinpad-dot-on' : 'pinpad-dot'}
          />
        ))}
      </div>
      <div className="pinpad-grid">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" className="pinpad-key" disabled={disabled} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <span />
        <button type="button" className="pinpad-key" disabled={disabled} onClick={() => press('0')}>
          0
        </button>
        <button
          type="button"
          className="pinpad-key"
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
