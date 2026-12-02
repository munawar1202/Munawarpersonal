import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { easternToIso, isoToEastern, titleCase } from '../format'
import type { AppSettings, CalendarCharter } from '../types'
import { useApi } from '../use-api'

const DEFAULT_TIME = '07:00'

const centsToInput = (cents: number | null) => (cents === null ? '' : String(cents / 100))

/** Add a charter, or change one that has not been signed off. Centered over the page, closed with Cancel or Esc. */
export function CharterForm({ charter, day, onDone, onClose }: {
  charter?: CalendarCharter
  day?: string
  onDone: () => void
  onClose: () => void
}) {
  const settings = useApi<AppSettings>('/admin/settings')
  const start = charter ? isoToEastern(charter.start) : { date: day ?? '', clock: DEFAULT_TIME }
  const [form, setForm] = useState({
    customer_name: charter?.customer_name ?? '',
    customer_phone: '',
    date: start.date,
    clock: start.clock,
    trip_type: charter?.trip_type ?? '',
    party_size: charter?.party_size ? String(charter.party_size) : '',
    price: centsToInput(charter?.price_cents ?? null),
    booking_ref: charter?.booking_ref ?? '',
    notes: charter?.notes ?? '',
  })
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch })
  const tripTypes = [...new Set([...(settings.data?.trip_types ?? []), ...(form.trip_type ? [form.trip_type] : [])])]

  async function save(event: FormEvent) {
    event.preventDefault()
    const price = form.price.trim() === '' ? null : Math.round(Number(form.price.replace(/[$,]/g, '')) * 100)
    if (price !== null && (!Number.isFinite(price) || price < 0)) return setProblem('The price does not look like an amount.')
    if (!form.date || !form.clock) return setProblem('Pick a date and a start time.')
    const body = {
      customer_name: form.customer_name,
      customer_phone: form.customer_phone,
      scheduled_start: easternToIso(form.date, form.clock),
      trip_type: form.trip_type,
      party_size: form.party_size ? Number(form.party_size) : null,
      price_cents: price,
      booking_ref: form.booking_ref,
      notes: form.notes,
    }
    setBusy(true)
    setProblem(null)
    try {
      if (charter) await api.put(`/admin/charters/${charter.id}`, body)
      else await api.post('/admin/charters', body)
      onDone()
    } catch (failure) {
      setProblem((failure as Error).message)
      setBusy(false)
    }
  }

  async function cancelBooking() {
    if (!charter || !window.confirm('Mark this booking cancelled? It stays on the calendar, marked cancelled, and the phone shows it too.')) return
    setBusy(true)
    try {
      await api.post(`/admin/charters/${charter.id}/cancel`)
      onDone()
    } catch (failure) {
      setProblem((failure as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/40 p-4" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form onSubmit={save} className="card rise max-h-full w-full max-w-xl space-y-4 overflow-y-auto p-6" role="dialog" aria-label={charter ? 'Change charter' : 'Add charter'}>
        <h2 className="text-lg font-bold">{charter ? 'Change charter' : 'Add charter'}</h2>
        <p className="text-sm text-slate-500">Cody&apos;s phone shows it after its next sync.</p>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Customer name
            <input className="input mt-1" autoFocus placeholder="Empty for a walk-up" value={form.customer_name} onChange={(e) => set({ customer_name: e.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Phone
            <input className="input mt-1" type="tel" placeholder={charter ? 'Unchanged if left empty' : 'Optional'} value={form.customer_phone} onChange={(e) => set({ customer_phone: e.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Date
            <input className="input mt-1" type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Start time (Eastern)
            <input className="input mt-1" type="time" required step={300} value={form.clock} onChange={(e) => set({ clock: e.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Trip type
            <select className="input mt-1" value={form.trip_type} onChange={(e) => set({ trip_type: e.target.value })}>
              <option value="">Not set</option>
              {tripTypes.map((type) => <option key={type} value={type}>{titleCase(type)}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">
            People
            <input className="input mt-1" type="number" min={1} max={500} value={form.party_size} onChange={(e) => set({ party_size: e.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Trip price ($)
            <input className="input mt-1" inputMode="decimal" placeholder="Optional" value={form.price} onChange={(e) => set({ price: e.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Booking number (Wix)
            <input className="input mt-1" placeholder="Optional" value={form.booking_ref} onChange={(e) => set({ booking_ref: e.target.value })} />
          </label>
        </div>
        <label className="block text-sm font-medium">
          Notes
          <textarea className="input mt-1 h-20" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </label>

        {problem && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{problem}</div>}

        <div className="flex flex-wrap justify-between gap-2">
          <div>
            {charter?.status === 'scheduled' && (
              <button type="button" className="btn btn-danger" onClick={() => void cancelBooking()} disabled={busy}>Cancel booking</button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Close</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : charter ? 'Save changes' : 'Add charter'}</button>
          </div>
        </div>
      </form>
    </div>
  )
}
