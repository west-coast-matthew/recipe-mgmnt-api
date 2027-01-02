import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { LIMITS, type Rating } from '../types'
import { CuisineEntity } from './CuisineEntity'
import type { MediaEntity } from './MediaEntity'
import type { RecipeEntity } from './RecipeEntity'
import { TechniqueEntity } from './TechniqueEntity'

/** A general food dish. The recipes under it are the actual ways of making it. */
@Entity({ name: 'dishes' })
export class DishEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  @Column({ type: 'varchar', length: LIMITS.name })
  name: string

  @Column({ type: 'varchar', length: LIMITS.summary, nullable: true })
  description: string | null

  @Column({ type: 'mediumtext', nullable: true })
  notes: string | null

  @Index('IDX_dishes_cuisineId')
  @Column({ type: 'char', length: 36, nullable: true })
  cuisineId: string | null

  @ManyToOne(() => CuisineEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'cuisineId', foreignKeyConstraintName: 'FK_dishes_cuisineId' })
  cuisine?: CuisineEntity | null

  @Column({ type: 'tinyint', unsigned: true, default: 0 })
  rating: Rating

  /** The main recipe. No foreign key (it would be circular); RecipeService keeps it valid. */
  @Column({ type: 'char', length: 36, nullable: true })
  primaryRecipeId: string | null

  /** The image picked as the default. No foreign key, as above; once that image is gone it has no effect. */
  @Column({ type: 'char', length: 36, nullable: true })
  coverMediaId: string | null

  @OneToMany(() => KeywordEntity, (k) => k.dish)
  keywords?: KeywordEntity[]

  /** Links to the techniques it builds on. */
  @OneToMany(() => DishTechniqueEntity, (l) => l.dish)
  techniques?: DishTechniqueEntity[]

  // Lazy string references avoid circular imports between the entity files.
  @OneToMany('RecipeEntity', 'dish')
  recipes?: RecipeEntity[]

  @OneToMany('MediaEntity', 'dish')
  media?: MediaEntity[]

  @CreateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)', onUpdate: 'CURRENT_TIMESTAMP(3)' })
  updatedAt: Date
}

@Entity({ name: 'dish_keywords' })
export class KeywordEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  dishId: string

  /** Lower case. */
  @Index('IDX_dish_keywords_keyword')
  @PrimaryColumn({ type: 'varchar', length: LIMITS.keyword })
  keyword: string

  @ManyToOne(() => DishEntity, (d) => d.keywords, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dishId', foreignKeyConstraintName: 'FK_dish_keywords_dishId' })
  dish?: DishEntity
}

/** A technique that a dish builds on. */
@Entity({ name: 'dish_techniques' })
export class DishTechniqueEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  dishId: string

  @Index('IDX_dish_techniques_techniqueId')
  @PrimaryColumn({ type: 'char', length: 36 })
  techniqueId: string

  @ManyToOne(() => DishEntity, (d) => d.techniques, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dishId', foreignKeyConstraintName: 'FK_dish_techniques_dishId' })
  dish?: DishEntity

  @ManyToOne(() => TechniqueEntity, (t) => t.dishes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'techniqueId', foreignKeyConstraintName: 'FK_dish_techniques_techniqueId' })
  technique?: TechniqueEntity
}
