import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { PageHeader, Stat, Status } from '../components/ui'
import { dateTime, day, fileSize, isoDay, titleCase } from '../format'
import { useMe } from '../me'
import type { ContentReport, Platform, Post, PostFile, PostStatus } from '../types'
import { useApi } from '../use-api'

const PLATFORMS: Record<Platform, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' }
const STATUS: Record<PostStatus, [string, string]> = {
  draft: ['Not sent yet', 'bg-slate-200 text-slate-700'],
  waiting: ['Waiting for Cody', 'bg-amber-100 text-amber-800'],
  posted: ['Posted', 'bg-emerald-100 text-emerald-800'],
  cant_post: ["Cody can't post it", 'bg-red-100 text-red-800'],
}
// Some browsers leave the type of .heic and .mov files blank, so fall back to the file name.
const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', mp4: 'video/mp4', mov: 'video/quicktime',
}
const ACCEPT = Object.keys(TYPE_BY_EXTENSION).map((extension) => `.${extension}`).join(',')
const INSTAGRAM_CAPTION_LIMIT = 2200
const REFRESH_EARLY_SECONDS = 60
const LINK_SECONDS = 300

const isVideo = (file: { content_type: string }) => file.content_type.startsWith('video/')
const typeOf = (file: File) => file.type || TYPE_BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''] || ''

function put(url: string, file: File, contentType: string, onProgress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('PUT', url)
    request.setRequestHeader('Content-Type', contentType)
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total)
    request.onload = () => (request.status < 300 ? resolve() : reject(new Error(`${file.name} did not upload. Try again.`)))
    request.onerror = () => reject(new Error(`${file.name} stopped uploading. Check the connection and try again.`))
    request.send(file)
  })
}

/** Uploads files to a post one by one, reporting "Uploading 2 of 3 (45%)". */
async function uploadFiles(postId: string, files: File[], onProgress: (text: string) => void) {
  for (const [index, file] of files.entries()) {
    const contentType = typeOf(file)
    const step = (share: number) => onProgress(`Uploading ${index + 1} of ${files.length} (${Math.round(share * 100)}%)`)
    step(0)
    const link = await api.post<{ id: string; url: string }>(`/admin/posts/${postId}/files`, {
      file_name: file.name, content_type: contentType, size_bytes: file.size,
    })
    await put(link.url, file, contentType, step)
    await api.post(`/admin/posts/${postId}/files/${link.id}/complete`)
  }
}

