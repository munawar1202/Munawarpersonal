export type Money = { revenue_cents: number; tip_cents: number; expense_cents: number; net_cents: number }

export type CharterRow = Money & {
  id: string
  date: string
  scheduled_start: string | null
  status: string
  trip_type: string
  party_size: number | null
  source: string
  customer_name: string
  rating: number | null
  locked: boolean
  booking_ref: string
}

export type Payment = { id: string; kind: string; amount_cents: number; method: string; received_at: string; note: string }

export type CharterEvent = {
  id: string
  kind: 'cancelled' | 'rescheduled' | 'restored'
  reason: string
  note: string
  by: 'phone' | 'back_office' | 'wix'
  at: string
  from_start: string | null
  to_start: string | null
}

export type Expense = {
  id: string
  charter_id: string | null
  category: string
  amount_cents: number
  vendor: string
  payment_method: string
  spent_at: string
  notes: string
  photo_id: string | null
  paid_by: 'company' | 'shared' | 'captain'
  needs_approval: boolean
  estimate_photo_id: string | null
  approval: 'approved' | 'declined' | null
}

export type EngineReading = { id: string; engine: string; phase: string; hours: number; photo_id: string | null }

export type Signoff = {
  id: string
  kind: string
  signer_name: string
  signature_photo_id: string | null
  rating: number | null
  comment: string
  waiver_accepted: boolean | null
  signed_at: string
}

export type CharterDetail = {
  charter: {
    id: string
    scheduled_start: string | null
    scheduled_end: string | null
    actual_start: string | null
    actual_end: string | null
    trip_type: string
    party_size: number | null
    price_cents: number | null
    status: string
    source: string
    notes: string
    locked_at: string | null
    booking_ref: string
    cancel_reason: string
    cancel_note: string
  }
  customer: { name: string; phone: string; email: string } | null
  payments: Payment[]
  expenses: Expense[]
  engine_readings: EngineReading[]
  signoffs: Signoff[]
  events: CharterEvent[]
  summary: Money & { engine_hours: { engine: string; start: number | null; end: number | null; used: number | null }[] }
}

export type HoursReport = {
  shifts: { id: string; clock_in_at: string; clock_out_at: string | null; hours: number | null; edited: boolean; notes: string }[]
  by_week: { week_start: string; hours: number }[]
  by_month: { month: string; hours: number }[]
  total_hours: number
}

export type ExpensesReport = {
  by_category: { category: string; total_cents: number; count: number }[]
  expenses: Expense[]
  total_cents: number
}

export type PnlReport = { year: number; months: (Money & { month: string })[]; totals: Money }

export type Device = { id: string; name: string; paired_at: string; last_seen_at: string | null; revoked_at: string | null; phone_user_id: string | null }

export type Person = {
  id: string
  email: string
  name: string
  role: 'owner' | 'member'
  permissions: string[]
  active: boolean
  created_at: string
  last_signed_in_at: string | null
}

export type PhoneUser = { id: string; username: string; active: boolean; created_at: string; phones: number; last_seen_at: string | null }

export type AppSettings = {
  engines: 1 | 2
  trip_types: string[]
  expense_categories: string[]
  payment_methods: string[]
  waiver_enabled: boolean
  waiver_text: string
  waiver_version: number
  google_review_url: string
  time_zone: string
  project_sites: string[]
  project_day_latest_start: string
  project_day_min_hours: number
  project_days_by_charters: number[]
  maintenance_days_per_month: number
  off_days_per_week: number
  shared_expense_categories: string[]
  captain_expense_categories: string[]
  shared_expense_approval_cents: number
  receipts_required: boolean
  busy_week_charters: number
  maintenance_set_aside_cents: number
  shared_repair_company_percent: number
  shared_repair_cap_cents: number
  shared_repair_cap_months: number
  cash_deposit_business_days: number
  change_reasons: string[]
  photo_consent_text: string
  photo_consent_version: number
}

export type ContentItem = {
  id: string
  kind: 'trip_photo' | 'trip_video'
  content_type: string
  size_bytes: number
  taken_at: string
  uploaded: boolean
  url: string | null
}

