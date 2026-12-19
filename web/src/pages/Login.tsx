/** Sign in or create an account, on a sky that stays daylight in every theme,
 *  with the three-step tour of the app underneath it. */
import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowRight, Plus } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { GoogleSignIn } from '@/components/GoogleSignIn'
import { Logo } from '@/components/Sidebar'
import { browserTimezone, useAuth } from '@/lib/auth'

type Mode = 'login' | 'signup'

/** Two cloud bands drifting across a blue wash, behind everything. */
function Sky() {
  return (
    <div className="fl-sky" aria-hidden="true">
      <div className="fl-clouds fl-clouds-far" />
      <div className="fl-clouds fl-clouds-near" />
    </div>
  )
}

export default function Login({ mode }: { mode: Mode }) {
  const { login, signup } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const redirectTo = searchParams.get('next') ?? '/today'

  async function run(action: () => Promise<void>) {
    setError(null)
    setPending(true)
    try {
      await action()
      navigate(redirectTo, { replace: true })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong.')
      setPending(false)
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    void run(() =>
      mode === 'login'
        ? login(email.trim(), password)
        : signup(email.trim(), password, name.trim(), browserTimezone()),
    )
  }

  const signingIn = mode === 'login'

  return (
    <main className="fl-daylight relative min-h-screen overflow-x-clip bg-page">
      <Sky />

      <div className="relative mx-auto flex w-full max-w-3xl flex-col items-center px-5 py-10 sm:py-14">
        <div className="fl-rise" style={{ '--d': '0s' } as React.CSSProperties}>
          <Logo size={34} onSky />
        </div>

        <h1
          className="fl-display fl-rise mt-10 text-center"
          style={{ '--d': '0.06s' } as React.CSSProperties}
        >
          {signingIn ? 'See when you actually focus best.' : 'Start measuring your focus.'}
        </h1>

        <p
          className="fl-rise mt-5 max-w-lg text-center text-[17px] leading-relaxed text-onsky-soft"
          style={{ '--d': '0.12s' } as React.CSSProperties}
        >
          FocusLens turns your work habits into data and explains them in plain language —
          your best hours, how far your estimates drift, and what breaks your concentration.
        </p>

        <form
          onSubmit={handleSubmit}
          className="fl-card fl-rise mt-9 flex w-full max-w-sm flex-col gap-4 p-6"
          style={{ '--d': '0.18s' } as React.CSSProperties}
        >
          {mode === 'signup' && (
            <label className="flex flex-col gap-1.5">
              <span className="fl-label">Name</span>
              <input
                className="fl-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                required
              />
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="fl-label">Email</span>
            <input
              className="fl-input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="fl-label">Password</span>
            <input
              className="fl-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={signingIn ? 'current-password' : 'new-password'}
              minLength={mode === 'signup' ? 8 : undefined}
              required
            />
            {mode === 'signup' && (
              <span className="text-xs text-ink-muted">At least 8 characters.</span>
            )}
          </label>

          {error && (
            <p
              role="alert"
              className="rounded-control bg-overdue-bg px-3 py-2 text-sm text-overdue-fg"
            >
              {error}
            </p>
          )}

          <button type="submit" className="fl-btn-primary w-full" disabled={pending}>
            {pending ? (
              'Please wait…'
            ) : (
              <>
                {signingIn ? 'Sign in' : 'Create account'}
                <span className="fl-btn-arrow">
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden="true" />
                </span>
              </>
            )}
          </button>

          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-line-strong" />
            <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">or</span>
            <span className="h-px flex-1 bg-line-strong" />
          </div>

          <GoogleSignIn disabled={pending} />
        </form>

        <p
          className="fl-rise mt-6 text-center text-[13.5px] text-ink-muted"
          style={{ '--d': '0.24s' } as React.CSSProperties}
        >
          No credit card · Your data stays yours · Export to CSV any time
        </p>

        <p
          className="fl-rise mt-5 text-center text-sm text-ink-soft"
          style={{ '--d': '0.28s' } as React.CSSProperties}
        >
          {signingIn ? (
            <>
              No account yet?{' '}
              <Link to="/signup" className="font-semibold text-accent-text hover:text-accent">
                Create one
              </Link>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-accent-text hover:text-accent">
                Sign in
              </Link>
            </>
          )}
        </p>
      </div>

      <HowItWorks />
    </main>
  )
}

/** The three steps, each with a small picture of the real screen it describes.
 *
 *  The pictures are decorative and marked so to a screen reader: every one of
 *  them restates something the paragraph beside it already says in words.
 */
function HowItWorks() {
  return (
    <section
      aria-labelledby="how-it-works"
      className="relative mx-auto w-full max-w-5xl px-5 pb-20 pt-10 sm:pt-16"
    >
      <p className="text-center text-sm font-semibold text-accent-text">How it works</p>

      <h2
        id="how-it-works"
        className="mx-auto mt-3 max-w-2xl text-center text-[clamp(26px,3.6vw,40px)]
                   font-semibold leading-[1.08] tracking-[-0.04em] text-ink"
      >
        Write it down. Focus on it.{' '}
        <span className="text-ink-faint sm:block">Find out when you work best.</span>
      </h2>

      <ol className="mt-10 grid gap-4 sm:grid-cols-3">
        {STEPS.map((step) => (
          <li key={step.number} className="fl-card flex flex-col p-5">
            <div
              aria-hidden="true"
              className="mb-5 flex h-36 items-center justify-center rounded-frame
                         border border-line bg-well px-4"
            >
              {step.art}
            </div>

            <p className="text-[13px] font-semibold text-accent-text">
              {step.number} · {step.tag}
            </p>
            <h3 className="mt-2 text-base font-semibold text-ink">{step.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** One chip in the quick-add picture. */
function ArtChip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-accent-wash px-2 py-0.5 text-[11px] font-semibold text-accent-text">
      {children}
    </span>
  )
}

/** Bar heights for the best-hours picture, as a percentage of the tallest.
 *  The shape is the point: a morning peak, a dip after lunch, a small rally. */
const BEST_HOURS = [34, 86, 100, 71, 44, 38, 64, 41]

const STEPS = [
  {
    number: '01',
    tag: 'Capture',
    title: 'Type a task the way you think it',
    body: 'Write one line. FocusLens reads the project, the estimate and the date straight out of it, so nothing needs filing afterwards.',
    art: (
      <div className="w-full">
        <div className="flex items-center gap-2 rounded-control border border-line bg-card px-3 py-2">
          <Plus className="h-3.5 w-3.5 flex-none text-ink-faint" strokeWidth={1.75} />
          <span className="truncate text-[13px] text-ink">
            Draft the launch email #Admin ~30m today
          </span>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <ArtChip>Admin</ArtChip>
          <ArtChip>30 min</ArtChip>
          <ArtChip>Today</ArtChip>
        </div>
      </div>
    ),
  },
  {
    number: '02',
    tag: 'Focus',
    title: 'Run the session, answer one question',
    body: 'The clock lives on the server, so it keeps time whether or not the tab does. At the end it asks what pulled you away.',
    art: (
      <div className="flex w-full items-center gap-4">
        <div className="grid h-[72px] w-[72px] flex-none place-items-center rounded-full border-[3px] border-accent/30">
          <span className="text-[15px] font-semibold tabular-nums text-ink">24:18</span>
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-ink">What broke your focus?</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <ArtChip>Phone</ArtChip>
            <ArtChip>Nothing</ArtChip>
          </div>
        </div>
      </div>
    ),
  },
  {
    number: '03',
    tag: 'Learn',
    title: 'See when you actually focus best',
    body: 'After a week or two it stops guessing: your strongest hours, how far your estimates drift, and what interrupts you most.',
    art: (
      <div className="w-full">
        <div className="flex h-[76px] items-end justify-between gap-1.5">
          {BEST_HOURS.map((height, index) => (
            <span
              key={index}
              style={{ height: `${height}%` }}
              className={`w-full rounded-t-[3px] ${
                height === 100 ? 'bg-accent' : 'bg-accent/30'
              }`}
            />
          ))}
        </div>
        <p className="mt-2 text-[11px] font-medium text-ink-muted">9am — 11am is your peak</p>
      </div>
    ),
  },
]
