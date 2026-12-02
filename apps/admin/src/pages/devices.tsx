import { useState } from 'react'
import { api } from '../api'
import { PageHeader, Status } from '../components/ui'
import { dateTime } from '../format'
import type { Device } from '../types'
import { useApi } from '../use-api'

export function Devices() {
  const [reload, setReload] = useState(0)
  const { data, error, loading } = useApi<Device[]>('/admin/devices', {}, reload)
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setProblem(null)
    try {
      await action()
    } catch (failure) {
      setProblem((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const createCode = () => run(async () => setCode(await api.post('/admin/pairing-codes')))
  const revoke = (device: Device) => {
    if (!window.confirm(`Lock "${device.name}" out? It will stop syncing until it is paired again with a new code.`)) return
    return run(async () => {
      await api.post(`/admin/devices/${device.id}/revoke`)
      setReload(reload + 1)
    })
  }

  return (
    <>
      <PageHeader title="Phones">
        <button className="btn btn-primary" onClick={createCode} disabled={busy}>Create pairing code</button>
      </PageHeader>

      {problem && <div className="card mb-6 border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800">{problem}</div>}

      {code && (
        <div className="card rise mb-6 border-navy-100 bg-navy-50 px-6 py-5">
          <div className="text-xs font-semibold tracking-wide text-navy-700 uppercase">Type this into the phone app</div>
          <div className="mt-1 font-mono text-4xl font-bold tracking-widest text-navy-900 select-all">{code.code}</div>
          <p className="mt-2 text-sm text-slate-600">
            Works once, until {dateTime(code.expires_at)}. It is not shown again after you leave this page.
          </p>
        </div>
      )}

      <Status loading={loading && !data} error={error}
        empty={data?.length === 0 && 'No phone is paired yet. Create a pairing code, then enter it in the app.'} />

      {data && data.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-slate-200">
              <tr>
                <th className="th">Phone</th><th className="th">Paired</th><th className="th">Last synced</th>
                <th className="th">Status</th><th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((device) => (
                <tr key={device.id}>
                  <td className="td font-semibold">{device.name}</td>
                  <td className="td">{dateTime(device.paired_at)}</td>
                  <td className="td">{dateTime(device.last_seen_at) || 'Never'}</td>
                  <td className="td">
                    {device.revoked_at
                      ? <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600">Locked out</span>
                      : <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">Active</span>}
                  </td>
                  <td className="td text-right">
                    {!device.revoked_at && (
                      <button className="btn btn-danger" onClick={() => revoke(device)} disabled={busy}>Lock out</button>
                    )}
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
