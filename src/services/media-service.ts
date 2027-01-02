import { randomUUID } from 'node:crypto'
import type { Readable } from 'node:stream'
import type { DataSource, EntityManager } from 'typeorm'
import { DishEntity } from '../entities/DishEntity'
import { MediaEntity } from '../entities/MediaEntity'
import { RecipeEntity, StepEntity } from '../entities/RecipeEntity'
import { TechniqueEntity, TechniqueStepEntity } from '../entities/TechniqueEntity'
import { ApiError } from '../errors/api-error'
import { fetchMedia, FetchError, type Download } from '../lib/safe-fetch'
import { FieldReader, isUuid, requireObject } from '../lib/validation'
import { LIMITS, type Bookmark } from '../types'
import type { MediaStorageRegistry, StoredMediaRef } from './media-storage'

type Owner = Pick<MediaEntity, 'dishId' | 'recipeId' | 'techniqueId' | 'stepId'>
/** To fill in with the one that applies. */
export const NO_OWNER: Owner = { dishId: null, recipeId: null, techniqueId: null, stepId: null }

export class MediaService {
  constructor(
    private readonly db: DataSource,
    private readonly storage: MediaStorageRegistry,
    private readonly download: (address: string) => Promise<Download> = fetchMedia,
  ) {}

  /** Attaches a stored file or a web address to a dish, a recipe, a technique or a step. */
  create(body: unknown): Promise<MediaEntity> {
    const input = requireObject(body)
    return this.db.transaction(async (em) => {
      return this.attach(em, await this.owner(em, input), input)
    })
  }

  /** Sends a file to the asset server and attaches it to a dish, a recipe, a technique or a step. */
  async upload(params: Record<string, unknown>, mimeType: string, content: Readable): Promise<MediaEntity> {
    const read = new FieldReader(params)
    const fileName = read.requiredText('fileName', 255, true, 'The file needs a name.')
    if (!/^(image|video)\/[\w.+-]+$/.test(mimeType)) read.fail('file', 'Only images and videos can be added.')
    read.done()
    const owner = await this.owner(this.db.manager, params)

    const { uploads } = this.storage
    const stored = await uploads.upload({ fileName: fileName!, mimeType, content })
    const id = randomUUID()
    try {
      await this.db.manager.insert(MediaEntity, { id, ...owner, ...stored, provider: uploads.provider })
      return await this.db.manager.findOneByOrFail(MediaEntity, { id })
    } catch (error) {
      // Don't leave an asset behind that nothing refers to, e.g. when the dish was deleted meanwhile.
      await this.release([{ provider: uploads.provider, storageKey: stored.storageKey, kind: stored.kind, url: null }])
      throw error
    }
  }

  /** Replaces a link to an image or video file elsewhere with our own copy on the asset server. */
  async copy(id: string): Promise<MediaEntity> {
    const media = await this.db.manager.findOneBy(MediaEntity, { id })
    if (!media) throw new ApiError('NOT_FOUND')
    const { uploads } = this.storage
    if (media.provider === uploads.provider) return media
    if (media.provider !== 'external' || !media.url) throw new ApiError('VALIDATION_FAILED', [{ field: 'id', message: 'Only linked images and videos can be copied.' }])

    let file: Download | undefined
    let failure: unknown
    try {
      file = await this.download(media.url)
      file.content.on('error', (error) => (failure = error))
      const stored = await uploads.upload(file)
      const { affected } = await this.db.manager.update(MediaEntity, { id, provider: 'external' }, { ...stored, provider: uploads.provider, url: null })
      if (!affected) {
        // Removed, or copied by another request, while this was downloading.
        await this.release([{ provider: uploads.provider, storageKey: stored.storageKey, kind: stored.kind, url: null }])
        const now = await this.db.manager.findOneBy(MediaEntity, { id })
        if (!now) throw new ApiError('NOT_FOUND')
        return now
      }
      return await this.db.manager.findOneByOrFail(MediaEntity, { id })
    } catch (error) {
      // When the download breaks off, the upload fails too; the download's error is the one that explains it.
      const cause = failure ?? error
      if (cause instanceof FetchError) throw new ApiError('IMPORT_FAILED', undefined, cause.message)
      throw cause
    } finally {
      file?.content.destroy()
    }
  }

