// Dinero en pesos mexicanos, igual que en el POS.
export const round2 = (n: number) => Math.round(n * 100) / 100

export const money = (n: number) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n)

// Acepta "1250", "1,250.50" o "1250,50" y devuelve el número, o null si no es válido.
export function parseMoney(s: string): number | null {
  const t = s.trim().replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
