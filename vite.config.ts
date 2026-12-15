import { readFileSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { APP_NAME } from './src/brand'
import { aiServer } from './server/ai'

/**
 * Phone install: a web manifest and the head tags that go with it, built from
 * the name in src/brand.ts so the name still lives in one place.
 */
function installable(): Plugin {
  const manifest = JSON.stringify(
    {
      name: APP_NAME,
      short_name: APP_NAME,
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#fff4e6',
      theme_color: '#fff4e6',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  )
  return {
    name: 'installable',
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (_req, res) => {
        res.setHeader('Content-Type', 'application/manifest+json')
        res.end(manifest)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest })
    },
    transformIndexHtml() {
      return [
        { tag: 'title', children: APP_NAME, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: APP_NAME }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'application-name', content: APP_NAME }, injectTo: 'head' },
      ]
    },
  }
}

/**
 * The on-device models' runtime is a 15 MB WebAssembly file that shrinks to
 * about 4 MB gzipped, and the phone fetches it through the tunnel. The dev
 * server sends it uncompressed, so it is gzipped here, once, and kept.
 */
function gzipWasm(): Plugin {
  const cache = new Map<string, { mtime: number; body: Buffer }>()
  const serve = (root: string) => (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    // only the file itself: with a query (?import, ?url) Vite is asking for a module that points to it
    const path = req.url ?? ''
    if (path.includes('?') || !path.endsWith('.wasm') || !/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) return next()
    const file = root + decodeURIComponent(path)
    let stat
    try {
      stat = statSync(file)
    } catch {
      return next()
    }
    let hit = cache.get(file)
    if (!hit || hit.mtime !== stat.mtimeMs) cache.set(file, (hit = { mtime: stat.mtimeMs, body: gzipSync(readFileSync(file)) }))
    const etag = `W/"gz-${stat.size}-${Math.round(stat.mtimeMs)}"`
    res.setHeader('Content-Type', 'application/wasm')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('ETag', etag)
    res.setHeader('Vary', 'Accept-Encoding')
    if (req.headers['if-none-match'] === etag) {
      res.statusCode = 304
      return res.end()
    }
    res.setHeader('Content-Encoding', 'gzip')
    res.setHeader('Content-Length', hit.body.length)
    res.end(hit.body)
  }
  return {
    name: 'gzip-wasm',
    configureServer(server) {
      server.middlewares.use(serve(server.config.root))
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve(server.config.build.outDir.startsWith('/') ? server.config.build.outDir : server.config.root + '/' + server.config.build.outDir))
    },
  }
}

export default defineConfig({
  plugins: [react(), installable(), aiServer(), gzipWasm()],
  // the import workers share code-split modules with the page
  worker: { format: 'es' },
  server: { port: 5183 },
})
