// The business runs on US Eastern time; reports from the server are already grouped that way.
const TIME_ZONE = 'America/New_York'

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const money = (cents: number) => dollars.format(cents / 100)

export const hours = (value: number | null) => (value === null ? 'still clocked in' : `${value.toFixed(2)} h`)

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

export const titleCase = (value: string) => value.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
