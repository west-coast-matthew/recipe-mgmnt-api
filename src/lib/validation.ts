import { ApiError } from '../errors/api-error'
import { LIMITS, type FieldError, type Rating, type StepInput } from '../types'
import { sanitizeNotes } from './notes'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)

/** Request bodies must be JSON objects. */
export function requireObject(body: unknown): Record<string, unknown> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError('VALIDATION_FAILED', [{ field: 'body', message: 'Send a JSON object.' }])
  }
  return body as Record<string, unknown>
}

/** A path id that is not a UUID can't match a row, so it's a 404 without touching the database. */
export function requireIdParam(id: unknown): string {
  if (!isUuid(id)) throw new ApiError('NOT_FOUND')
  return id.toLowerCase()
}

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

/**
 * Reads fields from a request body, collecting every problem so the user sees them all at
 * once. Each reader returns undefined when the field wasn't sent, so the same code
 * validates a create and a partial update. Call done() before using the values.
 */
export class FieldReader {
  readonly details: FieldError[] = []

  constructor(
    private readonly input: Record<string, unknown>,
    private readonly prefix = '',
  ) {}

  fail(field: string, message: string): undefined {
    this.details.push({ field: this.prefix + field, message })
    return undefined
  }

  done(): void {
    if (this.details.length) throw new ApiError('VALIDATION_FAILED', this.details)
  }

  has(field: string): boolean {
    return this.input[field] !== undefined
  }

  raw(field: string): unknown {
    return this.input[field]
  }

  /** Text that must not be empty. `required` also rejects a missing field (creates). */
  requiredText(field: string, max: number, required: boolean, message: string): string | undefined {
    const value = this.input[field]
    if (value === undefined && !required) return undefined
    const text = typeof value === 'string' ? value.trim() : ''
    if (!text) return this.fail(field, message)
    if (text.length > max) return this.fail(field, `Keep this under ${max} characters.`)
    return text
  }

  text(field: string, max: number): string | null | undefined {
    const value = this.input[field]
    if (value === undefined) return undefined
    if (value === null) return null
    if (typeof value !== 'string') return this.fail(field, 'This must be text.')
    const text = value.trim()
    if (text.length > max) return this.fail(field, `Keep this under ${max} characters.`)
    return text || null
  }

  /** A web address, or null. Only http and https: it ends up in a link. */
  url(field: string): string | null | undefined {
    const text = this.text(field, LIMITS.url)
    if (!text) return text
    try {
      if (/^https?:$/.test(new URL(text).protocol)) return text
    } catch {
      // Falls through to the message.
    }
    return this.fail(field, 'Enter a full web address, like https://example.com/recipe')
  }

  notes(field: string): string | null | undefined {
    const text = this.text(field, LIMITS.notes)
    return text ? sanitizeNotes(text) : text
  }

  /** A whole number from 1 to max, or null. */
  count(field: string, max: number): number | null | undefined {
    const value = this.input[field]
    if (value === undefined || value === null) return value
    if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > max) return this.fail(field, `Enter a whole number from 1 to ${max}.`)
    return value as number
  }

  /** A positive amount, or null. */
  quantity(field: string): number | null | undefined {
    const value = this.input[field]
    if (value === undefined || value === null) return value
    if (typeof value !== 'number' || !(value > 0) || value > 1_000_000) return this.fail(field, 'Enter an amount above 0.')
    return Math.round(value * 10_000) / 10_000
  }

  rating(field = 'rating'): Rating | undefined {
    const value = this.input[field]
    if (value === undefined) return undefined
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 5) return this.fail(field, 'Ratings go from 1 to 5, or 0 for not rated.')
    return value as Rating
  }

  /** Ingredient or step lines. Blank ones are dropped. */
  lines(field: string, maxText: number): StepInput[] | undefined {
    const value = this.input[field]
    if (value === undefined) return undefined
    if (!Array.isArray(value)) return this.fail(field, 'Send a list of lines.')
    if (value.length > LIMITS.lines) return this.fail(field, `Keep this under ${LIMITS.lines} lines.`)
    const lines: StepInput[] = []
    for (const [i, entry] of value.entries()) {
      const { id, text, section } = (entry ?? {}) as Record<string, unknown>
      if (typeof text !== 'string' || (section !== undefined && section !== null && typeof section !== 'string'))
        return this.fail(field, `Line ${i + 1} must be text.`)
      if (text.trim().length > maxText) return this.fail(field, `Line ${i + 1} is longer than ${maxText} characters.`)
      if ((section?.trim().length ?? 0) > LIMITS.section) return this.fail(field, `The heading of line ${i + 1} is longer than ${LIMITS.section} characters.`)
      if (text.trim()) lines.push({ ...(isUuid(id) && { id: id.toLowerCase() }), section: section?.trim() || null, text: text.trim() })
    }
    return lines
  }
}
