import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { dateTime } from '../format'
import type { AppSettings, CharterEvent } from '../types'
import { useApi } from '../use-api'

const BY: Record<string, string> = { phone: 'Cody, on the phone', back_office: 'Back office', wix: 'Wix' }
const KIND: Record<string, string> = { cancelled: 'Cancelled', rescheduled: 'Moved', restored: 'Put back on the calendar' }

/** The reasons the owner set in Settings, as a drop-down. */
export function ReasonPicker({ value, onChange, id }: { value: string; onChange: (value: string) => void; id: string }) {
  const settings = useApi<AppSettings>('/admin/settings')
  return (
    <select id={id} className="input mt-1" required value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Pick a reason</option>
      {(settings.data?.change_reasons ?? []).map((reason) => <option key={reason} value={reason}>{reason}</option>)}
    </select>
  )
}

/** Cancellations, moves and put-backs of one charter: who, when and why. */
export function ChangeHistory({ events }: { events: CharterEvent[] }) {
  if (events.length === 0) return <p className="text-sm text-slate-500">Never cancelled or moved.</p>
  return (
    <ul className="divide-y divide-slate-100">
      {events.map((e) => (
        <li key={e.id} className="py-2 text-sm">
          <div className="font-semibold">
            {KIND[e.kind] ?? e.kind}
            {e.reason && <span className="font-normal"> · {e.reason}</span>}
          </div>
          {e.kind === 'rescheduled' && (
            <div className="text-slate-600">{dateTime(e.from_start)} → {dateTime(e.to_start)}</div>
          )}
          {e.note && <div className="text-slate-600">{e.note}</div>}
          <div className="text-xs text-slate-500">{BY[e.by] ?? e.by} · {dateTime(e.at)}</div>
        </li>
      ))}
    </ul>
  )
}

/** Record-only: the money itself goes back through Wix, Zelle, cash or however it was paid. */
export function RefundForm({ charterId, suggestedCents, onDone }: { charterId: string; suggestedCents: number; onDone: () => void }) {
  const settings = useApi<AppSettings>('/admin/settings')
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState(suggestedCents > 0 ? String(suggestedCents / 100) : '')
  const [method, setMethod] = useState('')
  const [note, setNote] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    const cents = Math.round(Number(amount.replace(/[$,]/g, '')) * 100)
    if (!Number.isFinite(cents) || cents <= 0) return setProblem('Enter the amount paid back, like 150 or 150.50.')
    setBusy(true)
    setProblem(null)
    try {
      await api.post(`/admin/charters/${charterId}/refunds`, { amount_cents: cents, method, note })
      setOpen(false)
      onDone()
    } catch (failure) {
      setProblem((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!open) return <button className="btn btn-secondary mt-4" onClick={() => setOpen(true)}>Record a refund</button>

  return (
    <form onSubmit={save} className="rise mt-4 space-y-3 rounded-lg border border-slate-200 p-4">
      <p className="text-xs text-slate-500">This only records it. Send the money back the usual way (Wix, Zelle, cash).</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium" htmlFor="refund-amount">
          Amount paid back ($)
          <input id="refund-amount" className="input mt-1" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="block text-sm font-medium" htmlFor="refund-method">
          How it was paid back
          <select id="refund-method" className="input mt-1" required value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">Pick one</option>
            {(settings.data?.payment_methods ?? []).map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
      </div>
      <label className="block text-sm font-medium" htmlFor="refund-note">
        Why
        <input id="refund-note" className="input mt-1" placeholder="For example: weather cancellation" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {problem && <p role="alert" className="text-sm text-red-800">{problem}</p>}
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save refund'}</button>
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Close</button>
      </div>
    </form>
  )
}
