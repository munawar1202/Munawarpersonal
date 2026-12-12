import { createContext, useContext } from 'react'

export type Area = 'calendar' | 'charters' | 'customers' | 'money' | 'expenses' | 'content' | 'posts'
export type Me = { email: string; name: string; role: 'owner' | 'member'; permissions: Area[] }

export const AREA_LABELS: Record<Area, { label: string; hint: string }> = {
  calendar: { label: 'Calendar and work days', hint: 'Trips on the calendar, project, maintenance and off days, hours' },
  charters: { label: 'Charters', hint: 'Trip details, engine hours, sign-offs' },
  customers: { label: 'Customer contact details', hint: 'Names, phone numbers and emails. Without it, customers show blank' },
  money: { label: 'Money and reports', hint: 'Payments, tips, refunds, Weekly report, Profit & loss' },
  expenses: { label: 'Expenses', hint: 'Expenses and receipt photos' },
  content: { label: 'Photos & videos', hint: 'See and download trip photos and videos' },
  posts: { label: 'Tasks for Cody', hint: 'Give Cody tasks with text and files, like social media posts, and see what he finished. Can make changes' },
}

export const MeContext = createContext<Me | null>(null)

/** Who is signed in and what they may see. The server checks the same rules on every request. */
export function useMe() {
  const me = useContext(MeContext)
  const isOwner = me?.role === 'owner'
  return { me, isOwner, can: (area: Area) => isOwner || (me?.permissions.includes(area) ?? false) }
}
