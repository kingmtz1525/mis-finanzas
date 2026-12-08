import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Button, Field } from '../ui/ui'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    setBusy(false)
    if (signInError) setError('No se pudo entrar. Revisa el correo y la contraseña.')
  }

  return (
    <div className="login-wrap">
      <div className="card login-card">
        <div className="login-mark">$</div>
        <h1 className="login-title">MIS FINANZAS</h1>
        <p className="muted login-sub">Control financiero personal y del negocio</p>
        <form className="stack" onSubmit={submit}>
          <Field label="Correo">
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              required
            />
          </Field>
          <Field label="Contraseña">
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Tu contraseña"
              required
            />
          </Field>
          {error && <p className="bad">{error}</p>}
          <Button type="submit" busy={busy} className="btn-block">
            Entrar
          </Button>
        </form>
      </div>
    </div>
  )
}
