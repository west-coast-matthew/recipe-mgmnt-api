import { randomUUID } from 'node:crypto'
import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import { CuisineEntity } from '../entities/CuisineEntity'
import { DishEntity } from '../entities/DishEntity'
import { ApiError } from '../errors/api-error'
import { isUuid, requireObject } from '../lib/validation'
import { LIMITS, type DeleteCuisineResult, type FieldError } from '../types'

/** Case-insensitive, accent-sensitive — the same comparison the UI uses. */
const sameText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0

/** The id plus every descendant id of a cuisine. */
export function subtree(cuisines: Pick<CuisineEntity, 'id' | 'parentId'>[], rootId: string): Set<string> {
  const ids = new Set([rootId])
  for (let grew = true; grew; ) {
    grew = false
    for (const c of cuisines) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id)
        grew = true
      }
    }
  }
  return ids
}

export class CuisineService {
  constructor(private readonly db: DataSource) {}

  list(): Promise<CuisineEntity[]> {
    return this.db.getRepository(CuisineEntity).find({ order: { createdAt: 'ASC', name: 'ASC' } })
  }

  get(id: string): Promise<CuisineEntity> {
    return this.find(this.db.manager, id)
  }

  create(body: unknown): Promise<CuisineEntity> {
    return this.db.transaction(async (em) => {
      const input = requireObject(body)
      const { name, parentId } = await this.validate(em, input, null)
      const cuisine = em.create(CuisineEntity, { id: randomUUID(), name: name!, parentId })
      return em.save(cuisine)
    })
  }

  update(id: string, body: unknown): Promise<CuisineEntity> {
    return this.db.transaction(async (em) => {
      const current = await this.find(em, id)
      const input = requireObject(body)
      const { name, parentId } = await this.validate(em, input, current)
      if (name !== undefined) current.name = name
      current.parentId = parentId
      return em.save(current)
    })
  }

  /**
   * Deletes the cuisine and its whole subtree. Dishes anywhere in the subtree move to
   * the deleted cuisine's parent (or become unsorted if it was top-level).
   */
  delete(id: string): Promise<DeleteCuisineResult> {
    return this.db.transaction(async (em) => {
      const target = await this.find(em, id)
      const all = await em.find(CuisineEntity, { select: { id: true, parentId: true } })
      const doomed = [...subtree(all, id)]

      const moved = await em.find(DishEntity, { select: { id: true }, where: { cuisineId: In(doomed) } })
      const movedDishIds = moved.map((d) => d.id)
      if (movedDishIds.length) {
        await em.update(DishEntity, { id: In(movedDishIds) }, { cuisineId: target.parentId })
      }
      await em.delete(CuisineEntity, { id: In(doomed) })

      return { id, deletedCuisineIds: doomed, movedDishIds, movedTo: target.parentId }
    })
  }

  /* ----- Internals ----- */

  private async find(em: EntityManager, id: string): Promise<CuisineEntity> {
    const found = await em.findOneBy(CuisineEntity, { id })
    if (!found) throw new ApiError('NOT_FOUND')
    return found
  }

  /** Applies the rules. Returns the trimmed name if sent, and the effective parentId. */
  private async validate(
    em: EntityManager,
    input: Record<string, unknown>,
    current: CuisineEntity | null,
  ): Promise<{ name: string | undefined; parentId: string | null }> {
    const details: FieldError[] = []
    const isCreate = current === null
    let name: string | undefined
    let parentId: string | null = current?.parentId ?? null

    if (isCreate || input.name !== undefined) {
      if (input.name !== undefined && typeof input.name !== 'string') {
        details.push({ field: 'name', message: 'Give the cuisine a name.' })
      } else {
        name = (input.name as string | undefined)?.trim() ?? ''
        if (!name) details.push({ field: 'name', message: 'Give the cuisine a name.' })
        else if (name.length > LIMITS.cuisineName)
          details.push({ field: 'name', message: `Keep the name under ${LIMITS.cuisineName} characters.` })
      }
    }

    if (input.parentId !== undefined) {
      if (input.parentId === null) parentId = null
      else if (!isUuid(input.parentId)) details.push({ field: 'parentId', message: 'The parent cuisine no longer exists.' })
      else parentId = input.parentId.toLowerCase()
    }

    if (parentId !== null && !details.some((d) => d.field === 'parentId')) {
      const all = await em.find(CuisineEntity, { select: { id: true, parentId: true } })
      if (!all.some((c) => c.id === parentId)) {
        details.push({ field: 'parentId', message: 'The parent cuisine no longer exists.' })
      } else if (current && subtree(all, current.id).has(parentId)) {
        details.push({ field: 'parentId', message: "A cuisine can't be moved inside itself." })
      }
    }
    if (details.length) throw new ApiError('VALIDATION_FAILED', details)

    const finalName = name ?? current!.name
    const siblings = await em.find(CuisineEntity, { where: { parentId: parentId ?? IsNull() } })
    const clash = siblings.find((c) => c.id !== current?.id && sameText(c.name, finalName))
    if (clash) {
      const parent = parentId ? await em.findOneBy(CuisineEntity, { id: parentId }) : null
      throw new ApiError('DUPLICATE_CUISINE', [
        { field: 'name', message: `"${clash.name}" is already in ${parent ? parent.name : 'your top-level cuisines'}.` },
      ])
    }
    return { name, parentId }
  }
}
