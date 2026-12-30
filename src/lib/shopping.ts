/**
 * Adds up ingredients from several recipes into shopping list lines.
 *
 * Lines merge when they name the same item (ignoring case and a plural s) and their
 * units can be added: the same unit, or two units of one family (tsp + cup, g + kg).
 * Anything else stays on its own line; "2 cups flour" and "250 g flour" need a density
 * to combine, and a wrong guess is worse than two lines.
 */
export interface Need {
  item: string
  quantity: number | null
  unit: string | null
  source: string
}
export interface ShoppingLine {
  item: string
  quantity: number | null
  unit: string | null
  sources: string[]
}

/** Family and size of each unit that converts. Volumes in ml, weights in g; US and metric kept apart. */
const FAMILY: Record<string, { family: string; size: number }> = {
  tsp: { family: 'us-volume', size: 1 },
  tbsp: { family: 'us-volume', size: 3 },
  'fl oz': { family: 'us-volume', size: 6 },
  cup: { family: 'us-volume', size: 48 },
  pint: { family: 'us-volume', size: 96 },
  quart: { family: 'us-volume', size: 192 },
  gallon: { family: 'us-volume', size: 768 },
  ml: { family: 'metric-volume', size: 1 },
  l: { family: 'metric-volume', size: 1000 },
  g: { family: 'metric-weight', size: 1 },
  kg: { family: 'metric-weight', size: 1000 },
  oz: { family: 'us-weight', size: 1 },
  lb: { family: 'us-weight', size: 16 },
}

const round = (n: number) => Math.round(n * 10_000) / 10_000

/** "Yellow Onions" and "yellow onion" are the same thing to buy. */
export function itemKey(item: string): string {
  return item
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(\w{2,}?)(ies|oes|s)$/, (word, stem: string, ending: string) =>
      ending === 'ies' ? `${stem}y` : ending === 'oes' ? `${stem}o` : /[su]$/.test(stem) ? word : stem,
    )
}

export function mergeNeeds(needs: Need[]): ShoppingLine[] {
  interface Group extends ShoppingLine {
    /** Total in the family's base unit, or in `unit` itself. */
    total: number | null
    /** Largest unit used so far: the total is shown in it. */
    size: number
  }
  const groups = new Map<string, Group>()

  for (const need of needs) {
    const known = need.unit ? FAMILY[need.unit] : undefined
    const measure = need.quantity === null ? 'none' : (known?.family ?? `unit:${(need.unit ?? '').toLowerCase()}`)
    const key = `${itemKey(need.item)}|${measure}`
    const size = known?.size ?? 1
    const total = need.quantity === null ? null : need.quantity * size

    const group = groups.get(key)
    if (!group) {
      groups.set(key, { item: need.item, unit: need.quantity === null ? null : need.unit, quantity: null, sources: [need.source], total, size })
      continue
    }
    if (total !== null) group.total = (group.total ?? 0) + total
    if (size > group.size) {
      group.size = size
      group.unit = need.unit
    }
    if (!group.sources.includes(need.source)) group.sources.push(need.source)
  }

  return [...groups.values()]
    .map(({ item, unit, sources, total, size }) => ({ item, unit, sources, quantity: total === null ? null : round(total / size) }))
    .sort((a, b) => a.item.localeCompare(b.item, undefined, { sensitivity: 'base' }))
}
