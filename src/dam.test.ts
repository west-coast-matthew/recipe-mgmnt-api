/** Uploads over HTTP against a stand-in for dam-api. The database is stubbed, so these always run. */
import 'reflect-metadata'
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { after, before, beforeEach, test } from 'node:test'
import type { DataSource } from 'typeorm'
import { createApp } from './app'
import { MediaEntity } from './entities/MediaEntity'
import { FetchError } from './lib/safe-fetch'
import { MediaService } from './services/media-service'
import { createMediaStorage } from './services/media-storage'

const DISH = randomUUID()
const CATALOG = randomUUID()
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

const listen = async (server: Server) => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
const bytes = async (req: IncomingMessage) => Buffer.concat(await req.toArray())

/* ----- The DAM, following its openapi.json ----- */
let catalogs: { id: string; name: string }[]
let workspaces: { id: string }[]
const assets = new Map<string, { asset: { catalogId: string }; name: string; type: string; sha: string }>()
const dam = createServer(async (req, res) => {
  const send = (status: number, body?: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(body && JSON.stringify(body))
  }
  if (req.method === 'GET' && req.url === '/catalogs') return send(200, catalogs)
  if (req.method === 'GET' && req.url === '/workspaces') return send(200, workspaces)
  if (req.method === 'POST' && req.url === '/catalogs') {
    const { name, workspaceId } = JSON.parse((await bytes(req)).toString())
    if (catalogs.some((c) => c.name === name)) return send(409, { message: 'exists' })
    assert.equal(workspaceId, workspaces[0].id)
    catalogs.push({ id: randomUUID(), name })
    return send(201, catalogs.at(-1))
  }
  if (req.method === 'DELETE') return send(assets.delete(req.url!.split('/')[2]) ? 204 : 404)
  const body = await bytes(req).catch(() => null)
  if (!body) return // The upload was broken off.
  const form = await new Response(body, { headers: { 'Content-Type': req.headers['content-type']! } }).formData()
  const file = form.get('file') as File
  const ext = file.name.split('.').at(-1)!
  const mediaType = { jpg: 'IMAGE', mp4: 'VIDEO', pdf: 'DOCUMENT' }[ext]
  if (!mediaType) return send(400, { status: 400, message: `Unsupported file type '.${ext}'` })
  const id = randomUUID()
  assets.set(id, { asset: JSON.parse(form.get('asset') as string), name: file.name, type: file.type, sha: sha(await file.bytes()) })
  send(202, { id, originalFilename: file.name, mediaType, mimeType: file.type, fileSize: file.size })
})

/* ----- The database ----- */
const rows = new Map<string, MediaEntity>()
let insertFails = false
const manager = {
  existsBy: async (_: unknown, { id }: { id: string }) => id === DISH,
  insert: async (_: unknown, row: MediaEntity) => {
    if (insertFails) throw new Error('insert failed')
    rows.set(row.id, { ...row, createdAt: new Date() })
  },
  findOneBy: async (_: unknown, { id }: { id: string }) => rows.get(id) ?? null,
  findOneByOrFail: async (_: unknown, { id }: { id: string }) => rows.get(id)!,
  update: async (_: unknown, { id, provider }: { id: string; provider?: string }, change: Partial<MediaEntity>) => {
    const row = rows.get(id)
    if (!row || (provider && row.provider !== provider)) return { affected: 0 }
    rows.set(id, { ...row, ...change })
    return { affected: 1 }
  },
  delete: async (_: unknown, { id }: { id: string }) => rows.delete(id),
}
const db = { manager, transaction: (run: (em: unknown) => unknown) => run(manager) } as unknown as DataSource

const servers: Server[] = [dam]
let damUrl = ''
let api = ''
const startApi = async (url: string) => {
  const server = createServer(createApp(db, createMediaStorage({ url, catalog: 'recipe-media' })))
  servers.push(server)
  return listen(server)
}
const upload = async (base: string, fileName: string, type: string, body: Uint8Array<ArrayBuffer>, owner = DISH) => {
  const res = await fetch(`${base}/api/media/uploads?${new URLSearchParams({ dishId: owner, fileName })}`, { method: 'POST', headers: { 'Content-Type': type }, body })
  return { status: res.status, body: (await res.json()) as any } // eslint-disable-line @typescript-eslint/no-explicit-any
}

before(async () => {
  damUrl = await listen(dam)
  api = await startApi(damUrl)
})
beforeEach(() => {
  catalogs = [{ id: randomUUID(), name: 'default catalog' }, { id: CATALOG, name: 'recipe-media' }]
  workspaces = [{ id: randomUUID() }]
  assets.clear()
  rows.clear()
  insertFails = false
})
after(() => servers.forEach((s) => (s.closeAllConnections(), s.close())))

test('an upload is streamed to the DAM intact and gets a DAM address; deleting removes the asset', async () => {
  const video = randomBytes(20 * 1024 * 1024)
  const { status, body } = await upload(api, 'crème "brûlée".mp4', 'video/mp4', video)
  assert.equal(status, 201)
  const { data } = body
  const asset = assets.get(data.storageKey)!
  assert.deepEqual([asset.sha, asset.type, asset.asset], [sha(video), 'video/mp4', { catalogId: CATALOG }])
  assert.match(asset.name, /^crème .*brûlée.*\.mp4$/)
  assert.deepEqual([data.kind, data.provider, data.dishId, data.size], ['video', 'dam', DISH, video.length])
  assert.equal(data.url, `${damUrl}/assets/${data.storageKey}/file`)

  assert.equal((await fetch(`${api}/api/media/${data.id}`, { method: 'DELETE' })).status, 204)
  assert.equal(assets.size, 0)
})

