import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { PrivatePhoto } from '../components/private-photo'
import { DateRange, PageHeader, Stat, Status } from '../components/ui'
import type { Range } from '../components/ui'
import { dateTime, isoDay, money, titleCase } from '../format'
import type { ExpensesReport } from '../types'
import { useMe } from '../me'
import { useApi } from '../use-api'

export function Expenses() {
  const [range, setRange] = useState<Range>({ start: isoDay(-90), end: isoDay() })
  const [category, setCategory] = useState<string | null>(null)
  const { data, error, loading } = useApi<ExpensesReport>('/admin/reports/expenses', range)
  const { isOwner } = useMe()
  const shown = data?.expenses.filter((e) => category === null || e.category === category) ?? []

  return (
    <>
      <PageHeader title="Expenses">
        <DateRange value={range} onChange={(next) => { setRange(next); setCategory(null) }} />
        {isOwner && (
          <button className="btn btn-secondary" onClick={() => api.download('/admin/export/expenses.csv', range)}>
            Export CSV
          </button>
        )}
      </PageHeader>
      <Status loading={loading && !data} error={error} empty={data?.expenses.length === 0 && 'No expenses in these dates.'} />

      {data && data.expenses.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Total spent" value={money(data.total_cents)} />
            <Stat label="Receipts" value={`${data.expenses.filter((e) => e.photo_id).length} of ${data.expenses.length}`} />
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className="th">Category</th><th className="th num">Count</th>
                  <th className="th num">Total</th><th className="th w-1/2">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.by_category.map((row) => {
                  const selected = category === row.category
                  return (
                    <tr key={row.category} onClick={() => setCategory(selected ? null : row.category)}
                      className={`cursor-pointer transition-colors duration-150 ease-out ${selected ? 'bg-navy-100' : 'hover:bg-navy-50'}`}
                      title="Click to show only this category">
                      <td className="td font-semibold">{titleCase(row.category)}</td>
                      <td className="td num">{row.count}</td>
                      <td className="td num font-semibold">{money(row.total_cents)}</td>
                      <td className="td">
                        <div className="h-2.5 rounded-full bg-slate-100">
                          <div className="h-2.5 rounded-full bg-navy-600" style={{ width: `${(row.total_cents / data.total_cents) * 100}%` }} />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="card overflow-x-auto">
            <div className="border-b border-slate-200 px-5 py-3 text-sm font-bold">
              {category ? `${titleCase(category)} expenses` : 'All expenses'}
              {category && (
                <button className="ml-3 font-semibold text-navy-700 hover:underline" onClick={() => setCategory(null)}>
                  Show all
                </button>
              )}
            </div>
            <table className="w-full">
              <tbody className="divide-y divide-slate-100">
                {shown.map((e) => (
                  <tr key={e.id}>
                    <td className="td w-20">
                      {e.photo_id
                        ? <PrivatePhoto mediaId={e.photo_id} label={`${e.category} receipt`} className="h-14 w-14" />
                        : <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-slate-300 text-center text-[10px] leading-tight text-slate-400">No receipt</div>}
                    </td>
                    <td className="td">
                      <div className="font-semibold">{titleCase(e.category)}{e.vendor && <span className="font-normal text-slate-600"> · {e.vendor}</span>}</div>
                      {e.paid_by === 'captain' && <div className="text-xs font-semibold text-slate-500">Captain's own cost · not counted in the totals</div>}
                      {e.paid_by === 'shared' && <div className="text-xs font-semibold text-slate-500">Shared repair{e.needs_approval ? ' · needs your approval' : ''}</div>}
                      <div className="text-xs text-slate-500">
                        {dateTime(e.spent_at)}{e.payment_method && ` · ${e.payment_method}`}
                        {e.charter_id
                          ? <> · <Link to={`/charters/${e.charter_id}`} className="font-semibold text-navy-700 hover:underline">View trip</Link></>
                          : ' · General business expense'}
                      </div>
                      {e.notes && <div className="text-xs text-slate-500">{e.notes}</div>}
                    </td>
                    <td className="td num font-semibold">{money(e.amount_cents)}</td>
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
