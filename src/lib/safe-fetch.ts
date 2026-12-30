import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { promisify } from 'node:util'
import zlib from 'node:zlib'

/**
 * Downloads a web page on the user's behalf. The address comes from a request, so this
 * must not become a way to reach the machine's own network: private, loopback and
 * link-local addresses are refused at connection time (after DNS, on every redirect).
 */
const TIMEOUT_MS = 15_000
const MAX_BYTES = 8 * 1024 * 1024
const MAX_REDIRECTS = 5

export class FetchError extends Error {}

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
  status: number
  headers: http.IncomingHttpHeaders
  body: Buffer
}

function request(url: URL, signal: AbortSignal): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http
    const req = client.get(
      url,
      {
        signal,
        lookup: publicLookup,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; RecipeOrganizer/1.0)',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > MAX_BYTES) req.destroy(new FetchError('That page is too large to import.'))
          else chunks.push(chunk)
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }))
        res.on('error', reject)
      },
    )
    req.on('error', reject)
  })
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
  let url = new URL(address)
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchError('Only web addresses can be imported.')
      // DNS is skipped for a literal IP, so check it here.
      const host = url.hostname.replace(/^\[|\]$/g, '')
      if (isIP(host) && !isPublicAddress(host)) throw new FetchError(PRIVATE)

      const res = await request(url, signal)
      if (res.status >= 300 && res.status < 400 && res.headers.location) {
        url = new URL(res.headers.location, url)
        continue
      }
      if (res.status === 401 || res.status === 403 || res.status === 429)
        throw new FetchError(`The site refused the request (${res.status}). Paste the page source instead.`)
      if (res.status < 200 || res.status >= 300) throw new FetchError(`The site answered with an error (${res.status}).`)
      return { html: await decode(res), url: url.href }
    }
    throw new FetchError('The page redirects too many times.')
  } catch (error) {
    if (error instanceof FetchError) throw error
    if (signal.aborted) throw new FetchError('The site took too long to answer.')
    throw new FetchError("Couldn't reach that site. Check the address.")
  }
}
