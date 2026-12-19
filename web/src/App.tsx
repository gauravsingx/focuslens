/** Routing, plus the gate that keeps signed-out visitors on the auth screens. */
import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'

import { AppShell } from '@/components/AppShell'
import { useAuth } from '@/lib/auth'
import { FocusProvider, useFocus } from '@/lib/focusContext'
import Login from '@/pages/Login'
import InsightsPage from '@/pages/Insights'
import NotesPage from '@/pages/Notes'
import ReportsPage from '@/pages/Reports'
import SettingsPage from '@/pages/Settings'
import { HowItWorks } from '@/components/HowItWorks'
import TasksPage from '@/pages/Tasks'
import BoardCanvasPage from '@/pages/BoardCanvas'
import BoardsPage from '@/pages/Boards'
import TodayPage from '@/pages/Today'

function FullPageSpinner() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page">
      <p className="text-sm text-ink-muted">Loading FocusLens…</p>
    </div>
  )
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <FullPageSpinner />
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  return <>{children}</>
}

function RedirectIfSignedIn({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <FullPageSpinner />
  if (user) return <Navigate to="/today" replace />
  return <>{children}</>
}

/** Today, wired to the shared focus session. */
function TodayRoute() {
  const { activeTaskId, startFocusOn, openPanel } = useFocus()
  return (
    <AppShell title="Today" wide>
      <TodayPage
        activeTaskId={activeTaskId}
        onStartFocus={startFocusOn}
        onOpenTimer={openPanel}
      />
    </AppShell>
  )
}

function TasksRoute() {
  const { activeTaskId, startFocusOn } = useFocus()
  return (
    <AppShell title="Tasks">
      <TasksPage activeTaskId={activeTaskId} onStartFocus={startFocusOn} />
    </AppShell>
  )
}

export default function App() {
  return (
    <FocusProvider>
      <Routes>
      <Route
        path="/login"
        element={
          <RedirectIfSignedIn>
            <Login mode="login" />
          </RedirectIfSignedIn>
        }
      />
      <Route
        path="/signup"
        element={
          <RedirectIfSignedIn>
            <Login mode="signup" />
          </RedirectIfSignedIn>
        }
      />

      <Route
        path="/today"
        element={
          <RequireAuth>
            <TodayRoute />
          </RequireAuth>
        }
      />

      <Route
        path="/tasks"
        element={
          <RequireAuth>
            <TasksRoute />
          </RequireAuth>
        }
      />
      <Route
        path="/boards"
        element={
          <RequireAuth>
            <AppShell title="Boards" wide>
              <BoardsPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/boards/:boardId"
        element={
          <RequireAuth>
            <AppShell title="Board" wide flush>
              <BoardCanvasPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/notes"
        element={
          <RequireAuth>
            <AppShell title="Notes" wide>
              <NotesPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/insights"
        element={
          <RequireAuth>
            <AppShell title="Insights">
              <InsightsPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/reports"
        element={
          <RequireAuth>
            <AppShell title="Weekly report">
              <ReportsPage />
            </AppShell>
          </RequireAuth>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireAuth>
            <AppShell title="Settings">
              <SettingsPage />
            </AppShell>
          </RequireAuth>
        }
      />

        <Route
        path="/how-it-works"
        element={
          <RequireAuth>
            <AppShell title="How it works" wide>
              <HowItWorks showEyebrow={false} />
            </AppShell>
          </RequireAuth>
        }
      />

      <Route path="/" element={<Navigate to="/today" replace />} />
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Routes>
    </FocusProvider>
  )
}
