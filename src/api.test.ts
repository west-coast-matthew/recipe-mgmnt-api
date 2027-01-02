/**
 * End-to-end tests over HTTP against a real MariaDB. They empty the database, so they only
 * run when DB_DATABASE ends in "_test":
 *
 *   DB_DATABASE=recipe_mgmnt_test npm test
 */
import assert from 'node:assert/strict'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'

const enabled = /_test$/.test(process.env.DB_DATABASE ?? '')
let server: Server
let base = ''
let close = async () => {}

type Body = any // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: Body }> {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}
const ok = async (method: string, path: string, body?: unknown): Promise<Body> => {
  const res = await call(method, path, body)
  assert.ok(res.status < 300, `${method} ${path} → ${res.status} ${JSON.stringify(res.body)}`)
  return res.body?.data
}

before(async () => {
  if (!enabled) return
  const { default: db } = (require('./data-source') as typeof import('./data-source'))
  const { createApp } = (require('./app') as typeof import('./app'))
  await db.initialize()
  await db.dropDatabase()
  await db.runMigrations()
  server = createApp(db).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  close = async () => {
    await new Promise((r) => server.close(r))
    await db.destroy()
  }
})
after(() => close())

test('API', { skip: enabled ? false : 'set DB_DATABASE to a *_test database' }, async (t) => {
  const italian = await ok('POST', '/api/cuisines', { name: 'Italian' })
  const roman = await ok('POST', '/api/cuisines', { name: 'Roman', parentId: italian.id })
  let dish: Body
  let guanciale: Body
  let quick: Body

  await t.test('cuisines: duplicates and cycles are refused', async () => {
    assert.equal((await call('POST', '/api/cuisines', { name: 'italian' })).body.error.code, 'DUPLICATE_CUISINE')
    assert.equal((await call('PATCH', `/api/cuisines/${italian.id}`, { parentId: roman.id })).status, 400)
  })

  await t.test('a dish is created with its first recipe, which becomes the main one', async () => {
    dish = await ok('POST', '/api/dishes', {
      name: 'Carbonara',
      cuisineId: roman.id,
      keywords: ['Pasta', 'pasta ', 'Weeknight'],
      rating: 4,
      notes: '<p onclick="x()">Keep it <b>simple</b><script>alert(1)</script></p>',
      recipe: {
        title: 'Traditional',
        servings: 4,
        prepMinutes: 10,
        cookMinutes: 15,
        ingredients: [{ text: '400 g spaghetti' }, { section: 'Sauce', text: '4 egg yolks' }, { section: 'Sauce', text: '1/2 cup pecorino, grated' }],
        steps: [{ text: 'Boil.' }, { text: 'Toss.' }],
        media: [{ kind: 'image', provider: 'external', url: 'https://example.com/c.jpg' }],
      },
    })
    guanciale = dish.recipes[0]
    assert.equal(dish.primaryRecipeId, guanciale.id)
    assert.deepEqual(dish.keywords, ['pasta', 'weeknight'])
    assert.equal(dish.notes, '<p>Keep it <b>simple</b></p>')
    assert.equal(guanciale.totalMinutes, 25)
    assert.equal(dish.cover.url, 'https://example.com/c.jpg')
    assert.deepEqual(guanciale.ingredients.map((i: Body) => [i.section, i.quantity, i.unit, i.item, i.note]), [
      [null, 400, 'g', 'spaghetti', null],
      ['Sauce', 4, null, 'egg yolks', null],
      ['Sauce', 0.5, 'cup', 'pecorino', 'grated'],
    ])
  })

  await t.test('variants: add, rate, edit, make main', async () => {
    quick = await ok('POST', `/api/dishes/${dish.id}/recipes`, { title: 'With cream', servings: 2, ingredients: [{ text: '0.3 kg spaghetti' }, { text: '1 cup cream' }] })
    assert.equal((await ok('PATCH', `/api/recipes/${quick.id}`, { rating: 2 })).rating, 2)
    const edited = await ok('PATCH', `/api/recipes/${quick.id}`, { steps: [{ text: 'One' }], notes: null })
    assert.equal(edited.ingredients.length, 2)
    assert.deepEqual(edited.steps.map((s: Body) => [s.section, s.text]), [[null, 'One']])
    const updated = await ok('PATCH', `/api/dishes/${dish.id}`, { primaryRecipeId: quick.id })
    assert.deepEqual(updated.recipes.map((r: Body) => r.id), [quick.id, guanciale.id])
    assert.equal(updated.rating, 4)
    const other = await ok('POST', '/api/dishes', { name: 'Other' })
    assert.equal((await call('PATCH', `/api/dishes/${other.id}`, { primaryRecipeId: quick.id })).status, 400)
    await ok('DELETE', `/api/dishes/${other.id}`)
  })

  await t.test('search matches every word across dish, cuisine, keywords and ingredients', async () => {
    const found = async (q: string) => (await ok('GET', `/api/dishes?q=${encodeURIComponent(q)}`)).map((d: Body) => d.name)
    for (const q of ['carbon', 'weeknight', 'italian', 'roman pasta', 'PECORINO', 'italian cream']) assert.deepEqual(await found(q), ['Carbonara'], q)
    for (const q of ['thai', 'roman beef', '%', '_']) assert.deepEqual(await found(q), [], q)
  })

  await t.test('invalid input is reported per field and nothing is saved', async () => {
    const before = (await ok('GET', '/api/dishes')).length
    const bad = await call('POST', '/api/dishes', { name: 'X', recipe: { title: '', servings: 0, sourceUrl: 'javascript:alert(1)' } })
    assert.equal(bad.status, 400)
    assert.deepEqual(bad.body.error.details.map((d: Body) => d.field), ['recipe.title', 'recipe.sourceUrl', 'recipe.servings'])
    const badMedia = await call('POST', '/api/dishes', { name: 'X', recipe: { title: 'Y', media: [{ kind: 'image', provider: 'external', url: 'nope' }] } })
    assert.equal(badMedia.status, 400)
    assert.equal((await ok('GET', '/api/dishes')).length, before)
    assert.equal((await call('GET', '/api/dishes/nope')).status, 404)
  })

  await t.test('media: uploads keep only a reference; exactly one owner', async () => {
    const m = await ok('POST', '/api/media', { dishId: dish.id, kind: 'video', provider: 'browser', storageKey: 'abc', fileName: 'v.mp4', size: 12 })
    assert.equal(m.url, null)
    assert.equal(m.storageKey, 'abc')
    assert.equal((await call('POST', '/api/media', { kind: 'image', provider: 'external', url: 'https://e.com/a' })).status, 400)
    assert.equal((await call('POST', '/api/media', { dishId: dish.id, kind: 'image', provider: 'dam', storageKey: '1' })).status, 400)
    await ok('DELETE', `/api/media/${m.id}`)
    assert.equal((await ok('GET', `/api/dishes/${dish.id}`)).media.length, 0)
  })

  await t.test('the default image is picked from the dish\'s own images', async () => {
    const add = (kind: string, url: string) => ok('POST', '/api/media', { dishId: dish.id, kind, provider: 'external', url })
    const first = await add('image', 'https://e.com/1.jpg')
    const second = await add('image', 'https://e.com/2.jpg')
    const video = await add('video', 'https://e.com/3.mp4')
    const cover = async () => (await ok('GET', `/api/dishes/${dish.id}`)).cover.id
    assert.equal(await cover(), first.id)
    assert.equal((await ok('PATCH', `/api/dishes/${dish.id}`, { coverMediaId: second.id })).cover.id, second.id)
    for (const bad of [video.id, guanciale.media[0].id, 'x']) assert.equal((await call('PATCH', `/api/dishes/${dish.id}`, { coverMediaId: bad })).status, 400)
    assert.equal(await cover(), second.id)
    await ok('DELETE', `/api/media/${second.id}`)
    assert.equal(await cover(), first.id)
    for (const m of [first, video]) await ok('DELETE', `/api/media/${m.id}`)
  })

  await t.test('step media follows its step through edits and goes with it', async () => {
    const path = `/api/recipes/${guanciale.id}`
    const media = (await ok('GET', path)).media.length
    const [a, b] = (await ok('PATCH', path, { steps: [{ text: 'Boil' }, { text: 'Toss' }] })).steps
    for (const s of [a, b]) await ok('POST', '/api/media', { stepId: s.id, kind: 'image', provider: 'external', url: `https://e.com/${s.text}.jpg` })
    const moved = await ok('PATCH', path, { steps: [{ text: 'New' }, { id: b.id, text: 'Toss well' }, { text: 'Boil' }] })
    assert.deepEqual(moved.steps.map((s: Body) => [s.id === a.id || s.id === b.id, s.media.map((m: Body) => m.url)]), [[false, []], [true, ['https://e.com/Toss.jpg']], [true, ['https://e.com/Boil.jpg']]])
    assert.equal(moved.media.length, media)
    const fewer = await ok('PATCH', path, { steps: [{ id: a.id, text: 'Boil' }] })
    assert.deepEqual([fewer.steps[0].media.length, fewer.media.length], [1, media])
  })

  await t.test('techniques: grouped by topic, with steps and media of their own, linked from dishes', async () => {
    const soups = await ok('POST', '/api/technique-topics', { name: 'Soups' })
    const cream = await ok('POST', '/api/technique-topics', { name: 'Cream soups', parentId: soups.id })
    assert.equal((await call('POST', '/api/technique-topics', { name: 'soups' })).body.error.code, 'DUPLICATE_TOPIC')

    const bisque = await ok('POST', '/api/techniques', { name: 'Bisque', description: 'Shellfish base', topicId: cream.id, steps: [{ text: 'Sear the shells' }, { section: 'Finish', text: 'Add cream' }] })
    const path = `/api/techniques/${bisque.id}`
    assert.deepEqual(bisque.steps.map((s: Body) => [s.section, s.text, s.media]), [[null, 'Sear the shells', []], ['Finish', 'Add cream', []]])
    assert.equal((await call('POST', '/api/techniques', { name: ' ', topicId: bisque.id })).body.error.details.length, 2)

    const add = (owner: object, kind: string, name: string) => ok('POST', '/api/media', { ...owner, kind, provider: 'external', url: `https://e.com/${name}` })
    const [sear, finish] = bisque.steps
    await add({ stepId: sear.id }, 'image', 'sear.jpg')
    const clip = await add({ stepId: finish.id }, 'video', 'finish.mp4')
    assert.deepEqual([clip.techniqueId, clip.recipeId, clip.stepId], [bisque.id, null, finish.id])
    assert.equal((await ok('GET', path)).cover.url, 'https://e.com/sear.jpg')
    await add({ techniqueId: bisque.id }, 'image', 'bisque.jpg')

    // Steps keep their media when edited and take it with them when removed.
    const edited = await ok('PATCH', path, { steps: [{ id: finish.id, text: 'Add cream slowly' }] })
    assert.deepEqual(edited.steps.map((s: Body) => s.media.map((m: Body) => m.url)), [['https://e.com/finish.mp4']])
    assert.deepEqual(edited.media.map((m: Body) => m.url), ['https://e.com/bisque.jpg'])
    assert.equal(edited.cover.url, 'https://e.com/bisque.jpg')

    const stock = await ok('POST', '/api/techniques', { name: 'Shellfish stock' })
    const both = [bisque.id, stock.id].sort()
    assert.deepEqual(dish.techniqueIds, [])
    assert.deepEqual((await ok('PATCH', `/api/dishes/${dish.id}`, { techniqueIds: [...both, bisque.id] })).techniqueIds, both)
    assert.deepEqual((await ok('PATCH', `/api/dishes/${dish.id}`, { rating: 4 })).techniqueIds, both)
    assert.equal((await call('PATCH', `/api/dishes/${dish.id}`, { techniqueIds: [stock.id, soups.id] })).status, 400)
    assert.deepEqual((await ok('GET', path)).dishes.map((d: Body) => [d.id, d.recipes.length]), [[dish.id, 2]])
    assert.deepEqual((await ok('GET', '/api/techniques')).map((x: Body) => [x.name, x.dishCount, x.steps]), [['Bisque', 1, undefined], ['Shellfish stock', 1, undefined]])

    const moved = await ok('DELETE', `/api/technique-topics/${cream.id}`)
    assert.deepEqual([moved.movedTechniqueIds, moved.movedTo], [[bisque.id], soups.id])
    await ok('DELETE', `/api/technique-topics/${soups.id}`)
    assert.equal((await ok('GET', path)).topicId, null)

    await ok('DELETE', path)
    assert.deepEqual((await ok('GET', `/api/dishes/${dish.id}`)).techniqueIds, [stock.id])
    assert.deepEqual((await ok('PATCH', `/api/dishes/${dish.id}`, { techniqueIds: [] })).techniqueIds, [])
    assert.equal((await call('DELETE', `/api/media/${clip.id}`)).status, 404)
  })

  await t.test('meal plan keeps calendar days exact', async () => {
    const e = await ok('POST', '/api/meal-plan', { date: '2027-03-14', slot: 'dinner', recipeId: guanciale.id, servings: 8 })
    assert.equal(e.date, '2027-03-14')
    assert.equal(e.dishName, 'Carbonara')
    assert.equal((await ok('PATCH', `/api/meal-plan/${e.id}`, { slot: 'lunch' })).servings, 8)
    assert.equal((await ok('GET', '/api/meal-plan?from=2027-03-14&to=2027-03-14')).length, 1)
    assert.equal((await ok('GET', '/api/meal-plan?from=2027-03-15&to=2027-03-20')).length, 0)
    assert.equal((await call('POST', '/api/meal-plan', { date: '2027-02-30', slot: 'dinner', recipeId: guanciale.id })).status, 400)
  })

  await t.test('shopping list scales, merges, checks off', async () => {
    const list = await ok('POST', '/api/shopping-lists', { name: 'Week', recipes: [{ recipeId: guanciale.id, servings: 8 }, { recipeId: quick.id }] })
    const pasta = list.items.find((i: Body) => i.item === 'spaghetti')
    assert.deepEqual([pasta.quantity, pasta.unit, pasta.sources], [1.1, 'kg', ['Traditional', 'With cream']])
    assert.equal(list.items.find((i: Body) => i.item === 'pecorino').quantity, 1)
    await ok('PATCH', `/api/shopping-lists/${list.id}/items/${pasta.id}`, { checked: true })
    const milk = await ok('POST', `/api/shopping-lists/${list.id}/items`, { item: 'Milk', quantity: 2, unit: 'Liters' })
    assert.equal(milk.unit, 'l')
    const [summary] = await ok('GET', '/api/shopping-lists')
    assert.deepEqual([summary.itemCount, summary.checkedCount, summary.items], [5, 1, undefined])
    await ok('DELETE', `/api/shopping-lists/${list.id}/items/${milk.id}`)
    assert.equal((await ok('PATCH', `/api/shopping-lists/${list.id}`, { name: 'Renamed' })).name, 'Renamed')
  })

  await t.test('import from pasted source; private addresses are refused', async () => {
    const html = `<script type="application/ld+json">{"@type":"Recipe","name":"Ramen","recipeIngredient":["1 egg"]}</script>`
    const draft = await ok('POST', '/api/recipe-imports', { url: 'https://example.com/ramen', html })
    assert.equal(draft.recipe.title, 'Ramen')
    const blocked = await call('POST', '/api/recipe-imports', { url: `${base}/health` })
    assert.equal(blocked.status, 422)
    assert.match(blocked.body.error.message, /private network/)
  })

  await t.test('deleting the main recipe promotes another and clears its planned meals', async () => {
    await ok('PATCH', `/api/dishes/${dish.id}`, { primaryRecipeId: guanciale.id })
    await ok('DELETE', `/api/recipes/${guanciale.id}`)
    assert.equal((await ok('GET', `/api/dishes/${dish.id}`)).primaryRecipeId, quick.id)
    assert.equal((await ok('GET', '/api/meal-plan?from=2027-01-01&to=2027-12-31')).length, 0)
  })

  await t.test('deleting a cuisine moves its dishes up', async () => {
    const result = await ok('DELETE', `/api/cuisines/${roman.id}`)
    assert.deepEqual([result.movedDishIds, result.movedTo], [[dish.id], italian.id])
    assert.equal((await ok('GET', `/api/dishes/${dish.id}`)).cuisineId, italian.id)
  })
})
