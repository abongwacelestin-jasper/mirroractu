import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Plugin, defineConfig, loadEnv } from 'vite'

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

/**
 * The page a reader arrives on downloads alongside the main bundle, not after it. Every page is
 * its own chunk (src/App.tsx), so on its own the browser would only ask for it once the main
 * bundle had run. This adds a small script to index.html that reads the address and adds
 * <link rel="modulepreload"> tags for that page's files, and asks for the headlines it draws
 * first (below). It mirrors `pageFor` and `warmFor` in App.tsx:
 * keep the two in step (a mismatch only costs a wasted or a missed head start, never a page).
 * The script carries the nonce placeholder like Vite's own tags (see html.cspNonce below).
 */
const ROUTE_PAGES: Record<string, string | null> = {
  '': 'HomePage', story: 'StoryPage', news: 'NewsPage', search: 'SearchPage', live: 'LivePage', trends: 'TrendsPage', brief: 'BriefPage', video: 'VideoPage', watch: 'WatchPage',
  // Pages with an address of their own that are not worth a head start.
  'coming-up': null, saved: null, 'how-we-work': null, legal: null, account: null, community: null, newsletter: null, offers: null,
  // Any other single word is a desk: /world, /sport, ...
  '*': 'SectionPage',
}
const routePreload = (): Plugin => ({
  name: 'route-preload',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      const bundle = ctx.bundle
      if (!bundle || process.env.VITE_APP_TARGET === 'admin') return html
      const chunks = Object.values(bundle).flatMap((c) => (c.type === 'chunk' ? [c] : []))
      const entry = chunks.find((c) => c.isEntry)
      if (!entry) return html
      const withImports = (fileName: string, seen = new Set<string>()) => {
        if (seen.has(fileName)) return seen
        seen.add(fileName)
        const c = bundle[fileName]
        if (c?.type === 'chunk') for (const f of c.imports) withImports(f, seen)
        return seen
      }
      const initial = withImports(entry.fileName)
      const files: Record<string, string[]> = {}
      for (const [segment, name] of Object.entries(ROUTE_PAGES)) {
        const chunk = name && chunks.find((c) => c.facadeModuleId?.endsWith(`/src/pages/${name}.tsx`))
        files[segment] = chunk ? [...withImports(chunk.fileName)].filter((f) => !initial.has(f)).map((f) => `/${f}`) : []
      }
      // Lists the script needs from the app's source: the language prefixes (/fr/world), the
      // edition countries (src/data/geo.ts) and the desks (CATEGORIES in src/data/index.ts).
      const source = (file: string) => readFileSync(fileURLToPath(new URL(`./src/${file}`, import.meta.url)), 'utf8')
      const langs = [...source('lib/translate.ts').matchAll(/code: '([^']+)'/g)].map((m) => m[1].toLowerCase())
      const countries = [...source('data/geo.ts').matchAll(/\{ code: '([A-Z]+)'/g)].map((m) => m[1])
      const data = source('data/index.ts')
      const categories = data.slice(data.indexOf('export const CATEGORIES'), data.indexOf('\n]', data.indexOf('export const CATEGORIES')))
      const desks = [...categories.matchAll(/\bid: '([a-z-]+)'/g)].map((m) => m[1])
      // The headlines the page draws first are asked for here too, for readers whose edition is
      // already known (their choice, or the country nginx writes into the page): the same
      // addresses as warmFor in App.tsx and headlinesPath in src/live/headlines.ts, so the app's
      // own requests are answered by these.
      const script =
        `<script nonce="MA_CSP_NONCE">(()=>{const m=${JSON.stringify(files)},l=${JSON.stringify(langs)},c=${JSON.stringify(countries)},d=${JSON.stringify(desks)},` +
        `p=location.pathname.split('/').filter(Boolean);if(p[0]&&l.includes(p[0].toLowerCase()))p.shift();const f=p[0]||'',h=f in m?m[f]:p[1]?[]:m['*'];` +
        `const a=(r,u,s)=>{const k=document.createElement('link');k.rel=r;k.crossOrigin='';k.href=u;if(s)k.as=s;document.head.appendChild(k)},` +
        `q=o=>a('preload','/api/v1/headlines?'+new URLSearchParams(o),'fetch'),k=x=>x&&c.includes(x.toUpperCase())?x.toUpperCase():null;` +
        `let g=null;try{g=k(localStorage.getItem('ma-country'))||k(localStorage.getItem('ma-country-geo'))}catch{}` +
        `g=g||k(document.querySelector('meta[name="ma-country"]')?.content);` +
        `if(f==='news'&&/^[a-f0-9]{16}$/.test(p[1]||''))a('preload','/api/v1/headlines/item/'+p[1],'fetch');` +
        `else if(g&&(!f||f==='search')){q({country:g,limit:'25'});if(!f)q({country:g});a('preload','/api/v1/headlines/desks','fetch')}` +
        `else if(g&&d.includes(f)&&!p[1])q({country:g,cat:f,limit:f==='africa'?'80':'25'});` +
        // The sport desk also draws the match board first (warmSport in src/live/sport.ts).
        `if(f==='sport'&&!p[1])a('preload','/api/v1/sport','fetch');` +
        `for(const u of h)a('modulepreload',u)})()</script>`
      // At the top of <body>, so the country tag nginx adds at the end of <head> is already there.
      return html.replace('<body>', `<body>\n    ${script}`)
    },
  },
})

