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

export default defineConfig({
  plugins: [react(), installable(), aiServer()],
  server: { port: 5183 },
})
