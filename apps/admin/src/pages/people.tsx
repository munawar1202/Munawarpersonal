import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { PageHeader, Status } from '../components/ui'
import { dateTime } from '../format'
import { AREA_LABELS } from '../me'
import type { Area } from '../me'
import type { Person } from '../types'
import { useApi } from '../use-api'

const MIN_PASSWORD = 12
const AREAS = Object.keys(AREA_LABELS) as Area[]
const PRESETS: { label: string; areas: Area[] }[] = [
  { label: 'Marketing agency', areas: ['content', 'posts'] },
  { label: 'Captain', areas: ['calendar', 'charters', 'expenses', 'content'] },
]

function AreaBoxes({ value, onChange, disabled }: { value: Area[]; onChange: (areas: Area[]) => void; disabled?: boolean }) {
  const toggle = (area: Area) => onChange(value.includes(area) ? value.filter((a) => a !== area) : [...value, area])
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {AREAS.map((area) => (
        <label key={area} className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm">
          <input type="checkbox" className="mt-0.5" checked={value.includes(area)} disabled={disabled} onChange={() => toggle(area)} />
          <span>
            <span className="font-semibold">{AREA_LABELS[area].label}</span>
            <span className="block text-xs text-slate-500">{AREA_LABELS[area].hint}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

function PersonCard({ person, busy, onSave, onPassword, onToggle }: {
  person: Person
  busy: boolean
  onSave: (name: string, areas: Area[]) => void
  onPassword: () => void
  onToggle: () => void
}) {
  const [name, setName] = useState(person.name)
  const [areas, setAreas] = useState<Area[]>(person.permissions as Area[])
  const changed = name !== person.name || areas.join() !== person.permissions.join()
  const owner = person.role === 'owner'

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">{person.name || person.email}</h2>
          <p className="text-sm text-slate-500">
            {person.email} · {owner ? 'Owner: sees and changes everything' : person.active ? 'Active' : 'Switched off'}
            {' · '}{person.last_signed_in_at ? `last signed in ${dateTime(person.last_signed_in_at)}` : 'never signed in'}
          </p>
        </div>
        {!owner && (
          <div className="flex gap-2">
            <button className="btn btn-secondary" disabled={busy} onClick={onPassword}>New password</button>
            <button className={`btn ${person.active ? 'btn-danger' : 'btn-secondary'}`} disabled={busy} onClick={onToggle}>
              {person.active ? 'Switch off' : 'Switch on'}
            </button>
          </div>
        )}
      </div>
      {!owner && (
        <>
          <label className="block text-xs font-medium text-slate-600">
            Name
            <input className="input mt-1 max-w-sm" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <AreaBoxes value={areas} onChange={setAreas} disabled={busy} />
          <div className="flex justify-end">
            <button className="btn btn-primary" disabled={busy || !changed} onClick={() => onSave(name, areas)}>Save changes</button>
          </div>
        </>
      )}
    </section>
  )
}

/** Back office logins for people other than the owner, and what each of them may see. */
export function People() {
  const [reload, setReload] = useState(0)
  const people = useApi<Person[]>('/admin/people', {}, reload)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ email: '', name: '', password: '', areas: [] as Area[] })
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
    if (form.password.length < MIN_PASSWORD) return setProblem(`The password needs at least ${MIN_PASSWORD} characters.`)
    void run(async () => {
      const person = await api.post<Person>('/admin/people', { email: form.email, name: form.name, password: form.password, permissions: form.areas })
      setAdding(false)
      setForm({ email: '', name: '', password: '', areas: [] })
      return `${person.email} can now sign in at this address. Send them the password privately, not by email or chat.`
    })
  }

  function newPassword(person: Person) {
    const next = window.prompt(`New password for ${person.email} (${MIN_PASSWORD}+ characters).\n\nThey are signed out and sign in again with the new one.`)
    if (next === null) return
    if (next.length < MIN_PASSWORD) return setProblem(`The password needs at least ${MIN_PASSWORD} characters.`)
    void run(async () => {
      await api.post(`/admin/people/${person.id}/password`, { password: next })
      return `New password set for ${person.email}. Send it to them privately.`
    })
  }

  return (
    <>
      <PageHeader title="People">
        {!adding && <button className="btn btn-primary" onClick={() => setAdding(true)}>Add a person</button>}
      </PageHeader>
      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        Everyone gets their own sign-in. Tick what each person can see. Apart from posts for Cody, only you can change anything, add people or open Settings.
        Cody&apos;s phone login is separate, under Phone app.
      </p>
      {problem && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{problem}</p>}
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {adding && (
        <form onSubmit={add} className="card rise mb-6 space-y-4 p-5">
          <h2 className="text-base font-bold">Add a person</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-600">
              Email
              <input className="input mt-1" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Name
              <input className="input mt-1" placeholder="Like: Social media agency" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Password ({MIN_PASSWORD}+ characters)
              <input className="input mt-1" type="text" autoComplete="new-password" required value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-600">Start from:</span>
            {PRESETS.map((preset) => (
              <button key={preset.label} type="button" className="btn btn-secondary" onClick={() => setForm({ ...form, areas: preset.areas })}>
                {preset.label}
              </button>
            ))}
          </div>
          <AreaBoxes value={form.areas} onChange={(areas) => setForm({ ...form, areas })} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={busy}>Add</button>
          </div>
        </form>
      )}

      <Status loading={people.loading && !people.data} error={people.error} />
      <div className="space-y-4">
        {people.data?.map((person) => (
          <PersonCard
            key={`${person.id}-${reload}`}
            person={person}
            busy={busy}
            onSave={(name, areas) => void run(async () => {
              await api.put(`/admin/people/${person.id}`, { name, permissions: areas })
              return `Saved. ${person.email} sees the change on their next page load.`
            })}
            onPassword={() => newPassword(person)}
            onToggle={() => void run(async () => {
              await api.post(`/admin/people/${person.id}/${person.active ? 'disable' : 'enable'}`)
              return person.active ? `${person.email} is switched off and signed out.` : `${person.email} can sign in again.`
            })}
          />
        ))}
      </div>
    </>
  )
}