  private async owner(em: EntityManager, { dishId, recipeId, techniqueId, stepId }: Record<string, unknown>): Promise<Owner> {
    if ([dishId, recipeId, techniqueId, stepId].filter((id) => id !== undefined).length !== 1)
      throw new ApiError('VALIDATION_FAILED', [{ field: 'dishId', message: 'Send either a dishId, a recipeId, a techniqueId or a stepId.' }])
    const id = dishId ?? recipeId ?? techniqueId ?? stepId
    if (isUuid(id)) {
      if (dishId !== undefined && (await em.existsBy(DishEntity, { id }))) return { ...NO_OWNER, dishId: id.toLowerCase() }
      if (recipeId !== undefined && (await em.existsBy(RecipeEntity, { id }))) return { ...NO_OWNER, recipeId: id.toLowerCase() }
      if (techniqueId !== undefined && (await em.existsBy(TechniqueEntity, { id }))) return { ...NO_OWNER, techniqueId: id.toLowerCase() }
      if (stepId !== undefined) {
        const step = await em.findOneBy(StepEntity, { id })
        if (step) return { ...NO_OWNER, recipeId: step.recipeId, stepId: step.id }
        const techniqueStep = await em.findOneBy(TechniqueStepEntity, { id })
        if (techniqueStep) return { ...NO_OWNER, techniqueId: techniqueStep.techniqueId, stepId: techniqueStep.id }
      }
    }
    throw new ApiError('NOT_FOUND')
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

  /** Replaces a video's bookmarks. */
  async update(id: string, body: unknown): Promise<MediaEntity> {
    const sent = requireObject(body).bookmarks
    const media = await this.db.manager.findOneBy(MediaEntity, { id })
    if (!media) throw new ApiError('NOT_FOUND')
    const fail = (message: string): never => {
      throw new ApiError('VALIDATION_FAILED', [{ field: 'bookmarks', message }])
    }
    if (media.kind !== 'video') fail('Only videos can have bookmarks.')
    if (!Array.isArray(sent) || sent.length > LIMITS.bookmarks) return fail(`Send a list of up to ${LIMITS.bookmarks} bookmarks.`)
    const bookmarks = sent.map((entry): Bookmark => {
      const { time, title } = (entry ?? {}) as Record<string, unknown>
      if (typeof time !== 'number' || !(time >= 0 && time <= 86_400)) return fail('Each bookmark needs a time in the video.')
      const text = typeof title === 'string' ? title.trim() : ''
      if (!text || text.length > LIMITS.bookmarkTitle) return fail(`Give each bookmark a title of up to ${LIMITS.bookmarkTitle} characters.`)
      return { time: Math.round(time * 10) / 10, title: text }
    })
    await this.db.manager.update(MediaEntity, { id }, { bookmarks: bookmarks.sort((a, b) => a.time - b.time) })
    return this.db.manager.findOneByOrFail(MediaEntity, { id })
  }

  async delete(id: string): Promise<void> {
    const media = await this.db.manager.findOneBy(MediaEntity, { id })
    if (!media) throw new ApiError('NOT_FOUND')
    await this.db.manager.delete(MediaEntity, { id })
    await this.release([media])
  }

  /** Tells each file's storage it is no longer needed. The rows are already gone, so a failure is only logged. */
  async release(media: (StoredMediaRef & { provider: string })[]): Promise<void> {
    await Promise.all(
      media.map((m) =>
        this.storage
          .get(m.provider)
          ?.remove(m)
          .catch((error: unknown) => console.warn(`[media] couldn't remove ${m.provider}/${m.storageKey}:`, error)),
      ),
    )
  }
}
