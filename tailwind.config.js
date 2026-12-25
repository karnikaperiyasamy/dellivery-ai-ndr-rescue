/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#091428',
          900: '#0F1D3A',
          800: '#16294F',
          700: '#1F3A6D',
          600: '#2A4E8E',
        },
        surface: {
          50: '#F8FAFC',
          100: '#F1F5F9',
          200: '#E2E8F0',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Noto Sans Devanagari', 'Noto Sans Tamil', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px 0 rgba(15, 29, 58, 0.06), 0 1px 2px -1px rgba(15, 29, 58, 0.04)',
        elevated: '0 10px 25px -5px rgba(15, 29, 58, 0.08), 0 4px 10px -6px rgba(15, 29, 58, 0.04)',
      },
    },
  },
  plugins: [],
};
