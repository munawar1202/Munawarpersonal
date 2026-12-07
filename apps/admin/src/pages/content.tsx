import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { DateRange, PageHeader, Stat, Status } from '../components/ui'
import type { Range } from '../components/ui'
import { dateTime, isoDay, titleCase } from '../format'
import { useMe } from '../me'
import type { ContentItem, ContentReport, ContentTrip } from '../types'
import { useApi } from '../use-api'

// Browsers may block a burst of downloads; a short gap between files keeps them coming.
const DOWNLOAD_GAP_MS = 600
const REFRESH_EARLY_SECONDS = 60

const KB = 1024
const MB = KB * KB
const fileSize = (bytes: number) =>
  bytes < MB ? `${Math.max(1, Math.round(bytes / KB))} KB` : `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`
const isVideo = (item: ContentItem) => item.content_type.startsWith('video/')
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function download(item: ContentItem) {
  const { url } = await api.get<{ url: string; file_name: string }>(`/admin/content/${item.id}/download`)
  // The link itself tells the browser to save the file under its readable name.
  const link = document.createElement('a')
  link.href = url
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function Consent({ answer }: { answer: boolean | null }) {
  const [text, tone] =
    answer === true ? ['Customer said OK to photos', 'bg-emerald-100 text-emerald-800']
      : answer === false ? ['Customer said no: do not post', 'bg-red-100 text-red-800']
        : ['Photo question not asked', 'bg-slate-200 text-slate-600']
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{text}</span>
}

function Tile({ item, onDownload }: { item: ContentItem; onDownload: () => void }) {
  const frame = 'aspect-square w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100'
  return (
    <figure className="rise space-y-1.5">
      {!item.url ? (
        <div className={`${frame} flex items-center justify-center p-2 text-center text-xs text-slate-500`}>
          {isVideo(item) ? 'Video still uploading (waits for Wi-Fi)' : 'Still uploading'}
        </div>
      ) : isVideo(item) ? (
        <video className={`${frame} object-cover`} src={`${item.url}#t=0.1`} preload="metadata" controls playsInline />
      ) : (
        <a href={item.url} target="_blank" rel="noreferrer" title="Open full size" className={`${frame} block`}>
          <img src={item.url} alt="Trip photo" loading="lazy" className="h-full w-full object-cover" />
        </a>
      )}
      <figcaption className="flex items-center justify-between gap-2 text-xs text-slate-500">
        <span>{isVideo(item) ? 'Video' : 'Photo'} · {fileSize(item.size_bytes)}</span>
        {item.uploaded && (
          <button className="font-semibold text-navy-600 hover:underline" onClick={onDownload}>Download</button>
        )}
      </figcaption>
    </figure>
  )
}

function Trip({ trip, onProblem }: { trip: ContentTrip; onProblem: (message: string) => void }) {
  const { can } = useMe()
  const [busy, setBusy] = useState(false)
  const ready = trip.items.filter((item) => item.uploaded)

  async function downloadAll() {
    setBusy(true)
    try {
      for (const [index, item] of ready.entries()) {
        if (index > 0) await pause(DOWNLOAD_GAP_MS)
        await download(item)
      }
    } catch (failure) {
      onProblem((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const title = trip.charter_id
    ? [trip.customer_name || 'Charter', titleCase(trip.trip_type), trip.party_size ? `${trip.party_size} people` : ''].filter(Boolean).join(' · ')
    : 'Not linked to a charter'
  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-bold">
            {trip.charter_id && can('charters') ? <Link className="hover:underline" to={`/charters/${trip.charter_id}`}>{title}</Link> : title}
          </h2>
          <p className="text-sm text-slate-500">{dateTime(trip.scheduled_start ?? trip.items[0].taken_at)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Consent answer={trip.photo_consent} />
          <button className="btn btn-secondary" disabled={busy || ready.length === 0} onClick={() => void downloadAll()}>
            {busy ? 'Downloading…' : `Download all (${ready.length})`}
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {trip.items.map((item) => (
          <Tile key={item.id} item={item} onDownload={() => void download(item).catch((failure: Error) => onProblem(failure.message))} />
        ))}
      </div>
    </section>
  )
}

/** Photos and videos Cody takes on trips, for social media. */
export function Content() {
  const [range, setRange] = useState<Range>({ start: isoDay(-30), end: isoDay() })
  const [reload, setReload] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const { data, error, loading } = useApi<ContentReport>('/admin/content', range, reload)

  // The viewing links only last a few minutes, so fetch fresh ones before they run out.
  const refreshSeconds = data ? Math.max(data.link_seconds - REFRESH_EARLY_SECONDS, REFRESH_EARLY_SECONDS) : null
  useEffect(() => {
    if (!refreshSeconds) return
    const timer = setInterval(() => setReload((count) => count + 1), refreshSeconds * 1000)
    return () => clearInterval(timer)
  }, [refreshSeconds])

  const items = data?.trips.flatMap((trip) => trip.items) ?? []
  return (
    <>
      <PageHeader title="Trip photos and videos">
        <DateRange value={range} onChange={setRange} />
      </PageHeader>
      <Status loading={loading && !data} error={error} empty={data?.trips.length === 0 && 'No trip photos or videos in these dates.'} />
      {problem && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{problem}</p>}

      {data && data.trips.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Trips" value={String(data.trips.length)} />
            <Stat label="Photos" value={String(items.filter((item) => !isVideo(item)).length)} />
            <Stat label="Videos" value={String(items.filter(isVideo).length)} />
            <Stat label="Still uploading" value={String(items.filter((item) => !item.uploaded).length)} />
          </div>
          {data.trips.map((trip) => (
            <Trip key={trip.charter_id ?? 'unlinked'} trip={trip} onProblem={setProblem} />
          ))}
        </div>
      )}
    </>
  )
}
