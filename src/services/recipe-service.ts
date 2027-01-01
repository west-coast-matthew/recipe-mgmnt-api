import { randomUUID } from 'node:crypto'
import { In, type DataSource, type EntityManager, type FindOptionsRelations } from 'typeorm'
import { DishEntity } from '../entities/DishEntity'
import { MediaEntity } from '../entities/MediaEntity'
import { IngredientEntity, RecipeEntity, StepEntity } from '../entities/RecipeEntity'
import { ApiError } from '../errors/api-error'
import { parseIngredient } from '../lib/ingredients'
import { fetchPage, FetchError } from '../lib/safe-fetch'
import { extractRecipe } from '../lib/recipe-import'
import { FieldReader, requireObject } from '../lib/validation'
import { LIMITS, type ImportedRecipe, type LineInput, type StepInput } from '../types'
import type { MediaService } from './media-service'

export const RECIPE_RELATIONS: FindOptionsRelations<RecipeEntity> = { ingredients: true, steps: true, media: true }

const isDefined = ([, value]: [string, unknown]) => value !== undefined

export class RecipeService {
  constructor(
    private readonly db: DataSource,
    private readonly media: MediaService,
  ) {}

  get(id: string): Promise<RecipeEntity> {
    return this.find(this.db.manager, id)
  }

  create(dishId: string, body: unknown): Promise<RecipeEntity> {
    return this.db.transaction(async (em) => {
      // Locked so two first recipes added at once can't both become the main one.
      const dish = await em.findOne(DishEntity, { where: { id: dishId }, lock: { mode: 'pessimistic_write' } })
      if (!dish) throw new ApiError('NOT_FOUND')
      return this.insert(em, dish, body)
    })
  }

  /** Adds a recipe to a dish inside the caller's transaction. The first one becomes the main recipe. */
  async insert(em: EntityManager, dish: DishEntity, body: unknown, prefix = ''): Promise<RecipeEntity> {
    const input = requireObject(body)
    const { fields, ingredients, steps } = this.read(input, true, prefix)
    if (input.media !== undefined && (!Array.isArray(input.media) || input.media.length > 50))
      throw new ApiError('VALIDATION_FAILED', [{ field: `${prefix}media`, message: 'Send a list of up to 50 media items.' }])

    const id = randomUUID()
    await em.insert(RecipeEntity, { ...fields, title: fields.title!, id, dishId: dish.id })
    await this.saveIngredients(em, id, ingredients ?? [])
    await this.saveSteps(em, id, steps ?? [])
    for (const item of (input.media as unknown[] | undefined) ?? []) await this.media.attach(em, { dishId: null, recipeId: id, stepId: null }, item, `${prefix}media.`)
    if (!dish.primaryRecipeId) await em.update(DishEntity, { id: dish.id }, { primaryRecipeId: id })
    return this.find(em, id)
  }

  /** Partial update. Sending ingredients or steps replaces the whole list; steps that are left out take their media with them. */
  async update(id: string, body: unknown): Promise<RecipeEntity> {
    const unused: MediaEntity[] = []
    const updated = await this.db.transaction(async (em) => {
      const before = await this.find(em, id)
      const { fields, ingredients, steps } = this.read(requireObject(body), false)
      if (Object.keys(fields).length) await em.update(RecipeEntity, { id }, fields)
      if (ingredients) {
        await em.delete(IngredientEntity, { recipeId: id })
        await this.saveIngredients(em, id, ingredients)
      }
      if (steps) {
        await em.delete(StepEntity, { recipeId: id })
        const kept = await this.saveSteps(em, id, steps, before.steps)
        unused.push(...(before.media ?? []).filter((m) => m.stepId && !kept.has(m.stepId)))
        if (unused.length) await em.delete(MediaEntity, { id: In(unused.map((m) => m.id)) })
      }
      return this.find(em, id)
    })
    await this.media.release(unused)
    return updated
  }

