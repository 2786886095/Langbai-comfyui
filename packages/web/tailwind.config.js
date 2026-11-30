/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Microsoft YaHei UI', 'PingFang SC', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Consolas', 'ui-monospace', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#16181D', // Main viewport / deep surface (comfortable slate, NEVER harsh #000)
          900: '#1E2128', // Sidebar & cards
          850: '#252932', // Inputs & inset controls
          800: '#2E333E', // Hover & active pills
          700: '#3C4250', // Crisp visible borders
        },
      },
    },
  },
  plugins: [],
};
