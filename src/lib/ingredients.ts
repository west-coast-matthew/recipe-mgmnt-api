/**
 * Turns an ingredient line as people write it into amount, unit, item and note:
 *
 *   "1 1/2 cups all-purpose flour, sifted"  →  1.5 · cup · all-purpose flour · sifted
 *
 * The original line is always kept, so a line it can't make sense of loses nothing:
 * it just has no amount to scale or add up.
 */
export interface ParsedIngredient {
  quantity: number | null
  quantityMax: number | null
  unit: string | null
  item: string
  note: string | null
}

const FRACTIONS: Record<string, string> = {
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5',
  '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
}

/** Canonical unit → spellings. "T" and "t" are handled separately because case matters. */
const UNITS: Record<string, string[]> = {
  tsp: ['tsp', 'tsps', 'teaspoon', 'teaspoons'],
  tbsp: ['tbsp', 'tbsps', 'tbs', 'tbl', 'tablespoon', 'tablespoons'],
  'fl oz': ['fl oz', 'fl. oz', 'fluid ounce', 'fluid ounces'],
  cup: ['cup', 'cups', 'c'],
  pint: ['pint', 'pints', 'pt'],
  quart: ['quart', 'quarts', 'qt'],
  gallon: ['gallon', 'gallons', 'gal'],
  ml: ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'],
  l: ['l', 'liter', 'liters', 'litre', 'litres'],
  g: ['g', 'gr', 'gram', 'grams', 'gramme', 'grammes'],
  kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'],
  oz: ['oz', 'ounce', 'ounces'],
  lb: ['lb', 'lbs', 'pound', 'pounds'],
  pinch: ['pinch', 'pinches'],
  dash: ['dash', 'dashes'],
  clove: ['clove', 'cloves'],
  can: ['can', 'cans', 'tin', 'tins'],
  jar: ['jar', 'jars'],
  package: ['package', 'packages', 'pkg', 'packet', 'packets', 'pack', 'packs'],
  bunch: ['bunch', 'bunches'],
  sprig: ['sprig', 'sprigs'],
  slice: ['slice', 'slices'],
  stick: ['stick', 'sticks'],
  stalk: ['stalk', 'stalks'],
  head: ['head', 'heads'],
  handful: ['handful', 'handfuls'],
}
const UNIT_BY_SPELLING = new Map(Object.entries(UNITS).flatMap(([unit, all]) => all.map((s) => [s, unit] as const)))
const SPELLINGS = [...UNIT_BY_SPELLING.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace('.', '\\.'))
const UNIT = new RegExp(`^(${SPELLINGS.join('|')})\\.?(?=$|[\\s,()/])`, 'i')

const NUMBER = String.raw`\d+\s+\d+/\d+|\d+/\d+|\d+(?:[.,]\d+)?|\.\d+`
const AMOUNT = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|—|to|or)\s*(${NUMBER}))?(?![\d/])`, 'i')

function toNumber(text: string): number | null {
  const parts = text.trim().split(/\s+/)
  let total = 0
  for (const part of parts) {
    if (part.includes('/')) {
      const [a, b] = part.split('/').map(Number)
      if (!b) return null
      total += a / b
    } else {
      // "1,000" is a thousand; "1,5" is one and a half.
      total += Number(/^\d+,\d{3}$/.test(part) ? part.replace(',', '') : part.replace(',', '.'))
    }
  }
  return Number.isFinite(total) ? Math.round(total * 10_000) / 10_000 : null
}

export function parseUnit(text: string): { unit: string; rest: string } | null {
  // A lone capital T is a tablespoon and a lone small t a teaspoon.
  const single = /^([Tt])\.?(?=\s)/.exec(text)
  if (single) return { unit: single[1] === 'T' ? 'tbsp' : 'tsp', rest: text.slice(single[0].length) }
  const match = UNIT.exec(text)
  if (!match) return null
  return { unit: UNIT_BY_SPELLING.get(match[1].toLowerCase())!, rest: text.slice(match[0].length) }
}

/** The canonical spelling of a unit typed by the user; unknown units are kept as typed. */
export function canonicalUnit(text: string): string {
  const parsed = parseUnit(`${text.trim()} `)
  return parsed && !parsed.rest.trim() ? parsed.unit : text.trim()
}

export function parseIngredient(line: string): ParsedIngredient {
  let rest = line
    .replace(/(\d)?([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (_, digit: string | undefined, f: string) => (digit ? `${digit} ` : '') + FRACTIONS[f])
    .replace(/⁄/g, '/')
    .replace(/\s+/g, ' ')
    .replace(/^[-•*▢☐]\s*/, '')
    .trim()

  let quantity: number | null = null
  let quantityMax: number | null = null
  let unit: string | null = null

  const amount = AMOUNT.exec(rest)
  if (amount) {
    quantity = toNumber(amount[1])
    quantityMax = amount[2] ? toNumber(amount[2]) : null
    if (quantityMax !== null && quantity !== null && quantityMax <= quantity) quantityMax = null
    rest = rest.slice(amount[0].length).trim()
  } else {
    // "a pinch of salt": an article only counts as 1 in front of a unit.
    const article = /^an?\s+(.*)$/i.exec(rest)
    if (article && parseUnit(article[1])) {
      quantity = 1
      rest = article[1]
    }
  }

  const notes: string[] = []
  const takeLeadingParenthesis = () => {
    const p = /^\(([^()]*)\)\s*/.exec(rest)
    if (p) {
      notes.push(p[1].trim())
      rest = rest.slice(p[0].length)
    }
  }
  if (quantity !== null) {
    takeLeadingParenthesis() // "1 (14 oz) can tomatoes"
    const parsed = parseUnit(rest)
    // "2 cloves" alone is the spice, not a unit with nothing after it.
    if (parsed && parsed.rest.trim()) {
      unit = parsed.unit
      rest = parsed.rest.trim()
      takeLeadingParenthesis() // "1 cup (240 ml) milk"
      // A second measure after a slash: "250g/9oz flour".
      const alternative = new RegExp(String.raw`^/\s*(?:${NUMBER})\s*`, 'i').exec(rest)
      if (alternative) {
        const second = parseUnit(rest.slice(alternative[0].length))
        if (second) {
          notes.push(rest.slice(1, rest.length - second.rest.length).trim())
          rest = second.rest.trim()
        }
      }
    }
    rest = rest.replace(/^of\s+/i, '')
  }

  // Innermost first, so nested parentheses ("(pancetta (see note))") come out whole.
  for (let before = ''; before !== rest; ) {
    before = rest
    rest = rest.replace(/\s*\(([^()]*)\)/g, (_, inner: string) => {
      notes.push(inner.replace(/^[\s,]+|[\s,]+$/g, ''))
      return ''
    })
  }
  const comma = rest.search(/,\s|\s[–—-]\s/)
  if (comma > 0) {
    notes.push(rest.slice(comma).replace(/^[\s,–—-]+/, '').trim())
    rest = rest.slice(0, comma)
  }
  const item = rest.replace(/[\s,;.]+$/, '').trim()
  return { quantity, quantityMax, unit, item: item || line.trim(), note: notes.filter(Boolean).join('; ') || null }
}
