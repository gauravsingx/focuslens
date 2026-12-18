/**
 * Wrapper every chart sits in.
 *
 * The title states the finding in words, so the chart confirms a sentence rather
 * than asking the reader to infer one. The table view is not optional decoration:
 * the categorical palette's contrast against white is below 3:1, and a text
 * alternative is what keeps the data readable regardless of colour vision.
 */
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Table2 } from 'lucide-react'

interface ChartCardProps {
  headline: string
  caption?: string
  children: ReactNode
  /** Rows shown by the table view. */
  table: { columns: string[]; rows: (string | number)[][] }
  empty?: boolean
  emptyMessage?: string
}

export function ChartCard({
  headline,
  caption,
  children,
  table,
  empty = false,
  emptyMessage = 'Not enough data yet.',
}: ChartCardProps) {
  const [showTable, setShowTable] = useState(false)

  return (
    <section className="fl-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold leading-snug text-ink">{headline}</h3>
          {caption && <p className="mt-1 text-xs text-ink-muted">{caption}</p>}
        </div>
        {!empty && (
          <button
            type="button"
            onClick={() => setShowTable((value) => !value)}
            aria-pressed={showTable}
            className="fl-btn-ghost shrink-0 px-2 text-xs"
          >
            <Table2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{showTable ? 'Chart' : 'Table'}</span>
          </button>
        )}
      </div>

      <div className="mt-4">
        {empty ? (
          <p className="py-6 text-center text-sm text-ink-muted">{emptyMessage}</p>
        ) : showTable ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line">
                  {table.columns.map((column) => (
                    <th key={column} className="py-2 pr-4 font-medium text-ink-soft">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, index) => (
                  <tr key={index} className="border-b border-line last:border-0">
                    {row.map((cell, cellIndex) => (
                      <td
                        key={cellIndex}
                        className={`py-2 pr-4 ${
                          cellIndex === 0 ? 'text-ink' : 'tabular-nums text-ink-soft'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  )
}
