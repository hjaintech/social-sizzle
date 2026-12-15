/**
 * Browser side of the app-wide AI. The key lives on the server (see
 * server/ai/index.ts); the browser only asks whether AI is on and posts to a
 * named route. Any AI feature uses these two calls.
 */

let status: Promise<boolean> | null = null

/** Whether the server has an AI key. Asked once per page load. */
export function aiEnabled(): Promise<boolean> {
  status ??= fetch('/api/ai/status', { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<{ enabled?: boolean }>) : { enabled: false }))
    .then((s) => !!s.enabled)
    .catch(() => false)
  return status
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export async function callAI<T>(route: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/ai/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new AiError('Could not reach the AI service. Check your connection.', 0)
  }
  const out = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new AiError(out.error || 'The AI guess did not work.', res.status)
  return out as T
}

/** A short, user-facing reason for a failed AI call; '' when it was cancelled. */
export function aiErrorText(e: unknown): string {
  if (e instanceof DOMException && e.name === 'AbortError') return ''
  return e instanceof Error ? e.message : 'The AI guess did not work.'
}
