import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { Serializer } from '../lib/serialize'
import { requireIdParam } from '../lib/validation'
import { CuisineService } from '../services/cuisine-service'
import { DishService } from '../services/dish-service'
import { MealPlanService } from '../services/meal-plan-service'
import type { MediaStorageRegistry } from '../services/media-storage'
import { MediaService } from '../services/media-service'
import { RecipeService } from '../services/recipe-service'
import { ShoppingListService } from '../services/shopping-list-service'
import { TechniqueService } from '../services/technique-service'
import { TechniqueTopicService } from '../services/technique-topic-service'

/** Everything under /api. Rules live in the services; routes only map HTTP to calls. See docs/API.md. */
export function apiRouter(db: DataSource, storage: MediaStorageRegistry): Router {
  const router = Router()
  const to = new Serializer(storage)
  const media = new MediaService(db, storage)
  const recipes = new RecipeService(db, media)
  const dishes = new DishService(db, recipes, media)
  const cuisines = new CuisineService(db)
  const topics = new TechniqueTopicService(db)
  const techniques = new TechniqueService(db, media)
  const plan = new MealPlanService(db)
  const shopping = new ShoppingListService(db)

  const id = (value: unknown) => requireIdParam(value)
  const listOf = <T>(data: T[]) => ({ data, meta: { total: data.length } })

  /* ----- Cuisines ----- */
  router.get('/cuisines', async (_req, res) => void res.json(listOf(await cuisines.list())))
  router.get('/cuisines/:id', async (req, res) => void res.json({ data: await cuisines.get(id(req.params.id)) }))
  router.post('/cuisines', async (req, res) => void res.status(201).json({ data: await cuisines.create(req.body) }))
  router.patch('/cuisines/:id', async (req, res) => void res.json({ data: await cuisines.update(id(req.params.id), req.body) }))
  router.delete('/cuisines/:id', async (req, res) => void res.json({ data: await cuisines.delete(id(req.params.id)) }))

  /* ----- Dishes ----- */
  router.get('/dishes', async (req, res) => void res.json(listOf((await dishes.list(req.query.q)).map(to.dishSummary))))
  router.get('/dishes/:id', async (req, res) => void res.json({ data: to.dish(await dishes.get(id(req.params.id))) }))
  router.post('/dishes', async (req, res) => void res.status(201).json({ data: to.dish(await dishes.create(req.body)) }))
  router.patch('/dishes/:id', async (req, res) => void res.json({ data: to.dish(await dishes.update(id(req.params.id), req.body)) }))
  router.delete('/dishes/:id', async (req, res) => {
    await dishes.delete(id(req.params.id))
    res.status(204).end()
  })
  router.post('/dishes/:id/recipes', async (req, res) => void res.status(201).json({ data: to.recipe(await recipes.create(id(req.params.id), req.body)) }))

  /* ----- Recipes ----- */
  router.get('/recipes/:id', async (req, res) => void res.json({ data: to.recipe(await recipes.get(id(req.params.id))) }))
  router.patch('/recipes/:id', async (req, res) => void res.json({ data: to.recipe(await recipes.update(id(req.params.id), req.body)) }))
  router.delete('/recipes/:id', async (req, res) => {
    await recipes.delete(id(req.params.id))
    res.status(204).end()
  })
  router.post('/recipe-imports', async (req, res) => void res.json({ data: await recipes.import(req.body) }))

  /* ----- Techniques ----- */
  router.get('/technique-topics', async (_req, res) => void res.json(listOf(await topics.list())))
  router.get('/technique-topics/:id', async (req, res) => void res.json({ data: await topics.get(id(req.params.id)) }))
  router.post('/technique-topics', async (req, res) => void res.status(201).json({ data: await topics.create(req.body) }))
  router.patch('/technique-topics/:id', async (req, res) => void res.json({ data: await topics.update(id(req.params.id), req.body) }))
  router.delete('/technique-topics/:id', async (req, res) => void res.json({ data: await topics.delete(id(req.params.id)) }))
  router.get('/techniques', async (_req, res) => void res.json(listOf((await techniques.list()).map(to.techniqueSummary))))
  router.get('/techniques/:id', async (req, res) => void res.json({ data: to.technique(await techniques.get(id(req.params.id))) }))
  router.post('/techniques', async (req, res) => void res.status(201).json({ data: to.technique(await techniques.create(req.body)) }))
  router.patch('/techniques/:id', async (req, res) => void res.json({ data: to.technique(await techniques.update(id(req.params.id), req.body)) }))
  router.delete('/techniques/:id', async (req, res) => {
    await techniques.delete(id(req.params.id))
    res.status(204).end()
  })

  /* ----- Media ----- */
  router.post('/media', async (req, res) => void res.status(201).json({ data: to.media(await media.create(req.body)) }))
  // The request body is the file itself, streamed on to the asset server.
  router.post('/media/uploads', async (req, res) => {
    try {
      res.status(201).json({ data: to.media(await media.upload(req.query, req.get('content-type') ?? '', req)) })
    } finally {
      req.resume() // Drop what's left after an early failure, so the client gets to read the answer.
    }
  })
  router.post('/media/:id/copy', async (req, res) => void res.json({ data: to.media(await media.copy(id(req.params.id))) }))
  router.patch('/media/:id', async (req, res) => void res.json({ data: to.media(await media.update(id(req.params.id), req.body)) }))
  router.delete('/media/:id', async (req, res) => {
    await media.delete(id(req.params.id))
    res.status(204).end()
  })

  /* ----- Meal plan ----- */
  router.get('/meal-plan', async (req, res) => void res.json(listOf(await plan.list(req.query.from, req.query.to))))
  router.post('/meal-plan', async (req, res) => void res.status(201).json({ data: await plan.create(req.body) }))
  router.patch('/meal-plan/:id', async (req, res) => void res.json({ data: await plan.update(id(req.params.id), req.body) }))
  router.delete('/meal-plan/:id', async (req, res) => {
    await plan.delete(id(req.params.id))
    res.status(204).end()
  })

  /* ----- Shopping lists ----- */
  router.get('/shopping-lists', async (_req, res) => void res.json(listOf(await shopping.list())))
  router.get('/shopping-lists/:id', async (req, res) => void res.json({ data: await shopping.get(id(req.params.id)) }))
  router.post('/shopping-lists', async (req, res) => void res.status(201).json({ data: await shopping.create(req.body) }))
  router.patch('/shopping-lists/:id', async (req, res) => void res.json({ data: await shopping.rename(id(req.params.id), req.body) }))
  router.delete('/shopping-lists/:id', async (req, res) => {
    await shopping.delete(id(req.params.id))
    res.status(204).end()
  })
  router.post('/shopping-lists/:id/items', async (req, res) => void res.status(201).json({ data: await shopping.addItem(id(req.params.id), req.body) }))
  router.patch('/shopping-lists/:id/items/:itemId', async (req, res) =>
    void res.json({ data: await shopping.updateItem(id(req.params.id), id(req.params.itemId), req.body) }))
  router.delete('/shopping-lists/:id/items/:itemId', async (req, res) => {
    await shopping.deleteItem(id(req.params.id), id(req.params.itemId))
    res.status(204).end()
  })

  return router
}
