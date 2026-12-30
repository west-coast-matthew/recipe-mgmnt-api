import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { LIMITS } from '../types'

@Entity({ name: 'shopping_lists' })
export class ShoppingListEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  @Column({ type: 'varchar', length: LIMITS.name })
  name: string

  @OneToMany(() => ShoppingListItemEntity, (i) => i.list)
  items?: ShoppingListItemEntity[]

  @CreateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)', onUpdate: 'CURRENT_TIMESTAMP(3)' })
  updatedAt: Date
}

/** A line on a list. A snapshot: editing or deleting a recipe later doesn't change it. */
@Entity({ name: 'shopping_list_items' })
export class ShoppingListItemEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  @Index('IDX_shopping_list_items_listId')
  @Column({ type: 'char', length: 36 })
  listId: string

  @ManyToOne(() => ShoppingListEntity, (l) => l.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'listId', foreignKeyConstraintName: 'FK_shopping_list_items_listId' })
  list?: ShoppingListEntity

  @Column({ type: 'int', unsigned: true })
  position: number

  @Column({ type: 'varchar', length: LIMITS.line })
  item: string

  @Column({ type: 'decimal', precision: 12, scale: 4, nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  quantity: number | null

  @Column({ type: 'varchar', length: 20, nullable: true })
  unit: string | null

  @Column({ type: 'boolean', default: false })
  checked: boolean

  /** Titles of the recipes that need it, as a JSON array. */
  @Column({ type: 'mediumtext', transformer: { to: (v: string[]) => JSON.stringify(v ?? []), from: (v: string) => JSON.parse(v || '[]') } })
  sources: string[]
}
