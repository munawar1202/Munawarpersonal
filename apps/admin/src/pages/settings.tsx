import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api } from '../api'
import { PageHeader } from '../components/ui'
import type { AppSettings } from '../types'
import { useApi } from '../use-api'

const toLines = (items: string[]) => items.join('\n')
const fromLines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean)

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card space-y-3 p-6">
      <div>
        <h2 className="text-base font-bold">{title}</h2>
        {hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

function ListBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <textarea className="input mt-1 h-44 font-normal" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

/** What the phone offers Cody to pick from. Phones pick changes up the next time they sync. */
export function Settings() {
  const { data, error } = useApi<AppSettings>('/admin/settings')

  if (error) return <div className="card border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">{error}</div>
  if (!data) return <p className="text-sm text-slate-500">Loading…</p>
  return <SettingsForm initial={data} />
}

function SettingsForm({ initial }: { initial: AppSettings }) {
  const [form, setForm] = useState(initial)
  const [lists, setLists] = useState({
    trip_types: toLines(initial.trip_types),
    expense_categories: toLines(initial.expense_categories),
    payment_methods: toLines(initial.payment_methods),
  })
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const change = (patch: Partial<AppSettings>) => {
    setForm({ ...form, ...patch })
    setSaved(false)
  }
  const changeList = (name: keyof typeof lists, value: string) => {
    setLists({ ...lists, [name]: value })
    setSaved(false)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const next = {
      ...form,
      google_review_url: form.google_review_url.trim(),
      trip_types: fromLines(lists.trip_types),
      expense_categories: fromLines(lists.expense_categories),
      payment_methods: fromLines(lists.payment_methods),
    }
    if (!next.trip_types.length || !next.expense_categories.length || !next.payment_methods.length) {
      return setProblem('Each list needs at least one entry.')
    }
    setBusy(true)
    setProblem(null)
    try {
      setForm(await api.put<AppSettings>('/admin/settings', next))
      setSaved(true)
    } catch (failure) {
      setProblem((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <PageHeader title="Settings">
        {saved && <span className="rise text-sm font-semibold text-emerald-700">Saved. Phones pick this up on their next sync.</span>}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
      </PageHeader>

      {problem && <div role="alert" className="card border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">{problem}</div>}

      <Section title="Google review link" hint="After a 5-star rating, the customer sees a code to scan that opens this link on their own phone. Leave empty to switch this off.">
        <input className="input" type="url" placeholder="https://g.page/r/..." value={form.google_review_url}
          onChange={(e) => change({ google_review_url: e.target.value })} />
      </Section>

      <Section title="Lists on the phone" hint="One entry per line. These are the choices Cody taps.">
        <div className="grid gap-4 md:grid-cols-3">
          <ListBox label="Trip types" value={lists.trip_types} onChange={(value) => changeList('trip_types', value)} />
          <ListBox label="Expense categories" value={lists.expense_categories} onChange={(value) => changeList('expense_categories', value)} />
          <ListBox label="Payment methods" value={lists.payment_methods} onChange={(value) => changeList('payment_methods', value)} />
        </div>
      </Section>

      <Section title="Engines" hint="How many hour meters to read at the start and end of a trip.">
        <div className="flex gap-6 text-sm font-medium">
          {([1, 2] as const).map((count) => (
            <label key={count} className="flex items-center gap-2">
              <input type="radio" name="engines" checked={form.engines === count} onChange={() => change({ engines: count })} />
              {count === 1 ? 'One engine' : 'Two engines (port and starboard)'}
            </label>
          ))}
        </div>
      </Section>

      <Section title="Waiver" hint="When switched on and the wording is filled in, the customer must tick a box and sign before a trip can start. The app shows your wording exactly as typed.">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={form.waiver_enabled} onChange={(e) => change({ waiver_enabled: e.target.checked })} />
          Ask customers to sign a waiver before the trip
        </label>
        <textarea className="input h-56 font-normal" placeholder="Paste the wording from your lawyer or insurer here."
          value={form.waiver_text} onChange={(e) => change({ waiver_text: e.target.value })} />
        <p className="text-xs text-slate-500">Wording version {form.waiver_version}. It goes up each time the wording changes, and each signature records the version signed.</p>
      </Section>
    </form>
  )
}
