import { randomUUID } from 'node:crypto'
import { In, type DataSource, type EntityManager } from 'typeorm'
import { IngredientEntity, RecipeEntity } from '../entities/RecipeEntity'
import { ShoppingListEntity, ShoppingListItemEntity } from '../entities/ShoppingListEntity'
import { ApiError } from '../errors/api-error'
import { canonicalUnit } from '../lib/ingredients'
import { mergeNeeds, type Need } from '../lib/shopping'
import { FieldReader, isUuid, requireObject } from '../lib/validation'
import { LIMITS, type ShoppingList, type ShoppingListItem, type ShoppingListSummary } from '../types'

const itemToJson = ({ id, item, quantity, unit, checked, sources }: ShoppingListItemEntity): ShoppingListItem => ({ id, item, quantity, unit, checked: !!checked, sources })

function toJson(list: ShoppingListEntity): ShoppingList {
  const items = [...(list.items ?? [])].sort((a, b) => a.position - b.position).map(itemToJson)
  return {
    id: list.id,
    name: list.name,
    itemCount: items.length,
    checkedCount: items.filter((i) => i.checked).length,
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
    items,
  }
}

export class ShoppingListService {
  constructor(private readonly db: DataSource) {}

  async list(): Promise<ShoppingListSummary[]> {
    const rows = await this.db.manager.find(ShoppingListEntity, { relations: { items: true }, relationLoadStrategy: 'query', order: { createdAt: 'DESC' } })
    return rows.map((row) => {
      const { items: _, ...summary } = toJson(row)
      return summary
    })
  }

  get(id: string): Promise<ShoppingList> {
    return this.find(this.db.manager, id)
  }

  /** Makes a list from recipes, each scaled to the servings asked for, with shared ingredients added up. */
  create(body: unknown): Promise<ShoppingList> {
    return this.db.transaction(async (em) => {
      const input = requireObject(body)
      const read = new FieldReader(input)
      const name = read.requiredText('name', LIMITS.name, true, 'Give the list a name.')
      const picks = this.readPicks(read)
      read.done()

      const id = randomUUID()
      const lines = mergeNeeds(await this.needs(em, picks))
      await em.insert(ShoppingListEntity, { id, name: name! })
      if (lines.length) await em.insert(ShoppingListItemEntity, lines.map((line, position) => ({ ...line, id: randomUUID(), listId: id, position })))
      return this.find(em, id)
    })
  }

  rename(id: string, body: unknown): Promise<ShoppingList> {
    return this.db.transaction(async (em) => {
      await this.find(em, id)
      const read = new FieldReader(requireObject(body))
      const name = read.requiredText('name', LIMITS.name, true, 'Give the list a name.')
      read.done()
      await em.update(ShoppingListEntity, { id }, { name })
      return this.find(em, id)
    })
  }

  async delete(id: string): Promise<void> {
    const { affected } = await this.db.manager.delete(ShoppingListEntity, { id })
    if (!affected) throw new ApiError('NOT_FOUND')
  }

  /** Adds a line by hand, at the end. */
  addItem(listId: string, body: unknown): Promise<ShoppingListItem> {
    return this.db.transaction(async (em) => {
      const list = await this.find(em, listId)
      const fields = this.readItem(requireObject(body), true)
      const last = await em.maximum(ShoppingListItemEntity, 'position', { listId: list.id })
      const id = randomUUID()
      await em.insert(ShoppingListItemEntity, { ...fields, item: fields.item!, id, listId, position: (last ?? -1) + 1, sources: [] })
      return itemToJson(await em.findOneByOrFail(ShoppingListItemEntity, { id }))
    })
  }

  updateItem(listId: string, id: string, body: unknown): Promise<ShoppingListItem> {
    return this.db.transaction(async (em) => {
      if (!(await em.existsBy(ShoppingListItemEntity, { id, listId }))) throw new ApiError('NOT_FOUND')
      const fields = this.readItem(requireObject(body), false)
      if (Object.keys(fields).length) await em.update(ShoppingListItemEntity, { id }, fields)
      return itemToJson(await em.findOneByOrFail(ShoppingListItemEntity, { id }))
    })
  }

  async deleteItem(listId: string, id: string): Promise<void> {
    const { affected } = await this.db.manager.delete(ShoppingListItemEntity, { id, listId })
    if (!affected) throw new ApiError('NOT_FOUND')
  }

  /* ----- Internals ----- */

  private async find(em: EntityManager, id: string): Promise<ShoppingList> {
    const found = await em.findOne(ShoppingListEntity, { where: { id }, relations: { items: true } })
    if (!found) throw new ApiError('NOT_FOUND')
    return toJson(found)
  }

  private readPicks(read: FieldReader): { recipeId: string; servings: number | null }[] {
    const sent = read.raw('recipes')
    if (sent === undefined) return []
    if (!Array.isArray(sent) || sent.length > LIMITS.shoppingRecipes) {
      read.fail('recipes', `Send a list of up to ${LIMITS.shoppingRecipes} recipes.`)
      return []
    }
    return sent.map((entry, i) => {
      const pick = new FieldReader(requireObject(entry), `recipes.${i}.`)
      const recipeId = pick.raw('recipeId')
      const servings = pick.count('servings', LIMITS.servings) ?? null
      if (!isUuid(recipeId)) pick.fail('recipeId', 'One of the recipes no longer exists.')
      read.details.push(...pick.details)
      return { recipeId: String(recipeId).toLowerCase(), servings }
    })
  }

  private async needs(em: EntityManager, picks: { recipeId: string; servings: number | null }[]): Promise<Need[]> {
    if (!picks.length) return []
    const ids = [...new Set(picks.map((p) => p.recipeId))]
    const recipes = new Map((await em.find(RecipeEntity, { where: { id: In(ids) }, relations: { dish: true } })).map((r) => [r.id, r]))
    if (recipes.size !== ids.length)
      throw new ApiError('VALIDATION_FAILED', [{ field: 'recipes', message: 'One of the recipes no longer exists. Remove it and try again.' }])
    const ingredients = await em.find(IngredientEntity, { where: { recipeId: In(ids) }, order: { position: 'ASC' } })

    return picks.flatMap(({ recipeId, servings }) => {
      const recipe = recipes.get(recipeId)!
      // Without the recipe's own servings there is nothing to scale from.
      const factor = servings && recipe.servings ? servings / recipe.servings : 1
      return ingredients
        .filter((i) => i.recipeId === recipeId)
        .map((i) => {
          // Buy enough for the upper end of a range.
          const amount = i.quantityMax ?? i.quantity
          return { item: i.item, unit: i.unit, quantity: amount === null ? null : amount * factor, source: recipe.title }
        })
    })
  }

  private readItem(input: Record<string, unknown>, isCreate: boolean) {
    const read = new FieldReader(input)
    const unit = read.text('unit', 20)
    const all = {
      item: read.requiredText('item', LIMITS.line, isCreate, 'What do you need to buy?'),
      quantity: read.quantity('quantity'),
      unit: unit && canonicalUnit(unit),
      checked: input.checked as boolean | undefined,
    }
    if (all.checked !== undefined && typeof all.checked !== 'boolean') read.fail('checked', 'Send true or false.')
    read.done()
    return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Partial<typeof all>
  }
}
