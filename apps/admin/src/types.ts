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
}

export type Payment = { id: string; kind: string; amount_cents: number; method: string; received_at: string }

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
  }
  customer: { name: string; phone: string; email: string } | null
  payments: Payment[]
  expenses: Expense[]
  engine_readings: EngineReading[]
  signoffs: Signoff[]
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

export type Device = { id: string; name: string; paired_at: string; last_seen_at: string | null; revoked_at: string | null }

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
}
