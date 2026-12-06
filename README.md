# MIS FINANZAS

Control financiero personal y del negocio, app aparte del POS pero con la
misma base de datos: las ventas del POS entran solas como ingresos del
negocio y las compras como egresos. Lo personal, las deudas y los préstamos
se registran a mano.

## Estado (v0, 2026-12-05)

- Login con correo y contraseña (Supabase Auth, mismo usuario del POS).
- Resumen: saldo total, cuánto te deben, cuánto debes, e ingresos/egresos
  del negocio del mes (automático del POS + manual de negocio).
- Ingresos y Egresos: lista manual por ámbito (personal/negocio) + lo
  automático del POS del mes, etiquetado "POS · Automático"; alta manual
  (monto, categoría, fecha, nota) y borrado de manuales.
- Deudas por pagar / por cobrar y Préstamos otorgados / obtenidos: registro
  (persona, monto total, fecha límite, nota) y abonos (el abonado actualiza
  `paid` por trigger; saldada cuando `paid >= total`).
- PWA instalable (manifest "MIS FINANZAS"), todo gratis.

## Desarrollo

```bash
cp .env.example .env   # ya trae la URL y la clave pública del proyecto
npm install
npm run dev            # http://localhost:5173
npm test               # Vitest
npm run build          # tsc + vite build
npm run lint           # ESLint
```

## Base de datos

La migración `supabase/migrations/0001_finance_tables.sql` crea las 5
tablas propias (`finance_entries`, `finance_debts`, `finance_debt_payments`,
`finance_loans`, `finance_loan_payments`) con RLS de un solo usuario.
**Está pendiente de aplicar** en el proyecto de Supabase (ver
`supabase/MIGRACIONES.md`): sin ella, la app muestra el error de conexión
al abrir cualquier sección. No toca ninguna tabla del POS.

## Publicación (pendiente)

- Crear el repo `kingmtz1525/mis-finanzas` en GitHub (público, como el POS)
  y publicar el andamio.
- Conectar Cloudflare Pages al repo para el despliegue automático.
