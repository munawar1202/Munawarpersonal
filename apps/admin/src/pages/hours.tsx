import { useState } from 'react'
import { DateRange, PageHeader, Stat, Status } from '../components/ui'
import type { Range } from '../components/ui'
import { dateTime, day, hours, isoDay, monthName, time } from '../format'
import type { HoursReport } from '../types'
import { useApi } from '../use-api'

export function Hours() {
  const [range, setRange] = useState<Range>({ start: isoDay(-90), end: isoDay() })
  const { data, error, loading } = useApi<HoursReport>('/admin/reports/hours', range)

  return (
    <>
      <PageHeader title="Hours worked">
        <DateRange value={range} onChange={setRange} />
      </PageHeader>
      <Status loading={loading && !data} error={error} empty={data?.shifts.length === 0 && 'No shifts in these dates.'} />

      {data && data.shifts.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Total hours" value={data.total_hours.toFixed(2)} />
            <Stat label="Shifts" value={String(data.shifts.length)} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="card overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-slate-200">
                  <tr><th className="th">Week starting</th><th className="th num">Hours</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.by_week.map((week) => (
                    <tr key={week.week_start}>
                      <td className="td">{day(week.week_start)}</td>
                      <td className="td num font-semibold">{week.hours.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card self-start overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-slate-200">
                  <tr><th className="th">Month</th><th className="th num">Hours</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.by_month.map((month) => (
                    <tr key={month.month}>
                      <td className="td">{monthName(month.month)} {month.month.slice(0, 4)}</td>
                      <td className="td num font-semibold">{month.hours.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className="th">Clocked in</th><th className="th">Clocked out</th>
                  <th className="th num">Hours</th><th className="th">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.shifts.map((shift) => (
                  <tr key={shift.id}>
                    <td className="td whitespace-nowrap">{dateTime(shift.clock_in_at)}</td>
                    <td className="td whitespace-nowrap">{time(shift.clock_out_at) || '—'}</td>
                    <td className="td num font-semibold">{hours(shift.hours)}</td>
                    <td className="td text-slate-600">
                      {shift.edited && (
                        <span className="mr-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"
                          title="The times on this shift were changed by hand after the fact.">
                          Edited
                        </span>
                      )}
                      {shift.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}
