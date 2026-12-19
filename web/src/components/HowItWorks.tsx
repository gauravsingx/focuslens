/** The three-step tour of the app: what you type, what the timer does, and
 *  what it tells you afterwards.
 *
 *  It appears twice on purpose. Signed out it sits under the sign-in form, so
 *  a visitor can tell what FocusLens is before handing over an email. Signed
 *  in it is a page of its own, because /login redirects once you have an
 *  account and the section would otherwise be unreachable.
 */
import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'

export function HowItWorks({
  /** The in-app page already says "How it works" in the breadcrumb. */
  showEyebrow = true,
}: {
  showEyebrow?: boolean
}) {
  return (
    <section
      aria-labelledby="how-it-works"
      className="relative mx-auto w-full max-w-5xl px-5 pb-20 pt-10 sm:pt-16"
    >
      {showEyebrow && (
        <p className="text-center text-sm font-semibold text-accent-text">How it works</p>
      )}

      <h2
        id="how-it-works"
        className="mx-auto max-w-2xl text-center text-[clamp(26px,3.6vw,40px)]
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
