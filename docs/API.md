# API reference

Base path `/api`, JSON in and out. Types are in `src/types/index.ts`, field limits in `LIMITS` there.

- One object: `{ "data": … }`. Lists: `{ "data": [ … ], "meta": { "total": n } }`.
- Errors: `{ "error": { "code", "message", "details"?: [{ "field", "message" }] } }`.
- Codes: `VALIDATION_FAILED`, `NOT_FOUND`, `DUPLICATE_CUISINE`, `IMPORT_FAILED`, `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`.
- `PATCH` changes only the fields you send. `null` clears an optional field.
- Ratings are 0–5; 0 means not rated. Notes are HTML and are sanitized on save.

## Cuisines

An ethnicity, or a region when it has a `parentId`. They nest to any depth.

| Call | Notes |
| --- | --- |
| `GET /cuisines`, `GET /cuisines/:id` | |
| `POST /cuisines` | `{ name, parentId? }` |
| `PATCH /cuisines/:id` | |
| `DELETE /cuisines/:id` | Deletes its regions too. Dishes are kept and move to the parent, or to unsorted. Returns what was deleted and moved. |

## Dishes

| Call | Notes |
| --- | --- |
| `GET /dishes?q=` | Summaries. `q` is a keyword search. |
| `GET /dishes/:id` | Everything, including full recipes and media |
| `POST /dishes` | `{ name, description?, cuisineId?, keywords?, rating?, notes?, recipe? }`. `recipe` creates the first recipe with it. |
| `PATCH /dishes/:id` | Also takes `primaryRecipeId`, which picks the main recipe |
| `DELETE /dishes/:id` | Deletes its recipes and the meals planned with them. 204. |

## Recipes

| Call | Notes |
| --- | --- |
| `POST /dishes/:id/recipes` | Adds a variant to a dish |
| `GET`, `PATCH`, `DELETE /recipes/:id` | `ingredients` and `steps` are replaced as a whole when sent |
| `POST /recipe-imports` | `{ url, html? }` → a draft to review. **Saves nothing.** |

```json
POST /api/dishes/…/recipes
{
  "title": "Nonna's",
  "servings": 2,
  "ingredients": [{ "text": "200 g spaghetti" }, { "section": "Sauce", "text": "2 egg yolks" }],
  "steps": [{ "text": "Boil the pasta." }]
}
```

Ingredients are sent as written. The server parses amount, unit and item from each line.

The importer reads schema.org recipe data (JSON-LD, then microdata). It refuses private network
addresses. Some sites block automated requests; send the page source as `html` and nothing is fetched.

## Media

| Call | Notes |
| --- | --- |
| `POST /media` | `{ dishId or recipeId, kind, provider, url or storageKey, caption?, fileName?, mimeType?, size? }` |
| `DELETE /media/:id` | 204 |

`provider` is `external` (a web address) or `browser` (emulated upload: the API stores only the
reference, the bytes are in the uploader's browser).

## Meal plan

| Call | Notes |
| --- | --- |
| `GET /meal-plan?from=&to=` | Days as `YYYY-MM-DD`, inclusive |
| `POST /meal-plan` | `{ date, slot, recipeId, servings?, note? }`; `slot` is breakfast, lunch, dinner or snack |
| `PATCH`, `DELETE /meal-plan/:id` | |

## Shopping lists

| Call | Notes |
| --- | --- |
| `GET /shopping-lists`, `GET /shopping-lists/:id` | |
| `POST /shopping-lists` | `{ name, recipes?: [{ recipeId, servings? }] }` |
| `PATCH`, `DELETE /shopping-lists/:id` | `PATCH` renames |
| `POST /shopping-lists/:id/items` | `{ item, quantity?, unit? }` |
| `PATCH`, `DELETE /shopping-lists/:id/items/:itemId` | `PATCH` also takes `checked` |

A list is a snapshot: later recipe edits don't change it. The same ingredient is added up when
the units can be converted, and stays on separate lines when they can't.

`GET /health` (outside `/api`) checks the database.
