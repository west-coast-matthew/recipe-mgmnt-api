import * as cheerio from 'cheerio'
import { LIMITS, type CreateMediaInput, type ImportedRecipe, type LineInput } from '../types'

/**
 * Reads the schema.org Recipe that recipe sites embed for search engines, as JSON-LD or,
 * on older sites, microdata. Returns null when the page has neither.
 */
type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])

/** Plain text from a value that may carry HTML tags and entities (sometimes encoded twice). */
function text(value: unknown): string {
  if (typeof value === 'number') return String(value)
  if (typeof value !== 'string') return isObject(value) ? text(value['@value'] ?? value.name ?? value.text) : ''
  let out = value
  for (let i = 0; i < 2 && /[<&]/.test(out); i++) out = cheerio.load(out.replace(/<(br|\/p|\/li|\/div)\b[^>]*>/gi, '$&\n'), null, false).root().text()
  return out.replace(/[^\S\n]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim()
}
const line = (value: unknown) => text(value).replace(/\s+/g, ' ')
const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value)

const hasType = (node: Json, type: string) => list(node['@type']).some((t) => String(t).replace(/^https?:\/\/schema\.org\//, '') === type)

function findRecipe(value: unknown, depth = 0): Json | null {
  if (depth > 8) return null
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = findRecipe(v, depth + 1)
      if (found) return found
    }
    return null
  }
  if (!isObject(value)) return null
  if (hasType(value, 'Recipe')) return value
  for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
    const found = findRecipe(value[key], depth + 1)
    if (found) return found
  }
  return null
}

function fromJsonLd($: cheerio.CheerioAPI): Json | null {
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    const source = $(el).text().trim().replace(/^<!--|-->$/g, '')
    let data: unknown
    try {
      data = JSON.parse(source)
    } catch {
      try {
        // Raw line breaks inside strings are the usual reason a block doesn't parse.
        data = JSON.parse(source.replace(/[\u0000-\u001f]+/g, ' '))
      } catch {
        continue
      }
    }
    const found = findRecipe(data)
    if (found) return found
  }
  return null
}

function fromMicrodata($: cheerio.CheerioAPI): Json | null {
  const root = $('[itemtype*="schema.org/Recipe"]').first()
  if (!root.length) return null
  const values = (name: string) =>
    root
      .find(`[itemprop~="${name}"]`)
      .toArray()
      .map((el) => {
        const $el = $(el)
        return ($el.attr('content') ?? $el.attr('datetime') ?? $el.attr('src') ?? $el.text()).trim()
      })
      .filter(Boolean)
  const first = (name: string) => values(name)[0]
  const steps = root.find('[itemprop~="recipeInstructions"]')
  const items = steps.find('li').toArray().map((el) => $(el).text())
  const ingredients = values('recipeIngredient')
  return {
    name: first('name'),
    description: first('description'),
    image: values('image'),
    author: first('author'),
    recipeYield: first('recipeYield'),
    prepTime: first('prepTime'),
    cookTime: first('cookTime'),
    totalTime: first('totalTime'),
    recipeCuisine: first('recipeCuisine'),
    keywords: first('keywords'),
    recipeIngredient: ingredients.length ? ingredients : values('ingredients'),
    recipeInstructions: items.length ? items : steps.toArray().map((el) => $(el).text()),
  }
}

/** ISO 8601 duration ("PT1H30M") in minutes. */
export function parseDuration(value: unknown): number | null {
  const m = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(String(list(value)[0] ?? '').trim())
  if (!m) return null
  const minutes = Math.round(Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60)
  return minutes > 0 && minutes <= LIMITS.minutes ? minutes : null
}

function parseServings(value: unknown): number | null {
  for (const v of list(value)) {
    const n = Number(/\d+/.exec(text(v))?.[0])
    if (n > 0 && n <= LIMITS.servings) return n
  }
  return null
}

