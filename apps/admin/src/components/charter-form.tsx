import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { easternToIso, isoToEastern, titleCase } from '../format'
import type { AppSettings, CalendarCharter } from '../types'
import { useApi } from '../use-api'
import { ReasonPicker } from './charter-actions'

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
  const [change, setChange] = useState({ reason: '', note: '' })
  const [cancelling, setCancelling] = useState(false)
  const fromWix = charter?.source === 'wix'
  const moved = Boolean(charter) && (form.date !== start.date || form.clock !== start.clock)
  const tripTypes = [...new Set([...(settings.data?.trip_types ?? []), ...(form.trip_type ? [form.trip_type] : [])])]

  async function save(event: FormEvent) {
    event.preventDefault()
    const price = form.price.trim() === '' ? null : Math.round(Number(form.price.replace(/[$,]/g, '')) * 100)
    if (price !== null && (!Number.isFinite(price) || price < 0)) return setProblem('The price does not look like an amount.')
    if (!form.date || !form.clock) return setProblem('Pick a date and a start time.')
    if (moved && !change.reason) return setProblem('Pick a reason for moving this charter.')
    const body = {
      customer_name: form.customer_name,
      customer_phone: form.customer_phone,
      scheduled_start: easternToIso(form.date, form.clock),
      trip_type: form.trip_type,
      party_size: form.party_size ? Number(form.party_size) : null,
      price_cents: price,
      booking_ref: form.booking_ref,
      notes: form.notes,
      change_reason: moved ? change.reason : '',
      change_note: moved ? change.note : '',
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

  async function act(path: string, body?: unknown) {
    if (!charter) return
    setBusy(true)
    setProblem(null)
    try {
      await api.post(`/admin/charters/${charter.id}/${path}`, body)
      onDone()
    } catch (failure) {
      setProblem((failure as Error).message)
      setBusy(false)
    }
  }

  function cancelBooking() {
    if (!change.reason) return setProblem('Pick a reason for cancelling.')
    void act('cancel', { reason: change.reason, note: change.note })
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
            <input className="input mt-1" type="date" required disabled={fromWix} value={form.date} onChange={(e) => set({ date: e.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Start time (Eastern)
            <input className="input mt-1" type="time" required step={300} disabled={fromWix} value={form.clock} onChange={(e) => set({ clock: e.target.value })} />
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

        {fromWix && (
          <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
            Booked on Wix. To move, cancel or refund it, do it in Wix; this charter follows at the next Wix check.
          </p>
        )}
        {charter?.status === 'cancelled' && (
          <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">
            Cancelled{charter.cancel_reason ? `: ${charter.cancel_reason}` : ''}{charter.cancel_note ? ` · ${charter.cancel_note}` : ''}
          </p>
        )}
        {(moved || cancelling) && (
          <div className="rise grid gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 sm:grid-cols-2">
            <label className="block text-sm font-medium" htmlFor="change-reason">
              {cancelling ? 'Why is it cancelled?' : 'Why is it moving?'}
              <ReasonPicker id="change-reason" value={change.reason} onChange={(reason) => setChange({ ...change, reason })} />
            </label>
            <label className="block text-sm font-medium" htmlFor="change-note">
              Note (optional)
              <input id="change-note" className="input mt-1" value={change.note} onChange={(e) => setChange({ ...change, note: e.target.value })} />
            </label>
          </div>
        )}

        {problem && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{problem}</div>}

        <div className="flex flex-wrap justify-between gap-2">
          <div>
            {charter?.status === 'scheduled' && !fromWix && !cancelling && (
              <button type="button" className="btn btn-danger" onClick={() => setCancelling(true)} disabled={busy}>Cancel booking</button>
            )}
            {cancelling && (
              <button type="button" className="btn btn-danger" onClick={cancelBooking} disabled={busy}>Confirm cancel</button>
            )}
            {charter?.status === 'cancelled' && !fromWix && (
              <button type="button" className="btn btn-secondary" onClick={() => void act('restore')} disabled={busy}>Put back on the calendar</button>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Close</button>
            {!cancelling && <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : charter ? 'Save changes' : 'Add charter'}</button>}
          </div>
        </div>
      </form>
    </div>
  )
}
