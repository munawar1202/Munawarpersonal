import { useEffect, useState } from 'react'
import { api } from './api'

type State<T> = { data: T | null; error: string | null; loading: boolean }

/** Loads a report and reloads it whenever the path or its parameters change. An empty path loads nothing. */
export function useApi<T>(path: string, params: Record<string, string | number | undefined> = {}, reloadKey = 0) {
  const [state, setState] = useState<State<T>>({ data: null, error: null, loading: true })
  const key = `${path}?${JSON.stringify(params)}#${reloadKey}`

  useEffect(() => {
    if (!path) return
    let cancelled = false
    setState((previous) => ({ ...previous, loading: true, error: null }))
    api
      .get<T>(path, params)
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      .catch((error: Error) => !cancelled && setState({ data: null, error: error.message, loading: false }))
    return () => {
      cancelled = true
    }
    // `key` captures path, params and reloadKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return state
}
