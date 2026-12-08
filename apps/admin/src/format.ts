// The business runs on US Eastern time; reports from the server are already grouped that way.
const TIME_ZONE = 'America/New_York'

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const money = (cents: number) => dollars.format(cents / 100)

export const hours = (value: number | null) => (value === null ? 'still clocked in' : `${value.toFixed(2)} h`)
/** A work day's hours, to the tenth: "6.5 h". */
export const dayHours = (value: number | null) => (value === null ? '' : `${value.toFixed(1)} h`)

function format(value: string | null, options: Intl.DateTimeFormatOptions) {
  return value ? new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, ...options }).format(new Date(value)) : ''
}

export const dateTime = (value: string | null) =>
  format(value, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export const time = (value: string | null) => format(value, { hour: 'numeric', minute: '2-digit' })

/** For plain calendar dates like "2026-07-10", which must not be shifted by a time zone. */
export const day = (value: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(`${value}T00:00:00Z`),
  )

export const monthName = (value: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' }).format(new Date(`${value}-01T00:00:00Z`))

/** Today's calendar date in the business time zone, shifted by a number of days, as YYYY-MM-DD. */
export function isoDay(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date())
  const date = new Date(`${parts}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offsetDays)
  return date.toISOString().slice(0, 10)
}

const KB = 1024
const MB = KB * KB
export const fileSize = (bytes: number) =>
  bytes < MB ? `${Math.max(1, Math.round(bytes / KB))} KB` : `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`

export const titleCase = (value: string) => value.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

const easternParts = (moment: Date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
      .formatToParts(moment)
      .map((part) => [part.type, part.value]),
  )

/** A date and time typed in the back office, read as Eastern time, as a moment the server understands. */
export function easternToIso(date: string, clock: string) {
  const [year, month, dayOfMonth] = date.split('-').map(Number)
  const [hour, minute] = clock.split(':').map(Number)
  const wanted = Date.UTC(year, month - 1, dayOfMonth, hour, minute)
  // Guess UTC, see what Eastern clock that shows, and shift by the difference (twice covers daylight-saving edges).
  let guess = wanted
  for (let i = 0; i < 2; i++) {
    const p = easternParts(new Date(guess))
    const shown = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute))
    guess += wanted - shown
  }
  return new Date(guess).toISOString()
}

/** The Eastern date ("2026-07-10") and time ("07:30") of a moment, for filling in a form. */
export function isoToEastern(value: string) {
  const p = easternParts(new Date(value))
  return { date: `${p.year}-${p.month}-${p.day}`, clock: `${p.hour}:${p.minute}` }
}

/** Adds days to a plain calendar date. */
export function shiftDay(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** The Monday on or before a plain calendar date. */
export const mondayOf = (value: string) => shiftDay(value, -((new Date(`${value}T00:00:00Z`).getUTCDay() + 6) % 7))
