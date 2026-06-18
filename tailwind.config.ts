import type { Config } from 'tailwindcss'

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        primary: '#22C55E',
        'primary-dark': '#16A34A',
        'primary-light': '#ECFDF5',
        'text-primary': '#111827',
        'text-secondary': '#6B7280',
        'brand-border': '#E5E7EB',
        'bg-secondary': '#F9FAFB',
      },
    },
  },
  plugins: [],
}

export default config
