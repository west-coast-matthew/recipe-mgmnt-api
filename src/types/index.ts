/*
 * API contract types. These mirror ../recipe-mgmnt-ui/src/types.ts; change both together.
 *
 * Vocabulary:
 *   Cuisine  an ethnicity or region. Nests to any depth: Italian > Sicilian.
 *   Dish     a general food dish ("Carbonara"). Holds one or more recipes.
 *   Recipe   one actual way of making a dish: a variant to compare with the others.
 *            One of a dish's recipes is its main recipe (Dish.primaryRecipeId).
 *   Technique  a base method ("Bisque") with steps of its own. A dish can name the ones it builds on.
 *   Topic    what techniques are grouped by. Nests like cuisines: Soups > Cream soups.
 */

/** 0 means "not rated"; 1–5 are stars. */
export type Rating = 0 | 1 | 2 | 3 | 4 | 5

export interface Cuisine {
  id: string
  name: string
  /** null for a top-level cuisine (an ethnicity); otherwise the id of its parent, making it a region. */
  parentId: string | null
  createdAt: string
  updatedAt: string
}

export interface Ingredient {
  id: string
  /** Heading the line sits under ("For the sauce"), or null. */
  section: string | null
  /** The line exactly as written. */
  text: string
  /** Parsed from `text`; null when the line has no amount ("salt to taste"). */
  quantity: number | null
  /** Upper end of a range ("2-3 cloves"); null otherwise. */
  quantityMax: number | null
  /** Canonical unit ("tbsp", "g"); null when the amount is a plain count or absent. */
  unit: string | null
  /** What to buy: the line without its amount, unit and preparation. */
  item: string
  /** Preparation and remarks ("finely chopped"). */
  note: string | null
}

export interface Step {
  id: string
  section: string | null
  text: string
  /** Pictures and videos showing how it's done. */
  media: Media[]
}

export type MediaKind = 'image' | 'video'

/** A moment in a video to skip to. */
export interface Bookmark {
  /** Seconds from the start. */
  time: number
  title: string
}

/**
 * An image or video belonging to a dish, a recipe or a technique. The bytes are never in this API:
 * `provider` says where they are, and `storageKey` or `url` says how to get them.
 */
export interface Media {
  id: string
  dishId: string | null
  recipeId: string | null
  techniqueId: string | null
  /** Set when it illustrates one step of the recipe or technique. */
  stepId: string | null
  kind: MediaKind
  /** "dam" (uploads, on the asset server), "external" (a web address) or "browser" (old emulated uploads). See services/media-storage. */
  provider: string
  /** The provider's id for an uploaded file; null for external media. */
  storageKey: string | null
  /** Where to load it from, when the server knows; null means the client resolves storageKey itself. */
  url: string | null
  caption: string | null
  fileName: string | null
  mimeType: string | null
  size: number | null
  /** Titled moments of a video, in order. */
  bookmarks: Bookmark[]
  createdAt: string
}

export interface Recipe {
  id: string
  dishId: string
  title: string
  summary: string | null
  sourceUrl: string | null
  /** Who or where it came from: a site, a book, a person. */
  sourceName: string | null
  servings: number | null
  prepMinutes: number | null
  cookMinutes: number | null
  totalMinutes: number | null
  rating: Rating
  /** Sanitized HTML. */
  notes: string | null
  ingredients: Ingredient[]
  steps: Step[]
  media: Media[]
  createdAt: string
  updatedAt: string
}

/** A topic that techniques are filed under, or a subtopic when it has a parent. */
export interface TechniqueTopic {
  id: string
  name: string
  parentId: string | null
  createdAt: string
  updatedAt: string
}

export interface TechniqueSummary {
  id: string
  name: string
  description: string | null
  topicId: string | null
  /** Its own first image, else one from its steps. */
  cover: Media | null
  /** How many dishes use it. */
  dishCount: number
  createdAt: string
  updatedAt: string
}

export interface Technique extends TechniqueSummary {
  steps: Step[]
  /** Media of the technique itself; each step carries its own. */
  media: Media[]
  /** The dishes that use it, by name. */
  dishes: DishSummary[]
}

/** What lists, pickers and the planner need to know about a recipe. */
export interface RecipeSummary {
  id: string
  title: string
  sourceName: string | null
  servings: number | null
  totalMinutes: number | null
  rating: Rating
}

export interface DishSummary {
  id: string
  name: string
  description: string | null
  cuisineId: string | null
  /** The techniques it builds on. */
  techniqueIds: string[]
  keywords: string[]
  rating: Rating
  /** The main recipe; null only while the dish has no recipes. */
  primaryRecipeId: string | null
  /** Main recipe first, then oldest first. */
  recipes: RecipeSummary[]
  /** Image shown on the card: the one picked as default, else the dish's own first image, else one from its recipes. */
  cover: Media | null
  createdAt: string
  updatedAt: string
}

export interface Dish extends Omit<DishSummary, 'recipes'> {
  /** Sanitized HTML. */
  notes: string | null
  recipes: Recipe[]
  /** Media of the dish itself; each recipe carries its own. */
  media: Media[]
}

export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const
export type MealSlot = (typeof MEAL_SLOTS)[number]

