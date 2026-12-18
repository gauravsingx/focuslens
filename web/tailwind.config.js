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
        page: '#FAFAFC',
        card: '#FFFFFF',
        well: '#F1F2F8',
        line: {
          DEFAULT: '#ECEEF3',
          strong: '#E5E7EB',
        },
        ink: {
          DEFAULT: '#131425',
          soft: '#4B4F68',
          muted: '#62677F',
          faint: '#8A8FA8',
        },
        accent: {
          DEFAULT: '#3B55F0',
          hover: '#3044D4',
          text: '#2F43D0',
          wash: '#E2E9FF',
        },
        // The app mark: a sprout on a warm cream tile.
        seed: {
          bg: '#F3F0E6',
          leaf: '#4E7A5A',
          sprout: '#7FA886',
        },
        // The sign-in sky, top to bottom.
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
        progress: { bg: '#ECE5FF', fg: '#5B2FD6' },
        pending: { bg: '#EEF0F6', fg: '#474B63' },
        done: { bg: '#DBF7EA', fg: '#0C7348' },
        // Date labels
        datechip: { bg: '#FFF2CC', fg: '#8A5600' },
        overdue: { bg: '#FFE2EC', fg: '#C41D4F' },
        // Reality-check bar
        reality: { bg: '#FFF2CC', fg: '#8A5600' },
      },
      borderRadius: {
        card: '26px',
        frame: '20px',
        popover: '22px',
        control: '14px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(19,20,37,0.04), 0 18px 40px -28px rgba(19,20,37,0.28)',
        frame:
          '0 0 0 1px rgba(19,20,37,0.06), 0 2px 6px rgba(19,20,37,0.04), 0 60px 120px -50px rgba(38,51,184,0.5)',
        popover: '0 16px 40px rgba(19, 20, 37, 0.16)',
        // The raised blue pill: a lit top edge plus a coloured ground shadow.
        brand:
          'inset 0 1px rgba(255,255,255,0.28), inset 0 0 0 1px rgba(255,255,255,0.06), 0 10px 24px -10px rgba(59,85,240,0.70)',
        'brand-hover':
          'inset 0 1px rgba(255,255,255,0.30), 0 14px 30px -10px rgba(59,85,240,0.85)',
        ghost: 'inset 0 0 0 1px rgba(19,20,37,0.14), 0 1px 2px rgba(19,20,37,0.04)',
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