export type ContentTrip = {
  charter_id: string | null
  scheduled_start: string | null
  trip_type: string
  status: string
  customer_name: string
  party_size: number | null
  photo_consent: boolean | null
  items: ContentItem[]
}

export type ContentReport = { trips: ContentTrip[]; link_seconds: number }

export type CalendarCharter = {
  id: string
  date: string
  start: string
  customer_name: string
  customer_id: string | null
  trip_type: string
  party_size: number | null
  price_cents: number | null
  status: string
  source: string
  booking_ref: string
  notes: string
  locked: boolean
  cancel_reason: string
  cancel_note: string
}

export type WorkDayRow = {
  id: string; day: string; kind: 'project' | 'maintenance' | 'off'; started_at: string | null; ended_at: string | null; site: string
  notes: string; hours: number | null
}

export type DayRow = {
  date: string
  kind: 'charter' | 'project' | 'maintenance' | 'off' | 'unlogged' | 'upcoming'
  project: 'full' | 'half' | 'open' | null
  work_day: WorkDayRow | null
  /** A project day's from its start and end; a maintenance day's as Cody typed it. */
  hours: number | null
  notes: string
  /** A finished project or maintenance day with nothing written (logged before notes were required). */
  missing_notes: boolean
  charters: CalendarCharter[]
}

export type WeekRow = {
  week_start: string
  charters_booked: number
  charters_completed: number
  extra_charters: number
  project_days_due: number | null
  project_full: number
  project_half: number
}

export type DaysReport = {
  days: DayRow[]
  totals: Record<'charter' | 'project_full' | 'project_half' | 'project_open' | 'maintenance' | 'off' | 'unlogged' | 'upcoming', number>
  weeks: WeekRow[]
  months: { month: string; maintenance: number; maintenance_allowed: number }[]
}

export type WeeklyReport = {
  week_start: string
  week_end: string
  charters: (CalendarCharter & Money)[]
  cash: { id: string; charter_id: string; received_at: string; amount_cents: number; kind: string; deposited: boolean }[]
  cash_total_cents: number
  expenses: {
    id: string; spent_at: string; category: string; vendor: string; amount_cents: number; paid_by: 'company' | 'shared' | 'captain'
    receipt: boolean; needs_approval: boolean; approval: 'approved' | 'declined' | null; charter_id: string | null
    photo_id: string | null; estimate_photo_id: string | null
  }[]
  business_expense_cents: number
  days: DaysReport
  attention: {
    charters_without_booking: string[]; expenses_without_receipt: string[]; repairs_awaiting_approval: string[]; days_without_notes: string[]
  }
  changes: (CharterEvent & { charter_id: string; customer_name: string })[]
  refunds: { id: string; charter_id: string; customer_name: string; amount_cents: number; method: string; note: string; received_at: string }[]
}

export type Platform = 'instagram' | 'facebook' | 'tiktok'
export type TaskStatus = 'draft' | 'waiting' | 'posted' | 'cant_post'

export type TaskFile = {
  id: string; file_name: string; content_type: string; size_bytes: number; uploaded: boolean; url: string | null
}

/** Tasks of a social type also have a caption and places to post. */
export type TaskType = { id: string; name: string; social: boolean; hidden: boolean }

export type Task = {
  id: string; title: string; type: Omit<TaskType, 'hidden'>; origin: 'back_office' | 'phone'; caption: string; platforms: Platform[]; post_by: string | null; note: string; created_by: string
  created_at: string; updated_at: string; sent_at: string | null; status: TaskStatus
  answer: { link: string; note: string; at: string } | null
  files: TaskFile[]
}

export type Checks = {
  shared_repairs: { since: string; total_cents: number; company_share_cents: number | null; cap_cents: number | null; over_cap: boolean }
  set_aside: { year: number; charters: number; per_charter_cents: number | null; total_cents: number | null }
  cash_not_deposited: { id: string; charter_id: string; received_at: string; amount_cents: number; overdue: boolean }[]
}
