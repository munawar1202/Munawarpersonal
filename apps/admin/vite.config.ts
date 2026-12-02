import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Fixed port: the API only accepts browser calls from this exact address (ADMIN_ORIGIN in infra/.env).
  server: { port: 8062, strictPort: true },
  preview: { port: 8062, strictPort: true },
})
