import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const configPath = resolve(dirname(fileURLToPath(import.meta.url)), '../dev.config.json')
const config = existsSync(configPath)
  ? JSON.parse(readFileSync(configPath, 'utf8'))
  : null

export default defineConfig({
  plugins: [react()],
  server: config
    ? {
        host: config.frontend.host,
        port: config.frontend.port,
        strictPort: true,
        proxy: {
          '/api': {
            target: `http://${config.backend.host}:${config.backend.port}`,
            changeOrigin: true,
          },
        },
      }
    : undefined,
})
