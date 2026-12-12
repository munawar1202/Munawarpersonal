import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { PageHeader, Stat, Status } from '../components/ui'
import { dateTime, day, fileSize, isoDay, titleCase } from '../format'
import { useMe } from '../me'
import type { ContentReport, Platform, Task, TaskFile, TaskStatus, TaskType } from '../types'
import { useApi } from '../use-api'

const PLATFORMS: Record<Platform, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' }
const STATUS: Record<TaskStatus, [string, string]> = {
  draft: ['Not sent yet', 'bg-slate-200 text-slate-700'],
  waiting: ['Waiting for Cody', 'bg-amber-100 text-amber-800'],
  posted: ['Done', 'bg-emerald-100 text-emerald-800'],
  cant_post: ["Cody can't do it", 'bg-red-100 text-red-800'],
}
// Browsers disagree on the type of .heic, .mov and Office files, so go by the file name.
const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', mp4: 'video/mp4', mov: 'video/quicktime',
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const ACCEPT = Object.keys(TYPE_BY_EXTENSION).map((extension) => `.${extension}`).join(',')
const INSTAGRAM_CAPTION_LIMIT = 2200
const REFRESH_EARLY_SECONDS = 60
const LINK_SECONDS = 300

const isVideo = (file: { content_type: string }) => file.content_type.startsWith('video/')
const isPicture = (file: { content_type: string }) => file.content_type.startsWith('image/')
const extension = (name: string) => name.split('.').pop()?.toLowerCase() ?? ''
const typeOf = (file: File) => TYPE_BY_EXTENSION[extension(file.name)] ?? ''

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

/** Uploads files to a task one by one, reporting "Uploading 2 of 3 (45%)". */
async function uploadFiles(taskId: string, files: File[], onProgress: (text: string) => void) {
  for (const [index, file] of files.entries()) {
    const contentType = typeOf(file)
    const step = (share: number) => onProgress(`Uploading ${index + 1} of ${files.length} (${Math.round(share * 100)}%)`)
    step(0)
    const link = await api.post<{ id: string; url: string }>(`/admin/tasks/${taskId}/files`, {
      file_name: file.name, content_type: contentType, size_bytes: file.size,
    })
    await put(link.url, file, contentType, step)
    await api.post(`/admin/tasks/${taskId}/files/${link.id}/complete`)
  }
}

async function download(taskId: string, file: TaskFile) {
  const { url } = await api.get<{ url: string }>(`/admin/tasks/${taskId}/files/${file.id}/download`)
  const link = document.createElement('a')
  link.href = url
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function Pill({ status }: { status: TaskStatus }) {
  const [text, tone] = STATUS[status]
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{text}</span>
}

function Preview({ file }: { file: { content_type: string; url: string | null; file_name?: string } }) {
  const frame = 'aspect-square w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100'
  if (!file.url) return <div className={`${frame} flex items-center justify-center p-2 text-center text-xs text-slate-500`}>Not uploaded</div>
  if (isVideo(file)) return <video className={`${frame} object-cover`} src={`${file.url}#t=0.1`} preload="metadata" controls playsInline />
  if (!isPicture(file)) {
    return (
      <a className={`${frame} flex items-center justify-center text-lg font-bold text-navy-700 uppercase hover:bg-navy-50`} href={file.url} target="_blank" rel="noreferrer">
        {extension(file.file_name ?? '')}
      </a>
    )
  }
  return <img className={`${frame} object-cover`} src={file.url} alt="" loading="lazy" />
}

/** The parts of a task that can change after it is sent. Caption and platforms only show for a social type. */
type Words = { title: string; type_id: string; note: string; post_by: string; caption: string; platforms: Platform[] }

const asBody = (words: Words) => ({ ...words, post_by: words.post_by || null })
const isSocial = (words: Words, types: TaskType[]) => types.find((type) => type.id === words.type_id)?.social ?? false

function missing(words: Words, types: TaskType[]): string | null {
  if (!words.title.trim()) return 'Give the task a title.'
  if (isSocial(words, types) && words.platforms.length === 0) return 'Tick at least one place to post.'
  return null
}

function TypePicker({ value, types, onChange, onAdded }: {
  value: string
  types: TaskType[]
  onChange: (id: string) => void
  onAdded: (type: TaskType) => void
}) {
  const [name, setName] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  async function add() {
    if (!name?.trim()) return setProblem('Type a name first.')
    try {
      const type = await api.post<TaskType>('/admin/task-types', { name })
      onAdded(type)
      onChange(type.id)
      setName(null)
      setProblem(null)
    } catch (failure) {
      setProblem((failure as Error).message)
    }
  }

  if (name !== null) {
    return (
      <div className="text-xs font-medium text-slate-600">
        <label>
          New type
          <input className="input mt-1" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add() } }} />
        </label>
        <span className="mt-1 flex gap-3">
          <button type="button" className="font-semibold text-navy-600 hover:underline" onClick={() => void add()}>Add type</button>
          <button type="button" className="font-semibold text-slate-500 hover:underline" onClick={() => { setName(null); setProblem(null) }}>Cancel</button>
        </span>
        {problem && <span className="mt-1 block text-red-700">{problem}</span>}
      </div>
    )
  }
  return (
    <div className="text-xs font-medium text-slate-600">
      <label>
        Type
        <select className="input mt-1" value={value} onChange={(e) => onChange(e.target.value)}>
          {types.filter((type) => !type.hidden || type.id === value).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
        </select>
      </label>
      <button type="button" className="mt-1 font-semibold text-navy-600 hover:underline" onClick={() => setName('')}>Add a type</button>
    </div>
  )
}

