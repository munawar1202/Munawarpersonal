import { useEffect, useState } from 'react'
import { api } from '../api'

type Loaded = { mediaId: string; url: string | null }

/** Photos are private: the server hands out a link that works for a few minutes, only to a signed-in admin. */
export function PrivatePhoto({ mediaId, label, className = 'h-28 w-28' }: { mediaId: string | null; label: string; className?: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    if (!mediaId) return
    let cancelled = false
    api
      .get<{ url: string }>(`/admin/media/${mediaId}/url`)
      .then((result) => !cancelled && setLoaded({ mediaId, url: result.url }))
      .catch(() => !cancelled && setLoaded({ mediaId, url: null }))
    return () => {
      cancelled = true
    }
  }, [mediaId])

  if (!mediaId) return null
  // A result for a different photo is stale: show the placeholder until this one arrives.
  const current = loaded?.mediaId === mediaId ? loaded : null
  const frame = `${className} shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100`
  if (!current) return <div className={`${frame} animate-pulse`} />
  if (!current.url) {
    return <div className={`${frame} flex items-center justify-center p-2 text-center text-xs text-slate-500`}>Not uploaded yet</div>
  }
  return (
    <a href={current.url} target="_blank" rel="noreferrer" title={`Open ${label} full size`} className={`${frame} block`}>
      <img src={current.url} alt={label} className="rise h-full w-full object-cover" />
    </a>
  )
}
