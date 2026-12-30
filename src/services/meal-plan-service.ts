import { randomUUID } from 'node:crypto'
import { Between, type DataSource, type EntityManager } from 'typeorm'
import { MealPlanEntryEntity } from '../entities/MealPlanEntryEntity'
import { RecipeEntity } from '../entities/RecipeEntity'
import { ApiError } from '../errors/api-error'
import { FieldReader, isDate, isUuid, requireObject } from '../lib/validation'
import { LIMITS, MEAL_SLOTS, type MealPlanEntry, type MealSlot } from '../types'

const toJson = (e: MealPlanEntryEntity): MealPlanEntry => ({
  id: e.id,
  date: e.date,
  slot: e.slot,
  recipeId: e.recipeId,
  recipeTitle: e.recipe!.title,
  dishId: e.recipe!.dishId,
  dishName: e.recipe!.dish!.name,
  servings: e.servings,
  note: e.note,
})

export class MealPlanService {
  constructor(private readonly db: DataSource) {}

  /** Meals from one day to another, both included. */
  async list(from: unknown, to: unknown): Promise<MealPlanEntry[]> {
    if (!isDate(from) || !isDate(to))
      throw new ApiError('VALIDATION_FAILED', [{ field: 'from', message: 'Send from and to as YYYY-MM-DD.' }])
    const rows = await this.db.manager.find(MealPlanEntryEntity, {
      where: { date: Between(from, to) },
      relations: { recipe: { dish: true } },
      order: { date: 'ASC', createdAt: 'ASC' },
    })
    return rows.map(toJson)
  }

  create(body: unknown): Promise<MealPlanEntry> {
    return this.db.transaction(async (em) => {
      const fields = await this.read(em, requireObject(body), true)
      const id = randomUUID()
      await em.insert(MealPlanEntryEntity, { ...fields, id })
      return this.find(em, id)
    })
  }

  update(id: string, body: unknown): Promise<MealPlanEntry> {
    return this.db.transaction(async (em) => {
      await this.find(em, id)
      const fields = await this.read(em, requireObject(body), false)
      if (Object.keys(fields).length) await em.update(MealPlanEntryEntity, { id }, fields)
      return this.find(em, id)
    })
  }

  async delete(id: string): Promise<void> {
    const { affected } = await this.db.manager.delete(MealPlanEntryEntity, { id })
    if (!affected) throw new ApiError('NOT_FOUND')
  }

  private async find(em: EntityManager, id: string): Promise<MealPlanEntry> {
    const found = await em.findOne(MealPlanEntryEntity, { where: { id }, relations: { recipe: { dish: true } } })
    if (!found) throw new ApiError('NOT_FOUND')
    return toJson(found)
  }

  private async read(em: EntityManager, input: Record<string, unknown>, isCreate: boolean) {
    const read = new FieldReader(input)
    const fields: Partial<MealPlanEntryEntity> = {}
    const { date, slot, recipeId } = input
    if (isCreate || date !== undefined) {
      if (isDate(date)) fields.date = date
      else read.fail('date', 'Pick a day.')
    }
    if (isCreate || slot !== undefined) {
      if (MEAL_SLOTS.includes(slot as MealSlot)) fields.slot = slot as MealSlot
      else read.fail('slot', `Pick a meal: ${MEAL_SLOTS.join(', ')}.`)
    }
    if (isCreate || recipeId !== undefined) {
      if (isUuid(recipeId) && (await em.existsBy(RecipeEntity, { id: recipeId }))) fields.recipeId = recipeId.toLowerCase()
      else read.fail('recipeId', 'That recipe no longer exists. Pick another.')
    }
    const servings = read.count('servings', LIMITS.servings)
    const note = read.text('note', LIMITS.caption)
    if (servings !== undefined) fields.servings = servings
    if (note !== undefined) fields.note = note
    read.done()
    return fields
  }
}
