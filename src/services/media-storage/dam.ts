import { randomUUID } from 'node:crypto'
import type { Readable } from 'node:stream'
import { ApiError } from '../../errors/api-error'
import type { MediaKind } from '../../types'
import type { MediaStorage, MediaUpload, StoredMediaRef, StoredUpload } from '.'

/** For everything except the upload itself, which takes as long as the file needs. */
const TIMEOUT_MS = 10_000

const KINDS: Record<string, MediaKind | undefined> = { IMAGE: 'image', VIDEO: 'video' }

/** The parts of the DAM's AssetInstanceDto used here. */
interface Asset {
  id: string
  originalFilename: string
  mediaType: string
  mimeType: string
  fileSize: number
}

const invalidFile = (message: string) => new ApiError('VALIDATION_FAILED', [{ field: 'file', message }])

/**
 * Uploads kept by the digital asset management server (dam-api). A media row's storageKey is
 * the asset id. Clients load files straight from the DAM; only uploads and deletes pass
 * through here, because the DAM doesn't accept cross-origin requests from browsers.
 */
export class DamMediaStorage implements MediaStorage {
  readonly provider = 'dam'
  private catalogId: Promise<string> | undefined

  constructor(
    private readonly baseUrl: string,
    /**
     * The catalog for new assets, created on the first upload if it's missing. They all land in
     * its default category: nobody browses them in the DAM, this API keeps track of what's what.
     */
    private readonly catalogName: string,
  ) {}

  /** Deleting a row deletes its asset, so a client may not point a row at an asset it didn't upload. */
  validate() {
    return 'Upload the file through /api/media/uploads instead.'
  }

  resolveUrl({ storageKey }: StoredMediaRef) {
    return storageKey && `${this.baseUrl}/assets/${encodeURIComponent(storageKey)}/file`
  }

  async upload({ fileName, mimeType, content }: MediaUpload): Promise<StoredUpload> {
    const catalogId = await this.catalog()
    const boundary = `recipe-mgmnt-${randomUUID()}`
    const res = await this.call('/assets', {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body: ReadableStream.from(multipart(boundary, { catalogId }, fileName, mimeType, content)),
      duplex: 'half',
    })
    if (res.status === 400 || res.status === 413 || res.status === 415) throw invalidFile(await errorMessage(res))
    if (res.status === 404) this.catalogId = undefined // The catalog was deleted; look again next time.
    const asset = await this.json<Asset>(res)

    const kind = KINDS[asset.mediaType]
    if (!kind) {
      await this.remove({ storageKey: asset.id })
      throw invalidFile('Only images and videos can be added.')
    }
    return { kind, storageKey: asset.id, fileName: asset.originalFilename, mimeType: asset.mimeType, size: asset.fileSize }
  }

  async remove({ storageKey }: Pick<StoredMediaRef, 'storageKey'>): Promise<void> {
    if (!storageKey) return
    const res = await this.call(`/assets/${encodeURIComponent(storageKey)}`, { method: 'DELETE', signal: AbortSignal.timeout(TIMEOUT_MS) })
    await res.body?.cancel()
    if (!res.ok && res.status !== 404) throw new Error(`The DAM answered ${res.status}`)
  }

  /** The id of our catalog, looked up once. Uploads that start together share the lookup. */
  private catalog(): Promise<string> {
    this.catalogId ??= this.findOrCreateCatalog().catch((error: unknown) => {
      this.catalogId = undefined
      throw error
    })
    return this.catalogId
  }

  private async findOrCreateCatalog(): Promise<string> {
    const found = await this.findCatalog()
    if (found) return found

    const workspaces = await this.json<{ id: string }[]>(await this.call('/workspaces', { signal: AbortSignal.timeout(TIMEOUT_MS) }))
    if (workspaces.length !== 1) {
      console.error(`[dam] no catalog named "${this.catalogName}", and ${workspaces.length} workspaces to create it in. Create it in the DAM.`)
      throw new ApiError('INTERNAL_ERROR', undefined, `Uploads aren't set up: the media server has no "${this.catalogName}" catalog.`)
    }
    const res = await this.call('/catalogs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: workspaces[0].id, name: this.catalogName, description: 'Images and videos uploaded to the recipe organizer' }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    // 409: someone else created it since we looked.
    const id = res.status === 409 ? await this.findCatalog() : (await this.json<{ id: string }>(res)).id
    if (!id) throw unavailable()
    console.info(`[dam] using new catalog "${this.catalogName}" (${id})`)
    return id
  }

  /** Catalog names are unique in the DAM, ignoring case. */
  private async findCatalog(): Promise<string | undefined> {
    const catalogs = await this.json<{ id: string; name: string }[]>(await this.call('/catalogs', { signal: AbortSignal.timeout(TIMEOUT_MS) }))
    return catalogs.find((c) => c.name.toLowerCase() === this.catalogName.toLowerCase())?.id
  }

  private async call(path: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(this.baseUrl + path, init)
    } catch (error) {
      console.error(`[dam] ${init.method ?? 'GET'} ${this.baseUrl}${path} failed:`, error)
      throw unavailable()
    }
  }

  private async json<T>(res: Response): Promise<T> {
    if (res.ok) {
      try {
        return (await res.json()) as T
      } catch {
        // Not the DAM's answer, such as a proxy's page. Falls through.
      }
    }
    console.error(`[dam] unexpected answer ${res.status} from ${res.url}`)
    throw unavailable()
  }
}

const unavailable = () => new ApiError('SERVICE_UNAVAILABLE', undefined, "The media server isn't available right now. Try again in a moment.")

/** The DAM's own explanation (ErrorResponseVO), such as an unsupported file type. */
async function errorMessage(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { message?: unknown } | null
  if (typeof body?.message === 'string') return body.message
  return res.status === 413 ? 'This file is too large for the media server.' : "The media server didn't accept this file."
}

/** The body of POST /assets, streamed so that a large video never sits in memory. */
async function* multipart(boundary: string, asset: object, fileName: string, mimeType: string, content: Readable) {
  const name = fileName.replace(/["\r\n]/g, (c) => encodeURIComponent(c))
  yield Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="asset"\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(asset)}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
  )
  // Keep the client's connection open if the DAM gives up early: the client still needs an answer.
  yield* content.iterator({ destroyOnReturn: false })
  yield Buffer.from(`\r\n--${boundary}--\r\n`)
}
