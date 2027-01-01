import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { LIMITS, type Rating } from '../types'
import { DishEntity } from './DishEntity'
import type { MediaEntity } from './MediaEntity'

/** MariaDB returns DECIMAL as a string. */
const decimal = { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) }

/** One way of making a dish. */
@Entity({ name: 'recipes' })
export class RecipeEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  @Index('IDX_recipes_dishId')
  @Column({ type: 'char', length: 36 })
  dishId: string

  @ManyToOne(() => DishEntity, (d) => d.recipes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dishId', foreignKeyConstraintName: 'FK_recipes_dishId' })
  dish?: DishEntity

  @Column({ type: 'varchar', length: LIMITS.name })
  title: string

  @Column({ type: 'varchar', length: LIMITS.summary, nullable: true })
  summary: string | null

  @Column({ type: 'varchar', length: LIMITS.url, nullable: true })
  sourceUrl: string | null

  @Column({ type: 'varchar', length: LIMITS.sourceName, nullable: true })
  sourceName: string | null

  @Column({ type: 'int', unsigned: true, nullable: true })
  servings: number | null

  @Column({ type: 'int', unsigned: true, nullable: true })
  prepMinutes: number | null

  @Column({ type: 'int', unsigned: true, nullable: true })
  cookMinutes: number | null

  @Column({ type: 'int', unsigned: true, nullable: true })
  totalMinutes: number | null

  @Column({ type: 'tinyint', unsigned: true, default: 0 })
  rating: Rating

  @Column({ type: 'mediumtext', nullable: true })
  notes: string | null

  @OneToMany(() => IngredientEntity, (i) => i.recipe)
  ingredients?: IngredientEntity[]

  @OneToMany(() => StepEntity, (s) => s.recipe)
  steps?: StepEntity[]

  @OneToMany('MediaEntity', 'recipe')
  media?: MediaEntity[]

  @CreateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)', onUpdate: 'CURRENT_TIMESTAMP(3)' })
  updatedAt: Date
}

/** One ingredient line: the text as written, plus what the parser made of it. */
@Entity({ name: 'recipe_ingredients' })
export class IngredientEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  @Index('IDX_recipe_ingredients_recipeId')
  @Column({ type: 'char', length: 36 })
  recipeId: string

  @ManyToOne(() => RecipeEntity, (r) => r.ingredients, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recipeId', foreignKeyConstraintName: 'FK_recipe_ingredients_recipeId' })
  recipe?: RecipeEntity

  @Column({ type: 'int', unsigned: true })
  position: number

  @Column({ type: 'varchar', length: LIMITS.section, nullable: true })
  section: string | null

  @Column({ type: 'varchar', length: LIMITS.line })
  text: string

  @Column({ type: 'decimal', precision: 12, scale: 4, nullable: true, transformer: decimal })
  quantity: number | null

  @Column({ type: 'decimal', precision: 12, scale: 4, nullable: true, transformer: decimal })
  quantityMax: number | null

  @Column({ type: 'varchar', length: 20, nullable: true })
  unit: string | null

  @Column({ type: 'varchar', length: LIMITS.line })
  item: string

  @Column({ type: 'varchar', length: LIMITS.line, nullable: true })
  note: string | null
}

@Entity({ name: 'recipe_steps' })
export class StepEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  recipeId: string

  @PrimaryColumn({ type: 'int', unsigned: true })
  position: number

  /** Stays the same when the recipe is edited, so the step's media stays with it. */
  @Column({ type: 'char', length: 36 })
  id: string

  @ManyToOne(() => RecipeEntity, (r) => r.steps, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recipeId', foreignKeyConstraintName: 'FK_recipe_steps_recipeId' })
  recipe?: RecipeEntity

  @Column({ type: 'varchar', length: LIMITS.section, nullable: true })
  section: string | null

  @Column({ type: 'text' })
  text: string
}