test('refused files leave nothing behind', async () => {
  const file = randomBytes(1000)
  const unsupported = await upload(api, 'a.xyz', 'image/xyz', file)
  assert.deepEqual([unsupported.status, unsupported.body.error.details[0].message], [400, "Unsupported file type '.xyz'"])
  assert.equal((await upload(api, 'a.pdf', 'image/jpeg', file)).status, 400)
  assert.equal((await upload(api, 'a.pdf', 'application/pdf', file)).status, 400)
  assert.equal((await upload(api, 'a.jpg', 'image/jpeg', file, randomUUID())).status, 404)
  insertFails = true
  assert.equal((await upload(api, 'a.jpg', 'image/jpeg', file)).status, 500)
  assert.deepEqual([assets.size, rows.size], [0, 0])
})

test('a client cannot attach an asset it did not upload', async () => {
  const res = await fetch(`${api}/api/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dishId: DISH, kind: 'image', provider: 'dam', storageKey: randomUUID() }),
  })
  assert.equal(res.status, 400)
})

test('the client gets an answer when the DAM is down or the catalog can\'t be created', async () => {
  const file = randomBytes(20 * 1024 * 1024)
  const down = await upload(await startApi('http://127.0.0.1:1'), 'a.jpg', 'image/jpeg', file)
  assert.deepEqual([down.status, down.body.error.code], [503, 'SERVICE_UNAVAILABLE'])
  catalogs.pop()
  workspaces.push({ id: randomUUID() })
  const ambiguous = await upload(await startApi(damUrl), 'a.jpg', 'image/jpeg', file)
  assert.equal(ambiguous.status, 500)
  assert.match(ambiguous.body.error.message, /catalog/)
})

test('the first uploads create the catalog once, next to the existing ones', async () => {
  catalogs.pop()
  const fresh = await startApi(damUrl)
  const results = await Promise.all(['a.jpg', 'b.jpg', 'c.jpg'].map((name) => upload(fresh, name, 'image/jpeg', randomBytes(100))))
  assert.deepEqual(results.map((r) => r.status), [201, 201, 201])
  assert.deepEqual(catalogs.map((c) => c.name), ['default catalog', 'recipe-media'])
  assert.deepEqual(new Set([...assets.values()].map((a) => a.asset.catalogId)), new Set([catalogs[1].id]))
})

test('a linked file is replaced by a copy on the DAM; a failed copy keeps the link', async () => {
  const photo = randomBytes(50_000)
  const link = (id: string) => rows.set(id, { id, provider: 'external', kind: 'image', url: 'https://e.com/p.jpg', storageKey: null } as MediaEntity)
  const service = (content: () => Readable) =>
    new MediaService(db, createMediaStorage({ url: damUrl, catalog: 'recipe-media' }), async () => ({ fileName: 'p.jpg', mimeType: 'image/jpeg', content: content() }))
  const whole = service(() => Readable.from([photo]))

  link('a')
  const copied = await whole.copy('a')
  assert.deepEqual([copied.provider, copied.url, copied.size, assets.get(copied.storageKey!)!.sha], ['dam', null, photo.length, sha(photo)])
  assert.equal((await whole.copy('a')).storageKey, copied.storageKey)
  assert.equal(assets.size, 1)

  link('b')
  const broken = service(() => Readable.from((async function* () {
    yield photo
    throw new FetchError('The site stopped sending the file.')
  })()))
  await assert.rejects(broken.copy('b'), { code: 'IMPORT_FAILED', message: 'The site stopped sending the file.' })
  assert.equal(rows.get('b')!.provider, 'external')

  link('c')
  const removedMeanwhile = service(() => (rows.delete('c'), Readable.from([photo])))
  await assert.rejects(removedMeanwhile.copy('c'), { code: 'NOT_FOUND' })
  assert.equal(assets.size, 1)
})

test('bookmarks are checked, kept in order, and only for videos', async () => {
  const video = randomUUID()
  const image = randomUUID()
  rows.set(video, { id: video, provider: 'dam', kind: 'video', storageKey: 'x', createdAt: new Date() } as MediaEntity)
  rows.set(image, { ...rows.get(video)!, id: image, kind: 'image' })
  const patch = async (id: string, bookmarks: unknown) => {
    const res = await fetch(`${api}/api/media/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookmarks }) })
    return { status: res.status, body: (await res.json()) as any } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  const saved = await patch(video, [{ time: 62.26, title: ' Seal ' }, { time: 5, title: 'Fold' }])
  assert.deepEqual(saved.body.data.bookmarks, [{ time: 5, title: 'Fold' }, { time: 62.3, title: 'Seal' }])
  for (const bad of ['x', [{ time: -1, title: 'a' }], [{ time: '5', title: 'a' }], [{ time: 1, title: ' ' }], [null]]) assert.equal((await patch(video, bad)).status, 400)
  assert.equal((await patch(image, [{ time: 1, title: 'a' }])).status, 400)
  assert.equal((await patch(randomUUID(), [])).status, 404)
  assert.deepEqual((await patch(video, [])).body.data.bookmarks, [])
})
