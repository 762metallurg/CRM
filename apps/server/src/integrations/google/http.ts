// Calls to Google: every response is checked with Zod, and no error carries a token, a code or a body.
import type { z } from 'zod'
import { ProviderError } from '../channel.ts'

export class GoogleError extends ProviderError {
  /** The HTTP status; 0 when Google could not be reached. */
  readonly status: number
  /** Google's short code, such as `invalid_grant` or `rateLimitExceeded`. */
  readonly reason: string | null
  constructor(status: number, reason: string | null = null) {
    super(status === 401 || reason === 'invalid_grant' ? 'INVALID_TOKEN' : 'UNAVAILABLE')
    this.status = status
    this.reason = reason
    this.message = `Google ${status}${reason ? ` ${reason}` : ''}`
  }
}

export interface GoogleRequest<T> {
  /** An access token. */
  token?: string
  method?: 'GET' | 'POST'
  /** `undefined` leaves a parameter out; an array repeats it. */
  query?: Record<string, string | number | boolean | string[] | undefined>
  json?: unknown
  form?: Record<string, string>
  /** What the answer must look like. Not read when not given. */
  schema?: z.ZodType<T>
}

/** The token endpoint says `{ error: "..." }`, the APIs `{ error: { status, errors: [{ reason }] } }`. */
function reasonOf(body: unknown) {
  const error = (body as { error?: unknown } | null)?.error
  if (typeof error === 'string') return error
  const detail = error as { status?: string; errors?: { reason?: string }[] } | undefined
  return detail?.errors?.[0]?.reason ?? detail?.status ?? null
}

export async function googleRequest<T = void>(url: string, request: GoogleRequest<T> = {}): Promise<T> {
  const target = new URL(url)
  for (const [key, value] of Object.entries(request.query ?? {})) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (one !== undefined) target.searchParams.append(key, String(one))
    }
  }
  const body = request.form
    ? new URLSearchParams(request.form)
    : request.json === undefined
      ? undefined
      : JSON.stringify(request.json)
  let response: Response
  let text: string
  try {
    response = await fetch(target, {
      method: request.method ?? 'GET',
      headers: {
        ...(request.token && { authorization: `Bearer ${request.token}` }),
        ...(request.json !== undefined && { 'content-type': 'application/json' }),
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
    text = await response.text()
  } catch {
    throw new GoogleError(0)
  }
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {}
  if (!response.ok) throw new GoogleError(response.status, reasonOf(data))
  if (!request.schema) return undefined as T
  const parsed = request.schema.safeParse(data)
  if (!parsed.success) {
    // The paths only: the values may be someone's mail.
    console.error(
      `Unexpected answer from ${target.pathname}:`,
      parsed.error.issues.map((issue) => issue.path.join('.')),
    )
    throw new GoogleError(response.status, 'unexpected_response')
  }
  return parsed.data
}
