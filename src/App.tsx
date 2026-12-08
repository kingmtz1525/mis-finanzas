import { useEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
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
import GoalsPage from './pages/GoalsPage'
import CalendarPage from './pages/CalendarPage'
import AssistantPage from './pages/AssistantPage'
import LockPage from './pages/LockPage'
import SecurityPage from './pages/SecurityPage'
import TrashPage from './pages/TrashPage'
import TripsPage from './pages/TripsPage'
import HouseholdPage from './pages/HouseholdPage'
import { getSettings, hasPin } from './lib/pin'
import { setReadOnlyMode, useReadOnly } from './lib/readOnly'
import { claimPendingInvites } from './lib/household'
import { useAutoLock } from './lib/useAutoLock'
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
  { to: '/asistente', label: 'Asistente financiero' },
  { to: '/objetivos', label: 'Objetivos de ahorro' },
  { to: '/calendario', label: 'Calendario financiero' },
  { to: '/viajes', label: 'Viajes' },
  { to: '/papelera', label: 'Papelera' },
  { to: '/hogar', label: 'Hogar' },
  { to: '/seguridad', label: 'Seguridad y PIN' },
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
  // Bloqueo por PIN (Fase 3): solo vive en memoria de React; al abrir la app
  // con PIN configurado, se pide desbloquear. Sin tabla de ajustes aún
  // (migración 0004 sin aplicar), getSettings falla y se sigue sin PIN.
  const [locked, setLocked] = useState(false)
  const [pinEnabled, setPinEnabled] = useState(false)
  const [lockTimeout, setLockTimeout] = useState(5)
  const readOnly = useReadOnly()
  const location = useLocation()
  const didInitialCheck = useRef(false)

  useEffect(() => {
    let alive = true
    getSettings(userId)
      .then((s) => {
        if (!alive) return
        setPinEnabled(hasPin(s))
        setLockTimeout(s?.lock_timeout_minutes ?? 5)
        // Modo solo lectura (Fase 4): el almacén en memoria se reinicia en
        // cada recarga, así que se sincroniza desde los ajustes guardados.
        setReadOnlyMode(s?.read_only ?? false)
        if (!didInitialCheck.current) {
          didInitialCheck.current = true
          if (hasPin(s)) setLocked(true)
        }
      })
      .catch(() => {
        /* sin ajustes: sin PIN */
      })
    return () => {
      alive = false
    }
  }, [userId, location.pathname])

  useAutoLock(pinEnabled ? lockTimeout : 0, locked, () => setLocked(true))

  useEffect(() => {
    if (theme === 'claro') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('mf.theme', theme)
  }, [theme])

  if (locked) return <LockPage userId={userId} onUnlock={() => setLocked(false)} />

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
      {readOnly && (
        <div className="readonly-banner" role="status">
          Modo solo lectura activo — todo es consultable, nada se puede cambiar. Desactívalo
          en Seguridad y PIN.
        </div>
      )}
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
          <Route path="/objetivos" element={<GoalsPage userId={userId} />} />
          <Route path="/calendario" element={<CalendarPage userId={userId} />} />
          <Route path="/asistente" element={<AssistantPage userId={userId} />} />
          <Route path="/viajes" element={<TripsPage userId={userId} />} />
          <Route path="/papelera" element={<TrashPage userId={userId} />} />
          <Route
            path="/hogar"
            element={<HouseholdPage userId={userId} userEmail={session.user.email ?? ''} />}
          />
          <Route path="/seguridad" element={<SecurityPage userId={userId} />} />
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
            <span>{item.label}</span>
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
  const didClaimInvites = useRef(false)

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

  // Reclamar invitaciones pendientes del hogar al iniciar sesión (Fase 4):
  // una vez por sesión; si falla (p. ej. modo solo lectura), se ignora y el
  // usuario puede unirse desde la página Hogar.
  useEffect(() => {
    const email = session?.user?.email
    if (!email || didClaimInvites.current) return
    didClaimInvites.current = true
    void claimPendingInvites(email).catch(() => {
      /* sin invitaciones o sin permiso: se sigue normal */
    })
  }, [session])

  if (!ready) return <div className="page muted">Cargando…</div>
  if (!session) return <Login />
  return (
    <BrowserRouter>
      <Shell session={session} />
    </BrowserRouter>
  )
}
