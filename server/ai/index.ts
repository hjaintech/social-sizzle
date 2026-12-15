import type { IncomingMessage, ServerResponse } from 'node:http'
import { loadEnv, type Connect, type Plugin } from 'vite'
import { captions } from './captions'
import { chapters } from './chapters'
import { details } from './details'
import { places } from './places'
import { upright } from './upright'
import { BadRequest, type AiRoute, type AnthropicClient } from './types'
import { currentRoute, metered, usageSummary } from './usage'

/**
 * App-wide AI, served by the same server that serves the app. The Anthropic
 * key is read from the server's environment (ANTHROPIC_API_KEY in .env.local)
 * and never reaches the browser: the browser posts small previews to
 * /api/ai/<route>, and the route here builds the whole request to Anthropic.
 * Each route is a fixed task with a fixed prompt, so the endpoint cannot be
 * used as a general way to spend the key.
 *
 * To add an AI feature: write a handler like ./details.ts and add it to ROUTES.
 * The browser side calls it with callAI('<route>', body) from src/ai/client.ts.
 */

const ROUTES: Record<string, AiRoute> = { captions, chapters, details, places, upright }

/** Largest request body accepted, in bytes. Eight 360px previews fit well inside. */
const MAX_BODY = 2_000_000
/** Requests allowed per visitor per hour, so a shared link cannot run up the bill. */
const PER_HOUR = 60

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new BadRequest('Request too large'))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function visitor(req: IncomingMessage): string {
  const h = req.headers
  return String(h['cf-connecting-ip'] ?? h['x-forwarded-for'] ?? req.socket.remoteAddress ?? '?').split(',')[0].trim()
}

function middleware(getKey: () => string, getWorkspace: () => string): Connect.NextHandleFunction {
  let client: AnthropicClient | null = null
  let clientKey = ''
  const hits = new Map<string, number[]>()

  return async (req, res, next) => {
    const path = (req.url ?? '').split('?')[0].replace(/^\/+|\/+$/g, '')
    const key = getKey()
    if (req.method === 'GET' && path === 'usage') return send(res, 200, usageSummary())
    if (req.method === 'GET' && path === 'status') return send(res, 200, { enabled: !!key, features: Object.keys(ROUTES) })
    const route = ROUTES[path]
    if (!route) return next()
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' })
    if (!key) return send(res, 503, { error: 'AI is not set up on this server' })

    const who = visitor(req)
    const now = Date.now()
    const recent = (hits.get(who) ?? []).filter((t) => now - t < 3600_000)
    if (recent.length >= PER_HOUR) return send(res, 429, { error: 'Too many AI requests. Try again later.' })
    recent.push(now)
    hits.set(who, recent)

    try {
      const body = JSON.parse(await readBody(req)) as unknown
      const workspace = getWorkspace()
      if (!client || clientKey !== key + workspace) {
        // loaded on first use, so the app still starts if the SDK is missing
        const { default: Anthropic } = await import('@anthropic-ai/sdk')
        // a key not scoped to one workspace must name the workspace on every request
        client = metered(new Anthropic({ apiKey: key, defaultHeaders: workspace ? { 'anthropic-workspace-id': workspace } : undefined }))
        clientKey = key + workspace
      }
      const c = client
      send(res, 200, await currentRoute.run(path, () => route(c, body)))
    } catch (e) {
      if (e instanceof BadRequest || e instanceof SyntaxError) return send(res, 400, { error: e.message })
      const err = e as { status?: number; name?: string; message?: string; error?: { error?: { type?: string; message?: string } } }
      const status = err.status
      const apiError = err.error?.error
      // why it failed, in words safe to show: Anthropic's own error, never the key
      const why = (apiError?.message ? `${apiError.type ?? 'error'}: ${apiError.message}` : `${err.name ?? 'Error'}: ${err.message ?? String(e)}`).split(key).join('***').slice(0, 300)
      console.error(`[ai/${path}]`, status ?? '', why)
      if (status === 401 || status === 403) return send(res, 502, { error: 'The server AI key was not accepted', detail: why })
      if (status === 429 || status === 529 || (status ?? 0) >= 500) return send(res, 503, { error: 'The AI service is busy. Try again in a minute.', detail: why })
      if (status) return send(res, 502, { error: 'The AI request was rejected', detail: why })
      if (/connection|fetch|ENOTFOUND|EAI_AGAIN|ECONN|timed? ?out/i.test(why)) return send(res, 504, { error: 'The server could not reach the AI service', detail: why })
      send(res, 500, { error: 'The AI request failed', detail: why })
    }
  }
}

export function aiServer(): Plugin {
  let key = ''
  let workspace = ''
  return {
    name: 'ai-server',
    config(_, { mode }) {
      const env = loadEnv(mode, process.cwd(), '')
      key = (env.ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? '').trim()
      workspace = (env.ANTHROPIC_WORKSPACE_ID ?? process.env.ANTHROPIC_WORKSPACE_ID ?? '').trim()
    },
    configureServer(server) {
      server.middlewares.use('/api/ai', middleware(() => key, () => workspace))
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/ai', middleware(() => key, () => workspace))
    },
  }
}
