import type { ReactNode } from 'react'
import { isoDay } from '../format'

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      <div className="flex flex-wrap items-end gap-3">{children}</div>
    </div>
  )
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  const color = tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-red-700' : 'text-slate-900'
  return (
    <div className="card px-5 py-4">
      <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums ${color}`}>{value}</div>
    </div>
  )
}

export function Status({ loading, error, empty }: { loading: boolean; error: string | null; empty?: string | false }) {
  if (error) return <div className="card border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">{error}</div>
  if (loading) return <div className="px-1 py-8 text-sm text-slate-500">Loading…</div>
  if (empty) return <div className="card px-5 py-10 text-center text-sm text-slate-500">{empty}</div>
  return null
}

export function Stars({ rating }: { rating: number | null }) {
  if (rating === null) return <span className="text-slate-400">—</span>
  return (
    <span className="whitespace-nowrap text-amber-500" aria-label={`${rating} out of 5 stars`}>
      {'★'.repeat(rating)}
      <span className="text-slate-300">{'★'.repeat(5 - rating)}</span>
    </span>
  )
}

export type Range = { start: string; end: string }

const PRESETS: { label: string; range: () => Range }[] = [
  { label: 'Last 30 days', range: () => ({ start: isoDay(-30), end: isoDay() }) },
  { label: 'Last 90 days', range: () => ({ start: isoDay(-90), end: isoDay() }) },
  { label: 'This year', range: () => ({ start: `${isoDay().slice(0, 4)}-01-01`, end: isoDay() }) },
]

export function DateRange({ value, onChange }: { value: Range; onChange: (range: Range) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      {PRESETS.map((preset) => (
        <button key={preset.label} className="btn btn-secondary" onClick={() => onChange(preset.range())}>
          {preset.label}
        </button>
      ))}
      <label className="text-xs font-medium text-slate-600">
        From
        <input type="date" className="input mt-1" value={value.start} max={value.end}
          onChange={(e) => onChange({ ...value, start: e.target.value })} />
      </label>
      <label className="text-xs font-medium text-slate-600">
        To
        <input type="date" className="input mt-1" value={value.end} min={value.start}
          onChange={(e) => onChange({ ...value, end: e.target.value })} />
      </label>
    </div>
  )
}
