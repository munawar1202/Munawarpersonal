import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, session } from '../api'

export function Login() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [totp, setTotp] = useState('')
  const [usesCode, setUsesCode] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await api.post<{ token: string }>('/admin/login', {
        email,
        password,
        ...(usesCode ? { totp } : {}),
      })
      session.set(result.token)
      navigate('/charters', { replace: true })
    } catch (failure) {
      setError((failure as Error).message)
      setTotp('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy-900 px-4">
      <form onSubmit={submit} className="card rise w-full max-w-sm space-y-4 p-8">
        <div>
          <h1 className="text-xl font-bold">Capt Cody back office</h1>
          <p className="mt-1 text-sm text-slate-500">Owner sign-in</p>
        </div>
        <label className="block text-sm font-medium">
          Email
          <input className="input mt-1" type="email" autoComplete="username" required autoFocus
            value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          Password
          <input className="input mt-1" type="password" autoComplete="current-password" required
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {usesCode && (
          <label className="rise block text-sm font-medium">
            6-digit code from your authenticator app
            <input className="input mt-1 text-lg tracking-[0.4em] tabular-nums" inputMode="numeric" autoComplete="one-time-code"
              pattern="\d{6}" maxLength={6} required autoFocus value={totp}
              onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))} />
          </label>
        )}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        <button className="btn btn-primary w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {!usesCode && (
          <button type="button" className="block w-full text-center text-sm text-slate-500 underline-offset-2 hover:underline"
            onClick={() => setUsesCode(true)}>
            I use an authenticator app
          </button>
        )}
      </form>
    </div>
  )
}
