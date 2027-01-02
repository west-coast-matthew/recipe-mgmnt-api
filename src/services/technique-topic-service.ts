import type { DataSource } from 'typeorm'
import { TechniqueEntity, TechniqueTopicEntity } from '../entities/TechniqueEntity'
import { LIMITS, type DeleteTopicResult } from '../types'
import { CategoryService } from './category-service'

export class TechniqueTopicService extends CategoryService<TechniqueTopicEntity> {
  constructor(db: DataSource) {
    super(db, {
      entity: TechniqueTopicEntity,
      noun: 'topic',
      nameLimit: LIMITS.topicName,
      duplicate: 'DUPLICATE_TOPIC',
      items: { entity: TechniqueEntity, column: 'topicId' },
    })
  }

  async delete(id: string): Promise<DeleteTopicResult> {
    const { deletedIds, movedIds, movedTo } = await this.remove(id)
    return { id, deletedTopicIds: deletedIds, movedTechniqueIds: movedIds, movedTo }
  }
}