function parseSteps(value: unknown, section: string | null = null): LineInput[] {
  return list(value).flatMap((v): LineInput[] => {
    if (typeof v === 'string') {
      return text(v)
        .split('\n')
        .map((s) => s.replace(/^\s*(?:step\s*)?\d+[.):]\s+/i, '').trim())
        .filter(Boolean)
        .map((t) => ({ section, text: clip(t, LIMITS.stepText) }))
    }
    if (!isObject(v)) return []
    if (v.itemListElement) return parseSteps(v.itemListElement, hasType(v, 'HowToSection') ? clip(line(v.name), LIMITS.section) || section : section)
    const t = line(v.text) || line(v.name)
    return t ? [{ section, text: clip(t, LIMITS.stepText) }] : []
  })
}

function webUrl(value: unknown, base: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value.trim(), base)
    return /^https?:$/.test(url.protocol) && url.href.length <= LIMITS.url ? url.href : null
  } catch {
    return null
  }
}

function parseMedia(recipe: Json, base: string): CreateMediaInput[] {
  const media: CreateMediaInput[] = []
  // Sites list the same picture in several crops; one is enough.
  for (const v of list(recipe.image)) {
    const url = webUrl(isObject(v) ? (v.url ?? v.contentUrl) : v, base)
    if (url) {
      media.push({ kind: 'image', provider: 'external', url })
      break
    }
  }
  for (const v of list(recipe.video)) {
    if (!isObject(v)) continue
    // The file itself when there is one: it can be saved, a player page can't.
    const file = webUrl(v.contentUrl, base)
    const url = file && /\.(mp4|m4v|webm|mov)$/i.test(new URL(file).pathname) ? file : (webUrl(v.embedUrl, base) ?? file)
    if (url) {
      media.push({ kind: 'video', provider: 'external', url, caption: clip(line(v.name), LIMITS.caption) || null })
      break
    }
  }
  return media
}

/** Recipe plugins often wrap notes twice or leave stray punctuation: "2 eggs ((Note 2))", "parsley (, chopped)". */
const tidyBrackets = (s: string) =>
  s
    .replace(/\(\s*\(([^()]*)\)\s*\)/g, '($1)')
    .replace(/\(\s*(?:,\s*)?/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s*\(\)/g, '')

export function extractRecipe(html: string, pageUrl: string): ImportedRecipe | null {
  const $ = cheerio.load(html)
  const found = fromJsonLd($) ?? fromMicrodata($)
  if (!found) return null

  const ingredients = list(found.recipeIngredient ?? found.ingredients)
    .flatMap((v) => text(v).split('\n'))
    .map((t) => tidyBrackets(t.replace(/\s+/g, ' ')).trim())
    .filter(Boolean)
    .slice(0, LIMITS.lines)
    .map((t) => ({ section: null, text: clip(t, LIMITS.line) }))
  const steps = parseSteps(found.recipeInstructions).slice(0, LIMITS.lines)
  if (!ingredients.length && !steps.length) return null

  const site = line($('meta[property="og:site_name"]').attr('content')) || new URL(pageUrl).hostname.replace(/^www\./, '')
  const title = clip(line(found.name) || line($('title').text()) || 'Imported recipe', LIMITS.name)
  const keywords = list(found.keywords)
    .flatMap((k) => line(k).split(/[,;]/))
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k && k.length <= LIMITS.keyword)

  return {
    recipe: {
      title,
      summary: clip(text(found.description), LIMITS.summary) || null,
      sourceUrl: pageUrl.length <= LIMITS.url ? pageUrl : null,
      sourceName: clip(site, LIMITS.sourceName),
      servings: parseServings(found.recipeYield ?? found.yield),
      prepMinutes: parseDuration(found.prepTime),
      cookMinutes: parseDuration(found.cookTime),
      totalMinutes: parseDuration(found.totalTime),
      ingredients,
      steps,
      media: parseMedia(found, pageUrl),
    },
    dishName: title,
    cuisine: clip(line(list(found.recipeCuisine)[0]).split(',')[0], LIMITS.cuisineName) || null,
    keywords: [...new Set(keywords)].slice(0, LIMITS.keywords),
  }
}
