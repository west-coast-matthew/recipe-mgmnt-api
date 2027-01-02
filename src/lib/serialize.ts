import type { DishEntity } from '../entities/DishEntity'
import type { MediaEntity } from '../entities/MediaEntity'
import type { RecipeEntity } from '../entities/RecipeEntity'
import type { TechniqueEntity } from '../entities/TechniqueEntity'
import type { MediaStorageRegistry } from '../services/media-storage'
import type { Dish, DishSummary, Media, Recipe, RecipeSummary, Step, Technique, TechniqueSummary } from '../types'

const byAge = (a: { createdAt: Date; id: string }, b: { createdAt: Date; id: string }) =>
  a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)

/** Entities → API contract. Knows about storage because media URLs depend on the provider. */
export class Serializer {
  constructor(private readonly storage: MediaStorageRegistry) {}

  media = (m: MediaEntity): Media => ({
    id: m.id,
    dishId: m.dishId,
    recipeId: m.recipeId,
    techniqueId: m.techniqueId,
    stepId: m.stepId,
    kind: m.kind,
    provider: m.provider,
    storageKey: m.storageKey,
    url: this.storage.get(m.provider)?.resolveUrl(m) ?? null,
    caption: m.caption,
    fileName: m.fileName,
    mimeType: m.mimeType,
    size: m.size,
    bookmarks: m.bookmarks ?? [],
    createdAt: m.createdAt.toISOString(),
  })

  private mediaList(list: MediaEntity[] | undefined): Media[] {
    return [...(list ?? [])].sort(byAge).map(this.media)
  }

  /** The steps of a recipe or technique with their media, and the media that isn't on a step. */
  private stepsAndMedia({ steps = [], media = [] }: Pick<RecipeEntity | TechniqueEntity, 'steps' | 'media'>): { steps: Step[]; media: Media[] } {
    return {
      steps: [...steps].sort((a, b) => a.position - b.position).map(({ id, section, text }) => ({
        id,
        section,
        text,
        media: this.mediaList(media.filter((m) => m.stepId === id)),
      })),
      // Should a step be gone, its media turns up here rather than nowhere.
      media: this.mediaList(media.filter((m) => !steps.some((s) => s.id === m.stepId))),
    }
  }

  recipe = (r: RecipeEntity): Recipe => ({
    ...this.recipeSummary(r),
    dishId: r.dishId,
    summary: r.summary,
    sourceUrl: r.sourceUrl,
    prepMinutes: r.prepMinutes,
    cookMinutes: r.cookMinutes,
    notes: r.notes,
    ingredients: [...(r.ingredients ?? [])]
      .sort((a, b) => a.position - b.position)
      .map(({ id, section, text, quantity, quantityMax, unit, item, note }) => ({ id, section, text, quantity, quantityMax, unit, item, note })),
    ...this.stepsAndMedia(r),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  })

  private recipeSummary(r: RecipeEntity): RecipeSummary {
    return { id: r.id, title: r.title, sourceName: r.sourceName, servings: r.servings, totalMinutes: totalMinutes(r), rating: r.rating }
  }

  private base(d: DishEntity): Omit<DishSummary, 'recipes'> {
    const images = [d.media, ...this.ordered(d).map((r) => r.media)].flatMap((list) => this.mediaList(list)).filter((m) => m.kind === 'image' && !m.stepId)
    return {
      id: d.id,
      name: d.name,
      description: d.description,
      cuisineId: d.cuisineId,
      techniqueIds: (d.techniques ?? []).map((l) => l.techniqueId).sort(),
      keywords: (d.keywords ?? []).map((k) => k.keyword).sort(),
      rating: d.rating,
      primaryRecipeId: d.primaryRecipeId,
      cover: images.find((m) => m.id === d.coverMediaId) ?? images[0] ?? null,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    }
  }

  /** The main recipe first, then the others in the order they were added. */
  private ordered(d: DishEntity): RecipeEntity[] {
    return [...(d.recipes ?? [])].sort((a, b) => Number(b.id === d.primaryRecipeId) - Number(a.id === d.primaryRecipeId) || byAge(a, b))
  }

  dishSummary = (d: DishEntity): DishSummary => ({ ...this.base(d), recipes: this.ordered(d).map((r) => this.recipeSummary(r)) })

  dish = (d: DishEntity): Dish => ({ ...this.base(d), notes: d.notes, media: this.mediaList(d.media), recipes: this.ordered(d).map(this.recipe) })

  techniqueSummary = (t: TechniqueEntity): TechniqueSummary => {
    const images = this.mediaList(t.media).filter((m) => m.kind === 'image')
    return {
      id: t.id,
      name: t.name,
      description: t.description,
      topicId: t.topicId,
      cover: images.find((m) => !m.stepId) ?? images[0] ?? null,
      dishCount: t.dishes?.length ?? 0,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    }
  }

  technique = (t: TechniqueEntity): Technique => ({
    ...this.techniqueSummary(t),
    ...this.stepsAndMedia(t),
    dishes: (t.dishes ?? []).flatMap((l) => l.dish ?? []).sort((a, b) => a.name.localeCompare(b.name)).map(this.dishSummary),
  })
}

/** The stated total, else prep plus cook when either is known. */
const totalMinutes = (r: RecipeEntity) => r.totalMinutes ?? ((r.prepMinutes ?? 0) + (r.cookMinutes ?? 0) || null)