// ADMIN_GATEWAY_KEY from the local .env file, if there is one. In development the dev server
// plays the part of the dashboard's web server and adds the key to the requests it forwards.
const gatewayKey = loadEnv('development', process.cwd(), '').ADMIN_GATEWAY_KEY ?? ''

export default defineConfig(({ command, mode }) => {
  // Demo mode (src/lib/demo.ts): the dev server, or a build with VITE_DEMO=true. Any other build
  // swaps the sample edition for an empty module, so no sample story can end up in the bundle.
  // VITE_DEMO=false turns it off on the dev server too, to see a local build as production shows it.
  const demoEnv = process.env.VITE_DEMO ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_DEMO
  const demo = demoEnv === 'false' ? false : command === 'serve' || demoEnv === 'true'
  return {
    plugins: [react(), tailwindcss(), stampServiceWorker(), routePreload()],
    // When this copy of the site was built or started. Shown in the dashboard so it is easy to
    // tell which version a browser is showing.
    define: { __BUILD_STAMP__: JSON.stringify(new Date().toISOString()) },
    // Content-Security-Policy: every <script>, <link rel="modulepreload"> and <style> Vite writes
    // into index.html carries nonce="MA_CSP_NONCE", and so does each one the app adds later. The
    // web server (deploy/nginx.*.conf.template) swaps the placeholder for a fresh random value
    // on every request and names that value in the page's policy, so only our own scripts run.
    html: { cspNonce: 'MA_CSP_NONCE' },
    build: {
      // Source maps are never shipped (the Dockerfile checks), so do not spend build time on them;
      // the gzip size report is skipped too (it compresses every file once more just to print it).
      sourcemap: false,
      reportCompressedSize: false,
      rolldownOptions: {
        output: {
          // Libraries that change only when a dependency is upgraded get chunks of their own, so a
          // deploy that changes only our code leaves them cached in readers' browsers (their file
          // names, which carry a hash of their content, stay the same).
          codeSplitting: {
            groups: [
              { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run|cookie|set-cookie-parser)[\\/]/, priority: 3 },
              // Everything else the first page needs, in one file rather than dozens of small ones.
              { name: 'app', tags: ['$initial'], priority: 1 },
            ],
          },
        },
      },
    },
    server: {
      // In development the API runs on port 4000 (docker compose up db api), or wherever API_PROXY_TARGET points. In production nginx does this.
      // API_PROXY_READONLY=1: look at another deployment's real content (e.g. the live site) from a
      // local build. Only reads are passed on; anything that would change data there is refused here.
      proxy: {
        '/api': {
          target: process.env.API_PROXY_TARGET || 'http://localhost:4000',
          changeOrigin: !!process.env.API_PROXY_READONLY,
          ws: true,
          headers: gatewayKey ? { 'X-Admin-Gateway-Key': gatewayKey } : undefined,
          // The read-only preview of another deployment: that site's live channel (a WebSocket) only
          // accepts connections that say they come from the site itself, so the upgrade request is
          // sent on with the target's own address as its origin. Only the WebSocket, only in this
          // mode; pages then get headlines and comments pushed to them as readers of the site do.
          configure: process.env.API_PROXY_READONLY
            ? (proxy) => {
                const origin = new URL(process.env.API_PROXY_TARGET || 'http://localhost:4000').origin
                proxy.on('proxyReqWs', (proxyReq) => proxyReq.setHeader('origin', origin))
              }
            : undefined,
          bypass: process.env.API_PROXY_READONLY
            ? (req, res) => {
                if (req.method === 'GET' || req.method === 'HEAD' || !res) return undefined
                res.statusCode = 405
                res.setHeader('Content-Type', 'application/json')
                res.end('{"error":"read_only","message":"This local preview only reads from the live site."}')
                return false
              }
            : undefined,
        },
      },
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
