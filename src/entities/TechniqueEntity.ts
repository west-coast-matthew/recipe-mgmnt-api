import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { LIMITS, type TechniqueTopic } from '../types'
import type { DishTechniqueEntity } from './DishEntity'
import type { MediaEntity } from './MediaEntity'

/**
 * What techniques are grouped by: a topic (top level) or a subtopic. Nests through parentId, like cuisines.
 * Deleting a topic cascades to its subtopics; the service moves their techniques up first.
 */
@Entity({ name: 'technique_topics' })
export class TechniqueTopicEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  /** Unique among siblings, case-insensitive. Enforced by the service. */
  @Column({ type: 'varchar', length: LIMITS.topicName })
  name: string

  @Index('IDX_technique_topics_parentId')
  @Column({ type: 'char', length: 36, nullable: true })
  parentId: string | null

  @ManyToOne(() => TechniqueTopicEntity, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'parentId', foreignKeyConstraintName: 'FK_technique_topics_parentId' })
  parent?: TechniqueTopicEntity | null

  @CreateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)', onUpdate: 'CURRENT_TIMESTAMP(3)' })
  updatedAt: Date

  toJSON(): TechniqueTopic {
    return {
      id: this.id,
      name: this.name,
      parentId: this.parentId,
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.updatedAt.toISOString(),
    }
  }
}

/** A base method, such as making a bisque, that dishes can build on. */
@Entity({ name: 'techniques' })
export class TechniqueEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string

  @Column({ type: 'varchar', length: LIMITS.name })
  name: string

  @Column({ type: 'text', nullable: true })
  description: string | null

  @Index('IDX_techniques_topicId')
  @Column({ type: 'char', length: 36, nullable: true })
  topicId: string | null

  @ManyToOne(() => TechniqueTopicEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'topicId', foreignKeyConstraintName: 'FK_techniques_topicId' })
  topic?: TechniqueTopicEntity | null

  @OneToMany(() => TechniqueStepEntity, (s) => s.technique)
  steps?: TechniqueStepEntity[]

  // Lazy string references avoid circular imports between the entity files.
  /** Its own pictures and videos, and those of its steps. */
  @OneToMany('MediaEntity', 'technique')
  media?: MediaEntity[]

  /** Links to the dishes that use it. */
  @OneToMany('DishTechniqueEntity', 'technique')
  dishes?: DishTechniqueEntity[]

  @CreateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' })
  createdAt: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)', onUpdate: 'CURRENT_TIMESTAMP(3)' })
  updatedAt: Date
}

@Entity({ name: 'technique_steps' })
export class TechniqueStepEntity {
  @PrimaryColumn({ type: 'char', length: 36 })
  techniqueId: string

  @PrimaryColumn({ type: 'int', unsigned: true })
  position: number

  /** Stays the same when the technique is edited, so the step's media stays with it. */
  @Column({ type: 'char', length: 36 })
  id: string

  @ManyToOne(() => TechniqueEntity, (t) => t.steps, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'techniqueId', foreignKeyConstraintName: 'FK_technique_steps_techniqueId' })
  technique?: TechniqueEntity

  @Column({ type: 'varchar', length: LIMITS.section, nullable: true })
  section: string | null

  @Column({ type: 'text' })
  text: string
}
