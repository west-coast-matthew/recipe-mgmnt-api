import { randomUUID } from 'node:crypto'
import { In, type DataSource, type EntityManager } from 'typeorm'
import { MediaEntity } from '../entities/MediaEntity'
import { TechniqueEntity, TechniqueStepEntity, TechniqueTopicEntity } from '../entities/TechniqueEntity'
import { ApiError } from '../errors/api-error'
import { stepIds } from '../lib/step-ids'
import { FieldReader, isUuid, requireObject } from '../lib/validation'
import { LIMITS, type StepInput } from '../types'
import type { MediaService } from './media-service'

const isDefined = ([, value]: [string, unknown]) => value !== undefined

export class TechniqueService {
  constructor(
    private readonly db: DataSource,
    private readonly media: MediaService,
  ) {}

  /** Every technique by name, with what a card shows: no steps, and only links to its dishes. */
  list(): Promise<TechniqueEntity[]> {
    return this.db.manager.find(TechniqueEntity, {
      relations: { media: true, dishes: true },
      relationLoadStrategy: 'query',
      order: { name: 'ASC', id: 'ASC' },
    })
  }

  get(id: string): Promise<TechniqueEntity> {
    return this.find(this.db.manager, id)
  }

  create(body: unknown): Promise<TechniqueEntity> {
    return this.db.transaction(async (em) => {
      const { fields, steps } = await this.read(em, requireObject(body), true)
      const id = randomUUID()
      await em.insert(TechniqueEntity, { ...fields, name: fields.name!, id })
      await this.saveSteps(em, id, steps ?? [])
      return this.find(em, id)
    })
  }

  /** Partial update. Sending steps replaces the whole list; those left out take their media with them. */
  async update(id: string, body: unknown): Promise<TechniqueEntity> {
    const unused: MediaEntity[] = []
    const updated = await this.db.transaction(async (em) => {
      const before = await this.find(em, id)
      const { fields, steps } = await this.read(em, requireObject(body), false)
      if (Object.keys(fields).length) await em.update(TechniqueEntity, { id }, fields)
      if (steps) {
        await em.delete(TechniqueStepEntity, { techniqueId: id })
        const kept = await this.saveSteps(em, id, steps, before.steps)
        unused.push(...(before.media ?? []).filter((m) => m.stepId && !kept.has(m.stepId)))
        if (unused.length) await em.delete(MediaEntity, { id: In(unused.map((m) => m.id)) })
      }
      return this.find(em, id)
    })
    await this.media.release(unused)
    return updated
  }

  /** Deletes the technique with its steps and media. Dishes that use it are kept, without the link. */
  async delete(id: string): Promise<void> {
    const technique = await this.db.transaction(async (em) => {
      const found = await this.find(em, id)
      await em.delete(TechniqueEntity, { id })
      return found
    })
    await this.media.release(technique.media ?? [])
  }

  /* ----- Internals ----- */

  private async find(em: EntityManager, id: string): Promise<TechniqueEntity> {
    const found = await em.findOne(TechniqueEntity, {
      where: { id },
      relations: { steps: true, media: true, dishes: { dish: { keywords: true, techniques: true, media: true, recipes: { media: true } } } },
      relationLoadStrategy: 'query',
    })
    if (!found) throw new ApiError('NOT_FOUND')
    return found
  }

  private async read(em: EntityManager, input: Record<string, unknown>, isCreate: boolean) {
    const read = new FieldReader(input)
    const all = {
      name: read.requiredText('name', LIMITS.name, isCreate, 'Give the technique a name.'),
      description: read.text('description', LIMITS.techniqueDescription),
      topicId: undefined as string | null | undefined,
    }
    const topicId = read.raw('topicId')
    if (topicId === null) all.topicId = null
    else if (topicId !== undefined) {
      if (isUuid(topicId) && (await em.existsBy(TechniqueTopicEntity, { id: topicId }))) all.topicId = topicId.toLowerCase()
      else read.fail('topicId', 'That topic no longer exists. Pick another.')
    }
    const steps = read.lines('steps', LIMITS.stepText)
    read.done()
    return { fields: Object.fromEntries(Object.entries(all).filter(isDefined)) as Partial<typeof all>, steps }
  }

  /** Saves the steps in order and returns their ids. */
  private async saveSteps(em: EntityManager, techniqueId: string, lines: StepInput[], before: TechniqueStepEntity[] = []): Promise<Set<string>> {
    const ids = stepIds(lines, before)
    if (lines.length)
      await em.insert(TechniqueStepEntity, lines.map(({ section, text }, position) => ({ id: ids[position], techniqueId, position, section: section ?? null, text })))
    return new Set(ids)
  }
}
