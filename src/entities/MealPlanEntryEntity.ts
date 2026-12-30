import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { LIMITS, type MealSlot } from '../types'
import { RecipeEntity } from './RecipeEntity'

@Entity({ name: 'meal_plan_entries' })
export class MealPlanEntryEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  /** Calendar day, YYYY-MM-DD. Kept as a string: a planned day has no time zone. */
  @Index('IDX_meal_plan_entries_date')
  @Column({ type: 'date' })
  date: string

  @Column({ type: 'varchar', length: 10 })
  slot: MealSlot

  @Index('IDX_meal_plan_entries_recipeId')
  @Column({ type: 'char', length: 36 })
  recipeId: string

  @ManyToOne(() => RecipeEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recipeId', foreignKeyConstraintName: 'FK_meal_plan_entries_recipeId' })
  recipe?: RecipeEntity

  @Column({ type: 'int', unsigned: true, nullable: true })
  servings: number | null

  @Column({ type: 'varchar', length: LIMITS.caption, nullable: true })
  note: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date
}
