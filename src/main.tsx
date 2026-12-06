import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { registerSW } from 'virtual:pwa-register'
import { ErrorBoundary } from './lib/ErrorBoundary'

// Que la app se sienta app y no navegador: sin el menú de mantener presionado
// (en los campos de texto no se bloquea, para que pegar siga funcionando).
document.addEventListener('contextmenu', (e) => {
  const t = e.target as HTMLElement | null
  if (t?.closest('input, textarea, select, [contenteditable]')) return
  e.preventDefault()
})

registerSW({ immediate: true })
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
