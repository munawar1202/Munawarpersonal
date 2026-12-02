import { useState } from 'react'
import { PageHeader, Stat, Status } from '../components/ui'
import { isoDay, money, monthName } from '../format'
import type { PnlReport } from '../types'
import { useApi } from '../use-api'

export function Pnl() {
  const thisYear = Number(isoDay().slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const { data, error, loading } = useApi<PnlReport>('/admin/reports/pnl', { year })

  return (
    <>
      <PageHeader title="Profit & loss">
        <button className="btn btn-secondary" onClick={() => setYear(year - 1)}>← {year - 1}</button>
        <span className="min-w-16 pb-2 text-center text-lg font-bold tabular-nums">{year}</span>
        <button className="btn btn-secondary" onClick={() => setYear(year + 1)} disabled={year >= thisYear}>{year + 1} →</button>
      </PageHeader>
      <Status loading={loading && !data} error={error} />

      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Revenue" value={money(data.totals.revenue_cents)} />
            <Stat label="Tips" value={money(data.totals.tip_cents)} />
            <Stat label="Expenses" value={money(data.totals.expense_cents)} />
            <Stat label="Net" value={money(data.totals.net_cents)} tone={data.totals.net_cents >= 0 ? 'good' : 'bad'} />
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr>
                  <th className="th">Month</th><th className="th num">Revenue</th><th className="th num">Tips</th>
                  <th className="th num">Expenses</th><th className="th num">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.months.map((m) => {
                  const quiet = m.revenue_cents === 0 && m.tip_cents === 0 && m.expense_cents === 0
                  return (
                    <tr key={m.month} className={quiet ? 'text-slate-400' : ''}>
                      <td className="td font-semibold">{monthName(m.month)}</td>
                      <td className="td num">{money(m.revenue_cents)}</td>
                      <td className="td num">{money(m.tip_cents)}</td>
                      <td className="td num">{money(m.expense_cents)}</td>
                      <td className={`td num font-semibold ${m.net_cents < 0 ? 'text-red-700' : ''}`}>{money(m.net_cents)}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                <tr>
                  <td className="td">Year total</td>
                  <td className="td num">{money(data.totals.revenue_cents)}</td>
                  <td className="td num">{money(data.totals.tip_cents)}</td>
                  <td className="td num">{money(data.totals.expense_cents)}</td>
                  <td className={`td num ${data.totals.net_cents < 0 ? 'text-red-700' : ''}`}>{money(data.totals.net_cents)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Net = revenue + tips − expenses. Money is counted in the month it was received or spent (US Eastern time).
            Includes general business expenses that are not tied to a trip.
          </p>
        </div>
      )}
    </>
  )
}
