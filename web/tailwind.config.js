/** @type {import('tailwindcss').Config} */
// The design system lives here, so screens never hard-code a hex value.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Each of these is a CSS variable defined in index.css, written as an
        // RGB triple so Tailwind's opacity modifiers keep working
        // (bg-ink/25 -> rgb(var(--ink) / 0.25)). Switching the variable block
        // switches the whole app between light and dark.
        page: 'rgb(var(--page) / <alpha-value>)',
        card: 'rgb(var(--card) / <alpha-value>)',
        well: 'rgb(var(--well) / <alpha-value>)',
        side: 'rgb(var(--side) / <alpha-value>)',
        hover: 'rgb(var(--hover) / <alpha-value>)',
        line: {
          DEFAULT: 'rgb(var(--line) / <alpha-value>)',
          strong: 'rgb(var(--line-strong) / <alpha-value>)',
        },
        ink: {
          DEFAULT: 'rgb(var(--ink) / <alpha-value>)',
          soft: 'rgb(var(--ink-soft) / <alpha-value>)',
          muted: 'rgb(var(--ink-muted) / <alpha-value>)',
          faint: 'rgb(var(--ink-faint) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          hover: 'rgb(var(--accent-hover) / <alpha-value>)',
          text: 'rgb(var(--accent-text) / <alpha-value>)',
          wash: 'rgb(var(--accent-wash) / <alpha-value>)',
        },
        // The scrim behind a dialog: near-black in dark, ink in light.
        scrim: 'rgb(var(--scrim) / <alpha-value>)',
        // The app mark: a sprout on a warm cream tile. Fixed in both themes,
        // because it is a logo rather than part of the interface.
        seed: {
          bg: '#F3F0E6',
          leaf: '#4E7A5A',
          sprout: '#7FA886',
        },
        // The sign-in sky, top to bottom. Always the daylight version.
        sky: {
          top: '#4A90F5',
          mid: '#8CBEFA',
          low: '#D0E6FE',
          haze: '#E8F2FE',
        },
        // Ink that sits on top of the sky, darkened for contrast.
        onsky: {
          DEFAULT: '#131425',
          soft: '#2B3152',
          deep: '#2C4A86',
          muted: '#3B4163',
        },
        // Status labels
        progress: {
          bg: 'rgb(var(--progress-bg) / <alpha-value>)',
          fg: 'rgb(var(--progress-fg) / <alpha-value>)',
        },
        pending: {
          bg: 'rgb(var(--pending-bg) / <alpha-value>)',
          fg: 'rgb(var(--pending-fg) / <alpha-value>)',
        },
        done: {
          bg: 'rgb(var(--done-bg) / <alpha-value>)',
          fg: 'rgb(var(--done-fg) / <alpha-value>)',
        },
        // Date labels
        datechip: {
          bg: 'rgb(var(--datechip-bg) / <alpha-value>)',
          fg: 'rgb(var(--datechip-fg) / <alpha-value>)',
        },
        overdue: {
          bg: 'rgb(var(--overdue-bg) / <alpha-value>)',
          fg: 'rgb(var(--overdue-fg) / <alpha-value>)',
        },
        // Reality-check bar shares the date-chip amber.
        reality: {
          bg: 'rgb(var(--datechip-bg) / <alpha-value>)',
          fg: 'rgb(var(--datechip-fg) / <alpha-value>)',
        },
      },
      borderRadius: {
        card: '26px',
        frame: '20px',
        popover: '22px',
        control: '14px',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        frame:
          '0 0 0 1px rgba(19,20,37,0.06), 0 2px 6px rgba(19,20,37,0.04), 0 60px 120px -50px rgba(38,51,184,0.5)',
        popover: 'var(--shadow-popover)',
        // The raised blue pill: a lit top edge plus a coloured ground shadow.
        brand:
          'inset 0 1px rgba(255,255,255,0.28), inset 0 0 0 1px rgba(255,255,255,0.06), 0 10px 24px -10px rgba(59,85,240,0.70)',
        'brand-hover':
          'inset 0 1px rgba(255,255,255,0.30), 0 14px 30px -10px rgba(59,85,240,0.85)',
        ghost: 'var(--shadow-ghost)',
      },
      backgroundImage: {
        // The app mark and the primary button share one cobalt ramp.
        cobalt: 'linear-gradient(160deg, #6A96FF, #3B55F0 55%, #2633B8)',
        'cobalt-btn': 'linear-gradient(#4C74F7, #3B55F0 60%, #3044D4)',
        sky: 'linear-gradient(180deg, #4A90F5 0, #8CBEFA 55%, #D0E6FE 86%, #E8F2FE 100%)',
      },
      // 44px is the minimum comfortable touch target, so it is available as a
      // min-, a height and a width.
      height: {
        touch: '44px',
      },
      width: {
        touch: '44px',
      },
      minHeight: {
        touch: '44px',
      },
      minWidth: {
        touch: '44px',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(-4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        rise: {
          from: { opacity: '0', transform: 'translateY(14px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        drift: {
          from: { transform: 'translate3d(0, 0, 0)' },
          to: { transform: 'translate3d(-1200px, 0, 0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 140ms ease-out',
        rise: 'rise 900ms cubic-bezier(0.23, 1, 0.32, 1) both',
        drift: 'drift 240s linear infinite',
        'drift-slow': 'drift 480s linear infinite',
      },
    },
  },
  plugins: [],
}
