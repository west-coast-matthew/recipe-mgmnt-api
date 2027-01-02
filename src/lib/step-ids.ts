import { randomUUID } from 'node:crypto'
import type { StepInput } from '../types'

/** An id for each line. A step that was there before keeps its id, and with it its media. */
export function stepIds(lines: StepInput[], before: { id: string; text: string }[]): string[] {
  const left = new Map(before.map((s) => [s.id, s.text]))
  const take = (id: string | undefined) => (id && left.delete(id) ? id : undefined)
  const known = lines.map(({ id }) => take(id))
  // Without an id, the same words mean the same step.
  return lines.map(({ text }, i) => known[i] ?? take([...left].find(([, old]) => old === text)?.[0]) ?? randomUUID())
}
