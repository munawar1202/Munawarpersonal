import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DateRange, PageHeader, Stat, Status } from '../components/ui'
import type { Range } from '../components/ui'
import { day, dayHours, isoDay, monthName } from '../format'
import type { DayRow, DaysReport } from '../types'
import { useApi } from '../use-api'

/** The 1st to the 15th, or the 16th to the end of the month: the period holding today. */
function currentPeriod(): Range {
  const today = isoDay()
  const month = today.slice(0, 7)
  if (Number(today.slice(8)) <= 15) return { start: `${month}-01`, end: `${month}-15` }
  const last = new Date(`${month}-01T00:00:00Z`)
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  return { start: `${month}-16`, end: last.toISOString().slice(0, 10) }
}

const KIND_TEXT = { project: 'Project day', maintenance: 'Boat maintenance' } as const

/** Every project and maintenance day in the stretch: what Cody did and for how long. */
function WorkLog({ days }: { days: DayRow[] }) {
  const worked = days.filter(
    (row): row is DayRow & { work_day: NonNullable<DayRow['work_day']> } =>
      row.work_day !== null && (row.work_day.kind === 'project' || row.work_day.kind === 'maintenance'),
  )
  const total = worked.reduce((sum, row) => sum + (row.hours ?? 0), 0)
  const missing = worked.filter((row) => row.missing_notes).length

  return (
    <section className="card overflow-x-auto">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-5 py-3">
        <h2 className="text-base font-bold">What Cody did on work and maintenance days</h2>
        <p className="text-sm text-slate-600">
          {dayHours(total) || '0.0 h'} in total
          {missing > 0 && <span className="ml-2 font-semibold text-amber-800">{missing} without notes</span>}
        </p>
      </div>
      {worked.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500">No project or maintenance days in these dates.</p>
      ) : (
        <table className="w-full">
          <thead className="border-b border-slate-200">
            <tr><th className="th">Date</th><th className="th">Day</th><th className="th num">Hours</th><th className="th">What he did</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {worked.map((row) => (
              <tr key={row.date}>
                <td className="td w-44 font-semibold">{day(row.date)}</td>
                <td className="td w-40">{KIND_TEXT[row.work_day.kind as keyof typeof KIND_TEXT]}{row.kind === 'charter' && ' (also a charter)'}</td>
                <td className="td num w-20">{row.work_day.kind === 'project' && !row.work_day.ended_at ? 'Not ended' : dayHours(row.hours)}</td>
                <td className="td whitespace-pre-line">
                  {row.missing_notes
                    ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">No notes</span>
                    : row.notes}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

/** Day counts for a stretch of time, such as a pay period. Counts only: pay is worked out separately. */
export function Days() {
  const [range, setRange] = useState<Range>(currentPeriod)
  const { data, error, loading } = useApi<DaysReport>('/admin/reports/days', range)

  return (
    <>
      <PageHeader title="Days">
        <button className="btn btn-secondary" onClick={() => setRange(currentPeriod())}>This pay period</button>
        <DateRange value={range} onChange={setRange} />
      </PageHeader>

      <Status loading={loading && !data} error={error} />

      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Charter days" value={String(data.totals.charter)} />
            <Stat label="Project days, full" value={String(data.totals.project_full)} />
            <Stat label="Project days, half" value={String(data.totals.project_half)} tone={data.totals.project_half ? 'bad' : undefined} />
            <Stat label="Boat maintenance" value={String(data.totals.maintenance)} />
            <Stat label="Days off" value={String(data.totals.off)} />
            <Stat label="Nothing logged" value={String(data.totals.unlogged)} tone={data.totals.unlogged ? 'bad' : 'good'} />
          </div>
          {data.totals.project_open > 0 && (
            <p className="text-sm text-amber-800">{data.totals.project_open} project day(s) were started but never ended on the phone.</p>
          )}

          <section className="card overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className="th">Week of</th><th className="th num">Charters booked</th><th className="th num">Completed</th>
                  <th className="th num">Beyond a busy week</th><th className="th num">Project days done</th><th className="th num">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.weeks.map((week) => {
                  const done = week.project_full + week.project_half / 2
                  const short = week.project_days_due !== null && done < week.project_days_due
                  return (
                    <tr key={week.week_start}>
                      <td className="td font-semibold">{day(week.week_start)}</td>
                      <td className="td num">{week.charters_booked}</td>
                      <td className="td num">{week.charters_completed}</td>
                      <td className="td num">{week.extra_charters || '—'}</td>
                      <td className={`td num ${short ? 'font-semibold text-red-700' : ''}`}>
                        {week.project_full}{week.project_half ? ` + ${week.project_half} half` : ''}
                      </td>
                      <td className="td num">{week.project_days_due ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
              Weeks run Monday to Sunday and are counted only within the dates picked above.
            </p>
          </section>

          <WorkLog days={data.days} />

          {data.months.some((m) => m.maintenance_allowed > 0) && (
            <section className="card px-5 py-4 text-sm">
              {data.months.map((m) => (
                <p key={m.month} className={m.maintenance > m.maintenance_allowed ? 'font-semibold text-red-700' : ''}>
                  {monthName(m.month)}: {m.maintenance} of {m.maintenance_allowed} boat maintenance days used.
                </p>
              ))}
            </section>
          )}

          <p className="text-xs text-slate-500">
            Earlier clock in / clock out records are under <Link className="font-semibold text-navy-700 hover:underline" to="/hours">Old hours</Link>.
          </p>
        </div>
      )}
    </>
  )
}
