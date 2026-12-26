import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Standalone "Ghostbrush" tool, run locally on the laptop. Reuses ../code's
// grid engine (copied in). The iPad is used only as a webcam (via Camo / Iriun /
// EpocCam, which expose it as a normal camera device the browser can pick).
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === 'build' ? '/ghostbrush/' : '/',
  server: { port: 3001 },
}))
