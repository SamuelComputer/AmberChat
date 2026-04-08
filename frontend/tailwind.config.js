/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'amber-primary': '#CC5500', // Burnt Orange
        'amber-bg': '#FFFBF0',      // Almond Cream
        'amber-accent': '#E2725B',  // Terracotta
        'amber-text': '#3D2B1F',    // Espresso Charcoal
      },
      boxShadow: {
        'glow-primary': '0 0 15px 2px rgba(204, 85, 0, 0.4)', // Amber ring glow
        'glow-accent': '0 0 20px 4px rgba(226, 114, 91, 0.5)',
      }
    },
  },
  plugins: [],
}
