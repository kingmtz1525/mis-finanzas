import { useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Login from './pages/Login'
import Home from './pages/Home'
import EntriesPage from './pages/EntriesPage'
import DebtsPage from './pages/DebtsPage'
import LoansPage from './pages/LoansPage'
import AccountsPage from './pages/AccountsPage'
import TransactionsPage from './pages/TransactionsPage'
import BudgetsPage from './pages/BudgetsPage'
import CreditCardsPage from './pages/CreditCardsPage'
import ReportsPage from './pages/ReportsPage'
import ImportPage from './pages/ImportPage'
import RecurringPage from './pages/RecurringPage'
import ExchangeRatesPage from './pages/ExchangeRatesPage'
import { Modal } from './ui/ui'

type Theme = 'claro' | 'oscuro' | 'amoled'
const THEMES: Theme[] = ['claro', 'oscuro', 'amoled']
const THEME_LABEL: Record<Theme, string> = {
  claro: 'Claro',
  oscuro: 'Oscuro',
  amoled: 'AMOLED',
}

function initialTheme(): Theme {
  const saved = localStorage.getItem('mf.theme')
  if (saved === 'claro' || saved === 'oscuro' || saved === 'amoled') return saved
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro'
}

// Menú inferior: la app es primero para Android. Las secciones del v0
// (ingresos, egresos, deudas y préstamos) siguen existiendo como rutas y se
// abren desde el menú "Más" del encabezado.
const TABS = [
  { to: '/', label: 'Resumen', icon: '▤', end: true },
  { to: '/movimientos', label: 'Movimientos', icon: '⇄' },
  { to: '/cuentas', label: 'Cuentas', icon: '▣' },
  { to: '/presupuestos', label: 'Presupuestos', icon: '▦' },
  { to: '/tarjetas', label: 'Tarjetas', icon: '▭' },
  { to: '/informes', label: 'Informes', icon: '▧' },
]

const MORE_LINKS = [
  { to: '/importar', label: 'Importar movimientos' },
  { to: '/recurrentes', label: 'Movimientos recurrentes' },
  { to: '/tipos-cambio', label: 'Tipos de cambio' },
  { to: '/ingresos', label: 'Ingresos' },
  { to: '/egresos', label: 'Egresos' },
  { to: '/deudas-por-pagar', label: 'Deudas por pagar' },
  { to: '/deudas-por-cobrar', label: 'Deudas por cobrar' },
  { to: '/prestamos-otorgados', label: 'Préstamos otorgados' },
  { to: '/prestamos-obtenidos', label: 'Préstamos obtenidos' },
]

function Shell({ session }: { session: Session }) {
  const userId = session.user.id
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [showMore, setShowMore] = useState(false)

  useEffect(() => {
    if (theme === 'claro') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('mf.theme', theme)
  }, [theme])

  const cycleTheme = () => {
    setTheme((t) => THEMES[(THEMES.indexOf(t) + 1) % THEMES.length])
  }

  return (
    <div className="app">
      <header className="appbar">
        <span className="appbar-logo">$</span>
        <span className="appbar-title">MIS FINANZAS</span>
        <span className="appbar-spacer" />
        <button type="button" className="link" onClick={cycleTheme} title="Cambiar tema">
          ◐ {THEME_LABEL[theme]}
        </button>
        <button type="button" className="link" onClick={() => setShowMore(true)}>
          Más
        </button>
      </header>
      <main className="content">
        <Routes>
          <Route path="/" element={<Home userId={userId} />} />
          <Route path="/movimientos" element={<TransactionsPage userId={userId} />} />
          <Route path="/cuentas" element={<AccountsPage userId={userId} />} />
          <Route path="/presupuestos" element={<BudgetsPage userId={userId} />} />
          <Route path="/tarjetas" element={<CreditCardsPage userId={userId} />} />
          <Route path="/informes" element={<ReportsPage userId={userId} />} />
          <Route path="/importar" element={<ImportPage userId={userId} />} />
          <Route path="/recurrentes" element={<RecurringPage userId={userId} />} />
          <Route path="/tipos-cambio" element={<ExchangeRatesPage />} />
          <Route path="/ingresos" element={<EntriesPage userId={userId} kind="ingreso" />} />
          <Route path="/egresos" element={<EntriesPage userId={userId} kind="egreso" />} />
          <Route
            path="/deudas-por-pagar"
            element={<DebtsPage userId={userId} direction="por_pagar" />}
          />
          <Route
            path="/deudas-por-cobrar"
            element={<DebtsPage userId={userId} direction="por_cobrar" />}
          />
          <Route
            path="/prestamos-otorgados"
            element={<LoansPage userId={userId} direction="otorgado" />}
          />
          <Route
            path="/prestamos-obtenidos"
            element={<LoansPage userId={userId} direction="obtenido" />}
          />
          <Route path="*" element={<Home userId={userId} />} />
        </Routes>
      </main>
      <nav className="bottom-nav">
        {TABS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `bottom-tab ${isActive ? 'bottom-tab-on' : ''}`}
          >
            <span className="bottom-tab-icon" aria-hidden="true">
              {item.icon}
            </span>
            {item.label}
          </NavLink>
        ))}
      </nav>
      {showMore && (
        <Modal title="Más" onClose={() => setShowMore(false)}>
          <div className="more-list">
            {MORE_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="more-item"
                onClick={() => setShowMore(false)}
              >
                {item.label}
                <span aria-hidden="true">›</span>
              </Link>
            ))}
            <button type="button" className="more-item" onClick={cycleTheme}>
              Tema: {THEME_LABEL[theme]}
              <span aria-hidden="true">◐</span>
            </button>
            <button
              type="button"
              className="more-item"
              onClick={() => void supabase.auth.signOut()}
            >
              Salir
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  if (!ready) return <div className="page muted">Cargando…</div>
  if (!session) return <Login />
  return (
    <BrowserRouter>
      <Shell session={session} />
    </BrowserRouter>
  )
}
