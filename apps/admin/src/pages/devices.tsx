import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { PageHeader, Status } from '../components/ui'
import { dateTime } from '../format'
import type { Device, PhoneUser } from '../types'
import { useApi } from '../use-api'

const MIN_PASSWORD = 8

const pill = (active: boolean, on: string, off: string) => (
  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
    {active ? on : off}
  </span>
)

/** The sign-in the phone app uses, and the phones signed in with it. */
export function Devices() {
  const [reload, setReload] = useState(0)
  const users = useApi<PhoneUser[]>('/admin/phone-users', {}, reload)
  const devices = useApi<Device[]>('/admin/devices', {}, reload)
  const [adding, setAdding] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<string>) {
    setBusy(true)
    setProblem(null)
    setNotice(null)
    try {
      setNotice(await action())
      setReload((count) => count + 1)
    } catch (failure) {
      setProblem((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function add(event: FormEvent) {
    event.preventDefault()
    if (password.length < MIN_PASSWORD) return setProblem(`The password needs at least ${MIN_PASSWORD} characters.`)
    void run(async () => {
      const user = await api.post<PhoneUser>('/admin/phone-users', { username, password })
      setAdding(false)
      setUsername('')
      setPassword('')
      return `Login "${user.username}" added. Sign in on the phone with it.`
    })
  }

  function resetPassword(user: PhoneUser) {
    const next = window.prompt(`New password for "${user.username}" (${MIN_PASSWORD}+ characters).\n\nEvery phone signed in with it is signed out and has to sign in again with the new one. Nothing on those phones is lost.`)
    if (next === null) return
    if (next.length < MIN_PASSWORD) return setProblem(`The password needs at least ${MIN_PASSWORD} characters.`)
    void run(async () => {
      await api.post(`/admin/phone-users/${user.id}/password`, { password: next })
      return `New password set for "${user.username}". Phones using it are signed out.`
    })
  }

  function setActive(user: PhoneUser, active: boolean) {
    if (!active && !window.confirm(`Turn "${user.username}" off? Its phones are signed out and stop syncing. Nothing on them is lost, and you can turn it back on.`)) return
    void run(async () => {
      await api.post(`/admin/phone-users/${user.id}/${active ? 'enable' : 'disable'}`)
      return active ? `"${user.username}" can sign in again.` : `"${user.username}" is turned off.`
    })
  }

  function revoke(device: Device) {
    if (!window.confirm(`Sign "${device.name}" out? It stops syncing until someone signs in on it again. Nothing on it is lost.`)) return
    void run(async () => {
      await api.post(`/admin/devices/${device.id}/revoke`)
      return `"${device.name}" is signed out.`
    })
  }

  const signedIn = devices.data?.filter((device) => !device.revoked_at) ?? []

  return (
    <>
      <PageHeader title="Phone app">
        {!adding && <button className="btn btn-primary" onClick={() => setAdding(true)} disabled={busy}>Add a login</button>}
      </PageHeader>

      {problem && <div role="alert" className="card mb-6 border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">{problem}</div>}
      {notice && <div className="card rise mb-6 border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900">{notice}</div>}

      {adding && (
        <form onSubmit={add} className="card rise mb-6 grid gap-4 p-6 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <label className="block text-sm font-medium">
            User ID
            <input className="input mt-1" required autoFocus autoComplete="off" placeholder="for example: cody"
              value={username} onChange={(e) => setUsername(e.target.value)} />
            <span className="mt-1 block text-xs text-slate-500">Letters, numbers, dots or dashes. Not case-sensitive.</span>
          </label>
          <label className="block text-sm font-medium">
            Password
            <input className="input mt-1" required autoComplete="new-password" type="text"
              value={password} onChange={(e) => setPassword(e.target.value)} />
            <span className="mt-1 block text-xs text-slate-500">{MIN_PASSWORD}+ characters. Shown here so you can read it to Cody.</span>
          </label>
          <div className="flex gap-2 pb-5">
            <button className="btn btn-primary" disabled={busy}>Add</button>
            <button type="button" className="btn btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}

      <h2 className="mb-3 text-base font-bold">Logins</h2>
      <Status loading={users.loading && !users.data} error={users.error}
        empty={users.data?.length === 0 && 'No login yet. Add one, then sign in with it on the phone.'} />
      {users.data && users.data.length > 0 && (
        <div className="card mb-8 overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200">
              <tr>
                <th className="th">User ID</th><th className="th">Phones signed in</th><th className="th">Last synced</th>
                <th className="th">Status</th><th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.data.map((user) => (
                <tr key={user.id}>
                  <td className="td font-semibold">{user.username}</td>
                  <td className="td">{user.phones}</td>
                  <td className="td">{dateTime(user.last_seen_at) || 'Never'}</td>
                  <td className="td">{pill(user.active, 'On', 'Turned off')}</td>
                  <td className="td whitespace-nowrap text-right">
                    <button className="btn btn-secondary mr-2" onClick={() => resetPassword(user)} disabled={busy}>New password</button>
                    {user.active
                      ? <button className="btn btn-danger" onClick={() => setActive(user, false)} disabled={busy}>Turn off</button>
                      : <button className="btn btn-secondary" onClick={() => setActive(user, true)} disabled={busy}>Turn on</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="mb-3 text-base font-bold">Phones signed in</h2>
      <Status loading={devices.loading && !devices.data} error={devices.error}
        empty={Boolean(devices.data) && signedIn.length === 0 && 'No phone is signed in right now.'} />
      {signedIn.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200">
              <tr><th className="th">Phone</th><th className="th">Signed in</th><th className="th">Last synced</th><th className="th" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {signedIn.map((device) => (
                <tr key={device.id}>
                  <td className="td font-semibold">{device.name}</td>
                  <td className="td">{dateTime(device.paired_at)}</td>
                  <td className="td">{dateTime(device.last_seen_at) || 'Never'}</td>
                  <td className="td text-right">
                    <button className="btn btn-danger" onClick={() => revoke(device)} disabled={busy}>Sign out</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
