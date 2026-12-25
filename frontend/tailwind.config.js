/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#030712',
        surface: '#0B1424',
        line: 'rgba(56, 189, 248, 0.22)',
        ink: '#F8FAFC',
        'ink-2': '#94A3B8',
        muted: '#74849B',
        optimal: '#2DD4BF',
        caution: '#F59E0B',
        overload: '#F43F5E',
        sim: '#A78BFA',
        holo: '#38BDF8',
        deep: '#0B162C',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        card: '16px',
        control: '12px',
      },
      boxShadow: {
        card: 'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 12px 40px rgba(0, 0, 0, 0.35)',
        float: 'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 18px 48px rgba(0, 0, 0, 0.55)',
        holo: '0 0 18px rgba(56, 189, 248, 0.35)',
        'holo-soft': '0 0 24px rgba(56, 189, 248, 0.16)',
        sim: '0 0 18px rgba(167, 139, 250, 0.42)',
        optimal: '0 0 16px rgba(45, 212, 191, 0.35)',
        caution: '0 0 16px rgba(245, 158, 11, 0.38)',
        overload: '0 0 16px rgba(244, 63, 94, 0.45)',
      },
      keyframes: {
        sonar: {
          '0%': { boxShadow: '0 0 0 0 currentColor', opacity: '0.6' },
          '70%': { boxShadow: '0 0 0 10px currentColor', opacity: '0' },
          '100%': { boxShadow: '0 0 0 0 currentColor', opacity: '0' },
        },
      },
      animation: {
        sonar: 'sonar 2s ease-out infinite',
      },
    },
  },
  plugins: [],
}
