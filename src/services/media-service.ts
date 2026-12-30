import { randomUUID } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import { DishEntity } from '../entities/DishEntity'
import { MediaEntity } from '../entities/MediaEntity'
import { RecipeEntity } from '../entities/RecipeEntity'
import { ApiError } from '../errors/api-error'
import { FieldReader, isUuid, requireObject } from '../lib/validation'
import { LIMITS } from '../types'
import type { MediaStorageRegistry } from './media-storage'

type Owner = { dishId: string; recipeId: null } | { dishId: null; recipeId: string }

export class MediaService {
  constructor(
    private readonly db: DataSource,
    private readonly storage: MediaStorageRegistry,
  ) {}

  /** Attaches a stored file or a web address to a dish or a recipe. */
  create(body: unknown): Promise<MediaEntity> {
    const input = requireObject(body)
    return this.db.transaction(async (em) => {
      const { dishId, recipeId } = input
      if ((dishId === undefined) === (recipeId === undefined))
        throw new ApiError('VALIDATION_FAILED', [{ field: 'dishId', message: 'Send either a dishId or a recipeId.' }])
      const id = dishId ?? recipeId
      const exists = isUuid(id) && (await (dishId !== undefined ? em.existsBy(DishEntity, { id }) : em.existsBy(RecipeEntity, { id })))
      if (!exists) throw new ApiError('NOT_FOUND')
      const owner: Owner = dishId !== undefined ? { dishId: id.toLowerCase(), recipeId: null } : { dishId: null, recipeId: id.toLowerCase() }
      return this.attach(em, owner, input)
    })
  }

  /** Validates and saves one media reference inside the caller's transaction. */
  async attach(em: EntityManager, owner: Owner, body: unknown, prefix = ''): Promise<MediaEntity> {
    const read = new FieldReader(requireObject(body), prefix)
    const kind = read.raw('kind')
    if (kind !== 'image' && kind !== 'video') read.fail('kind', 'Media must be an image or a video.')
    const ref = {
      kind: kind as MediaEntity['kind'],
      storageKey: read.text('storageKey', 255) ?? null,
      url: read.text('url', LIMITS.url) ?? null,
    }
    const provider = read.raw('provider')
    const storage = typeof provider === 'string' ? this.storage.get(provider) : undefined
    if (!storage) read.fail('provider', 'Unknown media storage.')
    else {
      const problem = storage.validate(ref)
      if (problem) read.fail('url', problem)
    }
    const size = read.raw('size')
    if (size !== undefined && size !== null && (!Number.isSafeInteger(size) || (size as number) < 0)) read.fail('size', 'The file size is not valid.')
    const fields = {
      caption: read.text('caption', LIMITS.caption) ?? null,
      fileName: read.text('fileName', 255) ?? null,
      mimeType: read.text('mimeType', 150) ?? null,
      size: (size as number | null | undefined) ?? null,
    }
    read.done()
    const id = randomUUID()
    await em.insert(MediaEntity, { id, ...owner, ...ref, provider: storage!.provider, ...fields })
    return em.findOneByOrFail(MediaEntity, { id })
  }

  async delete(id: string): Promise<void> {
    const media = await this.db.manager.findOneBy(MediaEntity, { id })
    if (!media) throw new ApiError('NOT_FOUND')
    await this.db.manager.delete(MediaEntity, { id })
    await this.release([media])
  }

  /** Tells each file's storage it is no longer needed. The rows are already gone, so a failure is only logged. */
  async release(media: MediaEntity[]): Promise<void> {
    for (const m of media) {
      await this.storage
        .get(m.provider)
        ?.remove(m)
        .catch((error: unknown) => console.warn(`[media] couldn't remove ${m.provider}/${m.storageKey}:`, error))
    }
  }
}
