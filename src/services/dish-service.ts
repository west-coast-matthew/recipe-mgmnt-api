import { randomUUID } from 'node:crypto'
import { Brackets, type DataSource, type EntityManager, In } from 'typeorm'
import { CuisineEntity } from '../entities/CuisineEntity'
import { DishEntity, DishTechniqueEntity, KeywordEntity } from '../entities/DishEntity'
import { MediaEntity } from '../entities/MediaEntity'
import { RecipeEntity } from '../entities/RecipeEntity'
import { TechniqueEntity } from '../entities/TechniqueEntity'
import { ApiError } from '../errors/api-error'
import { FieldReader, isUuid, requireObject } from '../lib/validation'
import { LIMITS } from '../types'
import { subtree } from './category-service'
import type { MediaService } from './media-service'
import { RECIPE_RELATIONS, type RecipeService } from './recipe-service'

const isDefined = ([, value]: [string, unknown]) => value !== undefined
/** Makes user text match literally inside LIKE. */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&')

export class DishService {
  constructor(
    private readonly db: DataSource,
    private readonly recipes: RecipeService,
    private readonly media: MediaService,
  ) {}

  /**
   * Every dish, newest first. With a query, only dishes matching all of its words. A word
   * may appear anywhere: name, description, keywords, cuisine (including the ethnicity a
   * region belongs to), or a recipe's title, source, summary or ingredients.
   */
  async list(query: unknown): Promise<DishEntity[]> {
    const words = typeof query === 'string' ? query.trim().split(/\s+/).filter(Boolean).slice(0, 10) : []
    let ids: string[] | undefined
    if (words.length) {
      const cuisines = await this.db.manager.find(CuisineEntity, { select: { id: true, name: true, parentId: true } })
      const qb = this.db.getRepository(DishEntity).createQueryBuilder('d').select('d.id', 'id')
      words.forEach((word, i) => {
        const p = `w${i}`
        const matching = cuisines.filter((c) => c.name.toLowerCase().includes(word.toLowerCase())).flatMap((c) => [...subtree(cuisines, c.id)])
        qb.andWhere(
          new Brackets((or) => {
            or.where(`d.name LIKE :${p}`, { [p]: `%${escapeLike(word)}%` })
              .orWhere(`d.description LIKE :${p}`)
              .orWhere(`EXISTS (SELECT 1 FROM dish_keywords k WHERE k.dishId = d.id AND k.keyword LIKE :${p})`)
              .orWhere(
                `EXISTS (SELECT 1 FROM recipes r WHERE r.dishId = d.id AND (r.title LIKE :${p} OR r.sourceName LIKE :${p} OR r.summary LIKE :${p}
                  OR EXISTS (SELECT 1 FROM recipe_ingredients i WHERE i.recipeId = r.id AND i.text LIKE :${p})))`,
              )
            if (matching.length) or.orWhere(`d.cuisineId IN (:...c${i})`, { [`c${i}`]: matching })
          }),
        )
      })
      ids = (await qb.getRawMany<{ id: string }>()).map((r) => r.id)
      if (!ids.length) return []
    }
    return this.db.getRepository(DishEntity).find({
      where: ids && { id: In(ids) },
      relations: { keywords: true, techniques: true, media: true, recipes: { media: true } },
      relationLoadStrategy: 'query',
      order: { createdAt: 'DESC', id: 'ASC' },
    })
  }

  get(id: string): Promise<DishEntity> {
    return this.find(this.db.manager, id)
  }

  create(body: unknown): Promise<DishEntity> {
    return this.db.transaction(async (em) => {
      const input = requireObject(body)
      const { fields, keywords, techniqueIds } = await this.read(em, input, true)
      const id = randomUUID()
      await em.insert(DishEntity, { ...fields, name: fields.name!, id })
      await this.saveKeywords(em, id, keywords ?? [])
      await this.saveTechniques(em, id, techniqueIds ?? [])
      if (input.recipe !== undefined) await this.recipes.insert(em, await em.findOneByOrFail(DishEntity, { id }), input.recipe, 'recipe.')
      return this.find(em, id)
    })
  }

