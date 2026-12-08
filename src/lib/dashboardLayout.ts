// Tablero personalizable (MIS FINANZAS, Fase 4): lógica pura, sin Supabase.
//
// Los ids de tarjetas son EXACTOS y en el orden en que aparecen en
// src/pages/Home.tsx. El guardado en la base lo hace setDashboardLayout
// de pin.ts (dashboard_layout: { visible: string[] } | null); aquí solo se
// decide qué tarjetas se ven y en qué orden.
import type { DashboardLayout } from './pin'

export interface DashboardCard {
  id: string
  label: string
}

/** Todas las tarjetas del tablero, en el orden predeterminado de Home.tsx. */
export const ALL_CARDS: DashboardCard[] = [
  { id: 'saldo', label: 'Saldo total' },
  { id: 'mes', label: 'Ingresos y gastos del mes' },
  { id: 'accesos', label: 'Accesos rápidos' },
  { id: 'grafica', label: 'Ingresos y gastos · 6 meses' },
  { id: 'comparacion', label: 'Comparación con meses anteriores' },
  { id: 'presupuestos', label: 'Presupuestos' },
  { id: 'proximos', label: 'Próximos pagos' },
  { id: 'recordatorios', label: 'Recordatorios' },
  { id: 'tarjetas', label: 'Tarjetas de crédito' },
  { id: 'deudas', label: 'Te deben / Debes' },
  { id: 'negocio', label: 'Negocio del mes' },
]

/** Orden predeterminado: todas las tarjetas visibles, en el orden de Home. */
export const DEFAULT_LAYOUT: string[] = ALL_CARDS.map((c) => c.id)

const KNOWN = new Set(ALL_CARDS.map((c) => c.id))

/**
 * Normaliza un tablero guardado a una lista de ids visibles en orden:
 * - null (sin tablero guardado) → el predeterminado.
 * - Quita ids desconocidos y duplicados (se queda la primera aparición).
 * - Agrega al final, en orden predeterminado, las tarjetas que falten
 *   (por ejemplo, tarjetas nuevas de versiones futuras).
 */
export function normalizeLayout(layout: DashboardLayout | null): string[] {
  if (!layout || !Array.isArray(layout.visible)) return [...DEFAULT_LAYOUT]
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of layout.visible) {
    if (typeof id !== 'string' || !KNOWN.has(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  for (const id of DEFAULT_LAYOUT) {
    if (!seen.has(id)) out.push(id)
  }
  return out
}

/** Muestra u oculta una tarjeta: si estaba visible la quita; si no, la agrega al final. */
export function toggleCard(visible: string[], id: string): string[] {
  if (!KNOWN.has(id)) return [...visible]
  return visible.includes(id) ? visible.filter((v) => v !== id) : [...visible, id]
}

/** Mueve una tarjeta un lugar hacia arriba o hacia abajo. En los bordes (o
 *  si la tarjeta no está visible) no hace nada. No muta la lista original. */
export function moveCard(
  visible: string[],
  id: string,
  direction: 'up' | 'down',
): string[] {
  const out = [...visible]
  const i = out.indexOf(id)
  if (i === -1) return out
  const j = direction === 'up' ? i - 1 : i + 1
  if (j < 0 || j >= out.length) return out
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}
