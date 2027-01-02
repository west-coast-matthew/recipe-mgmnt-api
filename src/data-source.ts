import 'reflect-metadata'
import { DataSource } from 'typeorm'
import { config } from './config'
import { CuisineEntity } from './entities/CuisineEntity'
import { DishEntity, DishTechniqueEntity, KeywordEntity } from './entities/DishEntity'
import { MealPlanEntryEntity } from './entities/MealPlanEntryEntity'
import { MediaEntity } from './entities/MediaEntity'
import { IngredientEntity, RecipeEntity, StepEntity } from './entities/RecipeEntity'
import { ShoppingListEntity, ShoppingListItemEntity } from './entities/ShoppingListEntity'
import { TechniqueEntity, TechniqueStepEntity, TechniqueTopicEntity } from './entities/TechniqueEntity'
import { InitialSchema1767052800000 } from './migrations/1767052800000-InitialSchema'
import { DishCover1798848000000 } from './migrations/1798848000000-DishCover'
import { StepMedia1798934400000 } from './migrations/1798934400000-StepMedia'
import { VideoBookmarks1799020800000 } from './migrations/1799020800000-VideoBookmarks'
import { Techniques1799107200000 } from './migrations/1799107200000-Techniques'
import { DishTechniques1799193600000 } from './migrations/1799193600000-DishTechniques'

/** The app's DataSource. Also the default export the TypeORM CLI uses (`npm run typeorm -- ...`). */
const dataSource = new DataSource({
  type: config.db.type,
  host: config.db.host,
  port: config.db.port,
  database: config.db.database,
  username: config.db.username,
  password: config.db.password,
  charset: 'utf8mb4_unicode_ci',
  // Store and read DATETIME values as UTC so the API's ISO timestamps round-trip.
  timezone: 'Z',
  // DATE columns are calendar days; keep them as text so no time zone can shift them.
  dateStrings: ['DATE'],
  entities: [
    CuisineEntity, DishEntity, KeywordEntity, RecipeEntity, IngredientEntity, StepEntity, MediaEntity,
    TechniqueTopicEntity, TechniqueEntity, TechniqueStepEntity, DishTechniqueEntity,
    MealPlanEntryEntity, ShoppingListEntity, ShoppingListItemEntity,
  ],
  migrations: [
    InitialSchema1767052800000, DishCover1798848000000, StepMedia1798934400000, VideoBookmarks1799020800000,
    Techniques1799107200000, DishTechniques1799193600000,
  ],
  migrationsRun: config.db.migrationsRun,
  synchronize: config.db.synchronize,
  logging: config.db.logging,
})

export default dataSource