  /** Partial update. Sending keywords or techniqueIds replaces them all. */
  update(id: string, body: unknown): Promise<DishEntity> {
    return this.db.transaction(async (em) => {
      if (!(await em.existsBy(DishEntity, { id }))) throw new ApiError('NOT_FOUND')
      const input = requireObject(body)
      const { fields, keywords, techniqueIds } = await this.read(em, input, false)
      const changes: Partial<DishEntity> = { ...fields }
      if (input.primaryRecipeId !== undefined) {
        const recipeId = input.primaryRecipeId
        if (!isUuid(recipeId) || !(await em.existsBy(RecipeEntity, { id: recipeId, dishId: id })))
          throw new ApiError('VALIDATION_FAILED', [{ field: 'primaryRecipeId', message: "That recipe isn't one of this dish's recipes." }])
        changes.primaryRecipeId = recipeId.toLowerCase()
      }
      if (input.coverMediaId !== undefined) {
        const mediaId = input.coverMediaId
        if (mediaId !== null && (!isUuid(mediaId) || !(await em.existsBy(MediaEntity, { id: mediaId, dishId: id, kind: 'image' }))))
          throw new ApiError('VALIDATION_FAILED', [{ field: 'coverMediaId', message: "That isn't one of this dish's images." }])
        changes.coverMediaId = mediaId && mediaId.toLowerCase()
      }
      if (Object.keys(changes).length) await em.update(DishEntity, { id }, changes)
      if (keywords) {
        await em.delete(KeywordEntity, { dishId: id })
        await this.saveKeywords(em, id, keywords)
      }
      if (techniqueIds) {
        await em.delete(DishTechniqueEntity, { dishId: id })
        await this.saveTechniques(em, id, techniqueIds)
      }
      return this.find(em, id)
    })
  }

  /** Deletes the dish with all its recipes, media and planned meals. */
  async delete(id: string): Promise<void> {
    const dish = await this.db.transaction(async (em) => {
      const found = await this.find(em, id)
      await em.delete(DishEntity, { id })
      return found
    })
    await this.media.release([...(dish.media ?? []), ...(dish.recipes ?? []).flatMap((r) => r.media ?? [])])
  }

  /* ----- Internals ----- */

  private async find(em: EntityManager, id: string): Promise<DishEntity> {
    const found = await em.findOne(DishEntity, {
      where: { id },
      relations: { keywords: true, techniques: true, media: true, recipes: RECIPE_RELATIONS },
      relationLoadStrategy: 'query',
    })
    if (!found) throw new ApiError('NOT_FOUND')
    return found
  }

  private async read(em: EntityManager, input: Record<string, unknown>, isCreate: boolean) {
    const read = new FieldReader(input)
    const all = {
      name: read.requiredText('name', LIMITS.name, isCreate, 'Give the dish a name.'),
      description: read.text('description', LIMITS.summary),
      notes: read.notes('notes'),
      rating: read.rating(),
      cuisineId: undefined as string | null | undefined,
    }
    const cuisineId = read.raw('cuisineId')
    if (cuisineId === null) all.cuisineId = null
    else if (cuisineId !== undefined) {
      if (isUuid(cuisineId) && (await em.existsBy(CuisineEntity, { id: cuisineId }))) all.cuisineId = cuisineId.toLowerCase()
      else read.fail('cuisineId', 'That cuisine no longer exists. Pick another.')
    }

    let techniqueIds: string[] | undefined
    const sentIds = read.raw('techniqueIds')
    if (sentIds !== undefined) {
      if (!Array.isArray(sentIds) || !sentIds.every(isUuid)) read.fail('techniqueIds', 'Send the techniques as a list of ids.')
      else {
        techniqueIds = [...new Set(sentIds.map((t) => t.toLowerCase()))]
        if ((await em.countBy(TechniqueEntity, { id: In(techniqueIds) })) < techniqueIds.length)
          read.fail('techniqueIds', 'One of those techniques no longer exists. Remove it and try again.')
      }
    }

    let keywords: string[] | undefined
    const sent = read.raw('keywords')
    if (sent !== undefined) {
      if (!Array.isArray(sent) || !sent.every((k) => typeof k === 'string')) read.fail('keywords', 'Send keywords as a list of words.')
      else {
        const clean = new Map<string, string>()
        for (const k of sent) {
          const word = k.trim().replace(/\s+/g, ' ').toLowerCase()
          // Keyed without accents and trailing case differences, the way the database compares them.
          if (word) clean.set(word.normalize('NFD').replace(/\p{M}/gu, ''), word)
        }
        keywords = [...clean.values()]
        if (keywords.length > LIMITS.keywords) read.fail('keywords', `Use at most ${LIMITS.keywords} keywords.`)
        if (keywords.some((k) => k.length > LIMITS.keyword)) read.fail('keywords', `Keep each keyword under ${LIMITS.keyword} characters.`)
      }
    }
    read.done()
    return { fields: Object.fromEntries(Object.entries(all).filter(isDefined)) as Partial<typeof all>, keywords, techniqueIds }
  }

  private async saveKeywords(em: EntityManager, dishId: string, keywords: string[]) {
    if (keywords.length) await em.insert(KeywordEntity, keywords.map((keyword) => ({ dishId, keyword })))
  }

  private async saveTechniques(em: EntityManager, dishId: string, techniqueIds: string[]) {
    if (techniqueIds.length) await em.insert(DishTechniqueEntity, techniqueIds.map((techniqueId) => ({ dishId, techniqueId })))
  }
}