function WordsFields({ value, types, onChange, onTypeAdded }: {
  value: Words
  types: TaskType[]
  onChange: (words: Words) => void
  onTypeAdded: (type: TaskType) => void
}) {
  const toggle = (platform: Platform) =>
    onChange({ ...value, platforms: value.platforms.includes(platform) ? value.platforms.filter((p) => p !== platform) : [...value.platforms, platform] })
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">
          Title
          <input className="input mt-1" maxLength={200} value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} />
        </label>
        <TypePicker value={value.type_id} types={types} onChange={(type_id) => onChange({ ...value, type_id })} onAdded={onTypeAdded} />
        <label className="text-xs font-medium text-slate-600">
          Due (optional)
          <input className="input mt-1" type="date" min={isoDay()} value={value.post_by} onChange={(e) => onChange({ ...value, post_by: e.target.value })} />
        </label>
      </div>
      <label className="block text-xs font-medium text-slate-600">
        Details (optional)
        <textarea className="input mt-1 min-h-20" maxLength={5000} value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} />
      </label>
      {isSocial(value, types) && (
        <>
          <label className="block text-xs font-medium text-slate-600">
            Caption (Cody copies it as it is)
            <textarea className="input mt-1 min-h-28" maxLength={5000} value={value.caption} onChange={(e) => onChange({ ...value, caption: e.target.value })} />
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
        </>
      )}
    </div>
  )
}

