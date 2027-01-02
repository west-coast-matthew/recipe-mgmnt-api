import { randomUUID } from 'node:crypto'
import { In, IsNull, type DataSource, type EntityManager, type EntityTarget } from 'typeorm'
import { ApiError } from '../errors/api-error'
import { isUuid, requireObject } from '../lib/validation'
import type { ErrorCode, FieldError } from '../types'

/** Case-insensitive, accent-sensitive — the same comparison the UI uses. */
const sameText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0

interface Category {
  id: string
  name: string
  parentId: string | null
}

/** The id plus every descendant id of a category. */
export function subtree(categories: Pick<Category, 'id' | 'parentId'>[], rootId: string): Set<string> {
  const ids = new Set([rootId])
  for (let grew = true; grew; ) {
    grew = false
    for (const c of categories) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id)
        grew = true
      }
    }
  }
  return ids
}

interface CategoryKind<T> {
  entity: new () => T
  /** What to call one in messages: "cuisine". */
  noun: string
  nameLimit: number
  duplicate: ErrorCode
  /** What is filed under it, and the column that says where. */
  items: { entity: EntityTarget<{ id: string }>; column: string }
}

/** The rules for categories that nest through parentId: cuisines and technique topics. */
export abstract class CategoryService<T extends Category> {
  protected constructor(
    private readonly db: DataSource,
    private readonly kind: CategoryKind<T>,
  ) {}

  async list(): Promise<T[]> {
    return (await this.db.manager.find(this.target, { order: { createdAt: 'ASC', name: 'ASC' } as object })) as T[]
  }

  async get(id: string): Promise<T> {
    return (await this.find(this.db.manager, id)) as T
  }

  create(body: unknown): Promise<T> {
    return this.db.transaction(async (em) => {
      const { name, parentId } = await this.validate(em, requireObject(body), null)
      return (await em.save(em.create(this.target, { id: randomUUID(), name: name!, parentId }))) as T
    })
  }

  update(id: string, body: unknown): Promise<T> {
    return this.db.transaction(async (em) => {
      const current = await this.find(em, id)
      const { name, parentId } = await this.validate(em, requireObject(body), current)
      if (name !== undefined) current.name = name
      current.parentId = parentId
      return (await em.save(current)) as T
    })
  }

  /**
   * Deletes the category and its whole subtree. Items anywhere in the subtree move to
   * the deleted category's parent (or become unsorted if it was top-level).
   */
  protected remove(id: string): Promise<{ deletedIds: string[]; movedIds: string[]; movedTo: string | null }> {
    const { entity, column } = this.kind.items
    return this.db.transaction(async (em) => {
      const target = await this.find(em, id)
      const all = await em.find(this.target, { select: { id: true, parentId: true } })
      const deletedIds = [...subtree(all, id)]

      const moved = await em.find(entity, { select: { id: true }, where: { [column]: In(deletedIds) } })
      const movedIds = moved.map((d) => d.id)
      if (movedIds.length) await em.update(entity, { id: In(movedIds) }, { [column]: target.parentId })
      await em.delete(this.target, { id: In(deletedIds) })

      return { deletedIds, movedIds, movedTo: target.parentId }
    })
  }

  /* ----- Internals ----- */

  /** TypeORM's option types can't be worked out for a type parameter, so queries see the common columns. */
  private get target(): EntityTarget<Category> {
    return this.kind.entity
  }

  private async find(em: EntityManager, id: string): Promise<Category> {
    const found = await em.findOneBy(this.target, { id })
    if (!found) throw new ApiError('NOT_FOUND')
    return found
  }

  /** Applies the rules. Returns the trimmed name if sent, and the effective parentId. */
  private async validate(
    em: EntityManager,
    input: Record<string, unknown>,
    current: Category | null,
  ): Promise<{ name: string | undefined; parentId: string | null }> {
    const { noun, nameLimit, duplicate } = this.kind
    const details: FieldError[] = []
    let name: string | undefined
    let parentId: string | null = current?.parentId ?? null

    if (current === null || input.name !== undefined) {
      name = typeof input.name === 'string' ? input.name.trim() : ''
      if (!name) details.push({ field: 'name', message: `Give the ${noun} a name.` })
      else if (name.length > nameLimit) details.push({ field: 'name', message: `Keep the name under ${nameLimit} characters.` })
    }

    if (input.parentId !== undefined) {
      if (input.parentId === null) parentId = null
      else if (!isUuid(input.parentId)) details.push({ field: 'parentId', message: `The parent ${noun} no longer exists.` })
      else parentId = input.parentId.toLowerCase()
    }

    if (parentId !== null && !details.some((d) => d.field === 'parentId')) {
      const all = await em.find(this.target, { select: { id: true, parentId: true } })
      if (!all.some((c) => c.id === parentId)) {
        details.push({ field: 'parentId', message: `The parent ${noun} no longer exists.` })
      } else if (current && subtree(all, current.id).has(parentId)) {
        details.push({ field: 'parentId', message: `A ${noun} can't be moved inside itself.` })
      }
    }
    if (details.length) throw new ApiError('VALIDATION_FAILED', details)

    const finalName = name ?? current!.name
    const siblings = await em.find(this.target, { where: { parentId: parentId ?? IsNull() } })
    const clash = siblings.find((c) => c.id !== current?.id && sameText(c.name, finalName))
    if (clash) {
      const parent = parentId ? await em.findOneBy(this.target, { id: parentId }) : null
      throw new ApiError(duplicate, [{ field: 'name', message: `"${clash.name}" is already in ${parent ? parent.name : `your top-level ${noun}s`}.` }])
    }
    return { name, parentId }
  }
}
