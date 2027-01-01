import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canonicalUnit, parseIngredient } from './ingredients'
import { extractRecipe, parseDuration } from './recipe-import'
import { fetchMedia, fetchPage, isPublicAddress } from './safe-fetch'
import { itemKey, mergeNeeds } from './shopping'

const parsed = (line: string) => {
  const { quantity, quantityMax, unit, item, note } = parseIngredient(line)
  return [quantity, quantityMax, unit, item, note]
}

test('ingredient lines', () => {
  const cases: [string, unknown[]][] = [
    ['1 1/2 cups all-purpose flour, sifted', [1.5, null, 'cup', 'all-purpose flour', 'sifted']],
    ['1½ tsp salt', [1.5, null, 'tsp', 'salt', null]],
    ['½ onion', [0.5, null, null, 'onion', null]],
    ['2-3 cloves garlic, minced', [2, 3, 'clove', 'garlic', 'minced']],
    ['2 to 3 tablespoons olive oil', [2, 3, 'tbsp', 'olive oil', null]],
    ['200g spaghetti', [200, null, 'g', 'spaghetti', null]],
    ['250g/9oz plain flour', [250, null, 'g', 'plain flour', '9oz']],
    ['1 (14 oz) can crushed tomatoes', [1, null, 'can', 'crushed tomatoes', '14 oz']],
    ['1 cup (240 ml) whole milk', [1, null, 'cup', 'whole milk', '240 ml']],
    ['3 large eggs', [3, null, null, 'large eggs', null]],
    ['a pinch of nutmeg', [1, null, 'pinch', 'nutmeg', null]],
    ['A good olive oil', [null, null, null, 'A good olive oil', null]],
    ['salt to taste', [null, null, null, 'salt to taste', null]],
    ['2 cloves', [2, null, null, 'cloves', null]],
    ['1 T butter', [1, null, 'tbsp', 'butter', null]],
    ['1 t vanilla', [1, null, 'tsp', 'vanilla', null]],
    ['1,5 kg potatoes', [1.5, null, 'kg', 'potatoes', null]],
    ['2 carrots', [2, null, null, 'carrots', null]],
    ['2 large eggs ((Note 2))', [2, null, null, 'large eggs', 'Note 2']],
    ['175g/6 oz guanciale (or bacon), (weight (trimmed))', [175, null, 'g', 'guanciale', '6 oz; or bacon; trimmed; weight']],
    ['1 can-opener', [1, null, null, 'can-opener', null]],
  ]
  for (const [line, expected] of cases) assert.deepEqual(parsed(line), expected, line)
  assert.equal(canonicalUnit('Tablespoons'), 'tbsp')
  assert.equal(canonicalUnit('fillet'), 'fillet')
})

test('shopping lines add up only when their units allow it', () => {
  const need = (quantity: number | null, unit: string | null, item: string, source = 'A') => ({ quantity, unit, item, source })
  const merged = mergeNeeds([
    need(2, 'tbsp', 'Olive oil', 'A'),
    need(0.25, 'cup', 'olive oil', 'B'),
    need(500, 'g', 'flour'),
    need(1, 'kg', 'flour'),
    need(2, 'cup', 'flour'),
    need(1, null, 'onion'),
    need(2, null, 'onions', 'B'),
    need(null, null, 'salt', 'A'),
    need(null, null, 'Salt', 'B'),
  ])
  assert.deepEqual(merged, [
    { item: 'flour', quantity: 1.5, unit: 'kg', sources: ['A'] },
    { item: 'flour', quantity: 2, unit: 'cup', sources: ['A'] },
    { item: 'Olive oil', quantity: 0.375, unit: 'cup', sources: ['A', 'B'] },
    { item: 'onion', quantity: 3, unit: null, sources: ['A', 'B'] },
    { item: 'salt', quantity: null, unit: null, sources: ['A', 'B'] },
  ])
  assert.equal(itemKey('Tomatoes'), itemKey('tomato'))
  assert.equal(itemKey('berries'), itemKey('berry'))
  assert.equal(itemKey('asparagus'), 'asparagus')
  assert.equal(itemKey('swiss'), 'swiss')
})

