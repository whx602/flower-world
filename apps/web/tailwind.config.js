/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        garden: {
          50: '#f2fbf3',
          100: '#e0f6e2',
          200: '#c2ecc8',
          300: '#92dca0',
          400: '#5bc370',
          500: '#36a84d',
          600: '#27893c',
          700: '#216c32',
          800: '#1e562b',
          900: '#194725',
        },
      },
    },
  },
  plugins: [],
};
