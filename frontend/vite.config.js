import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const certDirectory = resolve(process.cwd(), 'certs')
const keyPath = resolve(certDirectory, 'server-key.pem')
const certificatePath = resolve(certDirectory, 'server-cert.pem')
const https = existsSync(keyPath) && existsSync(certificatePath)
  ? { key: readFileSync(keyPath), cert: readFileSync(certificatePath) }
  : undefined

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    https,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/uploads': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    },
  },
})
