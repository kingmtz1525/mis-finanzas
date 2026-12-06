import { useEffect, useState } from 'react'
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Login from './pages/Login'
import Home from './pages/Home'
import EntriesPage from './pages/EntriesPage'
import DebtsPage from './pages/DebtsPage'
import LoansPage from './pages/LoansPage'

const NAV = [
  { to: '/', label: 'Resumen', end: true },
  { to: '/ingresos', label: 'Ingresos' },
  { to: '/egresos', label: 'Egresos' },
  { to: '/deudas-por-pagar', label: 'Deudas por pagar' },
  { to: '/deudas-por-cobrar', label: 'Deudas por cobrar' },
  { to: '/prestamos-otorgados', label: 'Préstamos otorgados' },
  { to: '/prestamos-obtenidos', label: 'Préstamos obtenidos' },
]

function Shell({ session }: { session: Session }) {
  const userId = session.user.id
  return (
    <div className="app">
      <header className="appbar">
        <span className="appbar-logo">$</span>
        <span className="appbar-title">MIS FINANZAS</span>
        <span className="appbar-spacer" />
        <button
          type="button"
          className="link"
          onClick={() => void supabase.auth.signOut()}
        >
          Salir
        </button>
      </header>
      <nav className="main-nav">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `nav-link ${isActive ? 'nav-link-on' : ''}`}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
      <main className="content">
        <Routes>
          <Route path="/" element={<Home userId={userId} />} />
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
