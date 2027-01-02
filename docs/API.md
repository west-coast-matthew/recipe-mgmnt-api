# API reference

Base path `/api`, JSON in and out. Types are in `src/types/index.ts`, field limits in `LIMITS` there.

- One object: `{ "data": … }`. Lists: `{ "data": [ … ], "meta": { "total": n } }`.
- Errors: `{ "error": { "code", "message", "details"?: [{ "field", "message" }] } }`.
- Codes: `VALIDATION_FAILED`, `NOT_FOUND`, `DUPLICATE_CUISINE`, `DUPLICATE_TOPIC`, `IMPORT_FAILED`, `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`.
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
| `POST /dishes` | `{ name, description?, cuisineId?, techniqueIds?, keywords?, rating?, notes?, recipe? }`. `recipe` creates the first recipe with it. |
| `PATCH /dishes/:id` | Also takes `primaryRecipeId`, which picks the main recipe, and `coverMediaId`, which picks one of the dish's own images as its `cover` (null: the oldest one) |
| `DELETE /dishes/:id` | Deletes its recipes and the meals planned with them. 204. |

## Recipes

| Call | Notes |
| --- | --- |
| `POST /dishes/:id/recipes` | Adds a variant to a dish |
| `GET`, `PATCH`, `DELETE /recipes/:id` | `ingredients` and `steps` are replaced as a whole when sent. Send a step's `id` to keep its media; steps left out are deleted with theirs. |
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

## Techniques

A base method, such as making a bisque, with steps of its own. A dish lists the ones it builds on in `techniqueIds`;
sending that replaces the whole list.

| Call | Notes |
| --- | --- |
| `GET /techniques` | Summaries by name, with `cover` and `dishCount` |
| `GET /techniques/:id` | Everything, including steps, media and the `dishes` that use it |
| `POST /techniques` | `{ name, description?, topicId?, steps? }` |
| `PATCH /techniques/:id` | `steps` works as it does for recipes: replaced as a whole, and a step's `id` keeps its media |
| `DELETE /techniques/:id` | Dishes that use it are kept, without the link. 204. |

Techniques are grouped by topic. Topics nest like cuisines; one with a `parentId` is a subtopic.

| Call | Notes |
| --- | --- |
| `GET /technique-topics`, `GET /technique-topics/:id` | |
| `POST /technique-topics` | `{ name, parentId? }` |
| `PATCH /technique-topics/:id` | |
| `DELETE /technique-topics/:id` | Deletes its subtopics too. Techniques are kept and move to the parent, or to unsorted. Returns what was deleted and moved. |

## Media

| Call | Notes |
| --- | --- |
| `POST /media` | `{ dishId, recipeId, techniqueId or stepId, kind, provider, url or storageKey, caption?, fileName?, mimeType?, size? }` |
| `POST /media/uploads?dishId=&fileName=` | Or `recipeId`, `techniqueId` or `stepId` (of a recipe or a technique). The body is the file itself, with its `Content-Type`; 201 with the media |
| `POST /media/:id/copy` | Downloads a linked (`external`) image or video file and keeps it on the asset server instead. 422 `IMPORT_FAILED` when the address isn't a file or can't be read; the link then stays. |
| `PATCH /media/:id` | `{ bookmarks: [{ time, title }] }` replaces a video's bookmarks; `time` is in seconds |
| `DELETE /media/:id` | 204. Also deletes an uploaded file from the asset server |

`provider` is one of:

- `dam`: uploaded to the asset server (dam-api). `storageKey` is the asset id and `url` is the address
  to load the file from, straight from that server. Created only by `/media/uploads`.
- `external`: a web address.
- `browser`: an old emulated upload. The bytes are in the uploader's browser and `url` is null.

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