test('imports JSON-LD, including graphs, sections, entities and videos', () => {
  const data = {
    '@graph': [
      { '@type': 'WebSite', name: 'x' },
      {
        '@type': ['Recipe', 'NewsArticle'],
        name: 'Mac &amp; Cheese',
        description: '<p>Rich.</p>',
        image: [{ url: '/a.jpg' }, '/b.jpg'],
        recipeYield: ['6', '6 servings'],
        prepTime: 'PT15M',
        totalTime: 'P0DT1H5M',
        recipeCuisine: ['American'],
        keywords: 'Pasta, comfort food,pasta',
        recipeIngredient: ['1 lb macaroni', ' ', '2 cups&nbsp;cheddar'],
        recipeInstructions: [
          { '@type': 'HowToSection', name: 'Sauce', itemListElement: [{ '@type': 'HowToStep', text: 'Melt &amp; whisk.' }] },
          { '@type': 'HowToStep', text: 'Bake.' },
        ],
        video: { embedUrl: 'https://www.youtube.com/embed/abc', name: 'How to' },
      },
    ],
  }
  const html = `<meta property="og:site_name" content="Test Kitchen"><script type="application/ld+json">{bad</script><script type="application/ld+json">${JSON.stringify(data)}</script>`
  const result = extractRecipe(html, 'https://example.com/mac')!
  assert.equal(result.recipe.title, 'Mac & Cheese')
  assert.equal(result.recipe.summary, 'Rich.')
  assert.equal(result.recipe.sourceName, 'Test Kitchen')
  assert.equal(result.recipe.servings, 6)
  assert.equal(result.recipe.prepMinutes, 15)
  assert.equal(result.recipe.totalMinutes, 65)
  assert.equal(result.cuisine, 'American')
  assert.deepEqual(result.keywords, ['pasta', 'comfort food'])
  assert.deepEqual(result.recipe.ingredients!.map((i) => i.text), ['1 lb macaroni', '2 cups cheddar'])
  assert.deepEqual(result.recipe.steps, [{ section: 'Sauce', text: 'Melt & whisk.' }, { section: null, text: 'Bake.' }])
  assert.deepEqual(result.recipe.media!.map((m) => m.url), ['https://example.com/a.jpg', 'https://www.youtube.com/embed/abc'])
})

test('imports microdata and plain-string instructions; rejects pages without a recipe', () => {
  const micro = `<div itemscope itemtype="http://schema.org/Recipe"><h1 itemprop="name">Soup</h1><time itemprop="cookTime" datetime="PT20M"></time>
    <li itemprop="recipeIngredient">1 leek</li><div itemprop="recipeInstructions"><ol><li>Chop.</li><li>Boil.</li></ol></div></div>`
  const soup = extractRecipe(micro, 'https://www.example.com/s')!
  assert.equal(soup.recipe.title, 'Soup')
  assert.equal(soup.recipe.cookMinutes, 20)
  assert.equal(soup.recipe.sourceName, 'example.com')
  assert.deepEqual(soup.recipe.steps!.map((s) => s.text), ['Chop.', 'Boil.'])

  const plain = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'X', recipeInstructions: '1. Mix.\n2. Bake 10 minutes.' })}</script>`
  assert.deepEqual(extractRecipe(plain, 'https://e.com')!.recipe.steps!.map((s) => s.text), ['Mix.', 'Bake 10 minutes.'])
  assert.equal(extractRecipe('<h1>News</h1>', 'https://e.com'), null)
  assert.equal(parseDuration('30 minutes'), null)
})

test('import tidies the stray brackets recipe plugins leave behind', () => {
  const lines = ['2 eggs ((Note 2))', '1 garlic clove (, finely minced (optional, Note 4))', 'bacon ( diced )', 'salt ()', '1 onion (large)']
  const html = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'X', recipeIngredient: lines })}</script>`
  assert.deepEqual(
    extractRecipe(html, 'https://example.com/x')!.recipe.ingredients!.map((i) => i.text),
    ['2 eggs (Note 2)', '1 garlic clove (finely minced (optional, Note 4))', 'bacon (diced)', 'salt', '1 onion (large)'],
  )
})

test('import never reaches private networks', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '172.20.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0'])
    assert.equal(isPublicAddress(ip), false, ip)
  for (const ip of ['93.184.216.34', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, ip)
  for (const url of ['http://127.0.0.1:1/', 'http://localhost:1/', 'http://[::1]:1/', 'http://2130706433/'])
    for (const fetch of [fetchPage, fetchMedia]) await assert.rejects(fetch(url), /private network/, url)
  await assert.rejects(fetchPage('file:///etc/hosts'), /Only web addresses/)
})
