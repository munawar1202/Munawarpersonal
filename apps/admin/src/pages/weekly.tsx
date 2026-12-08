import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { ChangeHistory } from '../components/charter-actions'
import { PrivatePhoto } from '../components/private-photo'
import { PageHeader, Stat, Status } from '../components/ui'
import { dateTime, day, dayHours, isoDay, mondayOf, money, shiftDay, titleCase } from '../format'
import type { Checks, DayRow, WeeklyReport } from '../types'
import { useMe } from '../me'
import { useApi } from '../use-api'

const PAID_BY: Record<string, string> = { company: 'Business', shared: 'Shared repair', captain: "Captain's own" }

const DAY_TEXT: Record<DayRow['kind'], string> = {
  charter: 'Charter',
  project: 'Project day',
  maintenance: 'Boat maintenance',
  off: 'Day off',
  unlogged: 'Nothing logged',
  upcoming: 'Still ahead',
}

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="card overflow-x-auto">
      <div className="border-b border-slate-200 px-5 py-3">
        <h2 className="text-base font-bold">{title}</h2>
        {note && <p className="text-xs text-slate-500">{note}</p>}
      </div>
      {children}
    </section>
  )
}

const Flag = ({ children, tone = 'red' }: { children: ReactNode; tone?: 'red' | 'amber' | 'green' }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
    tone === 'red' ? 'bg-red-100 text-red-800' : tone === 'amber' ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}`}>
    {children}
  </span>
)

/** Monday to Sunday, built from what Cody entered: the weekly report, plus the running money checks. */
export function Weekly() {
  const [monday, setMonday] = useState(() => mondayOf(isoDay()))
  const [reload, setReload] = useState(0)
  const report = useApi<WeeklyReport>('/admin/reports/weekly', { week: monday }, reload)
  const checks = useApi<Checks>('/admin/reports/checks', {}, reload)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function act(work: () => Promise<unknown>) {
    setBusy(true)
    setProblem(null)
    try {
      await work()
      setReload((count) => count + 1)
    } catch (failure) {
      setProblem((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const { isOwner } = useMe()
  const decide = (id: string, decision: 'approved' | 'declined') => act(() => api.post(`/admin/expenses/${id}/approval`, { decision }))
  const deposited = (id: string, value: boolean) => act(() => api.post(`/admin/payments/${id}/deposited`, { deposited: value }))

  const data = report.data
  const attention = data
    ? data.attention.charters_without_booking.length + data.attention.expenses_without_receipt.length
      + data.attention.repairs_awaiting_approval.length + data.attention.days_without_notes.length
    : 0

  return (
    <>
      <PageHeader title="Weekly report">
        <button className="btn btn-secondary" onClick={() => setMonday(shiftDay(monday, -7))} aria-label="Previous week">‹</button>
        <span className="min-w-56 pb-2 text-center text-sm font-semibold">{day(monday)} – {day(shiftDay(monday, 6))}</span>
        <button className="btn btn-secondary" onClick={() => setMonday(shiftDay(monday, 7))} aria-label="Next week">›</button>
        <button className="btn btn-secondary" onClick={() => setMonday(mondayOf(isoDay()))}>This week</button>
      </PageHeader>

      {problem && <div role="alert" className="card mb-6 border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">{problem}</div>}
      <Status loading={report.loading && !data} error={report.error} />

      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Charters run" value={String(data.charters.filter((c) => c.status === 'completed').length)} />
            <Stat label="Dock cash" value={money(data.cash_total_cents)} />
            <Stat label="Business spending" value={money(data.business_expense_cents)} />
            <Stat label="Needs attention" value={String(attention)} tone={attention ? 'bad' : 'good'} />
          </div>

          <Section title="Days" note="Project days count in full only if they meet the rules in Settings. Hours and notes are what Cody logged on the phone.">
            <table className="w-full">
              <thead className="border-b border-slate-200">
                <tr><th className="th">Date</th><th className="th">Day</th><th className="th">On site</th><th className="th num">Hours</th><th className="th">What he did</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.days.days.map((row) => (
                  <tr key={row.date}>
                    <td className="td w-44 font-semibold">{day(row.date)}</td>
                    <td className="td">
                      {row.kind === 'unlogged' ? <Flag>Nothing logged</Flag> : DAY_TEXT[row.kind]}
                      {row.project === 'half' && <span className="ml-2"><Flag tone="amber">Half day</Flag></span>}
                      {row.project === 'open' && <span className="ml-2"><Flag tone="amber">Not ended</Flag></span>}
                      {row.project === 'full' && <span className="ml-2"><Flag tone="green">Full day</Flag></span>}
                    </td>
                    <td className="td text-slate-600">
                      {row.work_day?.started_at && `${dateTime(row.work_day.started_at).split(', ').pop()} – ${row.work_day.ended_at ? dateTime(row.work_day.ended_at).split(', ').pop() : '…'}`}
                      {row.work_day?.site && ` · ${row.work_day.site}`}
                    </td>
                    <td className="td num w-20 text-slate-600">{dayHours(row.hours)}</td>
                    <td className="td max-w-md whitespace-pre-line text-slate-700">
                      {row.missing_notes ? <Flag tone="amber">No notes</Flag> : row.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.days.weeks.map((week) => (
              <p key={week.week_start} className="border-t border-slate-200 px-5 py-3 text-sm text-slate-600">
                {week.charters_booked} charters booked, {week.charters_completed} completed
                {week.extra_charters > 0 && `, ${week.extra_charters} beyond a busy week`}.
                {' '}Project days: {week.project_full} full{week.project_half ? ` + ${week.project_half} half` : ''}
                {week.project_days_due !== null && ` of ${week.project_days_due} due`}.
              </p>
            ))}
          </Section>

          <Section title="Charters">
            {data.charters.length === 0 ? <p className="px-5 py-4 text-sm text-slate-500">No charters this week.</p> : (
              <table className="w-full">
                <thead className="border-b border-slate-200">
                  <tr><th className="th">Date</th><th className="th">Customer</th><th className="th">Booking no.</th><th className="th">Status</th><th className="th num">Paid</th><th className="th num">Tip</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.charters.map((c) => (
                    <tr key={c.id}>
                      <td className="td"><Link className="font-semibold text-navy-700 hover:underline" to={`/charters/${c.id}`}>{dateTime(c.start)}</Link></td>
                      <td className="td">{c.customer_name || 'Walk-up'}</td>
                      <td className="td">{c.booking_ref || <Flag>Missing</Flag>}</td>
                      <td className="td">{titleCase(c.status)}</td>
                      <td className="td num">{money(c.revenue_cents)}</td>
                      <td className="td num">{money(c.tip_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          <Section title="Cancellations and moves" note="Made this week, on the phone, in the back office or in Wix.">
            <div className="px-5 py-2">
              {data.changes.length === 0 ? <p className="py-2 text-sm text-slate-500">None this week.</p> : (
                data.changes.map((change) => (
                  <div key={change.id} className="border-b border-slate-100 py-1 last:border-0">
                    <Link className="text-sm font-semibold text-navy-700 hover:underline" to={`/charters/${change.charter_id}`}>
                      {change.customer_name || 'Walk-up'}
                    </Link>
                    <ChangeHistory events={[change]} />
                  </div>
                ))
              )}
            </div>
          </Section>

          <Section title="Refunds" note="Recorded only. The money goes back through Wix, Zelle, cash or however it was paid.">
            {data.refunds.length === 0 ? <p className="px-5 py-4 text-sm text-slate-500">No refunds this week.</p> : (
              <table className="w-full">
                <tbody className="divide-y divide-slate-100">
                  {data.refunds.map((r) => (
                    <tr key={r.id}>
                      <td className="td">{dateTime(r.received_at)}</td>
                      <td className="td"><Link className="font-semibold text-navy-700 hover:underline" to={`/charters/${r.charter_id}`}>{r.customer_name || 'Walk-up'}</Link></td>
                      <td className="td text-slate-600">{[r.method, r.note].filter(Boolean).join(' · ')}</td>
                      <td className="td num font-semibold text-red-700">−{money(r.amount_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          <Section title="Dock cash" note="Tick once you see the money in the bank.">
            {data.cash.length === 0 ? <p className="px-5 py-4 text-sm text-slate-500">No cash taken this week.</p> : (
              <table className="w-full">
                <tbody className="divide-y divide-slate-100">
                  {data.cash.map((p) => (
                    <tr key={p.id}>
                      <td className="td">{dateTime(p.received_at)}</td>
                      <td className="td">{titleCase(p.kind)}</td>
                      <td className="td num font-semibold">{money(p.amount_cents)}</td>
                      <td className="td text-right">
                        <label className="inline-flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={p.deposited} disabled={busy || !isOwner} onChange={(e) => void deposited(p.id, e.target.checked)} />
                          Deposited
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          <Section title="Expenses">
            {data.expenses.length === 0 ? <p className="px-5 py-4 text-sm text-slate-500">No expenses this week.</p> : (
              <table className="w-full">
                <tbody className="divide-y divide-slate-100">
                  {data.expenses.map((e) => (
                    <tr key={e.id}>
                      <td className="td w-20">
                        {e.receipt ? <PrivatePhoto mediaId={e.photo_id} label={`${e.category} receipt`} className="h-14 w-14" /> : <Flag tone={e.paid_by === 'company' ? 'red' : 'amber'}>No receipt</Flag>}
                      </td>
                      <td className="td">
                        <div className="font-semibold">{titleCase(e.category)}{e.vendor && <span className="font-normal text-slate-600"> · {e.vendor}</span>}</div>
                        <div className="text-xs text-slate-500">{dateTime(e.spent_at)} · {PAID_BY[e.paid_by]}</div>
                      </td>
                      <td className="td num font-semibold">{money(e.amount_cents)}</td>
                      <td className="td text-right whitespace-nowrap">
                        {e.estimate_photo_id && <span className="mr-2 inline-block align-middle"><PrivatePhoto mediaId={e.estimate_photo_id} label="Estimate" className="h-14 w-14" /></span>}
                        {e.approval === 'approved' && <Flag tone="green">Approved</Flag>}
                        {e.approval === 'declined' && <Flag>Declined</Flag>}
                        {e.needs_approval && e.approval === null && !isOwner && <Flag tone="amber">Waiting for the owner</Flag>}
                        {e.needs_approval && e.approval === null && isOwner && (
                          <>
                            <button className="btn btn-primary mr-2" disabled={busy} onClick={() => void decide(e.id, 'approved')}>Approve</button>
                            <button className="btn btn-danger" disabled={busy} onClick={() => void decide(e.id, 'declined')}>Decline</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>

          {checks.data && <MoneyChecks checks={checks.data} onDeposited={isOwner ? (id) => void deposited(id, true) : null} busy={busy} />}
        </div>
      )}
    </>
  )
}

function MoneyChecks({ checks, onDeposited, busy }: { checks: Checks; onDeposited: ((id: string) => void) | null; busy: boolean }) {
  const { shared_repairs: repairs, set_aside: setAside, cash_not_deposited: waiting } = checks
  return (
    <Section title="Running checks" note="Not tied to this week. Rules that are not set in Settings show plain totals.">
      <div className="grid gap-4 p-5 md:grid-cols-3">
        <div>
          <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Shared repairs since {day(repairs.since)}</div>
          <div className="mt-1 text-xl font-bold tabular-nums">{money(repairs.total_cents)}</div>
          {repairs.company_share_cents !== null && (
            <div className={`text-sm ${repairs.over_cap ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
              Business share {money(repairs.company_share_cents)}{repairs.cap_cents !== null && ` of ${money(repairs.cap_cents)} allowed`}
            </div>
          )}
        </div>
        <div>
          <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Maintenance set-aside {setAside.year}</div>
          <div className="mt-1 text-xl font-bold tabular-nums">{setAside.total_cents === null ? '—' : money(setAside.total_cents)}</div>
          <div className="text-sm text-slate-600">
            {setAside.charters} completed charters{setAside.per_charter_cents !== null && ` × ${money(setAside.per_charter_cents)}`}
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Dock cash not yet deposited</div>
          <div className="mt-1 text-xl font-bold tabular-nums">{money(waiting.reduce((sum, p) => sum + p.amount_cents, 0))}</div>
          <div className="text-sm text-slate-600">{waiting.length} payments{waiting.some((p) => p.overdue) && `, ${waiting.filter((p) => p.overdue).length} late`}</div>
        </div>
      </div>
      {waiting.length > 0 && (
        <table className="w-full border-t border-slate-200">
          <tbody className="divide-y divide-slate-100">
            {waiting.map((p) => (
              <tr key={p.id}>
                <td className="td">{dateTime(p.received_at)}</td>
                <td className="td num font-semibold">{money(p.amount_cents)}</td>
                <td className="td">{p.overdue && <Flag>Late</Flag>}</td>
                <td className="td text-right">{onDeposited && <button className="btn btn-secondary" disabled={busy} onClick={() => onDeposited(p.id)}>Mark deposited</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}
