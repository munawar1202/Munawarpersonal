import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CharterForm } from '../components/charter-form'
import { PageHeader, Status } from '../components/ui'
import { isoDay, time, titleCase } from '../format'
import type { CalendarCharter, DayRow, DaysReport } from '../types'
import { useMe } from '../me'
import { useApi } from '../use-api'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const CHARTER_STYLE: Record<string, string> = {
  scheduled: 'bg-sky-100 text-sky-900',
  in_progress: 'bg-amber-100 text-amber-900',
  completed: 'bg-emerald-100 text-emerald-900',
  cancelled: 'bg-slate-100 text-slate-500 line-through',
}

const WORK_LABEL: Record<string, string> = { maintenance: 'Boat maintenance', off: 'Day off' }
const WORK_STYLE: Record<string, string> = {
  project: 'bg-violet-100 text-violet-900',
  maintenance: 'bg-orange-100 text-orange-900',
  off: 'bg-slate-200 text-slate-700',
}

function monthStart(value: string) {
  return `${value.slice(0, 7)}-01`
}

function monthEnd(first: string) {
  const date = new Date(`${first}T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.toISOString().slice(0, 10)
}

function workLabel(row: DayRow) {
  if (!row.work_day) return null
  if (row.work_day.kind !== 'project') return WORK_LABEL[row.work_day.kind]
  const result = row.project === 'open' ? 'not ended' : `${row.project} day`
  return `Project · ${result}`
}

/** Charters, work days and days off in one month view. Click a day to add a charter, a charter to change it. */
export function Calendar() {
  const [first, setFirst] = useState(() => monthStart(isoDay()))
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState<{ charter?: CalendarCharter; day?: string } | null>(null)
  const { isOwner, can } = useMe()
  const navigate = useNavigate()
  // Only the owner changes charters here; others with Charters open the charter's page instead.
  const open = (charter: CalendarCharter) => (isOwner ? setEditing({ charter }) : can('charters') && navigate(`/charters/${charter.id}`))
  const last = monthEnd(first)
  const { data, error, loading } = useApi<DaysReport>('/admin/reports/days', { start: first, end: last }, reload)
  const today = isoDay()
  const leading = new Date(`${first}T00:00:00Z`).getUTCDay()
  const title = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${first}T00:00:00Z`))
  const step = (months: number) => {
    const date = new Date(`${first}T00:00:00Z`)
    date.setUTCMonth(date.getUTCMonth() + months)
    setFirst(date.toISOString().slice(0, 10))
  }

  return (
    <>
      <PageHeader title="Calendar">
        <button className="btn btn-secondary" onClick={() => step(-1)} aria-label="Previous month">‹</button>
        <span className="min-w-40 pb-2 text-center text-base font-semibold">{title}</span>
        <button className="btn btn-secondary" onClick={() => step(1)} aria-label="Next month">›</button>
        <button className="btn btn-secondary" onClick={() => setFirst(monthStart(today))}>Today</button>
        {isOwner && <button className="btn btn-primary" onClick={() => setEditing({ day: today })}>Add charter</button>}
      </PageHeader>

      <div className="mb-4 flex flex-wrap gap-3 text-xs text-slate-600">
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-sky-300" />Booked</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-300" />Completed</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-violet-300" />Project day</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-orange-300" />Boat maintenance</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-slate-300" />Day off</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-red-400" />Nothing logged</span>
      </div>

      <Status loading={loading && !data} error={error} />

      {data && (
        <div className="card overflow-x-auto">
          <div className="grid min-w-[760px] grid-cols-7 border-b border-slate-200">
            {WEEKDAYS.map((name) => <div key={name} className="th text-center">{name}</div>)}
          </div>
          <div className="grid min-w-[760px] grid-cols-7">
            {Array.from({ length: leading }, (_, index) => <div key={`blank-${index}`} className="min-h-28 border-r border-b border-slate-100 bg-slate-50" />)}
            {data.days.map((row) => {
              const label = workLabel(row)
              return (
                <div key={row.date}
                  className={`group min-h-28 border-r border-b border-slate-100 p-1.5 ${row.kind === 'unlogged' ? 'outline-1 -outline-offset-4 outline-dashed outline-red-300' : ''}`}>
                  <div className="mb-1 flex items-center justify-between">
                    <span className={`text-xs font-semibold tabular-nums ${row.date === today ? 'rounded-full bg-navy-700 px-1.5 text-white' : 'text-slate-500'}`}>
                      {Number(row.date.slice(8))}
                    </span>
                    {isOwner && (
                      <button className="rounded px-1 text-xs font-semibold text-navy-700 opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 focus:opacity-100"
                        onClick={() => setEditing({ day: row.date })} aria-label={`Add a charter on ${row.date}`}>
                        + Add
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    {row.charters.map((charter) => (
                      <button key={charter.id}
                        onClick={() => open(charter)}
                        title={`${charter.source === 'wix' ? 'Booked on Wix. ' : ''}${charter.locked ? 'Signed off: open the charter page' : 'Change this charter'}`}
                        className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-xs font-medium transition-transform duration-150 ease-out active:scale-[0.97] ${CHARTER_STYLE[charter.status] ?? ''}`}>
                        {time(charter.start)} {charter.customer_name || (can('customers') ? 'Walk-up' : titleCase(charter.trip_type))}
                        {!charter.booking_ref && charter.status !== 'cancelled' && <span className="ml-1 text-red-600" title="No booking number">•</span>}
                      </button>
                    ))}
                    {label && <div className={`truncate rounded px-1.5 py-0.5 text-xs font-medium ${WORK_STYLE[row.work_day!.kind]}`}>{label}</div>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <p className="mt-3 text-xs text-slate-500">
        A red dot means a charter has no booking number yet. Signed-off charters open on their own page; everything else opens for changes.
      </p>

      {editing && editing.charter?.locked && (
        <LockedNotice charter={editing.charter} onClose={() => setEditing(null)} />
      )}
      {editing && !editing.charter?.locked && (
        <CharterForm
          charter={editing.charter}
          day={editing.day}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null)
            setReload((count) => count + 1)
          }}
        />
      )}
    </>
  )
}

function LockedNotice({ charter, onClose }: { charter: CalendarCharter; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="card rise w-full max-w-md space-y-3 p-6" role="dialog">
        <h2 className="text-lg font-bold">{charter.customer_name || 'Walk-up'} · {titleCase(charter.trip_type || 'charter')}</h2>
        <p className="text-sm text-slate-600">This charter was signed off by the customer, so it can no longer be changed.</p>
        <div className="flex justify-end gap-2">
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
          <Link className="btn btn-primary" to={`/charters/${charter.id}`}>Open charter</Link>
        </div>
      </div>
    </div>
  )
}
