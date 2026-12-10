import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

/** Give the service worker a new id on every build, so each deploy refreshes its caches. */
const stampServiceWorker = () => {
  let outDir = 'dist'
  return {
    name: 'stamp-service-worker',
    apply: 'build' as const,
    configResolved(config: { build: { outDir: string } }) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const file = resolve(outDir, 'sw.js')
      if (!existsSync(file)) return
      writeFileSync(file, readFileSync(file, 'utf8').replaceAll('__BUILD_ID__', Date.now().toString(36)))
    },
  }
}

// ADMIN_GATEWAY_KEY from the local .env file, if there is one. In development the dev server
// plays the part of the dashboard's web server and adds the key to the requests it forwards.
const gatewayKey = loadEnv('development', process.cwd(), '').ADMIN_GATEWAY_KEY ?? ''

export default defineConfig(({ command, mode }) => {
  // Demo mode (src/lib/demo.ts): the dev server, or a build with VITE_DEMO=true. Any other build
  // swaps the sample edition for an empty module, so no sample story can end up in the bundle.
  const demo = command === 'serve' || loadEnv(mode, process.cwd(), 'VITE_').VITE_DEMO === 'true' || process.env.VITE_DEMO === 'true'
  return {
    plugins: [react(), tailwindcss(), stampServiceWorker()],
    // When this copy of the site was built or started. Shown in the dashboard so it is easy to
    // tell which version a browser is showing.
    define: { __BUILD_STAMP__: JSON.stringify(new Date().toISOString()) },
    // Content-Security-Policy: every <script>, <link rel="modulepreload"> and <style> Vite writes
    // into index.html carries nonce="MA_CSP_NONCE", and so does each one the app adds later. The
    // web server (deploy/nginx.*.conf.template) swaps the placeholder for a fresh random value
    // on every request and names that value in the page's policy, so only our own scripts run.
    html: { cspNonce: 'MA_CSP_NONCE' },
    server: {
      // In development the API runs on port 4000 (docker compose up db api), or wherever API_PROXY_TARGET points. In production nginx does this.
      proxy: { '/api': { target: process.env.API_PROXY_TARGET || 'http://localhost:4000', changeOrigin: false, ws: true, headers: gatewayKey ? { 'X-Admin-Gateway-Key': gatewayKey } : undefined } },
    },
    resolve: {
      // `@/components/...` means `src/components/...`
      alias: [
        ...(demo ? [] : [{ find: /^@\/data\/snapshot$/, replacement: fileURLToPath(new URL('./src/data/snapshot.empty.ts', import.meta.url)) }]),
        { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
      ],
    },
  }
})
