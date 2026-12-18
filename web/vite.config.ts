import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  server: {
    port: 5173,
    host: true,
    // Filesystem events do not cross a Docker bind mount on Windows or macOS,
    // so the dev server polls instead. Without this, hot reload silently
    // never fires and the browser keeps serving the previous build.
    watch: { usePolling: true, interval: 300 },
  },
})
