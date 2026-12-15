import type { IncomingMessage, ServerResponse } from 'node:http'
import { loadEnv, type Connect, type Plugin } from 'vite'
import { captions } from './captions'
import { details } from './details'
import { upright } from './upright'
import { BadRequest, type AiRoute, type AnthropicClient } from './types'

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

const ROUTES: Record<string, AiRoute> = { captions, details, upright }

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

function middleware(getKey: () => string): Connect.NextHandleFunction {
  let client: AnthropicClient | null = null
  let clientKey = ''
  const hits = new Map<string, number[]>()

  return async (req, res, next) => {
    const path = (req.url ?? '').split('?')[0].replace(/^\/+|\/+$/g, '')
    const key = getKey()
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
      if (!client || clientKey !== key) {
        // loaded on first use, so the app still starts if the SDK is missing
        const { default: Anthropic } = await import('@anthropic-ai/sdk')
        client = new Anthropic({ apiKey: key })
        clientKey = key
      }
      send(res, 200, await route(client, body))
    } catch (e) {
      if (e instanceof BadRequest || e instanceof SyntaxError) return send(res, 400, { error: e.message })
      const status = (e as { status?: number }).status
      // pass on what the browser can act on, never the key or Anthropic's raw message
      const out = status === 401 || status === 403 ? 502 : status === 429 ? 429 : status && status >= 500 ? 503 : 500
      console.error(`[ai/${path}]`, status ?? '', e instanceof Error ? e.message : e)
      send(res, out, { error: out === 502 ? 'The server AI key was not accepted' : out === 429 ? 'The AI service is busy. Try again in a minute.' : 'The AI request failed' })
    }
  }
}

export function aiServer(): Plugin {
  let key = ''
  return {
    name: 'ai-server',
    config(_, { mode }) {
      key = (loadEnv(mode, process.cwd(), '').ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? '').trim()
    },
    configureServer(server) {
      server.middlewares.use('/api/ai', middleware(() => key))
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/ai', middleware(() => key))
    },
  }
}
