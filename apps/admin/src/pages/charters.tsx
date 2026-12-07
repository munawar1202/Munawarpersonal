import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { DateRange, PageHeader, Stars, Stat, Status } from '../components/ui'
import type { Range } from '../components/ui'
import { day, isoDay, money, time, titleCase } from '../format'
import type { CharterRow, Money } from '../types'
import { useMe } from '../me'
import { useApi } from '../use-api'

const STATUS_STYLE: Record<string, string> = {
  scheduled: 'bg-sky-100 text-sky-800',
  in_progress: 'bg-amber-100 text-amber-800',
  completed: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-slate-200 text-slate-600',
}

export function Charters() {
  // Looks a month ahead by default so upcoming bookings show too.
  const [range, setRange] = useState<Range>({ start: isoDay(-90), end: isoDay(30) })
  const { data, error, loading } = useApi<{ charters: CharterRow[]; totals: Money }>('/admin/charters', range)
  const { isOwner, can } = useMe()
  const showMoney = can('money')

  return (
    <>
      <PageHeader title="Charters">
        <DateRange value={range} onChange={setRange} />
        {isOwner && (
          <>
            <button className="btn btn-secondary" onClick={() => api.download('/admin/export/charters.csv', range)}>
              Export CSV
            </button>
            <button className="btn btn-secondary" onClick={() => api.download('/admin/export/payments.csv', range)}>
              Export payments
            </button>
          </>
        )}
      </PageHeader>

      {data && showMoney && (
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Revenue" value={money(data.totals.revenue_cents)} />
          <Stat label="Tips" value={money(data.totals.tip_cents)} />
          <Stat label="Trip expenses" value={money(data.totals.expense_cents)} />
          <Stat label="Net" value={money(data.totals.net_cents)} tone={data.totals.net_cents >= 0 ? 'good' : 'bad'} />
        </div>
      )}

      <Status loading={loading && !data} error={error} empty={data?.charters.length === 0 && 'No charters in these dates.'} />

      {data && data.charters.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200">
              <tr>
                <th className="th">Date</th>
                <th className="th">Customer</th>
                <th className="th">Trip</th>
                <th className="th">Status</th>
                {showMoney && (
                  <>
                    <th className="th num">Revenue</th>
                    <th className="th num">Tip</th>
                    <th className="th num">Expenses</th>
                    <th className="th num">Net</th>
                  </>
                )}
                <th className="th">Rating</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.charters.map((row) => (
                <tr key={row.id} className="transition-colors duration-150 ease-out hover:bg-navy-50">
                  <td className="td whitespace-nowrap">
                    <Link to={`/charters/${row.id}`} className="font-semibold text-navy-700 hover:underline">
                      {day(row.date)}
                    </Link>
                    <div className="text-xs text-slate-500">{time(row.scheduled_start)}</div>
                  </td>
                  <td className="td">{row.customer_name || <span className="text-slate-400">{can('customers') ? 'Walk-up' : 'Hidden'}</span>}</td>
                  <td className="td">
                    {titleCase(row.trip_type)}
                    {row.party_size ? <span className="text-slate-500"> · {row.party_size} people</span> : null}
                  </td>
                  <td className="td">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[row.status] ?? ''}`}>
                      {titleCase(row.status)}
                    </span>
                  </td>
                  {showMoney && (
                    <>
                      <td className="td num">{money(row.revenue_cents)}</td>
                      <td className="td num">{money(row.tip_cents)}</td>
                      <td className="td num">{money(row.expense_cents)}</td>
                      <td className={`td num font-semibold ${row.net_cents < 0 ? 'text-red-700' : ''}`}>{money(row.net_cents)}</td>
                    </>
                  )}
                  <td className="td">
                    <Stars rating={row.rating} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