async function download(postId: string, file: PostFile) {
  const { url } = await api.get<{ url: string }>(`/admin/posts/${postId}/files/${file.id}/download`)
  const link = document.createElement('a')
  link.href = url
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function Pill({ status }: { status: PostStatus }) {
  const [text, tone] = STATUS[status]
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{text}</span>
}

function Preview({ file }: { file: { content_type: string; url: string | null; uploaded?: boolean } }) {
  const frame = 'aspect-square w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100'
  if (!file.url) return <div className={`${frame} flex items-center justify-center p-2 text-center text-xs text-slate-500`}>Not uploaded</div>
  if (isVideo(file)) return <video className={`${frame} object-cover`} src={`${file.url}#t=0.1`} preload="metadata" controls playsInline />
  return <img className={`${frame} object-cover`} src={file.url} alt="" loading="lazy" />
}

/** Caption, platforms, post-by date and note: the parts of a post that can change after it is sent. */
type Words = { caption: string; platforms: Platform[]; post_by: string; note: string }
const EMPTY: Words = { caption: '', platforms: ['instagram'], post_by: '', note: '' }

function WordsFields({ value, onChange }: { value: Words; onChange: (words: Words) => void }) {
  const toggle = (platform: Platform) =>
    onChange({ ...value, platforms: value.platforms.includes(platform) ? value.platforms.filter((p) => p !== platform) : [...value.platforms, platform] })
  return (
    <div className="space-y-3">
      <label className="block text-xs font-medium text-slate-600">
        Caption (Cody copies it as it is)
        <textarea className="input mt-1 min-h-28" value={value.caption} onChange={(e) => onChange({ ...value, caption: e.target.value })} />
        <span className={`mt-1 block ${value.caption.length > INSTAGRAM_CAPTION_LIMIT ? 'text-red-700' : 'text-slate-400'}`}>
          {value.caption.length} characters{value.caption.length > INSTAGRAM_CAPTION_LIMIT ? `: Instagram allows ${INSTAGRAM_CAPTION_LIMIT.toLocaleString()}` : ''}
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <span className="text-xs font-medium text-slate-600">Post on</span>
        {(Object.keys(PLATFORMS) as Platform[]).map((platform) => (
          <label key={platform} className="flex items-center gap-2">
            <input type="checkbox" checked={value.platforms.includes(platform)} onChange={() => toggle(platform)} />
            {PLATFORMS[platform]}
          </label>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-medium text-slate-600">
          Post by (optional)
          <input className="input mt-1" type="date" min={isoDay()} value={value.post_by} onChange={(e) => onChange({ ...value, post_by: e.target.value })} />
        </label>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">
          Note for Cody (optional)
          <input className="input mt-1" placeholder="Like: tag the customer's boat club" value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} />
        </label>
      </div>
    </div>
  )
}

const asBody = (words: Words) => ({ ...words, post_by: words.post_by || null })

function TripPicker({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
  const { data, error, loading } = useApi<ContentReport>('/admin/content', { start: isoDay(-30), end: isoDay() })
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id])
  const trips = data?.trips.filter((trip) => trip.photo_consent !== false && trip.items.some((item) => item.uploaded)) ?? []
  return (
    <div className="space-y-3">
      <Status loading={loading && !data} error={error} empty={Boolean(data) && trips.length === 0 && 'No trip photos from the last 30 days that may be posted.'} />
      {trips.map((trip) => (
        <div key={trip.charter_id ?? 'unlinked'} className="space-y-2">
          <p className="text-xs font-semibold text-slate-600">
            {dateTime(trip.scheduled_start ?? trip.items[0].taken_at)} · {titleCase(trip.trip_type || 'trip')}
            {trip.photo_consent === null && <span className="ml-2 font-normal text-slate-500">(photo question not asked)</span>}
          </p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {trip.items.filter((item) => item.uploaded).map((item) => {
              const on = selected.includes(item.id)
              return (
                <button key={item.id} type="button" onClick={() => toggle(item.id)} aria-pressed={on}
                  className={`relative rounded-lg transition-transform duration-150 ease-out active:scale-[0.97] ${on ? 'ring-3 ring-navy-600' : ''}`}>
                  <Preview file={item} />
                  {on && <span className="absolute top-1 right-1 rounded-full bg-navy-700 px-2 py-0.5 text-xs font-bold text-white">{selected.indexOf(item.id) + 1}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function FileList({ files, onRemove }: { files: File[]; onRemove: (index: number) => void }) {
  if (files.length === 0) return null
  return (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
      {files.map((file, index) => (
        <li key={`${file.name}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2">
          <span className="truncate">{file.name} <span className="text-slate-500">· {fileSize(file.size)}</span></span>
          <button type="button" className="text-xs font-semibold text-red-700 hover:underline" onClick={() => onRemove(index)}>Remove</button>
        </li>
      ))}
    </ul>
  )
}

function pickable(list: FileList | null, onBad: (message: string) => void): File[] {
  const files = Array.from(list ?? [])
  const bad = files.filter((file) => !typeOf(file))
  if (bad.length) onBad(`Only photos (JPG, PNG, HEIC) and videos (MP4, MOV) can be sent. Left out: ${bad.map((f) => f.name).join(', ')}`)
  return files.filter((file) => typeOf(file))
}

function NewPost({ onDone, onCancel }: { onDone: (message: string) => void; onCancel: () => void }) {
  const { can } = useMe()
  const [words, setWords] = useState<Words>(EMPTY)
  const [tripIds, setTripIds] = useState<string[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setProblem(null)
    if (words.platforms.length === 0) return setProblem('Tick at least one place to post.')
    if (tripIds.length + files.length === 0) return setProblem('Add at least one photo or video.')
    let postId: string | null = null
    try {
      setProgress('Saving…')
      postId = (await api.post<Post>('/admin/posts', { ...asBody(words), media_ids: tripIds })).id
      await uploadFiles(postId, files, setProgress)
      setProgress('Sending to Cody…')
      await api.post(`/admin/posts/${postId}/send`)
      onDone("Sent. It shows on Cody's phone the next time it syncs.")
    } catch (failure) {
      setProgress(null)
      if (postId) onDone(`Saved but not sent: ${(failure as Error).message} Fix it on the post below, then press "Send to Cody".`)
      else setProblem((failure as Error).message)
    }
  }

  return (
    <form onSubmit={submit} className="card rise mb-6 space-y-5 p-5">
      <h2 className="text-base font-bold">New post for Cody</h2>
      <WordsFields value={words} onChange={setWords} />
      {can('content') && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Trip photos and videos <span className="font-normal text-slate-500">(tap to add; trips where the customer said no are left out)</span></h3>
          <TripPicker selected={tripIds} onChange={setTripIds} />
        </section>
      )}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Edited photos and videos from your computer</h3>
        <input type="file" multiple accept={ACCEPT} className="text-sm"
          onChange={(e) => { setFiles([...files, ...pickable(e.target.files, setProblem)]); e.target.value = '' }} />
        <FileList files={files} onRemove={(index) => setFiles(files.filter((_, i) => i !== index))} />
      </section>
      {problem && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{problem}</p>}
      <div className="flex items-center justify-end gap-3">
        {progress && <span className="text-sm text-slate-600">{progress}</span>}
        <button type="button" className="btn btn-secondary" disabled={Boolean(progress)} onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" disabled={Boolean(progress)}>Send to Cody</button>
      </div>
    </form>
  )
}

function PostCard({ post, onChanged, onProblem }: { post: Post; onChanged: (message: string) => void; onProblem: (message: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [words, setWords] = useState<Words>({ caption: post.caption, platforms: post.platforms, post_by: post.post_by ?? '', note: post.note })
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  async function run(label: string, action: () => Promise<string>) {
    setBusy(label)
    try {
      onChanged(await action())
    } catch (failure) {
      onProblem((failure as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const save = () => run('Saving…', async () => {
    await api.put(`/admin/posts/${post.id}`, asBody(words))
    setEditing(false)
    return post.sent_at ? "Saved. Cody's phone shows the change on its next sync." : 'Saved.'
  })
  const remove = () => {
    if (!window.confirm('Remove this post? It also disappears from Cody\'s phone.')) return
    void run('Removing…', async () => {
      await api.remove(`/admin/posts/${post.id}`)
      return 'Post removed.'
    })
  }
  const send = () => run('Sending…', async () => {
    await api.post(`/admin/posts/${post.id}/send`)
    return "Sent. It shows on Cody's phone the next time it syncs."
  })
  const addFiles = (files: File[]) => run('Uploading…', async () => {
    await uploadFiles(post.id, files, setBusy)
    return post.sent_at ? 'Files added. Cody gets them on his next sync.' : 'Files added.'
  })
  const removeFile = (file: PostFile) => run('Removing…', async () => {
    await api.remove(`/admin/posts/${post.id}/files/${file.id}`)
    return `${file.file_name} taken out of the post.`
  })
  async function copy() {
    await navigator.clipboard.writeText(post.caption)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Pill status={post.status} />
            {post.platforms.map((platform) => (
              <span key={platform} className="rounded-full border border-slate-200 px-2.5 py-0.5 text-xs text-slate-600">{PLATFORMS[platform]}</span>
            ))}
          </div>
          <p className="text-sm text-slate-500">
            By {post.created_by || 'someone'} · {post.sent_at ? `sent ${dateTime(post.sent_at)}` : `started ${dateTime(post.created_at)}`}
            {post.post_by && <> · <span className="font-semibold text-slate-700">post by {day(post.post_by)}</span></>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {post.status === 'draft' && <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void send()}>Send to Cody</button>}
          {!editing && <button className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => setEditing(true)}>Edit</button>}
          <button className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => picker.current?.click()}>Add files</button>
          <button className="btn btn-danger" disabled={Boolean(busy)} onClick={remove}>Remove</button>
          <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden"
            onChange={(e) => { const files = pickable(e.target.files, onProblem); e.target.value = ''; if (files.length) void addFiles(files) }} />
        </div>
      </div>

      {post.answer && (
        <div className={`rounded-lg px-4 py-3 text-sm ${post.status === 'cant_post' ? 'bg-red-50 text-red-900' : 'bg-emerald-50 text-emerald-900'}`}>
          <p className="font-semibold">
            {post.status === 'posted' ? 'Cody posted it' : post.status === 'cant_post' ? "Cody can't post it" : 'Cody put it back on his list'} · {dateTime(post.answer.at)}
          </p>
          {post.answer.note && <p className="mt-1">{post.answer.note}</p>}
          {post.answer.link && <a className="mt-1 block font-semibold underline" href={post.answer.link} target="_blank" rel="noreferrer">{post.answer.link}</a>}
        </div>
      )}

      {editing ? (
        <div className="space-y-3">
          <WordsFields value={words} onChange={setWords} />
          <div className="flex justify-end gap-2">
            <button className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => setEditing(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={Boolean(busy) || words.platforms.length === 0} onClick={() => void save()}>Save</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {post.caption ? (
            <div className="flex items-start gap-3">
              <p className="flex-1 text-sm whitespace-pre-wrap">{post.caption}</p>
              <button className="text-xs font-semibold text-navy-600 hover:underline" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</button>
            </div>
          ) : <p className="text-sm text-slate-500">No caption.</p>}
          {post.note && <p className="text-sm text-slate-600"><span className="font-semibold">Note for Cody:</span> {post.note}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {post.files.map((file) => (
          <figure key={file.id} className="space-y-1.5">
            <Preview file={file} />
            <figcaption className="space-y-0.5 text-xs text-slate-500">
              <span className="block truncate" title={file.file_name}>{file.from_trip ? 'Trip ' : 'Edited '}{isVideo(file) ? 'video' : 'photo'} ·{fileSize(file.size_bytes)}</span>
              <span className="flex gap-3">
                {file.uploaded && <button className="font-semibold text-navy-600 hover:underline" onClick={() => void download(post.id, file).catch((f: Error) => onProblem(f.message))}>Download</button>}
                <button className="font-semibold text-red-700 hover:underline" disabled={Boolean(busy)} onClick={() => void removeFile(file)}>Remove</button>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
      {busy && <p className="text-sm text-slate-600">{busy}</p>}
    </section>
  )
}

/** Post jobs for Cody: the agency (or owner) sends files and a caption; Cody posts them from his phone. */
export function Posts() {
  const [reload, setReload] = useState(0)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const { data, error, loading } = useApi<Post[]>('/admin/posts', {}, reload)

  // Picture links only last a few minutes, so fetch fresh ones before they run out.
  useEffect(() => {
    const timer = setInterval(() => setReload((count) => count + 1), (LINK_SECONDS - REFRESH_EARLY_SECONDS) * 1000)
    return () => clearInterval(timer)
  }, [])

  const changed = (message: string) => {
    setProblem(null)
    setNotice(message)
    setReload((count) => count + 1)
  }
  const failed = (message: string) => {
    setNotice(null)
    setProblem(message)
  }
  const count = (status: PostStatus) => String(data?.filter((post) => post.status === status).length ?? 0)

  return (
    <>
      <PageHeader title="Posts for Cody">
        {!adding && <button className="btn btn-primary" onClick={() => { setAdding(true); setNotice(null) }}>New post</button>}
      </PageHeader>
      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        Send Cody photos, videos and a caption. His phone saves them to his Photos and copies the caption, he posts from the
        Instagram, Facebook or TikTok app, then marks it posted here.
      </p>
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {problem && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{problem}</p>}
      {adding && <NewPost onCancel={() => setAdding(false)} onDone={(message) => { setAdding(false); changed(message) }} />}

      <Status loading={loading && !data} error={error} empty={data?.length === 0 && !adding && 'No posts yet. Press "New post" to send Cody the first one.'} />
      {data && data.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Waiting for Cody" value={count('waiting')} />
            <Stat label="Posted" value={count('posted')} tone="good" />
            <Stat label="Can't post" value={count('cant_post')} tone={count('cant_post') === '0' ? undefined : 'bad'} />
            <Stat label="Not sent yet" value={count('draft')} />
          </div>
          {data.map((post) => <PostCard key={`${post.id}-${post.caption}-${post.post_by}`} post={post} onChanged={changed} onProblem={failed} />)}
        </div>
      )}
    </>
  )
}
