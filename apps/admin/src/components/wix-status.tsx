import { useState } from 'react'
import { api } from '../api'
import { dateTime } from '../format'
import { useApi } from '../use-api'

type Run = {
  started_at: string
  finished_at: string | null
  ok: boolean
  error: string | null
  created: number
  updated: number
  cancelled: number
  unchanged: number
}
type WixStatus = { configured: boolean; every_minutes: number; last_run: Run | null }

function summary(run: Run) {
  const parts = [
    run.created && `${run.created} new`,
    run.updated && `${run.updated} changed`,
    run.cancelled && `${run.cancelled} cancelled`,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'no changes'
}

const every = (minutes: number) => (minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`)

/** Whether bookings made on the Wix website are coming in, and a button to check right away. */
export function WixStatusBox() {
  const [reload, setReload] = useState(0)
  const { data, error } = useApi<WixStatus>('/admin/wix/status', {}, reload)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function checkNow() {
    setBusy(true)
    setProblem(null)
    try {
      await api.post('/admin/wix/sync')
    } catch (failure) {
      setProblem((failure as Error).message)
    } finally {
      setBusy(false)
      setReload((count) => count + 1)
    }
  }

  return (
    <section className="card space-y-3 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">Wix bookings</h2>
          <p className="mt-1 text-sm text-slate-500">
            Bookings made on the website come in as charters, with their Wix order number, and show on Cody&apos;s phone at its next sync.
          </p>
        </div>
        {data?.configured && (
          <button type="button" className="btn btn-secondary" onClick={() => void checkNow()} disabled={busy}>
            {busy ? 'Checking…' : 'Check Wix now'}
          </button>
        )}
      </div>

      {error && <p className="text-sm text-red-800">{error}</p>}
      {data && !data.configured && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Not connected yet. The server needs a Wix access key and the site ID (see the README, &quot;Copy bookings in from Wix&quot;).
        </p>
      )}
      {data?.configured && (
        <p className="text-sm text-slate-600">
          Checked automatically every {every(data.every_minutes)}.{' '}
          {data.last_run
            ? data.last_run.ok
              ? `Last check ${dateTime(data.last_run.finished_at)}: ${summary(data.last_run)}.`
              : ''
            : 'Not checked yet.'}
        </p>
      )}
      {data?.last_run && !data.last_run.ok && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Last check {dateTime(data.last_run.started_at)} failed: {data.last_run.error}
        </p>
      )}
      {problem && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{problem}</p>}
    </section>
  )
}
