/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // 关键：关闭 preflight，全局重置交给 MUI 的 CssBaseline，避免样式互相打架。
  // 同时禁止使用 important: '#root'——MUI Dialog/Menu/Popover 走 Portal 渲染在 #root 之外。
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        warn: {
          red: '#d32f2f',
          orange: '#ed6c02',
          yellow: '#b28900',
          green: '#2e7d32',
        },
      },
    },
  },
  plugins: [],
};
