/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Microsoft YaHei UI', 'Segoe UI Variable', 'Segoe UI', 'PingFang SC', 'Noto Sans SC', 'sans-serif'],
        mono: ['Cascadia Code', 'JetBrains Mono', 'Consolas', 'ui-monospace', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#14161B',
          900: '#1C1F26',
          850: '#242832',
          800: '#2D323E',
          700: '#383E4C',
        },
      },
    },
  },
  plugins: [],
};
