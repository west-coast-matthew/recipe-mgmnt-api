import type { MigrationInterface, QueryRunner } from 'typeorm'

export class DishCover1798848000000 implements MigrationInterface {
  name = 'DishCover1798848000000'

  async up(queryRunner: QueryRunner): Promise<void> {
    // DB_SYNCHRONIZE may have added it already.
    if (await queryRunner.hasColumn('dishes', 'coverMediaId')) return
    await queryRunner.query('ALTER TABLE `dishes` ADD `coverMediaId` char(36) NULL AFTER `primaryRecipeId`')
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `dishes` DROP COLUMN `coverMediaId`')
  }
}
