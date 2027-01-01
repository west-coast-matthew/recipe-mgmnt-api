import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { Readable } from 'node:stream'
import { promisify } from 'node:util'
import zlib from 'node:zlib'

/**
 * Downloads web pages and media files on the user's behalf. The address comes from a request, so this
 * must not become a way to reach the machine's own network: private, loopback and
 * link-local addresses are refused at connection time (after DNS, on every redirect).
 */
const TIMEOUT_MS = 15_000
const MAX_BYTES = 8 * 1024 * 1024
const MAX_REDIRECTS = 5

export class FetchError extends Error {}
class RefusedError extends FetchError {}

const blocked = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const)
  blocked.addSubnet(net, bits, 'ipv6')

export function isPublicAddress(address: string): boolean {
  const version = isIP(address)
  if (!version) return false
  // IPv4-mapped IPv6 (::ffff:127.0.0.1) is matched against the IPv4 rules by BlockList.
  return !blocked.check(address, version === 6 ? 'ipv6' : 'ipv4')
}

const PRIVATE = "That address is on a private network, so it can't be imported."

const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, found) => {
    if (error) return callback(error, '', 0)
    const addresses = found as unknown as LookupAddress[]
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) return callback(new FetchError(PRIVATE), '', 0)
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses)
    callback(null, addresses[0].address, addresses[0].family)
  })
}

interface RawResponse {
  headers: http.IncomingHttpHeaders
  body: Buffer
}

function request(url: URL, headers: http.OutgoingHttpHeaders, signal: AbortSignal): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http
    client
      .get(url, { signal, lookup: publicLookup, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RecipeOrganizer/1.0)', 'Accept-Language': 'en', ...headers } }, resolve)
      .on('error', reject)
  })
}

/** Follows redirects, checking every hop, to a successful answer whose body is still to be read. */
async function open(address: string, headers: http.OutgoingHttpHeaders, signal: AbortSignal): Promise<{ res: http.IncomingMessage; url: URL }> {
  let url = new URL(address)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchError('Only web addresses can be imported.')
    // DNS is skipped for a literal IP, so check it here.
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host) && !isPublicAddress(host)) throw new FetchError(PRIVATE)

    const res = await request(url, headers, signal)
    const status = res.statusCode ?? 0
    if (status >= 200 && status < 300) return { res, url }
    res.destroy()
    if (status >= 300 && status < 400 && res.headers.location) url = new URL(res.headers.location, url)
    else if (status === 401 || status === 403 || status === 429) throw new RefusedError(`The site refused the request (${status}).`)
    else throw new FetchError(`The site answered with an error (${status}).`)
  }
  throw new FetchError('The page redirects too many times.')
}

/** Anything that went wrong, as a FetchError with a message for the user. */
function explain(error: unknown, signal: AbortSignal): FetchError {
  if (error instanceof FetchError) return error
  return new FetchError(signal.aborted ? 'The site took too long to answer.' : "Couldn't reach that site. Check the address.")
}

async function decode({ headers, body }: RawResponse): Promise<string> {
  const limit = { maxOutputLength: MAX_BYTES * 2 }
  const encoding = headers['content-encoding']?.toLowerCase()
  const bytes =
    encoding === 'gzip' || encoding === 'x-gzip' ? await promisify<Buffer, zlib.ZlibOptions, Buffer>(zlib.gunzip)(body, limit)
    : encoding === 'br' ? await promisify<Buffer, zlib.BrotliOptions, Buffer>(zlib.brotliDecompress)(body, limit)
    : encoding === 'deflate' ? await promisify<Buffer, zlib.ZlibOptions, Buffer>(zlib.inflate)(body, limit)
    : body
  const charset = /charset=["']?([\w-]+)/i.exec(headers['content-type'] ?? '')?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 2048).toString('latin1'))?.[1]
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes)
  } catch {
    return bytes.toString('utf8')
  }
}

/** The page's HTML and the address it was finally served from. Throws FetchError with a message for the user. */
export async function fetchPage(address: string): Promise<{ html: string; url: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    const { res, url } = await open(address, { Accept: 'text/html,application/xhtml+xml', 'Accept-Encoding': 'gzip, deflate, br' }, signal)
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of res as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > MAX_BYTES) throw new FetchError('That page is too large to import.')
      chunks.push(chunk)
    }
    return { html: await decode({ headers: res.headers, body: Buffer.concat(chunks) }), url: url.href }
  } catch (error) {
    if (error instanceof RefusedError) throw new FetchError(`${error.message} Paste the page source instead.`)
    throw explain(error, signal)
  }
}

const MEDIA_TIMEOUT_MS = 10 * 60_000
const MAX_MEDIA_BYTES = 1024 * 1024 * 1024

/** Files worth keeping, with the extension the asset server knows them by. No SVG: it can carry scripts. */
const MEDIA_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif',
  'video/mp4': 'mp4', 'video/x-m4v': 'm4v', 'video/quicktime': 'mov', 'video/webm': 'webm',
}

export interface Download {
  fileName: string
  mimeType: string
  /** Fails with a FetchError when the site stops sending or the file turns out too large. */
  content: Readable
}

/** Starts downloading an image or video file. Same protections and errors as fetchPage. The caller must consume or destroy the content. */
export async function fetchMedia(address: string): Promise<Download> {
  const abort = new AbortController()
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(MEDIA_TIMEOUT_MS)])
  const slow = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    const { res, url } = await open(address, { Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8,video/*;q=0.8', 'Accept-Encoding': 'identity' }, signal)
    const mimeType = (res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
    const extension = MEDIA_TYPES[mimeType]
    if (!extension || Number(res.headers['content-length'] ?? 0) > MAX_MEDIA_BYTES) {
      res.destroy()
      throw new FetchError(extension ? 'That file is too large to save.' : "That address isn't an image or video file.")
    }
    res.setTimeout(TIMEOUT_MS, () => res.destroy(new FetchError('The site stopped sending the file.')))
    return { fileName: fileName(url, extension), mimeType, content: Readable.from(limited(res, signal)) }
  } catch (error) {
    throw explain(error, signal)
  } finally {
    clearTimeout(slow)
  }
}

async function* limited(res: http.IncomingMessage, signal: AbortSignal) {
  let size = 0
  try {
    for await (const chunk of res as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > MAX_MEDIA_BYTES) throw new FetchError('That file is too large to save.')
      yield chunk
    }
  } catch (error) {
    throw explain(error, signal)
  }
}

/** The name in the address, with the extension of what was actually sent. */
function fileName(url: URL, extension: string): string {
  let name = url.pathname.split('/').at(-1) ?? ''
  try {
    name = decodeURIComponent(name)
  } catch {
    // Keep it encoded.
  }
  const stem = name.replace(/\.\w{2,5}$/, '').replace(/[\\/\p{Cc}]/gu, '').slice(0, 200)
  return `${stem || 'imported'}.${extension}`
}
