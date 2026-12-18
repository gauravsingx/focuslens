/** Navigation. A fixed rail on desktop, a slide-in drawer on phones. */
import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  BarChart3,
  CalendarCheck,
  FileText,
  ListTodo,
  LogOut,
  Pencil,
  Plus,
  Settings,
  StickyNote,
  X,
} from 'lucide-react'

import { ProjectDot } from '@/components/Chips'
import { ProjectDialog } from '@/components/ProjectDialog'
import { apiRequest } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Project } from '@/lib/types'

const NAV_LINKS = [
  { to: '/today', label: 'Today', Icon: CalendarCheck },
  { to: '/tasks', label: 'Tasks', Icon: ListTodo },
  { to: '/notes', label: 'Notes', Icon: StickyNote },
  { to: '/insights', label: 'Insights', Icon: BarChart3 },
  { to: '/reports', label: 'Weekly report', Icon: FileText },
]

/** The app mark on its own, sized in pixels. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <span aria-hidden="true" className="fl-mark" style={{ width: size, height: size }}>
      <svg viewBox="0 0 44 44" className="h-[70%] w-[70%]" fill="none">
        <g transform="translate(22 23)">
          <path d="M0 0C0 -11.6 9.4 -21 21 -21 21 -9.4 11.6 0 0 0Z" fill="#4E7A5A" />
          <path d="M0.4 5.6C-11.2 5.6 -20.6 -3.8 -20.6 -15.4 -9 -15.4 0.4 -6 0.4 5.6Z" fill="#7FA886" />
          <rect x="-2.6" y="-1.6" width="5.2" height="19.6" rx="2.6" fill="#4E7A5A" />
        </g>
      </svg>
    </span>
  )
}

export function Logo({ size = 32, onSky = false }: { size?: number; onSky?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <Mark size={size} />
      <span
        className={`text-base font-semibold tracking-tight ${onSky ? 'text-onsky' : 'text-ink'}`}
      >
        FocusLens
      </span>
    </div>
  )
}

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth()
  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiRequest<Project[]>('/projects'),
    enabled: Boolean(user),
  })

  // null = closed; { project: null } = creating; { project } = editing.
  const [dialog, setDialog] = useState<{ project: Project | null } | null>(null)

  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <div className="flex items-center justify-between">
        <Logo />
        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close menu"
            className="fl-btn-ghost min-w-touch px-2 lg:hidden"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      <nav aria-label="Main" className="flex flex-col gap-1">
        {NAV_LINKS.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex min-h-touch items-center gap-3 rounded-control px-3 text-sm font-medium
               transition-colors ${
                 isActive
                   ? 'bg-accent-wash text-accent'
                   : 'text-ink-soft hover:bg-page hover:text-ink'
               }`
            }
          >
            <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between pr-1">
          <h2 className="fl-label px-3">Projects</h2>
          <button
            type="button"
            onClick={() => setDialog({ project: null })}
            aria-label="New project"
            title="New project"
            className="flex h-8 w-8 items-center justify-center rounded-control
                       text-ink-muted transition-colors hover:bg-page hover:text-ink"
          >
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <ul className="mt-2 flex flex-col gap-0.5">
          {projects.length === 0 && (
            <li className="px-3 py-2 text-sm text-ink-muted">No projects yet.</li>
          )}
          {projects.map((project) => (
            <li key={project.id} className="group relative">
              <NavLink
                to={`/tasks?project=${project.id}`}
                onClick={onNavigate}
                className="flex min-h-touch items-center gap-3 rounded-control py-2 pl-3 pr-10
                           text-sm text-ink-soft transition-colors hover:bg-page hover:text-ink"
              >
                <ProjectDot color={project.color} />
                <span className="truncate">{project.name}</span>
              </NavLink>
              <button
                type="button"
                onClick={() => setDialog({ project })}
                aria-label={`Edit ${project.name}`}
                className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center
                           justify-center rounded-control text-ink-muted opacity-0
                           transition-opacity hover:bg-line hover:text-ink
                           focus-visible:opacity-100 group-hover:opacity-100"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>

      {dialog && (
        <ProjectDialog project={dialog.project} onClose={() => setDialog(null)} />
      )}

      <div className="border-t border-line pt-3">
        <NavLink
          to="/settings"
          onClick={onNavigate}
          className="flex min-h-touch items-center gap-3 rounded-control px-3 text-sm
                     text-ink-soft transition-colors hover:bg-page hover:text-ink"
        >
          <Settings className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Settings
        </NavLink>
        <button
          type="button"
          onClick={logout}
          className="flex min-h-touch w-full items-center gap-3 rounded-control px-3 text-sm
                     text-ink-soft transition-colors hover:bg-page hover:text-ink"
        >
          <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Log out
        </button>
      </div>
    </div>
  )
}

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <>
      <aside className="hidden w-64 shrink-0 border-r border-line bg-card lg:block">
        <div className="sticky top-0 h-screen">
          <SidebarContent />
        </div>
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            onClick={onClose}
            className="absolute inset-0 bg-ink/25"
          />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-fade-in bg-card shadow-popover">
            <SidebarContent onNavigate={onClose} />
          </div>
        </div>
      )}
    </>
  )
}
