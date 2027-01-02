import type { DataSource } from 'typeorm'
import { CuisineEntity } from '../entities/CuisineEntity'
import { DishEntity } from '../entities/DishEntity'
import { LIMITS, type DeleteCuisineResult } from '../types'
import { CategoryService } from './category-service'

export class CuisineService extends CategoryService<CuisineEntity> {
  constructor(db: DataSource) {
    super(db, {
      entity: CuisineEntity,
      noun: 'cuisine',
      nameLimit: LIMITS.cuisineName,
      duplicate: 'DUPLICATE_CUISINE',
      items: { entity: DishEntity, column: 'cuisineId' },
    })
  }

  async delete(id: string): Promise<DeleteCuisineResult> {
    const { deletedIds, movedIds, movedTo } = await this.remove(id)
    return { id, deletedCuisineIds: deletedIds, movedDishIds: movedIds, movedTo }
  }
}
