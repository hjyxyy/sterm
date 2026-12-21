/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          950: '#0b0e14',
          900: '#10141d',
          850: '#151b26',
          800: '#1b2230',
          700: '#252f42',
          600: '#33415c'
        },
        accent: {
          500: '#3b82f6',
          400: '#60a5fa',
          600: '#2563eb'
        }
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Menlo', 'Monaco', 'Consolas', 'monospace']
      }
    }
  },
  plugins: []
}
