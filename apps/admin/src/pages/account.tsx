import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { PageHeader } from '../components/ui'
import { AREA_LABELS, useMe } from '../me'

const MIN_PASSWORD = 12

/** Your own sign-in: what you can see, and changing your password. */
export function Account() {
  const { me, isOwner } = useMe()
  const [form, setForm] = useState({ current: '', next: '', again: '' })
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function change(event: FormEvent) {
    event.preventDefault()
    setProblem(null)
    setNotice(null)
    if (form.next.length < MIN_PASSWORD) return setProblem(`The new password needs at least ${MIN_PASSWORD} characters.`)
    if (form.next !== form.again) return setProblem('The two new passwords are not the same.')
    setBusy(true)
    try {
      await api.post('/admin/me/password', { current_password: form.current, new_password: form.next })
      setForm({ current: '', next: '', again: '' })
      setNotice('Password changed. Anywhere else you were signed in has been signed out.')
    } catch (failure) {
      setProblem((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="My sign-in" />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-2 p-5 text-sm">
          <h2 className="text-base font-bold">{me?.name || me?.email}</h2>
          <p className="text-slate-600">{me?.email}</p>
          {isOwner ? <p>Owner: you see and change everything.</p> : (
            <>
              <p>You can see:</p>
              <ul className="list-disc pl-5">
                {me?.permissions.map((area) => <li key={area}>{AREA_LABELS[area].label}</li>)}
              </ul>
              <p className="text-slate-500">Need more? Ask the owner.</p>
            </>
          )}
        </section>
        <form onSubmit={change} className="card space-y-3 p-5">
          <h2 className="text-base font-bold">Change password</h2>
          {(['current', 'next', 'again'] as const).map((field) => (
            <label key={field} className="block text-xs font-medium text-slate-600">
              {{ current: 'Current password', next: `New password (${MIN_PASSWORD}+ characters)`, again: 'New password again' }[field]}
              <input className="input mt-1" type="password" required autoComplete={field === 'current' ? 'current-password' : 'new-password'}
                value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} />
            </label>
          ))}
          {problem && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{problem}</p>}
          {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
          <div className="flex justify-end">
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
          </div>
        </form>
      </div>
    </>
  )
}
