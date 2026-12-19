/** What FocusLens does, on one page.
 *
 *  Three numbered steps carry the main loop — write a task, focus on it, read
 *  what came back — and a short grid underneath names everything else, one
 *  line each. It is deliberately text and icons rather than screenshots: a
 *  picture of a screen goes stale the moment the screen changes, and the point
 *  here is for someone to understand the app in about thirty seconds.
 *
 *  It appears twice. Signed out it sits under the sign-in form, so a visitor
 *  can tell what this is before handing over an email. Signed in it is a page
 *  of its own, because /login redirects once you have an account.
 */
import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  Bell,
  Download,
  FileText,
  Frame,
  Palette,
  StickyNote,
  Timer,
} from 'lucide-react'

interface Step {
  number: string
  title: string
  body: string
  /** Shown in the app's own monospace, as the user would actually type it. */
  example?: string
}

const STEPS: Step[] = [
  {
    number: '01',
    title: 'Write the task in one line',
    body: 'Type it the way you would say it. The project, the estimate and the date are read straight out of the line, so nothing needs filing afterwards.',
    example: 'Revise SQL joins #Study ~45m !today',
  },
  {
    number: '02',
    title: 'Focus on it',
    body: 'Start the timer and work. It runs on the server, so it keeps correct time even if the tab sleeps or you close it. When the session ends it asks one question: what broke your focus?',
  },
  {
    number: '03',
    title: 'Find out how you actually work',
    body: 'After a week or two the answers add up: the hours you focus best, how far your estimates drift from reality, and what interrupts you most often.',
  },
]

interface Feature {
  icon: LucideIcon
  name: string
  body: string
}

const FEATURES: Feature[] = [
  { icon: Timer, name: 'Three timer modes', body: 'Pomodoro with breaks, a single countdown, or flow that counts up.' },
  { icon: Frame, name: 'Boards', body: 'An endless canvas. A sticky can become a task, or be saved into Notes.' },
  { icon: StickyNote, name: 'Notes', body: 'Longer notes, filed under a project, in six paper styles.' },
  { icon: BarChart3, name: 'Insights', body: 'Peak hours, estimate drift and your most common distractions.' },
  { icon: FileText, name: 'Weekly report', body: 'A plain-language summary of the week, written for you.' },
  { icon: Bell, name: 'Break reminders', body: 'Water, stretch, eyes and posture, on intervals you set.' },
  { icon: Palette, name: 'Eight themes', body: 'Light, dark and six more, for the whole app or a single note.' },
  { icon: Download, name: 'Your data, exportable', body: 'Every task, session and check-in as one CSV, any time.' },
]

export function HowItWorks({
  /** The in-app page already says "How it works" in the breadcrumb. */
  showEyebrow = true,
}: {
  showEyebrow?: boolean
}) {
  return (
    <section
      aria-labelledby="how-it-works"
      className="relative mx-auto w-full max-w-4xl px-5 pb-20 pt-10 sm:pt-16"
    >
      {showEyebrow && (
        <p className="text-center text-sm font-semibold text-accent-text">How it works</p>
      )}

      <h2
        id="how-it-works"
        className="mx-auto max-w-2xl text-center text-[clamp(26px,3.6vw,38px)]
                   font-semibold leading-[1.1] tracking-[-0.04em] text-ink"
      >
        Write it down. Focus on it.{' '}
        <span className="text-ink-faint sm:block">Find out when you work best.</span>
      </h2>

      <ol className="mt-12 flex flex-col gap-10">
        {STEPS.map((step) => (
          <li key={step.number} className="flex gap-5 sm:gap-7">
            <span
              aria-hidden="true"
              className="mt-0.5 flex-none text-[15px] font-semibold tabular-nums text-accent-text"
            >
              {step.number}
            </span>
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
                {step.title}
              </h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-ink-soft">{step.body}</p>
              {step.example && (
                <p className="mt-3 inline-block rounded-control border border-line bg-well px-3 py-1.5
                              font-mono text-[13px] text-ink-soft">
                  {step.example}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>

      <h3 className="mt-16 text-sm font-semibold uppercase tracking-wide text-ink-faint">
        Also in the app
      </h3>

      <ul className="mt-5 grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {FEATURES.map((feature) => (
          <li key={feature.name} className="flex gap-3.5">
            <feature.icon
              className="mt-0.5 h-[18px] w-[18px] flex-none text-ink-faint"
              strokeWidth={1.75}
            />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-ink">{feature.name}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{feature.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
