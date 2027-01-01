import type { Readable } from 'node:stream'
import { config } from '../../config'
import type { MediaKind } from '../../types'
import { DamMediaStorage } from './dam'

/**
 * The boundary between this API and wherever images and videos are kept.
 *
 * A media row stores only a provider name plus a storageKey or a url. Everything that
 * depends on the actual backend goes through the MediaStorage registered under that name.
 * New uploads go to the digital asset management server (dam.ts). Rows saved with another
 * provider keep working.
 */
export interface StoredMediaRef {
  kind: MediaKind
  storageKey: string | null
  url: string | null
}

/** A file on its way in. */
export interface MediaUpload {
  fileName: string
  mimeType: string
  content: Readable
}

/** What a storage knows about a file it has just taken in. */
export interface StoredUpload {
  kind: MediaKind
  storageKey: string
  fileName: string
  mimeType: string
  size: number
}

export interface MediaStorage {
  /** Saved with every media row this storage owns. */
  readonly provider: string
  /** A message for the user when the reference can't be stored, or null when it's fine. */
  validate(ref: StoredMediaRef): string | null
  /** Address the client can load, or null when the client resolves storageKey itself. */
  resolveUrl(ref: StoredMediaRef): string | null
  /** Called after a media row is gone. Must tolerate a file that is already missing. */
  remove(ref: StoredMediaRef): Promise<void>
}

/** Images and videos that live on someone else's site. We hold a link, never the file. */
class ExternalMediaStorage implements MediaStorage {
  readonly provider = 'external'

  validate({ url }: StoredMediaRef) {
    try {
      if (url && /^https?:$/.test(new URL(url).protocol)) return null
    } catch {
      // Falls through to the message.
    }
    return 'Enter a full web address, like https://example.com/photo.jpg'
  }
  resolveUrl({ url }: StoredMediaRef) {
    return url
  }
  async remove() {}
}

/**
 * Uploads from before the asset management server was connected. The bytes are in the browser
 * that uploaded them; this API only remembers the key.
 */
class BrowserMediaStorage implements MediaStorage {
  readonly provider = 'browser'

  validate({ storageKey }: StoredMediaRef) {
    return storageKey ? null : 'The uploaded file has no storage key.'
  }
  resolveUrl() {
    return null
  }
  /** The browser deletes its own copy after the API call succeeds. */
  async remove() {}
}

export class MediaStorageRegistry {
  private readonly byProvider: Map<string, MediaStorage>

  constructor(
    /** Where new uploads go. */
    readonly uploads: DamMediaStorage,
    others: MediaStorage[],
  ) {
    this.byProvider = new Map([uploads, ...others].map((s) => [s.provider, s]))
  }
  get(provider: string): MediaStorage | undefined {
    return this.byProvider.get(provider)
  }
}

export const createMediaStorage = ({ url, catalog } = config.dam) =>
  new MediaStorageRegistry(new DamMediaStorage(url, catalog), [new ExternalMediaStorage(), new BrowserMediaStorage()])
