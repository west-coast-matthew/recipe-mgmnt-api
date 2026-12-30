import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { LIMITS, type Cuisine } from '../types'

/**
 * An ethnicity (top level) or a region within one. Nests to any depth through parentId.
 * Deleting a cuisine cascades to its regions; the service moves their dishes up first.
 */
@Entity({ name: 'cuisines' })
export class CuisineEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  /** Unique among siblings, case-insensitive. Enforced by the service. */
  @Column({ type: 'varchar', length: LIMITS.cuisineName })
  name: string

  @Index('IDX_cuisines_parentId')
  @Column({ type: 'char', length: 36, nullable: true })
  parentId: string | null

  @ManyToOne(() => CuisineEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'parentId', foreignKeyConstraintName: 'FK_cuisines_parentId' })
  parent?: CuisineEntity | null

  @CreateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)', onUpdate: 'CURRENT_TIMESTAMP(3)' })
  updatedAt: Date

  toJSON(): Cuisine {
    return {
      id: this.id,
      name: this.name,
      parentId: this.parentId,
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.updatedAt.toISOString(),
    }
  }
}
