import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { LIMITS, type Bookmark, type MediaKind } from '../types'
import { DishEntity } from './DishEntity'
import { RecipeEntity } from './RecipeEntity'
import { TechniqueEntity } from './TechniqueEntity'

/**
 * A reference to an image or video held by a storage provider (services/media-storage).
 * Belongs to exactly one dish, recipe or technique, or to a step of a recipe or technique.
 */
@Entity({ name: 'media' })
export class MediaEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  @Index('IDX_media_dishId')
  @Column({ type: 'char', length: 36, nullable: true })
  dishId: string | null

  @ManyToOne(() => DishEntity, (d) => d.media, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'dishId', foreignKeyConstraintName: 'FK_media_dishId' })
  dish?: DishEntity | null

  @Index('IDX_media_recipeId')
  @Column({ type: 'char', length: 36, nullable: true })
  recipeId: string | null

  @ManyToOne(() => RecipeEntity, (r) => r.media, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'recipeId', foreignKeyConstraintName: 'FK_media_recipeId' })
  recipe?: RecipeEntity | null

  @Index('IDX_media_techniqueId')
  @Column({ type: 'char', length: 36, nullable: true })
  techniqueId: string | null

  @ManyToOne(() => TechniqueEntity, (t) => t.media, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'techniqueId', foreignKeyConstraintName: 'FK_media_techniqueId' })
  technique?: TechniqueEntity | null

  /**
   * The step of that recipe or technique it illustrates, if any. No foreign key: steps are rewritten on
   * every edit. RecipeService and TechniqueService remove media of deleted steps.
   */
  @Column({ type: 'char', length: 36, nullable: true })
  stepId: string | null

  @Column({ type: 'varchar', length: 10 })
  kind: MediaKind

  @Column({ type: 'varchar', length: 40 })
  provider: string

  @Column({ type: 'varchar', length: 255, nullable: true })
  storageKey: string | null

  @Column({ type: 'varchar', length: LIMITS.url, nullable: true })
  url: string | null

  @Column({ type: 'varchar', length: LIMITS.caption, nullable: true })
  caption: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  fileName: string | null

  @Column({ type: 'varchar', length: 150, nullable: true })
  mimeType: string | null

  @Column({ type: 'bigint', unsigned: true, nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  size: number | null

  /** Titled moments of a video, in order. */
  @Column({ type: 'simple-json', nullable: true })
  bookmarks: Bookmark[] | null

  @CreateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date
}