  /** Deletes the recipe. If it was the dish's main recipe, the oldest remaining one takes over. */
  async delete(id: string): Promise<void> {
    const recipe = await this.db.transaction(async (em) => {
      const found = await this.find(em, id)
      const dish = await em.findOne(DishEntity, { where: { id: found.dishId }, lock: { mode: 'pessimistic_write' } })
      await em.delete(RecipeEntity, { id })
      if (dish?.primaryRecipeId === id) {
        const next = await em.findOne(RecipeEntity, { where: { dishId: dish.id }, order: { createdAt: 'ASC', id: 'ASC' } })
        await em.update(DishEntity, { id: dish.id }, { primaryRecipeId: next?.id ?? null })
      }
      return found
    })
    await this.media.release(recipe.media ?? [])
  }

  /** Reads a recipe from a web page for review. Saves nothing. */
  async import(body: unknown): Promise<ImportedRecipe> {
    const read = new FieldReader(requireObject(body))
    const url = read.url('url')
    if (url === null || (url === undefined && !read.details.length)) read.fail('url', 'Enter the address of the recipe page.')
    const pasted = read.raw('html')
    if (pasted !== undefined && typeof pasted !== 'string') read.fail('html', 'The page source must be text.')
    read.done()

    let page = { html: (pasted as string | undefined)?.trim() ?? '', url: url! }
    if (!page.html) {
      try {
        page = await fetchPage(url!)
      } catch (error) {
        if (error instanceof FetchError) throw new ApiError('IMPORT_FAILED', undefined, error.message)
        throw error
      }
    }
    const result = extractRecipe(page.html, page.url)
    if (!result) throw new ApiError('IMPORT_FAILED', undefined, "That page doesn't contain a recipe in a format we can read. Add it by hand instead.")
    return result
  }

  /* ----- Internals ----- */

  private async find(em: EntityManager, id: string): Promise<RecipeEntity> {
    const found = await em.findOne(RecipeEntity, { where: { id }, relations: RECIPE_RELATIONS, relationLoadStrategy: 'query' })
    if (!found) throw new ApiError('NOT_FOUND')
    return found
  }

  private read(input: Record<string, unknown>, isCreate: boolean, prefix = '') {
    const read = new FieldReader(input, prefix)
    const all = {
      title: read.requiredText('title', LIMITS.name, isCreate, 'Give the recipe a title.'),
      summary: read.text('summary', LIMITS.summary),
      sourceUrl: read.url('sourceUrl'),
      sourceName: read.text('sourceName', LIMITS.sourceName),
      servings: read.count('servings', LIMITS.servings),
      prepMinutes: read.count('prepMinutes', LIMITS.minutes),
      cookMinutes: read.count('cookMinutes', LIMITS.minutes),
      totalMinutes: read.count('totalMinutes', LIMITS.minutes),
      rating: read.rating(),
      notes: read.notes('notes'),
    }
    const ingredients = read.lines('ingredients', LIMITS.line)
    const steps = read.lines('steps', LIMITS.stepText)
    read.done()
    return { fields: Object.fromEntries(Object.entries(all).filter(isDefined)) as Partial<typeof all>, ingredients, steps }
  }

  private async saveIngredients(em: EntityManager, recipeId: string, lines: LineInput[]) {
    if (!lines.length) return
    await em.insert(
      IngredientEntity,
      lines.map(({ section, text }, position) => ({ id: randomUUID(), recipeId, position, section: section ?? null, text, ...parseIngredient(text) })),
    )
  }

  /** Saves the steps in order and returns their ids. A step that was there before keeps its id, and with it its media. */
  private async saveSteps(em: EntityManager, recipeId: string, lines: StepInput[], before: StepEntity[] = []): Promise<Set<string>> {
    const left = new Map(before.map((s) => [s.id, s.text]))
    const take = (id: string | undefined) => (id && left.delete(id) ? id : undefined)
    const known = lines.map(({ id }) => take(id))
    // Without an id, the same words mean the same step.
    const ids = lines.map(({ text }, i) => known[i] ?? take([...left].find(([, old]) => old === text)?.[0]) ?? randomUUID())
    if (lines.length) await em.insert(StepEntity, lines.map(({ section, text }, position) => ({ id: ids[position], recipeId, position, section: section ?? null, text })))
    return new Set(ids)
  }
}