export interface MealPlanEntry {
  id: string
  /** Calendar day, YYYY-MM-DD. */
  date: string
  slot: MealSlot
  recipeId: string
  recipeTitle: string
  dishId: string
  dishName: string
  /** Servings to cook; null = as the recipe is written. */
  servings: number | null
  note: string | null
}

export interface ShoppingListItem {
  id: string
  item: string
  quantity: number | null
  unit: string | null
  checked: boolean
  /** Recipes that need it; empty for items added by hand. */
  sources: string[]
}

export interface ShoppingListSummary {
  id: string
  name: string
  itemCount: number
  checkedCount: number
  createdAt: string
  updatedAt: string
}
export interface ShoppingList extends ShoppingListSummary {
  items: ShoppingListItem[]
}

/* ---------- Request bodies ---------- */

export interface LineInput {
  section?: string | null
  text: string
}
export interface StepInput extends LineInput {
  /** On update, the id of the existing step this is, which keeps its media. Steps left out are deleted with theirs. */
  id?: string
}
export interface CreateMediaInput {
  kind: MediaKind
  provider: string
  storageKey?: string | null
  url?: string | null
  caption?: string | null
  fileName?: string | null
  mimeType?: string | null
  size?: number | null
}
export interface UpdateMediaInput {
  /** Replaces them all. Videos only. */
  bookmarks: Bookmark[]
}
export interface AttachMediaInput extends CreateMediaInput {
  dishId?: string
  recipeId?: string
  techniqueId?: string
  /** A step of a recipe or of a technique. */
  stepId?: string
}
export interface CreateRecipeInput {
  title: string
  summary?: string | null
  sourceUrl?: string | null
  sourceName?: string | null
  servings?: number | null
  prepMinutes?: number | null
  cookMinutes?: number | null
  totalMinutes?: number | null
  rating?: Rating
  notes?: string | null
  ingredients?: LineInput[]
  steps?: StepInput[]
  /** Create only. Afterwards use POST and DELETE /api/media. */
  media?: CreateMediaInput[]
}
export type UpdateRecipeInput = Partial<Omit<CreateRecipeInput, 'media'>>

export interface CreateDishInput {
  name: string
  description?: string | null
  cuisineId?: string | null
  /** On update, replaces them all. */
  techniqueIds?: string[]
  keywords?: string[]
  rating?: Rating
  notes?: string | null
  /** First recipe, created together with the dish. */
  recipe?: CreateRecipeInput
}
export type UpdateDishInput = Partial<Omit<CreateDishInput, 'recipe'>> & {
  primaryRecipeId?: string
  /** One of the dish's own images, to use as its cover; null goes back to the first one. */
  coverMediaId?: string | null
}

export interface CreateTechniqueInput {
  name: string
  description?: string | null
  topicId?: string | null
  steps?: StepInput[]
}
export type UpdateTechniqueInput = Partial<CreateTechniqueInput>

export interface ImportRecipeInput {
  url: string
  /** Page source pasted by the user, for sites that refuse automated requests. Nothing is fetched then. */
  html?: string
}
/** An imported recipe for the user to review. Nothing is saved until it is sent to a create call. */
export interface ImportedRecipe {
  recipe: CreateRecipeInput
  /** Suggestions for a new dish. */
  dishName: string
  cuisine: string | null
  keywords: string[]
}

export interface CreateMealPlanEntryInput {
  date: string
  slot: MealSlot
  recipeId: string
  servings?: number | null
  note?: string | null
}
export type UpdateMealPlanEntryInput = Partial<CreateMealPlanEntryInput>

export interface CreateShoppingListInput {
  name: string
  /** The same recipe may appear more than once (planned twice in a week). */
  recipes?: { recipeId: string; servings?: number | null }[]
}
export interface CreateShoppingListItemInput {
  item: string
  quantity?: number | null
  unit?: string | null
}
export type UpdateShoppingListItemInput = Partial<CreateShoppingListItemInput> & { checked?: boolean }

/* ---------- Response envelopes ---------- */

export interface DataResponse<T> {
  data: T
}
export interface ListResponse<T> {
  data: T[]
  meta: { total: number }
}
export interface DeleteCuisineResult {
  id: string
  deletedCuisineIds: string[]
  movedDishIds: string[]
  movedTo: string | null
}
export interface DeleteTopicResult {
  id: string
  deletedTopicIds: string[]
  movedTechniqueIds: string[]
  movedTo: string | null
}

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'DUPLICATE_CUISINE'
  | 'DUPLICATE_TOPIC'
  | 'IMPORT_FAILED'
  | 'INTERNAL_ERROR'
  | 'SERVICE_UNAVAILABLE'

export interface FieldError {
  field: string
  message: string
}
export interface ErrorBody {
  error: { code: ErrorCode; message: string; details?: FieldError[] }
}

/* ---------- Field limits ---------- */

export const LIMITS = {
  name: 200,
  cuisineName: 80,
  topicName: 80,
  techniqueDescription: 10_000,
  summary: 2000,
  bookmarks: 100,
  bookmarkTitle: 120,
  url: 2000,
  sourceName: 200,
  notes: 50_000,
  keyword: 50,
  keywords: 40,
  line: 500,
  stepText: 5000,
  section: 200,
  lines: 300,
  caption: 300,
  servings: 1000,
  minutes: 100_000,
  shoppingRecipes: 200,
} as const
