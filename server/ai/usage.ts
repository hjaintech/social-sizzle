import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync, readFileSync } from 'node:fs'
import type { AnthropicClient } from './types'

/**
 * What the AI costs: every Anthropic call is logged with its route and token
 * counts to ai-usage.jsonl in the project folder (not committed), and
 * GET /api/ai/usage adds it up. Prices are USD per million tokens, from the
 * published price list; update them here if they change.
 */

const FILE = 'ai-usage.jsonl'
const PRICE: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
}

interface Entry {
  at: string
  route: string
  model: string
  input: number
  output: number
  cacheRead: number
  usd: number
}

export const currentRoute = new AsyncLocalStorage<string>()

type Usage = Record<string, number | null | undefined>

/** Wraps the client so every messages call is logged under the route that made it. */
export function metered(client: AnthropicClient): AnthropicClient {
  const messages = client.beta.messages as unknown as { create: (...a: unknown[]) => Promise<{ model?: string; usage?: Usage }> }
  const create = messages.create.bind(messages)
  messages.create = async (...args: unknown[]) => {
    const res = await create(...args)
    try {
      const u = res.usage ?? {}
      const model = res.model ?? 'unknown'
      const p = PRICE[model] ?? PRICE['claude-sonnet-5-5']
      const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
      const output = u.output_tokens ?? 0
      const cacheRead = u.cache_read_input_tokens ?? 0
      const usd = (input * p.input + output * p.output + cacheRead * p.cacheRead) / 1e6
      const entry: Entry = { at: new Date().toISOString(), route: currentRoute.getStore() ?? '?', model, input, output, cacheRead, usd: Math.round(usd * 1e6) / 1e6 }
      appendFileSync(FILE, JSON.stringify(entry) + '\n')
      console.log(`[ai/${entry.route}] ${input} in, ${output} out, $${entry.usd.toFixed(4)}`)
    } catch {
      /* logging never breaks a request */
    }
    return res
  }
  return client
}

const round = (n: number) => Math.round(n * 1e4) / 1e4

/** Totals from the log, overall, per route and per day. */
export function usageSummary() {
  let lines: string[] = []
  try {
    lines = readFileSync(FILE, 'utf8').split('\n').filter(Boolean)
  } catch {
    /* nothing logged yet */
  }
  const total = { calls: 0, input: 0, output: 0, usd: 0 }
  const byRoute: Record<string, { calls: number; usd: number; avgUsd: number }> = {}
  const byDay: Record<string, number> = {}
  let since: string | null = null
  for (const l of lines) {
    let e: Entry
    try {
      e = JSON.parse(l) as Entry
    } catch {
      continue
    }
    since ??= e.at
    total.calls++
    total.input += e.input
    total.output += e.output
    total.usd += e.usd
    const r = (byRoute[e.route] ??= { calls: 0, usd: 0, avgUsd: 0 })
    r.calls++
    r.usd += e.usd
    const day = e.at.slice(0, 10)
    byDay[day] = (byDay[day] ?? 0) + e.usd
  }
  for (const r of Object.values(byRoute)) {
    r.avgUsd = round(r.usd / r.calls)
    r.usd = round(r.usd)
  }
  for (const d of Object.keys(byDay)) byDay[d] = round(byDay[d])
  return { since, total: { ...total, usd: round(total.usd) }, byRoute, byDay }
}
