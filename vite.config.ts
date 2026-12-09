import { defineConfig } from 'vite';

// base 使用相對路徑，確保 GitHub Pages 子路徑（/catch-and-dash/）可正確載入資源
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1600,
  },
  server: {
    port: 5173,
  },
});