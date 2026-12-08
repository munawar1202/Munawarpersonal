import type { ReactNode } from 'react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChangeHistory, RefundForm } from '../components/charter-actions'
import { PrivatePhoto } from '../components/private-photo'
import { Stars, Stat, Status } from '../components/ui'
import { dateTime, money, titleCase } from '../format'
import type { CharterDetail as Detail } from '../types'
import { useMe } from '../me'
import { useApi } from '../use-api'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-bold">{title}</h2>
      <div className="p-5">{children}</div>
    </section>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-slate-500">{children}</p>

export function CharterDetail() {
  const { id } = useParams()
  const [reload, setReload] = useState(0)
  const { data, error, loading } = useApi<Detail>(`/admin/charters/${id}`, {}, reload)
  const { isOwner, can } = useMe()

  if (!data) {
    return (
      <>
        <Link to="/charters" className="text-sm font-semibold text-navy-700 hover:underline">← All charters</Link>
        <div className="mt-4"><Status loading={loading} error={error} /></div>
      </>
    )
  }

  const { charter, customer, payments, expenses, engine_readings, signoffs, summary, events } = data
  const kept = payments.filter((p) => p.kind === 'deposit' || p.kind === 'balance').reduce((sum, p) => sum + p.amount_cents, 0)
  const photoFor = (engine: string, phase: string) =>
    engine_readings.find((r) => r.engine === engine && r.phase === phase)?.photo_id ?? null

  return (
    <div className="space-y-6">
      <div>
        <Link to="/charters" className="text-sm font-semibold text-navy-700 hover:underline">← All charters</Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">
          {customer?.name ?? (can('customers') ? 'Walk-up' : 'Charter')} · {titleCase(charter.trip_type)}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {dateTime(charter.scheduled_start ?? charter.actual_start)} · {titleCase(charter.status)}
          {charter.party_size ? ` · ${charter.party_size} people` : ''}
          {charter.locked_at ? ' · Signed off and locked' : ''}
          {charter.source === 'wix' ? ' · Booked on Wix' : ''}
          {charter.booking_ref ? ` · Booking ${charter.booking_ref}` : ''}
        </p>
        {charter.status === 'cancelled' && (
          <p className="mt-2 inline-block rounded-lg bg-slate-100 px-3 py-1.5 text-sm text-slate-700">
            Cancelled{charter.cancel_reason ? `: ${charter.cancel_reason}` : ''}{charter.cancel_note ? ` · ${charter.cancel_note}` : ''}
          </p>
        )}
        {customer && (
          <p className="mt-1 text-sm text-slate-600">
            {[customer.phone, customer.email].filter(Boolean).join(' · ')}
          </p>
        )}
        {can('money') && charter.price_cents !== null && (
          <p className="mt-1 text-sm text-slate-600">
            Trip price {money(charter.price_cents)} · Still owed{' '}
            {money(Math.max(0, charter.price_cents - summary.revenue_cents))}
          </p>
        )}
      </div>

      {can('money') && <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Revenue" value={money(summary.revenue_cents)} />
        <Stat label="Tip" value={money(summary.tip_cents)} />
        <Stat label="Expenses" value={money(summary.expense_cents)} />
        <Stat label="Net" value={money(summary.net_cents)} tone={summary.net_cents >= 0 ? 'good' : 'bad'} />
      </div>}

      <div className="grid gap-6 lg:grid-cols-2">
        {can('money') && <Section title="Payments">
          {payments.length === 0 ? <Empty>No payments recorded.</Empty> : (
            <ul className="divide-y divide-slate-100">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-4 py-2 text-sm">
                  <span>
                    <span className="font-semibold">{titleCase(p.kind)}</span>
                    <span className="text-slate-500"> · {p.method} · {dateTime(p.received_at)}</span>
                    {p.note && <div className="text-xs text-slate-500">{p.note}</div>}
                  </span>
                  <span className={`font-semibold tabular-nums ${p.kind === 'refund' ? 'text-red-700' : ''}`}>
                    {p.kind === 'refund' ? `−${money(p.amount_cents)}` : money(p.amount_cents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {isOwner && (charter.source === 'wix'
            ? <p className="mt-4 text-xs text-slate-500">Booked on Wix: refund it in Wix and the refund comes in at the next Wix check.</p>
            : <RefundForm charterId={charter.id} suggestedCents={Math.max(0, kept - payments.filter((p) => p.kind === 'refund').reduce((sum, p) => sum + p.amount_cents, 0))} onDone={() => setReload((count) => count + 1)} />)}
        </Section>}

        <Section title="Cancellations and moves">
          <ChangeHistory events={events} />
        </Section>

        <Section title="Engine hours">
          {summary.engine_hours.length === 0 ? <Empty>No engine readings.</Empty> : (
            <div className="space-y-4">
              {summary.engine_hours.map((engine) => (
                <div key={engine.engine} className="flex items-center gap-4">
                  <PrivatePhoto mediaId={photoFor(engine.engine, 'start')} label={`${engine.engine} engine meter before`} className="h-20 w-28" />
                  <PrivatePhoto mediaId={photoFor(engine.engine, 'end')} label={`${engine.engine} engine meter after`} className="h-20 w-28" />
                  <div className="text-sm">
                    <div className="font-semibold">{titleCase(engine.engine)} engine</div>
                    <div className="text-slate-600 tabular-nums">
                      {engine.start ?? '—'} → {engine.end ?? '—'}
                    </div>
                    <div className="font-semibold tabular-nums">
                      {engine.used === null ? 'Trip not finished' : `${engine.used.toFixed(1)} hours used`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        {can('expenses') && <Section title="Expenses on this trip">
          {expenses.length === 0 ? <Empty>No expenses linked to this trip.</Empty> : (
            <ul className="divide-y divide-slate-100">
              {expenses.map((e) => (
                <li key={e.id} className="flex items-center gap-4 py-2 text-sm">
                  <span className="h-14 w-14 shrink-0">
                    <PrivatePhoto mediaId={e.photo_id} label={`${e.category} receipt`} className="h-14 w-14" />
                  </span>
                  <span className="flex-1">
                    <span className="font-semibold">{titleCase(e.category)}</span>
                    <span className="text-slate-500"> · {[e.vendor, e.payment_method].filter(Boolean).join(' · ')}</span>
                    {e.notes && <div className="text-xs text-slate-500">{e.notes}</div>}
                  </span>
                  <span className="font-semibold tabular-nums">{money(e.amount_cents)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>}

        <Section title="Customer sign-off">
          {signoffs.length === 0 ? <Empty>The customer has not signed anything yet.</Empty> : (
            <div className="space-y-4">
              {signoffs.map((s) => (
                <div key={s.id} className="flex items-start gap-4 text-sm">
                  <PrivatePhoto mediaId={s.signature_photo_id} label={`Signature of ${s.signer_name}`} className="h-16 w-40" />
                  <div>
                    <div className="font-semibold">
                      {s.kind === 'waiver' ? 'Liability waiver' : 'Trip completed'} · {s.signer_name}
                    </div>
                    <div className="text-slate-500">{dateTime(s.signed_at)}</div>
                    {s.kind === 'completion' && <Stars rating={s.rating} />}
                    {s.comment && <p className="mt-1 text-slate-700">“{s.comment}”</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      {charter.notes && (
        <Section title="Notes">
          <p className="text-sm whitespace-pre-wrap">{charter.notes}</p>
        </Section>
      )}
    </div>
  )
}
