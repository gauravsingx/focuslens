/** Sign in, create an account, or open the seeded demo. */
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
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
  const { login, signup, loginAsDemo } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<'form' | 'demo' | null>(null)

  const redirectTo = searchParams.get('next') ?? '/today'

  async function run(action: () => Promise<void>, which: 'form' | 'demo') {
    setError(null)
    setPending(which)
    try {
      await action()
      navigate(redirectTo, { replace: true })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong.')
      setPending(null)
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    void run(
      () =>
        mode === 'login'
          ? login(email.trim(), password)
          : signup(email.trim(), password, name.trim(), browserTimezone()),
      'form',
    )
  }

  const signingIn = mode === 'login'

  return (
    <main className="relative min-h-screen overflow-x-clip bg-page">
      <Sky />

      <div className="relative mx-auto flex min-h-screen w-full max-w-3xl flex-col items-center px-5 py-10 sm:py-14">
        <div className="fl-rise" style={{ '--d': '0s' } as React.CSSProperties}>
          <Logo size={34} onSky />
        </div>

        <p className="fl-badge fl-rise mt-9" style={{ '--d': '0.06s' } as React.CSSProperties}>
          <span className="fl-badge-tag">Demo</span>
          <span className="whitespace-nowrap font-medium text-onsky">
            Four weeks of sample focus data
          </span>
        </p>

        <h1
          className="fl-display fl-rise mt-6 text-center"
          style={{ '--d': '0.12s' } as React.CSSProperties}
        >
          {signingIn ? 'See when you actually focus best.' : 'Start measuring your focus.'}
        </h1>

        <p
          className="fl-rise mt-5 max-w-lg text-center text-[17px] leading-relaxed text-onsky-soft"
          style={{ '--d': '0.18s' } as React.CSSProperties}
        >
          FocusLens turns your work habits into data and explains them in plain language —
          your best hours, how far your estimates drift, and what breaks your concentration.
        </p>

        <form
          onSubmit={handleSubmit}
          className="fl-card fl-rise mt-9 flex w-full max-w-sm flex-col gap-4 p-6"
          style={{ '--d': '0.24s' } as React.CSSProperties}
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

          <button type="submit" className="fl-btn-primary w-full" disabled={pending !== null}>
            {pending === 'form' ? (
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

          <GoogleSignIn disabled={pending !== null} />

          <button
            type="button"
            className="fl-btn-secondary w-full"
            disabled={pending !== null}
            onClick={() => void run(loginAsDemo, 'demo')}
          >
            {pending === 'demo' ? 'Opening demo…' : 'Try demo'}
          </button>
        </form>

        <p
          /* Sits below the sky's fade, on the page itself, so it wears the
             theme's ink rather than the fixed on-sky ink — otherwise it is
             near-black text on a near-black page in dark mode. */
          className="fl-rise mt-6 text-center text-[13.5px] text-ink-muted"
          style={{ '--d': '0.3s' } as React.CSSProperties}
        >
          No credit card · Your data stays yours · Export to CSV any time
        </p>

        <p
          className="fl-rise mt-5 text-center text-sm text-ink-soft"
          style={{ '--d': '0.34s' } as React.CSSProperties}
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
    </main>
  )
}
