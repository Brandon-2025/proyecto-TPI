/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ues: {
          red: '#8B1E24',
          dark: '#661318',
          gold: '#C59B27'
        }
      }
    }
  },
  plugins: []
};
