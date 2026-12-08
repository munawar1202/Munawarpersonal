import type { ReactElement } from 'react'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom'
import { api, session } from './api'
import { Status } from './components/ui'
import { MeContext, useMe } from './me'
import type { Area, Me } from './me'
import { Account } from './pages/account'
import { Calendar } from './pages/calendar'
import { CharterDetail } from './pages/charter-detail'
import { Content } from './pages/content'
import { Charters } from './pages/charters'
import { Days } from './pages/days'
import { Devices } from './pages/devices'
import { Expenses } from './pages/expenses'
import { Hours } from './pages/hours'
import { Login } from './pages/login'
import { People } from './pages/people'
import { Posts } from './pages/posts'
import { Pnl } from './pages/pnl'
import { Settings } from './pages/settings'
import { Weekly } from './pages/weekly'
import { useApi } from './use-api'

/** `area: null` = owner only. */
type Page = { to: string; label?: string; area: Area | null; element: ReactElement }

const PAGES: Page[] = [
  { to: '/calendar', label: 'Calendar', area: 'calendar', element: <Calendar /> },
  { to: '/weekly', label: 'Weekly report', area: 'money', element: <Weekly /> },
  { to: '/charters', label: 'Charters', area: 'charters', element: <Charters /> },
  { to: '/charters/:id', area: 'charters', element: <CharterDetail /> },
  { to: '/days', label: 'Days', area: 'calendar', element: <Days /> },
  { to: '/hours', area: 'calendar', element: <Hours /> },
  { to: '/expenses', label: 'Expenses', area: 'expenses', element: <Expenses /> },
  { to: '/pnl', label: 'Profit & loss', area: 'money', element: <Pnl /> },
  { to: '/content', label: 'Photos & videos', area: 'content', element: <Content /> },
  { to: '/posts', label: 'Posts', area: 'posts', element: <Posts /> },
  { to: '/devices', label: 'Phone app', area: null, element: <Devices /> },
  { to: '/people', label: 'People', area: null, element: <People /> },
  { to: '/settings', label: 'Settings', area: null, element: <Settings /> },
]

function useAllowed() {
  const { isOwner, can } = useMe()
  return (page: Page) => (page.area === null ? isOwner : can(page.area))
}

/** Signed-in people land on the first page they are allowed to see. */
function Home() {
  const allowed = useAllowed()
  const first = PAGES.find((page) => page.label && allowed(page))
  return first ? <Navigate to={first.to} replace /> : <p className="text-sm text-slate-600">Your login does not include any part of the back office yet. Ask the owner.</p>
}

function Shell() {
  const navigate = useNavigate()
  const signedIn = Boolean(session.get())
  const { data: me, error } = useApi<Me>(signedIn ? '/admin/me' : '', {})
  if (!signedIn) return <Navigate to="/login" replace />
  if (!me) return <main className="mx-auto max-w-6xl px-6 py-8"><Status loading={!error} error={error} /></main>

  async function signOut() {
    await api.post('/admin/logout').catch(() => undefined)
    session.clear()
    navigate('/login', { replace: true })
  }

  return (
    <MeContext.Provider value={me}>
      <div className="min-h-screen">
        <header className="bg-navy-700 text-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-6 py-3">
            <span className="text-base font-bold">Capt Cody</span>
            <Nav />
            <div className="flex items-center gap-2">
              <NavLink to="/account" title={me.email}
                className="rounded-lg px-3 py-1.5 text-sm font-semibold text-navy-100 transition-colors duration-150 ease-out hover:bg-navy-600">
                {me.name || me.email}
              </NavLink>
              <button className="btn border border-navy-600 text-navy-100 hover:bg-navy-600" onClick={signOut}>Sign out</button>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-8">
          <Outlet />
        </main>
      </div>
    </MeContext.Provider>
  )
}

function Nav() {
  const allowed = useAllowed()
  return (
    <nav className="flex flex-1 flex-wrap gap-1">
      {PAGES.filter((page) => page.label && allowed(page)).map((page) => (
        <NavLink key={page.to} to={page.to}
          className={({ isActive }) =>
            `rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors duration-150 ease-out ${
              isActive ? 'bg-white text-navy-700' : 'text-navy-100 hover:bg-navy-600'
            }`
          }>
          {page.label}
        </NavLink>
      ))}
    </nav>
  )
}

function Guard({ page }: { page: Page }) {
  const allowed = useAllowed()
  return allowed(page) ? page.element : <Navigate to="/" replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<Shell />}>
          <Route path="/" element={<Home />} />
          <Route path="/account" element={<Account />} />
          {PAGES.map((page) => <Route key={page.to} path={page.to} element={<Guard page={page} />} />)}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
