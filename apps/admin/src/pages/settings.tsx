import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api } from '../api'
import { PageHeader } from '../components/ui'
import { WixStatusBox } from '../components/wix-status'
import type { AppSettings } from '../types'
import { useApi } from '../use-api'

const toLines = (items: string[]) => items.join('\n')
const dollarsOf = (cents: number) => (cents ? String(cents / 100) : '0')
const centsOf = (value: string) => Math.max(0, Math.round((Number(value) || 0) * 100))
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

function NumberBox({ label, type, value, onChange }: { label: string; type: 'number' | 'time'; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col justify-between gap-1 text-sm font-medium">
      {label}
      <input className="input font-normal" type={type} min={0} step="any" value={value} onChange={(e) => onChange(e.target.value)} />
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
    project_sites: toLines(initial.project_sites),
    shared_expense_categories: toLines(initial.shared_expense_categories),
    captain_expense_categories: toLines(initial.captain_expense_categories),
    change_reasons: toLines(initial.change_reasons),
  })
  const [scale, setScale] = useState(initial.project_days_by_charters.join(', '))
  const [approval, setApproval] = useState(initial.shared_expense_approval_cents ? String(initial.shared_expense_approval_cents / 100) : '')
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
      project_sites: fromLines(lists.project_sites),
      shared_expense_categories: fromLines(lists.shared_expense_categories),
      captain_expense_categories: fromLines(lists.captain_expense_categories),
      change_reasons: fromLines(lists.change_reasons),
      project_days_by_charters: scale.split(',').map((part) => part.trim()).filter(Boolean).map(Number),
      shared_expense_approval_cents: Math.round((Number(approval) || 0) * 100),
    }
    if (next.project_days_by_charters.some((days) => !Number.isInteger(days) || days < 0 || days > 7)) {
      return setProblem('Project days per week must be whole numbers from 0 to 7, separated by commas.')
    }
    if (!next.trip_types.length || !next.expense_categories.length || !next.payment_methods.length || !next.change_reasons.length) {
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

      <WixStatusBox />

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
        <ListBox label="Reasons for cancelling or moving a charter" value={lists.change_reasons} onChange={(value) => changeList('change_reasons', value)} />
      </Section>

      <Section title="Work days" hint="How the phone judges Cody's non-charter days. Leave a box empty or at 0 to switch that rule off.">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <NumberBox label="Project day: arrive no later than" type="time" value={form.project_day_latest_start}
            onChange={(value) => change({ project_day_latest_start: value })} />
          <NumberBox label="Project day: hours on site for a full day" type="number" value={String(form.project_day_min_hours)}
            onChange={(value) => change({ project_day_min_hours: Number(value) || 0 })} />
          <NumberBox label="Maintenance days allowed per month" type="number" value={String(form.maintenance_days_per_month)}
            onChange={(value) => change({ maintenance_days_per_month: Math.trunc(Number(value)) || 0 })} />
          <NumberBox label="Days off per week" type="number" value={String(form.off_days_per_week)}
            onChange={(value) => change({ off_days_per_week: Math.trunc(Number(value)) || 0 })} />
        </div>
        <label className="block text-sm font-medium">
          Project days due in a week with 0, 1, 2, 3… charters (comma separated; the last number covers every busier week)
          <input className="input mt-1" placeholder="for example: 3, 2, 1" value={scale}
            onChange={(e) => { setScale(e.target.value); setSaved(false) }} />
        </label>
        <ListBox label="Places Cody can report to on a project day" value={lists.project_sites} onChange={(value) => changeList('project_sites', value)} />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <NumberBox label="Charters completed in a week before extra ones are counted" type="number" value={String(form.busy_week_charters)}
            onChange={(value) => change({ busy_week_charters: Math.trunc(Number(value)) || 0 })} />
        </div>
      </Section>

      <Section title="Money checks" hint="Shown on the Weekly report. Leave at 0 to switch a check off.">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <NumberBox label="Set aside for boat maintenance per completed charter ($)" type="number" value={dollarsOf(form.maintenance_set_aside_cents)}
            onChange={(value) => change({ maintenance_set_aside_cents: centsOf(value) })} />
          <NumberBox label="Business share of a shared repair (%)" type="number" value={String(form.shared_repair_company_percent)}
            onChange={(value) => change({ shared_repair_company_percent: Math.min(100, Math.trunc(Number(value)) || 0) })} />
          <NumberBox label="Most the business pays toward shared repairs ($)" type="number" value={dollarsOf(form.shared_repair_cap_cents)}
            onChange={(value) => change({ shared_repair_cap_cents: centsOf(value) })} />
          <NumberBox label="…over this many months" type="number" value={String(form.shared_repair_cap_months)}
            onChange={(value) => change({ shared_repair_cap_months: Math.min(24, Math.max(1, Math.trunc(Number(value)) || 1)) })} />
          <NumberBox label="Dock cash should be deposited within (business days)" type="number" value={String(form.cash_deposit_business_days)}
            onChange={(value) => change({ cash_deposit_business_days: Math.trunc(Number(value)) || 0 })} />
        </div>
      </Section>

      <Section title="Who pays for an expense" hint="The expense categories in the list above are paid in full by the business. These two lists are the other kinds. One entry per line.">
        <div className="grid gap-4 md:grid-cols-2">
          <ListBox label="Shared repairs (split between the business and the captain)" value={lists.shared_expense_categories}
            onChange={(value) => changeList('shared_expense_categories', value)} />
          <ListBox label="Captain's own costs (recorded, never a business expense)" value={lists.captain_expense_categories}
            onChange={(value) => changeList('captain_expense_categories', value)} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <NumberBox label="A shared repair above this amount ($) needs your approval and a photo of the estimate" type="number" value={approval}
            onChange={(value) => { setApproval(value); setSaved(false) }} />
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
            <input type="checkbox" checked={form.receipts_required} onChange={(e) => change({ receipts_required: e.target.checked })} />
            A business-paid expense needs a receipt photo
          </label>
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

      <Section title="Photo permission" hint="When filled in, the phone asks the customer this before the trip starts and records Yes or No with the trip. The Photos & videos page then shows which trips are OK to post. Leave it empty to not ask.">
        <textarea className="input h-32 font-normal" placeholder="Your own wording, for example from your lawyer or insurer."
          value={form.photo_consent_text} onChange={(e) => change({ photo_consent_text: e.target.value })} />
        <p className="text-xs text-slate-500">Wording version {form.photo_consent_version}. It goes up each time the wording changes, and each answer records the version shown.</p>
      </Section>
    </form>
  )
}