/** Owner only: rename types, or hide the ones no longer used. Tasks keep their type either way. */
function TypeManager({ types, onSaved, onProblem }: { types: TaskType[]; onSaved: (message: string) => void; onProblem: (message: string) => void }) {
  const [names, setNames] = useState<Record<string, string>>({})
  const save = (type: TaskType, change: Partial<TaskType>, message: string) =>
    api.put(`/admin/task-types/${type.id}`, { name: type.name, hidden: type.hidden, ...change })
      .then(() => onSaved(message))
      .catch((failure: Error) => onProblem(failure.message))
  return (
    <section className="card rise mb-6 p-5">
      <h2 className="text-base font-bold">Task types</h2>
      <ul className="mt-3 divide-y divide-slate-100">
        {types.map((type) => {
          const name = names[type.id] ?? type.name
          return (
            <li key={type.id} className="flex flex-wrap items-center gap-3 py-2">
              <input className={`input max-w-xs ${type.hidden ? 'text-slate-400' : ''}`} aria-label={`Name of ${type.name}`} maxLength={60} value={name}
                onChange={(e) => setNames({ ...names, [type.id]: e.target.value })} />
              {name.trim() !== type.name && <button className="btn btn-primary" onClick={() => void save(type, { name }, 'Type renamed, on every task that uses it.')}>Save name</button>}
              <button className="btn btn-secondary" onClick={() => void save(type, { hidden: !type.hidden }, type.hidden ? 'Type is back in the list.' : 'Type hidden. Tasks that use it keep it.')}>
                {type.hidden ? 'Show' : 'Hide'}
              </button>
              {type.social && <span className="text-xs text-slate-500">Has a caption and places to post</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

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
  if (bad.length) onBad(`Only photos (JPG, PNG, HEIC), videos (MP4, MOV) and documents (PDF, Word, Excel) can be added. Left out: ${bad.map((f) => f.name).join(', ')}`)
  return files.filter((file) => typeOf(file))
}

type TypesProps = { types: TaskType[]; onTypeAdded: (type: TaskType) => void }

function NewTask({ types, onTypeAdded, onDone, onCancel }: TypesProps & { onDone: (message: string) => void; onCancel: () => void }) {
  const { can } = useMe()
  const [words, setWords] = useState<Words>({
    title: '', type_id: types.find((type) => !type.hidden)?.id ?? '', note: '', post_by: '', caption: '', platforms: ['instagram'],
  })
  const [tripIds, setTripIds] = useState<string[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const social = isSocial(words, types)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setProblem(null)
    const incomplete = missing(words, types)
    if (incomplete) return setProblem(incomplete)
    const media_ids = social ? tripIds : []
    if (social && media_ids.length + files.length === 0) return setProblem('Add at least one photo or video.')
    let taskId: string | null = null
    try {
      setProgress('Saving…')
      taskId = (await api.post<Task>('/admin/tasks', { ...asBody(words), media_ids })).id
      await uploadFiles(taskId, files, setProgress)
      setProgress('Sending to Cody…')
      await api.post(`/admin/tasks/${taskId}/send`)
      onDone("Sent. It shows on Cody's phone the next time it syncs.")
    } catch (failure) {
      setProgress(null)
      if (taskId) onDone(`Saved but not sent: ${(failure as Error).message} Fix it on the task below, then press "Send to Cody".`)
      else setProblem((failure as Error).message)
    }
  }

  return (
    <form onSubmit={submit} className="card rise mb-6 space-y-5 p-5">
      <h2 className="text-base font-bold">New task for Cody</h2>
      <WordsFields value={words} types={types} onChange={setWords} onTypeAdded={onTypeAdded} />
      {social && can('content') && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Trip photos and videos <span className="font-normal text-slate-500">(tap to add; trips where the customer said no are left out)</span></h3>
          <TripPicker selected={tripIds} onChange={setTripIds} />
        </section>
      )}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Photos, videos or documents from your computer</h3>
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

function TaskCard({ task, types, onTypeAdded, onChanged, onProblem }: TypesProps & { task: Task; onChanged: (message: string) => void; onProblem: (message: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [words, setWords] = useState<Words>({
    title: task.title, type_id: task.type.id, note: task.note, post_by: task.post_by ?? '', caption: task.caption, platforms: task.platforms,
  })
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
    const incomplete = missing(words, types)
    if (incomplete) throw new Error(incomplete)
    await api.put(`/admin/tasks/${task.id}`, asBody(words))
    setEditing(false)
    return task.sent_at ? "Saved. Cody's phone shows the change on its next sync." : 'Saved.'
  })
  const remove = () => {
    if (!window.confirm('Remove this task? It also disappears from Cody\'s phone.')) return
    void run('Removing…', async () => {
      await api.remove(`/admin/tasks/${task.id}`)
      return 'Task removed.'
    })
  }
  const send = () => run('Sending…', async () => {
    await api.post(`/admin/tasks/${task.id}/send`)
    return "Sent. It shows on Cody's phone the next time it syncs."
  })
  const addFiles = (files: File[]) => run('Uploading…', async () => {
    await uploadFiles(task.id, files, setBusy)
    return task.sent_at ? 'Files added. Cody gets them on his next sync.' : 'Files added.'
  })
  const removeFile = (file: TaskFile) => run('Removing…', async () => {
    await api.remove(`/admin/tasks/${task.id}/files/${file.id}`)
    return `${file.file_name} taken out of the task.`
  })
  async function copy() {
    await navigator.clipboard.writeText(task.caption)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Pill status={task.status} />
            <span className="rounded-full bg-navy-50 px-2.5 py-0.5 text-xs font-semibold text-navy-700">{task.type.name}</span>
            {task.platforms.map((platform) => (
              <span key={platform} className="rounded-full border border-slate-200 px-2.5 py-0.5 text-xs text-slate-600">{PLATFORMS[platform]}</span>
            ))}
          </div>
          <h2 className="text-base font-bold">{task.title}</h2>
          <p className="text-sm text-slate-500">
            {task.origin === 'phone' ? "Made on Cody's phone" : `By ${task.created_by || 'someone'}`} · {task.sent_at ? `${task.origin === 'phone' ? '' : 'sent '}${dateTime(task.sent_at)}` : `started ${dateTime(task.created_at)}`}
            {task.post_by && <> · <span className="font-semibold text-slate-700">due {day(task.post_by)}</span></>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {task.status === 'draft' && <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void send()}>Send to Cody</button>}
          {!editing && <button className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => setEditing(true)}>Edit</button>}
          <button className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => picker.current?.click()}>Add files</button>
          <button className="btn btn-danger" disabled={Boolean(busy)} onClick={remove}>Remove</button>
          <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden"
            onChange={(e) => { const files = pickable(e.target.files, onProblem); e.target.value = ''; if (files.length) void addFiles(files) }} />
        </div>
      </div>

      {task.answer && (
        <div className={`rounded-lg px-4 py-3 text-sm ${task.status === 'cant_post' ? 'bg-red-50 text-red-900' : 'bg-emerald-50 text-emerald-900'}`}>
          <p className="font-semibold">
            {task.status === 'posted' ? 'Cody did it' : task.status === 'cant_post' ? "Cody can't do it" : 'Cody put it back on his list'} · {dateTime(task.answer.at)}
          </p>
          {task.answer.note && <p className="mt-1">{task.answer.note}</p>}
          {task.answer.link && <a className="mt-1 block font-semibold underline" href={task.answer.link} target="_blank" rel="noreferrer">{task.answer.link}</a>}
        </div>
      )}

      {editing ? (
        <div className="space-y-3">
          <WordsFields value={words} types={types} onChange={setWords} onTypeAdded={onTypeAdded} />
          <div className="flex justify-end gap-2">
            <button className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => setEditing(false)}>Cancel</button>
            <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void save()}>Save</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {task.note && <p className="text-sm whitespace-pre-wrap">{task.note}</p>}
          {task.type.social && (task.caption ? (
            <div className="flex items-start gap-3">
              <p className="flex-1 text-sm whitespace-pre-wrap"><span className="font-semibold">Caption:</span> {task.caption}</p>
              <button className="text-xs font-semibold text-navy-600 hover:underline" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</button>
            </div>
          ) : <p className="text-sm text-slate-500">No caption.</p>)}
        </div>
      )}

      {task.files.length > 0 && <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {task.files.map((file) => (
          <figure key={file.id} className="space-y-1.5">
            <Preview file={file} />
            <figcaption className="space-y-0.5 text-xs text-slate-500">
              <span className="block truncate" title={file.file_name}>{file.file_name} · {fileSize(file.size_bytes)}</span>
              <span className="flex gap-3">
                {file.uploaded && <button className="font-semibold text-navy-600 hover:underline" onClick={() => void download(task.id, file).catch((f: Error) => onProblem(f.message))}>Download</button>}
                <button className="font-semibold text-red-700 hover:underline" disabled={Boolean(busy)} onClick={() => void removeFile(file)}>Remove</button>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>}
      {busy && <p className="text-sm text-slate-600">{busy}</p>}
    </section>
  )
}

/** Tasks for Cody: the owner or the agency gives him text and files, or he makes his own on the phone. */
export function Tasks() {
  const { isOwner } = useMe()
  const [managing, setManaging] = useState(false)
  const [reload, setReload] = useState(0)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const { data, error, loading } = useApi<Task[]>('/admin/tasks', {}, reload)
  const { data: types } = useApi<TaskType[]>('/admin/task-types', {}, reload)
  const [added, setAdded] = useState<TaskType[]>([])
  const allTypes = [...(types ?? []), ...added.filter((type) => !types?.some((known) => known.id === type.id))]
  const typesProps = { types: allTypes, onTypeAdded: (type: TaskType) => setAdded((before) => [...before, type]) }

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
  const count = (status: TaskStatus) => String(data?.filter((task) => task.status === status).length ?? 0)

  return (
    <>
      <PageHeader title="Tasks for Cody">
        {isOwner && <button className="btn btn-secondary" aria-expanded={managing} onClick={() => setManaging(!managing)}>{managing ? 'Close types' : 'Task types'}</button>}
        {!adding && types && <button className="btn btn-primary" onClick={() => { setAdding(true); setNotice(null) }}>New task</button>}
      </PageHeader>
      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        Give Cody something to do, with text and files. He opens the files on his phone and marks the task done. For a social
        media post his phone also saves the photos and copies the caption. Tasks he makes for himself show here too.
      </p>
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {problem && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{problem}</p>}
      {managing && isOwner && <TypeManager types={allTypes} onSaved={changed} onProblem={failed} />}
      {adding && <NewTask {...typesProps} onCancel={() => setAdding(false)} onDone={(message) => { setAdding(false); changed(message) }} />}

      <Status loading={loading && !data} error={error} empty={data?.length === 0 && !adding && 'No tasks yet. Press "New task" to send Cody the first one.'} />
      {data && data.length > 0 && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Waiting for Cody" value={count('waiting')} />
            <Stat label="Done" value={count('posted')} tone="good" />
            <Stat label="Can't do" value={count('cant_post')} tone={count('cant_post') === '0' ? undefined : 'bad'} />
            <Stat label="Not sent yet" value={count('draft')} />
          </div>
          {data.map((task) => <TaskCard key={`${task.id}-${task.updated_at}`} {...typesProps} task={task} onChanged={changed} onProblem={failed} />)}
        </div>
      )}
    </>
  )
}
