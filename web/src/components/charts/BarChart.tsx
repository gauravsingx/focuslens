/**
 * Horizontal bar chart on Chart.js.
 *
 * Shared by the estimate-accuracy, distraction and sound charts. Chart.js is
 * configured away from its defaults deliberately:
 *   - no legend (one series, so identity is carried by the category axis);
 *   - recessive grid, hairline only, and no vertical gridlines;
 *   - a hover tooltip on every bar, which is the default interaction a chart owes.
 *
 * Colour follows the entity (a project keeps its colour however the bars sort),
 * never the bar's rank.
 */
import { useMemo } from 'react'
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  LinearScale,
  Tooltip,
} from 'chart.js'
import type { TooltipItem } from 'chart.js'
import { Bar } from 'react-chartjs-2'

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip)

const INK_SOFT = '#4B5563'
const INK_MUTED = '#6B7280'
const GRID = '#ECEEF3'

export interface BarDatum {
  label: string
  value: number
  color: string
  /** What the tooltip should say, e.g. '1.55x — 1485 planned vs 2295 actual'. */
  tooltip: string
}

interface BarChartProps {
  data: BarDatum[]
  /** Appended to the axis ticks, e.g. 'x' or '' . */
  suffix?: string
  /** A dashed 'on target' marker, drawn at this x value. */
  reference?: number
  maxSuggestion?: number
}

export function BarChart({ data, suffix = '', reference, maxSuggestion }: BarChartProps) {
  const chartData = useMemo(
    () => ({
      labels: data.map((bar) => bar.label),
      datasets: [
        {
          data: data.map((bar) => bar.value),
          backgroundColor: data.map((bar) => bar.color),
          borderRadius: 4,
          borderSkipped: false as const,
          // A 2px surface gap keeps adjacent bars from fusing into one block.
          borderColor: '#FFFFFF',
          borderWidth: { top: 1, bottom: 1, left: 0, right: 0 },
          barPercentage: 0.74,
          categoryPercentage: 0.82,
        },
      ],
    }),
    [data],
  )

  const options = useMemo(
    () => ({
      indexAxis: 'y' as const,
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { right: 8 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1B1F2A',
          titleFont: { family: 'Inter', size: 12, weight: 600 as const },
          bodyFont: { family: 'Inter', size: 12 },
          padding: 10,
          cornerRadius: 8,
          displayColors: false,
          callbacks: {
            title: (items: TooltipItem<'bar'>[]) => items[0]?.label ?? '',
            label: (item: TooltipItem<'bar'>) => data[item.dataIndex]?.tooltip ?? '',
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          suggestedMax: maxSuggestion,
          border: { display: false },
          grid: { color: GRID, drawTicks: false },
          ticks: {
            color: INK_MUTED,
            font: { family: 'Inter', size: 11 },
            callback: (value: string | number) => `${value}${suffix}`,
          },
        },
        y: {
          border: { display: false },
          grid: { display: false },
          ticks: { color: INK_SOFT, font: { family: 'Inter', size: 12 } },
        },
      },
    }),
    [data, suffix, maxSuggestion],
  )

  return (
    <div style={{ height: Math.max(120, data.length * 44) }}>
      <Bar data={chartData} options={options} />
      {reference !== undefined && (
        <p className="mt-2 text-xs text-ink-muted">
          {reference === 1 ? '1.0x means the work took exactly as long as estimated.' : ''}
        </p>
      )}
    </div>
  )
}
