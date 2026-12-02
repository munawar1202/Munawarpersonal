import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom'
import { api, session } from './api'
import { CharterDetail } from './pages/charter-detail'
import { Charters } from './pages/charters'
import { Devices } from './pages/devices'
import { Expenses } from './pages/expenses'
import { Hours } from './pages/hours'
import { Login } from './pages/login'
import { Pnl } from './pages/pnl'
import { Settings } from './pages/settings'

const NAV = [
  { to: '/charters', label: 'Charters' },
  { to: '/hours', label: 'Hours' },
  { to: '/expenses', label: 'Expenses' },
  { to: '/pnl', label: 'Profit & loss' },
  { to: '/devices', label: 'Phones' },
  { to: '/settings', label: 'Settings' },
]

function Shell() {
  const navigate = useNavigate()
  if (!session.get()) return <Navigate to="/login" replace />

  async function signOut() {
    await api.post('/admin/logout').catch(() => undefined)
    session.clear()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen">
      <header className="bg-navy-700 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-6 py-3">
          <span className="text-base font-bold">Capt Cody</span>
          <nav className="flex flex-1 flex-wrap gap-1">
            {NAV.map((item) => (
              <NavLink key={item.to} to={item.to}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors duration-150 ease-out ${
                    isActive ? 'bg-white text-navy-700' : 'text-navy-100 hover:bg-navy-600'
                  }`
                }>
                {item.label}
              </NavLink>
            ))}
          </nav>
          <button className="btn border border-navy-600 text-navy-100 hover:bg-navy-600" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<Shell />}>
          <Route path="/charters" element={<Charters />} />
          <Route path="/charters/:id" element={<CharterDetail />} />
          <Route path="/hours" element={<Hours />} />
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/pnl" element={<Pnl />} />
          <Route path="/devices" element={<Devices />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/charters" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
