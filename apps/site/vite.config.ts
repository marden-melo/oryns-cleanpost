import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Relative, so the same build works on GitHub Pages and inside the Mac app.
  base: './',
  plugins: [react()],
  optimizeDeps: { exclude: ['oryns-cleanpost', '@contentauth/c2pa-wasm'], include: ['exifreader'] },
  worker: { format: 'es' },
  build: { assetsInlineLimit: 0, target: 'es2022' },
})
