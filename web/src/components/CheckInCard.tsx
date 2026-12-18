/**
 * The check-in shown the moment a session ends.
 *
 * Three taps and it is done: how it went, energy, what distracted you. Every
 * control is a large button rather than a text field, which is what keeps it
 * under five seconds.
 */
import { useState } from 'react'

import { DISTRACTION_LABELS } from '@/lib/format'
import type { Distraction, FinishedAnswer, FocusSessionView } from '@/lib/types'

const FINISHED_OPTIONS: { key: FinishedAnswer; label: string }[] = [
  { key: 'yes', label: 'Yes' },
  { key: 'partly', label: 'Partly' },
  { key: 'no', label: 'No' },
]

const ENERGY_LEVELS = [1, 2, 3, 4, 5]

const DISTRACTION_OPTIONS: Distraction[] = [
  'nothing',
  'phone',
  'people',
  'noise',
  'tiredness',
]

interface CheckInCardProps {
  session: FocusSessionView
  onSave: (answer: {
    finished: FinishedAnswer
    energy: number
    distractions: Distraction[]
  }) => Promise<void>
  onSkip: () => void
  saving: boolean
}

export function CheckInCard({ session, onSave, onSkip, saving }: CheckInCardProps) {
  const [finished, setFinished] = useState<FinishedAnswer | null>(null)
  const [energy, setEnergy] = useState<number | null>(null)
  const [distractions, setDistractions] = useState<Distraction[]>([])
  const [error, setError] = useState<string | null>(null)

  /** "Nothing" is exclusive, matching the rule the API enforces. */
  function toggleDistraction(value: Distraction) {
    setDistractions((current) => {
      if (value === 'nothing') return current.includes('nothing') ? [] : ['nothing']
      const withoutNothing = current.filter((item) => item !== 'nothing')
      return withoutNothing.includes(value)
        ? withoutNothing.filter((item) => item !== value)
        : [...withoutNothing, value]
    })
  }

  async function handleSave() {
    if (finished === null || energy === null) {
      setError('Pick how it went and your energy first.')
      return
    }
    setError(null)
    try {
      await onSave({ finished, energy, distractions })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save the check-in.')
    }
  }

  const minutes = session.actual_minutes ?? Math.round(session.elapsed_seconds / 60)
  const taskLabel = session.task_title ? ` on ${session.task_title}` : ''

  return (
    <section
      aria-label="Session check-in"
      className="fl-card border-accent/40 bg-accent-wash/40 p-5"
    >
      <h2 className="text-base font-semibold text-ink">
        Session done · {minutes} min{taskLabel}
      </h2>

      <fieldset className="mt-4">
        <legend className="fl-label">Did you finish what you planned?</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {FINISHED_OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={finished === option.key}
              onClick={() => setFinished(option.key)}
              className={`fl-btn border ${
                finished === option.key
                  ? 'border-accent bg-accent text-white'
                  : 'border-line-strong bg-card text-ink-soft hover:bg-page'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="fl-label">How was your energy?</legend>
        <div className="mt-2 flex gap-2">
          {ENERGY_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              aria-label={`Energy ${level} out of 5`}
              aria-pressed={energy === level}
              onClick={() => setEnergy(level)}
              className={`fl-btn flex-1 border tabular-nums ${
                energy === level
                  ? 'border-accent bg-accent text-white'
                  : 'border-line-strong bg-card text-ink-soft hover:bg-page'
              }`}
            >
              {level}
            </button>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-ink-muted">
          <span>Drained</span>
          <span>Sharp</span>
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="fl-label">Anything distract you?</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {DISTRACTION_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={distractions.includes(option)}
              onClick={() => toggleDistraction(option)}
              className={`fl-chip min-h-[38px] border ${
                distractions.includes(option)
                  ? 'border-accent bg-accent text-white'
                  : 'border-line-strong bg-card text-ink-soft hover:bg-page'
              }`}
            >
              {DISTRACTION_LABELS[option]}
            </button>
          ))}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="mt-3 text-sm text-overdue-fg">
          {error}
        </p>
      )}

      <div className="mt-5 flex gap-2">
        <button
          type="button"
          className="fl-btn-primary flex-1"
          onClick={() => void handleSave()}
          disabled={saving}
        >
          {saving ? 'Saving…' : 'Save check-in'}
        </button>
        <button type="button" className="fl-btn-ghost" onClick={onSkip} disabled={saving}>
          Skip
        </button>
      </div>
    </section>
  )
}
